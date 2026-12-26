import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma } from "../generated/prisma/client";
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { isUUID } from "class-validator";
import { PrismaService } from "../database/prisma.service";
import { AccountSecurityService } from "./account-security.service";
import { AuditService } from "../audit/audit.service";
import { LoginThrottleService } from "./login-throttle.service";
import { derivePasswordKey, dummyPasswordSalt, hashPassword, verifyPassword } from "./password";
import { TwoFactorService } from "./two-factor.service";
import type { AccessTokenClaims, AuthSession, AuthTokenResponse } from "./auth.types";

const accessTokenLifetimeSeconds = 15 * 60;
const refreshTokenLifetimeSeconds = 7 * 24 * 60 * 60;
const refreshTokenBytes = 32;

function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

@Injectable()
export class AuthService {
  private readonly accessTokenSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly loginThrottle: LoginThrottleService,
    private readonly twoFactor: TwoFactorService,
    private readonly accountSecurity: AccountSecurityService,
    private readonly audit: AuditService,
    config: ConfigService,
  ) {
    const secret = config.getOrThrow<string>("JWT_ACCESS_SECRET");
    if (secret.length < 32 || secret.startsWith("replace-with-")) {
      throw new Error(
        "JWT_ACCESS_SECRET must be a unique, random secret of at least 32 characters.",
      );
    }
    this.accessTokenSecret = secret;
  }

  async register(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<AuthTokenResponse> {
    const name = input.name.trim();
    const email = input.email.trim().toLowerCase();
    if (name.length < 2) {
      throw new BadRequestException("Name must have at least two characters.");
    }

    const userId = randomUUID();
    const organizationId = randomUUID();
    const slugBase =
      name
        .normalize("NFKD")
        .toLowerCase()
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "workspace";
    const slug = `${slugBase}-${organizationId.slice(0, 8)}`;
    const passwordHash = await hashPassword(input.password);

    let organization: AuthTokenResponse["organization"];
    try {
      organization = await this.prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw`SELECT set_config('app.current_org_id', ${organizationId}, true)`;
        await transaction.user.create({
          data: { id: userId, email, passwordHash, name },
        });
        const createdOrganization = await transaction.organization.create({
          data: { id: organizationId, name: `${name}'s workspace`, slug },
          select: { id: true, name: true, slug: true },
        });
        await transaction.membership.create({
          data: {
            organizationId,
            userId,
            role: "OWNER",
          },
        });
        return createdOrganization;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("An account with this email already exists.");
      }
      throw error;
    }

    const user = { id: userId, email, name };
    const session = await this.prisma.withOrganization(organization.id, (transaction) =>
      this.createTokenResponse(transaction, user, organization, "OWNER"),
    );
    // In the background: signing up should not wait for the mail server.
    void this.accountSecurity.sendVerification(userId).catch(() => undefined);
    return session;
  }

  async login(
    input: { email: string; password: string; code?: string },
    clientAddress: string,
  ): Promise<AuthTokenResponse> {
    const email = input.email.trim().toLowerCase();
    // Applies to unknown emails too, so the limit does not reveal which accounts exist.
    const attempt = await this.loginThrottle.begin(email, clientAddress);
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, passwordHash: true, totpEnabledAt: true },
    });
    const passwordMatches = user
      ? await verifyPassword(input.password, user.passwordHash)
      : await derivePasswordKey(input.password, dummyPasswordSalt).then(() => false);

    if (!user || !passwordMatches) {
      await this.loginThrottle.failed(attempt);
      throw new UnauthorizedException("Invalid email or password.");
    }
    if (user.totpEnabledAt) {
      if (!input.code) {
        // The password was right, so this does not count as a wrong attempt.
        await this.loginThrottle.release(attempt);
        throw new UnauthorizedException({
          message: "Enter the code from your authenticator app.",
          twoFactorRequired: true,
        });
      }
      if (!(await this.twoFactor.verify(user.id, input.code))) {
        await this.loginThrottle.failed(attempt);
        throw new UnauthorizedException({
          message: "That code is not valid.",
          twoFactorRequired: true,
        });
      }
    }
    await this.loginThrottle.succeeded(attempt);

    const membership = await this.prisma.withUser(user.id, (transaction) =>
      transaction.membership.findFirst({
        where: { userId: user.id },
        orderBy: { createdAt: "asc" },
        select: { organizationId: true, role: true },
      }),
    );
    if (!membership) {
      throw new UnauthorizedException("Invalid email or password.");
    }

    const organization = await this.prisma.withOrganization(
      membership.organizationId,
      (transaction) =>
        transaction.organization.findUnique({
          where: { id: membership.organizationId },
          select: { id: true, name: true, slug: true },
        }),
    );
    if (!organization) {
      throw new UnauthorizedException("Invalid email or password.");
    }

    const session = await this.prisma.withOrganization(organization.id, (transaction) =>
      this.createTokenResponse(
        transaction,
        { id: user.id, email: user.email, name: user.name },
        organization,
        membership.role,
      ),
    );
    await this.audit.record({
      organizationId: organization.id,
      actorId: user.id,
      action: "auth.signed_in",
      resourceType: "user",
      resourceId: user.id,
    });
    return session;
  }

  /**
   * Exchanges a refresh token for a new access and refresh token. Each refresh token works
   * once: presenting a spent one means it was copied, so the whole sign-in is revoked.
   */
  async refresh(refreshToken: string): Promise<AuthTokenResponse> {
    const stored = await this.findRefreshToken(refreshToken);
    if (!stored) {
      throw new UnauthorizedException("Your session has expired. Sign in again.");
    }
    const { id, familyId, userId, organizationId, expiresAt } = stored;

    // Return null instead of throwing inside the transaction, so the revocation is committed.
    const session = await this.prisma.withOrganization(organizationId, async (transaction) => {
      const now = new Date();
      const claimed = await transaction.refreshToken.updateMany({
        where: { id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) {
        await this.revokeFamily(transaction, familyId);
        return null;
      }

      const user = await transaction.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, name: true, sessionsRevokedAt: true },
      });
      const organization = await transaction.organization.findUnique({
        where: { id: organizationId },
        select: { id: true, name: true, slug: true },
      });
      const membership = await transaction.membership.findUnique({
        where: { organizationId_userId: { organizationId, userId } },
        select: { role: true },
      });
      // A password change or "sign out everywhere" ends every sign-in made before it.
      const revoked = user?.sessionsRevokedAt && stored.createdAt <= user.sessionsRevokedAt;
      if (!user || !organization || !membership || revoked) {
        await this.revokeFamily(transaction, familyId);
        return null;
      }
      return this.createTokenResponse(
        transaction,
        { id: user.id, email: user.email, name: user.name },
        organization,
        membership.role,
        {
          familyId,
          expiresAt,
        },
      );
    });

    if (!session) {
      throw new UnauthorizedException("Your session has expired. Sign in again.");
    }
    return session;
  }

  async logout(refreshToken: string): Promise<void> {
    const stored = await this.findRefreshToken(refreshToken);
    if (!stored) return;
    await this.prisma.withOrganization(stored.organizationId, (transaction) =>
      this.revokeFamily(transaction, stored.familyId),
    );
  }

  async getSession(userId: string, organizationId: string): Promise<AuthSession> {
    return this.prisma.withOrganization(organizationId, async (transaction) => {
      const user = await transaction.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, name: true, emailVerifiedAt: true },
      });
      const organization = await transaction.organization.findUnique({
        where: { id: organizationId },
        select: { id: true, name: true, slug: true },
      });
      const membership = await transaction.membership.findUnique({
        where: {
          organizationId_userId: { organizationId, userId },
        },
        select: { role: true },
      });
      if (!user || !organization || !membership) {
        throw new UnauthorizedException("Authentication is required.");
      }
      const { emailVerifiedAt, ...identity } = user;
      return {
        user: { ...identity, emailVerified: emailVerifiedAt !== null },
        organization,
        role: membership.role,
      };
    });
  }

  async issueSessionForOrganization(
    userId: string,
    organizationId: string,
  ): Promise<AuthTokenResponse> {
    return this.prisma.withOrganization(organizationId, async (transaction) => {
      const user = await transaction.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, name: true },
      });
      const organization = await transaction.organization.findUnique({
        where: { id: organizationId },
        select: { id: true, name: true, slug: true },
      });
      const membership = await transaction.membership.findUnique({
        where: { organizationId_userId: { organizationId, userId } },
        select: { role: true },
      });
      if (!user || !organization || !membership) {
        throw new UnauthorizedException("Authentication is required.");
      }
      return this.createTokenResponse(transaction, user, organization, membership.role);
    });
  }

  verifyAccessToken(token: string): AccessTokenClaims {
    if (token.length > 4096) {
      throw new UnauthorizedException("Invalid access token.");
    }
    const [headerPart, payloadPart, signaturePart, extra] = token.split(".");
    if (
      !headerPart ||
      !payloadPart ||
      !signaturePart ||
      extra !== undefined ||
      !/^[A-Za-z0-9_-]+$/.test(headerPart) ||
      !/^[A-Za-z0-9_-]+$/.test(payloadPart) ||
      !/^[A-Za-z0-9_-]+$/.test(signaturePart)
    ) {
      throw new UnauthorizedException("Invalid access token.");
    }

    const signingInput = `${headerPart}.${payloadPart}`;
    const expectedSignature = createHmac("sha256", this.accessTokenSecret)
      .update(signingInput)
      .digest();
    const receivedSignature = Buffer.from(signaturePart, "base64url");
    if (
      receivedSignature.length !== expectedSignature.length ||
      !timingSafeEqual(receivedSignature, expectedSignature)
    ) {
      throw new UnauthorizedException("Invalid access token.");
    }

    let header: unknown;
    let payload: unknown;
    try {
      header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8"));
      payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
    } catch {
      throw new UnauthorizedException("Invalid access token.");
    }
    if (
      !isRecord(header) ||
      header.alg !== "HS256" ||
      header.typ !== "JWT" ||
      !isRecord(payload) ||
      !isUUID(payload.sub) ||
      !isUUID(payload.org) ||
      typeof payload.iat !== "number" ||
      typeof payload.exp !== "number" ||
      payload.iss !== "integris-api" ||
      payload.aud !== "integris-web"
    ) {
      throw new UnauthorizedException("Invalid access token.");
    }

    const now = Math.floor(Date.now() / 1000);
    if (
      payload.exp <= now ||
      payload.iat > now + 60 ||
      payload.exp - payload.iat > accessTokenLifetimeSeconds
    ) {
      throw new UnauthorizedException("Access token has expired or is invalid.");
    }

    return payload as AccessTokenClaims;
  }

  private findRefreshToken(refreshToken: string) {
    const tokenHash = hashRefreshToken(refreshToken);
    return this.prisma.withRefreshTokenHash(tokenHash, (transaction) =>
      transaction.refreshToken.findUnique({ where: { tokenHash } }),
    );
  }

  private async revokeFamily(
    transaction: Prisma.TransactionClient,
    familyId: string,
  ): Promise<void> {
    await transaction.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Must run inside a transaction scoped to `organization`. Rotated tokens pass `rotation`
   * so they keep the original expiry: a sign-in lasts at most seven days.
   */
  private async createTokenResponse(
    transaction: Prisma.TransactionClient,
    user: AuthTokenResponse["user"],
    organization: AuthTokenResponse["organization"],
    role: AuthTokenResponse["role"],
    rotation?: { familyId: string; expiresAt: Date },
  ): Promise<AuthTokenResponse> {
    const refreshToken = randomBytes(refreshTokenBytes).toString("base64url");
    const refreshExpiresAt =
      rotation?.expiresAt ?? new Date(Date.now() + refreshTokenLifetimeSeconds * 1000);
    await transaction.refreshToken.create({
      data: {
        organizationId: organization.id,
        userId: user.id,
        familyId: rotation?.familyId ?? randomUUID(),
        tokenHash: hashRefreshToken(refreshToken),
        expiresAt: refreshExpiresAt,
      },
    });

    const issuedAt = Math.floor(Date.now() / 1000);
    const claims: AccessTokenClaims = {
      sub: user.id,
      org: organization.id,
      iat: issuedAt,
      iatMs: Date.now(),
      exp: issuedAt + accessTokenLifetimeSeconds,
      iss: "integris-api",
      aud: "integris-web",
    };
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
    const signingInput = `${header}.${payload}`;
    const signature = createHmac("sha256", this.accessTokenSecret)
      .update(signingInput)
      .digest("base64url");
    return {
      accessToken: `${signingInput}.${signature}`,
      expiresIn: accessTokenLifetimeSeconds,
      refreshToken,
      refreshExpiresIn: Math.max(1, Math.floor((refreshExpiresAt.getTime() - Date.now()) / 1000)),
      user,
      organization,
      role,
    };
  }
}
