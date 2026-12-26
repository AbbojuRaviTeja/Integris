export type PlanName = "FREE" | "STARTER" | "GROWTH" | "ENTERPRISE";

export type PlanLimits = {
  label: string;
  /** Events stored per calendar month (UTC). */
  eventsPerMonth: number;
  integrations: number;
  /** Members plus invitations that are still open. */
  members: number;
  notificationChannels: number;
};

const unlimited = Number.POSITIVE_INFINITY;

/**
 * What each plan includes. These numbers are a first proposal for the owner of the product to
 * change; prices live in Stripe, not here. "Enterprise" is agreed per customer, so it has no cap
 * in code.
 */
export const plans: Record<PlanName, PlanLimits> = {
  FREE: { label: "Free", eventsPerMonth: 10_000, integrations: 3, members: 2, notificationChannels: 1 },
  STARTER: { label: "Starter", eventsPerMonth: 500_000, integrations: 10, members: 5, notificationChannels: 5 },
  GROWTH: { label: "Growth", eventsPerMonth: 5_000_000, integrations: 50, members: 25, notificationChannels: 20 },
  ENTERPRISE: {
    label: "Enterprise",
    eventsPerMonth: unlimited,
    integrations: unlimited,
    members: unlimited,
    notificationChannels: unlimited,
  },
};

/** The plan names a customer may buy themselves. */
export const purchasablePlans = ["STARTER", "GROWTH"] as const;

/** "2026-12" for a date, in UTC. */
export function periodOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** True when adding `adding` more of something would stay within the limit. */
export function withinLimit(limit: number, current: number, adding = 1): boolean {
  return current + adding <= limit;
}

/** JSON cannot hold Infinity, so an unlimited allowance is shown as null. */
export function showLimit(limit: number): number | null {
  return Number.isFinite(limit) ? limit : null;
}
