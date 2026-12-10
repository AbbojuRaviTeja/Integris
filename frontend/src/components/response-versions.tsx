"use client";

import { Braces } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { EmptyState, Notice } from "@/components/ui";
import { fetchResponseVersions } from "@/lib/product-api";
import type { ResponseVersion } from "@/lib/product-contracts";

const verdicts = {
  BREAKING: "Breaking",
  POTENTIALLY_BREAKING: "Possibly breaking",
  NON_BREAKING: "Harmless",
} as const;

function summaryOf(version: ResponseVersion) {
  if (version.changes.length) {
    return version.changes.map((change) => change.description.replaceAll("`", "")).join(" · ");
  }
  if (version.pinned) return "The expected response you gave";
  return version.status === "LEARNING"
    ? "Still learning what a normal response looks like"
    : "First observed shape";
}

/** The shapes of API responses, learned from what applications actually received. */
export function ResponseVersions() {
  const versions = useQuery({
    queryKey: ["response-versions"],
    queryFn: fetchResponseVersions,
  });

  return (
    <section className="settings-card">
      <div className="settings-card-header">
        <h2>API response changes</h2>
        <p>
          Learned from the responses your application received. This is not the provider&apos;s
          official contract.
        </p>
      </div>
      {versions.isPending ? (
        <div className="dashboard-loading" role="status">
          Loading response changes…
        </div>
      ) : versions.isError ? (
        <Notice title="Response changes could not be loaded" variant="error">
          {versions.error.message}
        </Notice>
      ) : versions.data.length === 0 ? (
        <EmptyState
          description="Turn on captureResponseShape in the SDK to be warned when a response changes."
          icon={<Braces size={20} />}
          title="No responses observed yet"
        />
      ) : (
        <div className="api-key-list">
          {versions.data.map((version) => (
            <div className="api-key-row" key={version.id}>
              <div className="api-key-main">
                <strong>{summaryOf(version)}</strong>
                <span className="api-key-scopes">
                  {version.integration.name} · {version.operation} · version {version.version}
                </span>
              </div>
              <span className="api-key-meta">{new Date(version.firstSeenAt).toLocaleString()}</span>
              <span
                className={`api-key-meta ${version.classification === "BREAKING" ? "key-revoked" : ""}`}
              >
                {version.classification ? verdicts[version.classification] : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
