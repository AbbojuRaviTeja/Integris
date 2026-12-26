import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../database/prisma.service";
import { MailService } from "../mail/mail.service";
import { rateLimitPolicies, RateLimitService } from "../security/rate-limit.service";
import { hashPassword, verifyPassword } from "./password";

const resetLifetimeMs = 60 * 60 * 1000;
const verificationLifetimeMs = 24 * 60 * 60 * 1000;
const tokenBytes = 32;

type Purpose = "PASSWORD_RESET" | "EMAIL_VERIFICATION";

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Everything about keeping an account safe after it exists: forgotten passwords, confirming
 * an email address, changing a password and ending sessions.
 */
@Injectable()
export class AccountSecurityService {
  private readonly logger = new Logger(AccountSecurityService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly limits: RateLimitService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Always answers the same way, whether or not the email has an account, so the form cannot
   * be used to find out who is registered. The email is sent in the background for the same
   * reason: sending takes time, and a slow answer would give the account away.
   */
  async requestPasswordReset(rawEmail: string): Promise<void> {
    const email = rawEmail.trim().toLowerCase();
    // Per email as well as per address, so one person cannot be flooded with messages.
    const decision = await this.limits.consume(rateLimitPolicies.passwordReset, `email:${email}`);
    if (!decision.allowed) return;

    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) return;
    const token = await this.issueToken(user.id, "PASSWORD_RESET", resetLifetimeMs);
    void this.mail.sendPasswordReset({ to: email, token }).catch(() => undefined);
  }

  /** Spends a reset link: sets the new password and ends every existing sign-in. */
  async resetPassword(token: string, newPassword: string): Promise<void> {
    const passwordHash = await hashPassword(newPassword);
    const userId = await this.prisma.$transaction(async (transaction) => {
      const now = new Date();
      const stored = await transaction.userToken.findUnique({
        where: { tokenHash: hashToken(token) },
      });
      if (!stored || stored.purpose !== "PASSWORD_RESET" || stored.expiresAt <= now) {
        return null;
      }
      // Claiming the token and changing the password happen together, and only once.
      const claimed = await transaction.userToken.updateMany({
        where: { id: stored.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) return null;
      await transaction.user.update({
        where: { id: stored.userId },
        // A reset proves the person controls the mailbox, so the address counts as confirmed.
        data: { passwordHash, sessionsRevokedAt: now, emailVerifiedAt: now },
      });
      // Other reset links for this account no longer make sense.
      await transaction.userToken.updateMany({
        where: { userId: stored.userId, purpose: "PASSWORD_RESET", usedAt: null },
        data: { usedAt: now },
      });
      return stored.userId;
    });
    if (!userId) {
      throw new BadRequestException("This link is invalid or has expired. Ask for a new one.");
    }
    await this.auditForUser(userId, "account.password_reset");
  }

  /** Changes the password of someone who is signed in, and signs them out everywhere. */
  async changePassword(userId: string, current: string, next: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    });
    if (!user || !(await verifyPassword(current, user.passwordHash))) {
      throw new UnauthorizedException("The current password is not correct.");
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(next), sessionsRevokedAt: new Date() },
    });
    await this.auditForUser(userId, "account.password_changed");
  }

  /** Ends every sign-in of this person, on every device. */
  async signOutEverywhere(userId: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { sessionsRevokedAt: new Date() },
    });
    await this.auditForUser(userId, "account.signed_out_everywhere");
  }

  /** Emails a link to confirm the address. Does nothing if it is already confirmed. */
  async sendVerification(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, emailVerifiedAt: true },
    });
    if (!user || user.emailVerifiedAt) return;
    const token = await this.issueToken(userId, "EMAIL_VERIFICATION", verificationLifetimeMs);
    void this.mail.sendEmailVerification({ to: user.email, token }).catch(() => undefined);
  }

  async verifyEmail(token: string): Promise<void> {
    const ok = await this.prisma.$transaction(async (transaction) => {
      const now = new Date();
      const stored = await transaction.userToken.findUnique({
        where: { tokenHash: hashToken(token) },
      });
      if (!stored || stored.purpose !== "EMAIL_VERIFICATION" || stored.expiresAt <= now) {
        return false;
      }
      const claimed = await transaction.userToken.updateMany({
        where: { id: stored.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) return false;
      await transaction.user.update({
        where: { id: stored.userId },
        data: { emailVerifiedAt: now },
      });
      return true;
    });
    if (!ok) {
      throw new BadRequestException("This link is invalid or has expired. Ask for a new one.");
    }
  }

  /** Only the hash is stored, so a copy of the database does not contain usable links. */
  private async issueToken(userId: string, purpose: Purpose, lifetimeMs: number): Promise<string> {
    const token = randomBytes(tokenBytes).toString("base64url");
    await this.prisma.$transaction(async (transaction) => {
      // A newer link replaces older unused ones.
      await transaction.userToken.updateMany({
        where: { userId, purpose, usedAt: null },
        data: { usedAt: new Date() },
      });
      await transaction.userToken.create({
        data: {
          userId,
          purpose,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + lifetimeMs),
        },
      });
    });
    return token;
  }

  /** Writes the entry in the person's first workspace (account events have no single workspace). */
  private async auditForUser(userId: string, action: string): Promise<void> {
    try {
      const membership = await this.prisma.withUser(userId, (transaction) =>
        transaction.membership.findFirst({
          where: { userId },
          orderBy: { createdAt: "asc" },
          select: { organizationId: true },
        }),
      );
      if (membership) {
        await this.audit.record({
          organizationId: membership.organizationId,
          actorId: userId,
          action,
          resourceType: "user",
          resourceId: userId,
        });
      }
    } catch (error) {
      this.logger.error(`Could not audit ${action}: ${String(error)}`);
    }
  }
}
