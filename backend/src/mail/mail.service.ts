import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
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

  constructor(config: ConfigService) {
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

  /** Returns whether the email was handed to the mail server. Never throws. */
  async sendInvitation(invitation: InvitationEmail): Promise<boolean> {
    if (!this.transport) return false;
    const link = `${this.appUrl}/accept-invitation?token=${encodeURIComponent(invitation.token)}`;
    try {
      await this.transport.sendMail({
        from: this.from,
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
      return true;
    } catch (error) {
      this.logger.error(`Could not send an invitation email: ${String(error)}`);
      return false;
    }
  }
}
