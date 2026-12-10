import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../database/prisma.service";
import { LoginThrottleService } from "./login-throttle.service";
import { verifyPassword } from "./password";
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateSecret,
  hashRecoveryCode,
  matchTotp,
  otpauthUrl,
} from "./totp";

/**
 * Two-step verification with an authenticator app. Mistakes here answer 400, not 401,
 * because the caller is signed in and must stay signed in.
 */
@Injectable()
export class TwoFactorService {
  private readonly key: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly throttle: LoginThrottleService,
    config: ConfigService,
  ) {
    // Changing this key means everyone has to set up two-step verification again.
    this.key = config.get<string>("TWO_FACTOR_KEY") || config.getOrThrow("JWT_ACCESS_SECRET");
  }

  async status(userId: string) {
    const user = await this.findUser(userId);
    return {
      enabled: Boolean(user.totpEnabledAt),
      recoveryCodesLeft: user.recoveryCodeHashes.length,
    };
  }

  /** Starts setup. Nothing changes at sign-in until a code confirms it. */
  async setup(userId: string, password: string) {
    const user = await this.findUser(userId);
    if (user.totpEnabledAt) {
      throw new ConflictException("Two-step verification is already on.");
    }
    await this.limited(userId, "Wrong password.", () =>
      verifyPassword(password, user.passwordHash),
    );
    const secret = generateSecret();
    await this.prisma.user.update({
      where: { id: userId },
      data: { totpSecret: encryptSecret(secret, this.key), totpLastStep: null },
    });
    return { secret, otpauthUrl: otpauthUrl(secret, user.email) };
  }

  /** Turns it on once the user proves their app has the secret. */
  async enable(userId: string, code: string) {
    const user = await this.findUser(userId);
    if (user.totpEnabledAt) {
      throw new ConflictException("Two-step verification is already on.");
    }
    if (!user.totpSecret) {
      throw new BadRequestException("Start setup first.");
    }
    const secret = decryptSecret(user.totpSecret, this.key);
    let step: number | null = null;
    await this.limited(userId, "That code is not valid.", async () => {
      step = matchTotp(secret, code.trim(), null);
      return step !== null;
    });
    const recoveryCodes = generateRecoveryCodes();
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        totpEnabledAt: new Date(),
        totpLastStep: step,
        recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
      },
    });
    // Shown once; only the hashes are kept.
    return { recoveryCodes };
  }

  async disable(userId: string, password: string, code: string): Promise<void> {
    const user = await this.findUser(userId);
    if (!user.totpEnabledAt) {
      throw new ConflictException("Two-step verification is already off.");
    }
    await this.limited(
      userId,
      "Wrong password or code.",
      async () =>
        (await verifyPassword(password, user.passwordHash)) && (await this.verify(userId, code)),
    );
    await this.prisma.user.update({
      where: { id: userId },
      data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: [] },
    });
  }

  /** Accepts a current app code or an unused recovery code, and uses it up. */
  async verify(userId: string, code: string): Promise<boolean> {
    const user = await this.findUser(userId);
    if (!user.totpEnabledAt || !user.totpSecret) return false;
    const trimmed = code.trim();

    if (/^\d{6}$/.test(trimmed)) {
      const secret = decryptSecret(user.totpSecret, this.key);
      const step = matchTotp(secret, trimmed, user.totpLastStep);
      if (step === null) return false;
      // Conditional update, so the same code cannot be used by two requests at once.
      const claimed = await this.prisma.user.updateMany({
        where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
        data: { totpLastStep: step },
      });
      return claimed.count === 1;
    }

    const hash = hashRecoveryCode(trimmed);
    const used = await this.prisma.$executeRaw`
      UPDATE users SET recovery_code_hashes = array_remove(recovery_code_hashes, ${hash})
      WHERE id = ${userId}::uuid AND ${hash} = ANY(recovery_code_hashes)`;
    return used === 1;
  }

  /** Applies the wrong-attempt limit, so a stolen session cannot guess passwords or codes. */
  private async limited(userId: string, message: string, check: () => Promise<boolean>) {
    const attempt = await this.throttle.begin(`two-factor:${userId}`, "settings");
    if (!(await check())) {
      await this.throttle.failed(attempt);
      throw new BadRequestException(message);
    }
    await this.throttle.succeeded(attempt);
  }

  private findUser(userId: string) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        email: true,
        passwordHash: true,
        totpSecret: true,
        totpEnabledAt: true,
        totpLastStep: true,
        recoveryCodeHashes: true,
      },
    });
  }
}
