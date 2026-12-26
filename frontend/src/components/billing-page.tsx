"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { SettingsLayout } from "@/components/settings-layout";
import { Notice } from "@/components/ui";
import { fetchBilling, openBillingPortal, startCheckout, type BillingOverview } from "@/lib/product-api";

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const share = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="usage-meter">
      <div className="usage-meter-top">
        <span>{label}</span>
        <strong>
          {used.toLocaleString("en")} of {limit === null ? "unlimited" : limit.toLocaleString("en")}
        </strong>
      </div>
      <progress aria-label={label} max={100} value={limit === null ? 0 : share} />
    </div>
  );
}

/** The plan, how much of it is used, and how to change it. */
export function BillingPage() {
  const billing = useQuery({ queryKey: ["billing"], queryFn: fetchBilling });
  const go = useMutation({
    mutationFn: async (plan: string | null) => (plan ? startCheckout(plan) : openBillingPortal()),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const data: BillingOverview | undefined = billing.data;
  const checkout = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("checkout");

  return (
    <SettingsLayout description="Your plan and what this month has used." title="Billing">
      {billing.isError ? <Notice variant="error">{billing.error.message}</Notice> : null}
      {go.isError ? <Notice variant="error">{go.error.message}</Notice> : null}
      {checkout === "success" ? (
        <Notice variant="success">Thank you. The plan changes as soon as the payment is confirmed.</Notice>
      ) : null}
      {data ? (
        <>
          <section className="settings-card">
            <div className="settings-card-header">
              <h2>{data.planLabel} plan</h2>
            </div>
            {data.subscriptionStatus ? (
              <p>
                Subscription: {data.subscriptionStatus}
                {data.currentPeriodEnd ? `, renews or ends ${new Date(data.currentPeriodEnd).toLocaleDateString()}` : ""}.
              </p>
            ) : null}
            <Meter label={`Events in ${data.period}`} {...data.usage.events} />
            <Meter label="Integrations" {...data.usage.integrations} />
            <Meter label="Members and open invitations" {...data.usage.members} />
            <Meter label="Notification channels" {...data.usage.notificationChannels} />
            {data.hasCustomer && data.billingConfigured ? (
              <button className="button button-secondary" onClick={() => go.mutate(null)} type="button">
                Cards, invoices and cancelling
              </button>
            ) : null}
          </section>
          <section className="settings-card">
            <div className="settings-card-header">
              <h2>Change plan</h2>
            </div>
            {!data.billingConfigured ? (
              <Notice variant="info">Paid plans are not switched on for this installation.</Notice>
            ) : null}
            <div className="plan-grid">
              {data.available.map((plan) => (
                <article className="plan-card" key={plan.plan}>
                  <h3>{plan.label}</h3>
                  <ul>
                    <li>{plan.eventsPerMonth?.toLocaleString("en")} events a month</li>
                    <li>{plan.integrations} integrations</li>
                    <li>{plan.members} members</li>
                  </ul>
                  <button
                    className="button button-primary"
                    disabled={!data.billingConfigured || !plan.purchasable || data.plan === plan.plan || go.isPending}
                    onClick={() => go.mutate(plan.plan)}
                    type="button"
                  >
                    {data.plan === plan.plan ? "Current plan" : `Choose ${plan.label}`}
                  </button>
                </article>
              ))}
            </div>
            <p>Only the workspace owner can change the plan. Larger needs: Enterprise is arranged directly.</p>
          </section>
        </>
      ) : null}
    </SettingsLayout>
  );
}
