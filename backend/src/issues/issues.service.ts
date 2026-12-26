import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuditService } from "../audit/audit.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { decryptSecret, encryptSecret } from "../auth/totp";
import { organizationAdministrators, requireRoles, workspaceWriters } from "../common/authorization";
import { assertSafeDestination, outboundPolicy, safeFetch, UnsafeUrlError } from "../common/safe-http";
import { PrismaService } from "../database/prisma.service";
import { Prisma } from "../generated/prisma/client";
import { incidentUrl } from "../notifications/messages";

export type Provider = "GITHUB" | "JIRA";
const purpose = "issue-tracker";
const githubProject = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const jiraProject = /^[A-Z][A-Z0-9_]{1,19}$/;

type ConnectInput = { project: string; token: string; baseUrl?: string | undefined; accountEmail?: string | undefined };

@Injectable()
export class IssuesService {
  private readonly key: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {
    this.key = config.get<string>("TWO_FACTOR_KEY") || config.getOrThrow<string>("JWT_ACCESS_SECRET");
  }

  private policy() {
    return outboundPolicy({
      NODE_ENV: this.config.get<string>("NODE_ENV"),
      ALLOW_PRIVATE_OUTBOUND: this.config.get<string>("ALLOW_PRIVATE_OUTBOUND"),
    });
  }

  /** Never returns the token. */
  async list(auth: AuthenticatedUser) {
    const rows = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.issueTracker.findMany({ orderBy: { provider: "asc" } }),
    );
    return rows.map((row) => ({
      provider: row.provider,
      project: row.project,
      baseUrl: row.baseUrl,
      accountEmail: row.accountEmail,
    }));
  }

  async connect(auth: AuthenticatedUser, provider: Provider, input: ConnectInput) {
    requireRoles(auth, organizationAdministrators);
    const project = input.project.trim();
    let baseUrl: string | null = null;
    if (provider === "GITHUB") {
      if (!githubProject.test(project)) throw new BadRequestException("Use the form owner/repository.");
    } else {
      if (!jiraProject.test(project)) throw new BadRequestException("A Jira project key looks like PAY or OPS.");
      if (!input.baseUrl || !input.accountEmail) {
        throw new BadRequestException("Jira needs the site address and the account email.");
      }
      try {
        baseUrl = (await assertSafeDestination(input.baseUrl.trim(), this.policy())).origin;
      } catch (error) {
        throw new BadRequestException(
          error instanceof UnsafeUrlError ? error.message : "That site address could not be reached by name.",
        );
      }
    }
    const data = {
      project,
      baseUrl,
      accountEmail: provider === "JIRA" ? (input.accountEmail ?? null) : null,
      token: encryptSecret(input.token.trim(), this.key, purpose),
    };
    await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.issueTracker.upsert({
        where: { organizationId_provider: { organizationId: auth.organizationId, provider } },
        create: { organizationId: auth.organizationId, provider, ...data },
        update: data,
      }),
    );
    await this.audit.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: "issue_tracker.connected",
      resourceType: "issue_tracker",
      details: { provider, project },
    });
  }

  async disconnect(auth: AuthenticatedUser, provider: Provider): Promise<void> {
    requireRoles(auth, organizationAdministrators);
    const result = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.issueTracker.deleteMany({ where: { provider } }),
    );
    if (result.count === 0) throw new NotFoundException("That tracker is not connected.");
    await this.audit.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: "issue_tracker.disconnected",
      resourceType: "issue_tracker",
      details: { provider },
    });
  }

  async linksFor(auth: AuthenticatedUser, incidentId: string) {
    return this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.issueLink.findMany({
        where: { incidentId, NOT: { externalId: "" } },
        select: { provider: true, externalId: true, url: true },
      }),
    );
  }

  /**
   * Makes one issue for an incident. Asking again returns the issue that already exists; two
   * requests at the same moment cannot both make one, because the first to write the link row
   * wins and the other is told to wait.
   */
  async createIssue(auth: AuthenticatedUser, incidentId: string, provider: Provider) {
    requireRoles(auth, workspaceWriters);
    const context = await this.prisma.withOrganization(auth.organizationId, async (transaction) => {
      const incident = await transaction.incident.findUnique({
        where: { id: incidentId },
        include: { integration: { select: { name: true } } },
      });
      if (!incident) throw new NotFoundException("Incident not found.");
      const tracker = await transaction.issueTracker.findUnique({
        where: { organizationId_provider: { organizationId: auth.organizationId, provider } },
      });
      if (!tracker) throw new BadRequestException("Connect that tracker in Settings first.");
      const existing = await transaction.issueLink.findUnique({
        where: { incidentId_provider: { incidentId, provider } },
      });
      return { incident, tracker, existing };
    });
    if (context.existing) {
      if (!context.existing.externalId) throw new ConflictException("An issue is already being created.");
      return { created: false, externalId: context.existing.externalId, url: context.existing.url };
    }

    // Claim the right to create it.
    let claimId: string;
    try {
      claimId = (
        await this.prisma.withOrganization(auth.organizationId, (transaction) =>
          transaction.issueLink.create({
            data: { organizationId: auth.organizationId, incidentId, provider, externalId: "", url: "" },
            select: { id: true },
          }),
        )
      ).id;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("An issue is already being created.");
      }
      throw error;
    }

    try {
      const { incident, tracker } = context;
      const link = incidentUrl(this.config.get<string>("APP_URL") || "http://localhost:3000", incident.id);
      const title = `[Integris] ${incident.title}`;
      const text = [
        `Integration: ${incident.integration.name}`,
        `Environment: ${incident.environment}`,
        `Severity: ${incident.severity}`,
        `Kind of problem: ${incident.category}`,
        `First seen: ${incident.firstSeenAt.toISOString()}`,
        "",
        `Incident in Integris: ${link}`,
      ].join("\n");
      const token = decryptSecret(tracker.token, this.key, purpose);
      const created =
        provider === "GITHUB"
          ? await this.github(tracker.project, token, title, text)
          : await this.jira(tracker.baseUrl ?? "", tracker.project, tracker.accountEmail ?? "", token, title, text);
      await this.prisma.withOrganization(auth.organizationId, (transaction) =>
        transaction.issueLink.update({ where: { id: claimId }, data: created }),
      );
      await this.audit.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: "issue.created",
        resourceType: "incident",
        resourceId: incidentId,
        details: { provider, issue: created.externalId },
      });
      return { created: true, ...created };
    } catch (error) {
      // Nothing was made, so let a later attempt try again.
      await this.prisma.withOrganization(auth.organizationId, (transaction) =>
        transaction.issueLink.deleteMany({ where: { id: claimId, externalId: "" } }),
      );
      throw error;
    }
  }

  private async send(url: string, headers: Record<string, string>, body: unknown, who: string) {
    let response;
    try {
      response = await safeFetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        timeoutMs: 15_000,
        maxRedirects: 0,
        ...this.policy(),
      });
    } catch (error) {
      throw new BadGatewayException(`Could not reach ${who}${error instanceof UnsafeUrlError ? `: ${error.message}` : "."}`);
    }
    if (response.status < 200 || response.status >= 300) {
      // Only the status is passed on: the body could echo what we sent, including secrets.
      throw new BadGatewayException(`${who} refused the request (status ${response.status}). Check the token and the project.`);
    }
    try {
      return JSON.parse(response.body) as Record<string, unknown>;
    } catch {
      throw new BadGatewayException(`${who} sent an unreadable answer.`);
    }
  }

  private async github(project: string, token: string, title: string, body: string) {
    const base = (this.config.get<string>("GITHUB_API_URL") || "https://api.github.com").replace(/\/$/, "");
    const answer = await this.send(
      `${base}/repos/${project}/issues`,
      {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
      },
      { title, body },
      "GitHub",
    );
    return { externalId: `#${String(answer.number)}`, url: String(answer.html_url) };
  }

  private async jira(baseUrl: string, project: string, email: string, token: string, title: string, text: string) {
    const answer = await this.send(
      `${baseUrl}/rest/api/3/issue`,
      { authorization: `Basic ${Buffer.from(`${email}:${token}`).toString("base64")}`, accept: "application/json" },
      {
        fields: {
          project: { key: project },
          summary: title.slice(0, 250),
          issuetype: { name: "Task" },
          description: {
            type: "doc",
            version: 1,
            content: [{ type: "paragraph", content: [{ type: "text", text }] }],
          },
        },
      },
      "Jira",
    );
    return { externalId: String(answer.key), url: `${baseUrl}/browse/${String(answer.key)}` };
  }
}
