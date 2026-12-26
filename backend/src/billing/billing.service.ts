import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuditService } from "../audit/audit.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { requireRoles } from "../common/authorization";
import { PrismaService } from "../database/prisma.service";
import { Prisma } from "../generated/prisma/client";
import { periodOf, plans, purchasablePlans, showLimit, type PlanName } from "./plans";
import { stripeCall, verifyStripeSignature } from "./stripe";
import { UsageService } from "./usage.service";

type StripeObject = Record<string, unknown>;
const livePlanStatuses = new Set(["active", "trialing", "past_due"]);

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly usage: UsageService,
    private readonly audit: AuditService,
  ) {}

  private get secretKey(): string | undefined {
    return this.config.get<string>("STRIPE_SECRET_KEY") || undefined;
  }

  private priceFor(plan: string): string | undefined {
    return this.config.get<string>(`STRIPE_PRICE_${plan}`) || undefined;
  }

  private planForPrice(priceId: string | undefined): PlanName | undefined {
    return purchasablePlans.find((plan) => priceId && this.priceFor(plan) === priceId);
  }

  /** The plan, what it includes, and how much of it this workspace uses. */
  async overview(auth: AuthenticatedUser) {
    const { organization, integrations, members, channels } = await this.prisma.withOrganization(
      auth.organizationId,
      async (transaction) => ({
        organization: await transaction.organization.findUniqueOrThrow({
          where: { id: auth.organizationId },
          select: { plan: true, subscriptionStatus: true, currentPeriodEnd: true, stripeCustomerId: true },
        }),
        integrations: await transaction.integration.count(),
        members:
          (await transaction.membership.count()) +
          (await transaction.organizationInvite.count({
            where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
          })),
        channels: await transaction.notificationChannel.count(),
      }),
    );
    const limits = plans[organization.plan];
    return {
      plan: organization.plan,
      planLabel: limits.label,
      subscriptionStatus: organization.subscriptionStatus,
      currentPeriodEnd: organization.currentPeriodEnd?.toISOString() ?? null,
      billingConfigured: Boolean(this.secretKey),
      hasCustomer: Boolean(organization.stripeCustomerId),
      period: periodOf(new Date()),
      usage: {
        events: { used: await this.usage.storedThisMonth(auth.organizationId), limit: showLimit(limits.eventsPerMonth) },
        integrations: { used: integrations, limit: showLimit(limits.integrations) },
        members: { used: members, limit: showLimit(limits.members) },
        notificationChannels: { used: channels, limit: showLimit(limits.notificationChannels) },
      },
      available: purchasablePlans.map((plan) => ({
        plan,
        label: plans[plan].label,
        eventsPerMonth: showLimit(plans[plan].eventsPerMonth),
        integrations: showLimit(plans[plan].integrations),
        members: showLimit(plans[plan].members),
        purchasable: Boolean(this.priceFor(plan)),
      })),
    };
  }

  private requireBilling(): string {
    const key = this.secretKey;
    if (!key) throw new ServiceUnavailableException("Billing is not set up on this server.");
    return key;
  }

  /** Starts a Stripe Checkout page for a plan and returns its address. Owner only. */
  async checkout(auth: AuthenticatedUser, plan: string) {
    requireRoles(auth, ["OWNER"]);
    const key = this.requireBilling();
    if (!purchasablePlans.includes(plan as never)) throw new BadRequestException("Choose Starter or Growth.");
    const price = this.priceFor(plan);
    if (!price) throw new ServiceUnavailableException("This plan is not available to buy yet.");
    const customer = await this.customerFor(auth, key);
    const appUrl = (this.config.get<string>("APP_URL") || "http://localhost:3000").replace(/\/$/, "");
    const session = await stripeCall(
      key,
      "/checkout/sessions",
      {
        mode: "subscription",
        customer,
        client_reference_id: auth.organizationId,
        "line_items[0][price]": price,
        "line_items[0][quantity]": "1",
        success_url: `${appUrl}/settings/billing?checkout=success`,
        cancel_url: `${appUrl}/settings/billing?checkout=cancelled`,
      },
      `checkout:${auth.organizationId}:${plan}:${Math.floor(Date.now() / 60_000)}`,
    );
    return { url: String(session.url) };
  }

  /** Stripe's own page for changing card, plan or cancelling. Owner only. */
  async portal(auth: AuthenticatedUser) {
    requireRoles(auth, ["OWNER"]);
    const key = this.requireBilling();
    const organization = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.organization.findUniqueOrThrow({
        where: { id: auth.organizationId },
        select: { stripeCustomerId: true },
      }),
    );
    if (!organization.stripeCustomerId) throw new BadRequestException("Choose a plan first.");
    const appUrl = (this.config.get<string>("APP_URL") || "http://localhost:3000").replace(/\/$/, "");
    const session = await stripeCall(key, "/billing_portal/sessions", {
      customer: organization.stripeCustomerId,
      return_url: `${appUrl}/settings/billing`,
    });
    return { url: String(session.url) };
  }

  private async customerFor(auth: AuthenticatedUser, key: string): Promise<string> {
    const existing = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.organization.findUniqueOrThrow({
        where: { id: auth.organizationId },
        select: { stripeCustomerId: true, name: true },
      }),
    );
    if (existing.stripeCustomerId) return existing.stripeCustomerId;
    // Only the workspace name and id go to Stripe, no personal details.
    const created = await stripeCall(
      key,
      "/customers",
      { name: existing.name, "metadata[organization_id]": auth.organizationId },
      `customer:${auth.organizationId}`,
    );
    const customerId = String(created.id);
    await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.organization.update({ where: { id: auth.organizationId }, data: { stripeCustomerId: customerId } }),
    );
    return customerId;
  }

  /**
   * Handles a message from Stripe. Returns "duplicate" for one already handled. Throws for
   * anything that should make Stripe send it again later (a server error), and for a bad
   * signature (400), which it will not.
   */
  async handleWebhook(rawBody: Buffer | undefined, signature: string | undefined): Promise<"handled" | "duplicate" | "ignored"> {
    const secret = this.config.get<string>("STRIPE_WEBHOOK_SECRET");
    if (!secret) throw new ServiceUnavailableException("Billing is not set up on this server.");
    if (!rawBody || !verifyStripeSignature(rawBody, signature, secret)) {
      throw new BadRequestException("The signature is not valid.");
    }
    let event: { id?: string; type?: string; data?: { object?: StripeObject } };
    try {
      event = JSON.parse(rawBody.toString("utf8"));
    } catch {
      throw new BadRequestException("The message is not valid JSON.");
    }
    if (!event.id || !event.type || !event.data?.object) throw new BadRequestException("The message is incomplete.");
    const { id, type } = event;
    const object = event.data.object;

    let outcome: "handled" | "duplicate" | "ignored" = "ignored";
    let organizationId: string | undefined;
    try {
      organizationId = await this.prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw`SELECT set_config('app.billing_webhook', 'on', true)`;
        // The primary key makes a repeated message fail here, before anything changes.
        await transaction.billingEvent.create({ data: { id, type } });
        const found = await this.apply(transaction, type, object);
        outcome = found.handled ? "handled" : "ignored";
        return found.organizationId;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "duplicate";
      this.logger.error(`Could not handle Stripe message ${id} (${type}): ${String(error)}`);
      throw new HttpException("Could not process the message. Try again.", HttpStatus.INTERNAL_SERVER_ERROR);
    }
    if (organizationId) {
      await this.usage.forgetPlan(organizationId);
      await this.audit.record({
        organizationId,
        actorId: null,
        action: "billing.changed",
        resourceType: "organization",
        resourceId: organizationId,
        details: { event: type },
      });
    }
    return outcome;
  }

  private async apply(
    transaction: Prisma.TransactionClient,
    type: string,
    object: StripeObject,
  ): Promise<{ handled: boolean; organizationId?: string }> {
    if (type === "checkout.session.completed") {
      const organizationId = object.client_reference_id;
      const customer = object.customer;
      if (typeof organizationId !== "string" || typeof customer !== "string") return { handled: false };
      await transaction.organization.update({
        where: { id: organizationId },
        data: {
          stripeCustomerId: customer,
          ...(typeof object.subscription === "string" ? { stripeSubscriptionId: object.subscription } : {}),
        },
      });
      return { handled: true, organizationId };
    }
    if (type.startsWith("customer.subscription.")) {
      const customer = object.customer;
      if (typeof customer !== "string") return { handled: false };
      const organization = await transaction.organization.findUnique({
        where: { stripeCustomerId: customer },
        select: { id: true },
      });
      if (!organization) return { handled: false };
      const status = typeof object.status === "string" ? object.status : "canceled";
      const items = (object.items as { data?: { price?: { id?: string }; current_period_end?: number }[] } | undefined)?.data;
      const bought = this.planForPrice(items?.[0]?.price?.id);
      const live = type !== "customer.subscription.deleted" && livePlanStatuses.has(status);
      // A price we do not recognise must not silently grant a plan.
      const plan: PlanName = live && bought ? bought : "FREE";
      const periodEnd = Number(object.current_period_end ?? items?.[0]?.current_period_end);
      await transaction.organization.update({
        where: { id: organization.id },
        data: {
          plan,
          subscriptionStatus: status,
          stripeSubscriptionId: typeof object.id === "string" ? object.id : null,
          currentPeriodEnd: Number.isFinite(periodEnd) ? new Date(periodEnd * 1000) : null,
        },
      });
      return { handled: true, organizationId: organization.id };
    }
    return { handled: false };
  }
}
