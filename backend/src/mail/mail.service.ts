import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { appendFile } from "node:fs/promises";
import { createTransport, type Transporter } from "nodemailer";

const sendTimeoutMs = 5_000;

export type InvitationEmail = {
  to: string;
  organizationName: string;
  role: string;
  token: string;
  expiresAt: Date;
};

/** Sends email through the SMTP server in SMTP_URL. Without one, nothing is sent. */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport: Transporter | undefined;
  private readonly from: string;
  private readonly appUrl: string;
  private readonly captureFile: string | undefined;

  constructor(config: ConfigService) {
    // For automated tests only: messages are written to a file so a test can read the link.
    this.captureFile = config.get<string>("MAIL_CAPTURE_FILE") || undefined;
    if (this.captureFile && config.get("NODE_ENV") === "production") {
      throw new Error("MAIL_CAPTURE_FILE must not be set in production.");
    }
    const url = config.get<string>("SMTP_URL");
    this.transport = url
      ? createTransport({
          url,
          connectionTimeout: sendTimeoutMs,
          greetingTimeout: sendTimeoutMs,
          socketTimeout: sendTimeoutMs,
        })
      : undefined;
    this.from = config.get<string>("MAIL_FROM") || "Integris <no-reply@integris.local>";
    // Taken from configuration, never from the request, so links cannot be redirected.
    this.appUrl = (config.get<string>("APP_URL") || "http://localhost:3000").replace(/\/$/, "");
  }

  async sendNotification(input: { to: string; subject: string; text: string }): Promise<boolean> {
    return this.deliver(input);
  }

  /** Returns whether the email was handed to the mail server. Never throws. */
  async sendInvitation(invitation: InvitationEmail): Promise<boolean> {
    const link = `${this.appUrl}/accept-invitation?token=${encodeURIComponent(invitation.token)}`;
    return this.deliver({
      to: invitation.to,
      subject: `You are invited to ${invitation.organizationName} on Integris`,
      text: [
        `You have been invited to join ${invitation.organizationName} on Integris as ${invitation.role.toLowerCase()}.`,
        "",
        "Sign in or create an account with this email address, then open this link:",
        link,
        "",
        `The invitation expires on ${invitation.expiresAt.toUTCString()}.`,
        "If you did not expect it, you can ignore this email.",
      ].join("\n"),
    });
  }

  async sendPasswordReset(input: { to: string; token: string }): Promise<boolean> {
    const link = `${this.appUrl}/reset-password?token=${encodeURIComponent(input.token)}`;
    return this.deliver({
      to: input.to,
      subject: "Reset your Integris password",
      text: [
        "Someone asked to reset the password for this Integris account.",
        "",
        "To choose a new password, open this link. It works once and expires in one hour:",
        link,
        "",
        "If it was not you, ignore this email. Your password has not changed.",
      ].join("\n"),
    });
  }

  async sendEmailVerification(input: { to: string; token: string }): Promise<boolean> {
    const link = `${this.appUrl}/verify-email?token=${encodeURIComponent(input.token)}`;
    return this.deliver({
      to: input.to,
      subject: "Confirm your email address for Integris",
      text: [
        "Confirm that this is your email address by opening this link. It expires in 24 hours:",
        link,
        "",
        "If you did not create an Integris account, ignore this email.",
      ].join("\n"),
    });
  }

  /** Returns whether the email was handed to the mail server. Never throws. */
  private async deliver(message: { to: string; subject: string; text: string }): Promise<boolean> {
    try {
      if (this.captureFile) {
        await appendFile(this.captureFile, `${JSON.stringify(message)}\n`);
        return true;
      }
      if (!this.transport) return false;
      await this.transport.sendMail({ from: this.from, ...message });
      return true;
    } catch (error) {
      this.logger.error(`Could not send an email: ${String(error)}`);
      return false;
    }
  }
}
