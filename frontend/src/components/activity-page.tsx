"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { SettingsLayout } from "@/components/settings-layout";
import { EmptyState } from "@/components/ui";
import { fetchAuditLog } from "@/lib/product-api";

const labels: Record<string, string> = {
  "auth.signed_in": "Signed in",
  "account.password_changed": "Changed password",
  "account.password_reset": "Reset password",
  "account.signed_out_everywhere": "Signed out everywhere",
  "api_key.created": "Created an API key",
  "api_key.rotated": "Rotated an API key",
  "api_key.revoked": "Revoked an API key",
  "integration.created": "Added an integration",
  "integration.deleted": "Deleted an integration",
  "organization.updated": "Changed workspace settings",
  "invitation.created": "Invited someone",
  "invitation.revoked": "Cancelled an invitation",
  "invitation.accepted": "Accepted an invitation",
  "member.role_changed": "Changed a role",
  "member.removed": "Removed a member",
  "two_factor.enabled": "Turned on two-step verification",
  "two_factor.disabled": "Turned off two-step verification",
};

/** Who did what in this workspace. Only owners and admins can see it. */
export function ActivityPage() {
  const query = useInfiniteQuery({
    queryKey: ["audit-log"],
    queryFn: ({ pageParam }) => fetchAuditLog(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length === 50 ? last.at(-1)?.timestamp : undefined),
  });
  const entries = query.data?.pages.flat() ?? [];

  return (
    <SettingsLayout
      description="Sign-ins, key changes, invitations and other sensitive actions. Kept as a record that cannot be edited."
      title="Activity"
    >
      {query.isPending ? <div className="dashboard-loading" role="status">Loading…</div> : null}
      {query.isError ? (
        <p role="alert">
          {query.error.message || "Only workspace owners and admins can see this."}
        </p>
      ) : null}
      {query.isSuccess && entries.length === 0 ? (
        <EmptyState description="Actions will be listed here." title="Nothing yet" />
      ) : null}
      {entries.length ? (
        <section className="settings-card">
          <div className="incident-rows">
            {entries.map((entry) => (
              <article className="incident-row" key={entry.id}>
                <div className="incident-row-main">
                  <div className="incident-row-title">
                    <h2>{labels[entry.action] ?? entry.action}</h2>
                  </div>
                  <div className="incident-row-meta">
                    <span>{entry.actor?.name ?? "Unknown user"}</span>
                    <i />
                    <span>{new Date(entry.timestamp).toLocaleString()}</span>
                    {entry.ipAddress ? (
                      <>
                        <i />
                        <span>{entry.ipAddress}</span>
                      </>
                    ) : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
          {query.hasNextPage ? (
            <button
              className="button button-secondary"
              disabled={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
              type="button"
            >
              {query.isFetchingNextPage ? "Loading…" : "Show older"}
            </button>
          ) : null}
        </section>
      ) : null}
    </SettingsLayout>
  );
}
