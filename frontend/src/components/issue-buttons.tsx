"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Notice } from "@/components/ui";
import { createIssue, fetchIssueLinks, fetchTrackers } from "@/lib/product-api";

const labels = { GITHUB: "GitHub", JIRA: "Jira" } as const;

/** Makes a GitHub or Jira issue from an incident, once. Shows the link afterwards. */
export function IssueButtons({ incidentId }: { incidentId: string }) {
  const queryClient = useQueryClient();
  const trackers = useQuery({ queryKey: ["issue-trackers"], queryFn: fetchTrackers });
  const links = useQuery({ queryKey: ["issue-links", incidentId], queryFn: () => fetchIssueLinks(incidentId) });
  const create = useMutation({
    mutationFn: (provider: "GITHUB" | "JIRA") => createIssue(incidentId, provider),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["issue-links", incidentId] }),
  });
  if (!trackers.data?.length) return null;
  return (
    <section className="detail-card">
      <h2>Issues</h2>
      {create.error ? <Notice variant="error">{create.error.message}</Notice> : null}
      <div className="issue-actions">
        {trackers.data.map(({ provider }) => {
          const link = links.data?.find((item) => item.provider === provider);
          return link ? (
            <a className="button button-secondary" href={link.url} key={provider} rel="noreferrer" target="_blank">
              {labels[provider]} {link.externalId}
            </a>
          ) : (
            <button
              className="button button-secondary"
              disabled={create.isPending}
              key={provider}
              onClick={() => create.mutate(provider)}
              type="button"
            >
              Create {labels[provider]} issue
            </button>
          );
        })}
      </div>
    </section>
  );
}
