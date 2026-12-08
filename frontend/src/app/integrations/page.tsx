"use client";

import { ArrowUpRight, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { integrations, type IntegrationStatus } from "@/lib/demo-data";

const filters = ["All", "Healthy", "Degraded", "Failing"] as const;
type Filter = (typeof filters)[number];

export default function IntegrationsPage() {
  const [filter, setFilter] = useState<Filter>("All");
  const [search, setSearch] = useState("");
  const visibleIntegrations = useMemo(() => {
    const query = search.trim().toLowerCase();
    return integrations.filter((integration) => {
      const matchesStatus = filter === "All" || integration.status === filter;
      const matchesSearch =
        query.length === 0 ||
        `${integration.name} ${integration.provider}`.toLowerCase().includes(query);
      return matchesStatus && matchesSearch;
    });
  }, [filter, search]);

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <div className="eyebrow">MONITORING</div>
          <h1>Integrations</h1>
          <p>Monitor health and performance across connected providers.</p>
        </div>
        <button
          className="button button-primary"
          disabled
          title="Integration creation will be connected to the backend"
        >
          <span>+&nbsp; Add integration</span>
        </button>
      </div>
      <div className="demo-notice">
        <div className="demo-notice-icon">
          <Search size={16} />
        </div>
        <p>
          <strong>Sample workspace data.</strong> Integration records are illustrative and are not
          connected to a live provider.
        </p>
      </div>
      <section className="panel list-panel">
        <div className="list-toolbar">
          <div className="filter-tabs" aria-label="Filter integrations">
            {filters.map((item) => (
              <button
                aria-pressed={filter === item}
                className={`filter-tab ${filter === item ? "filter-tab-active" : ""}`}
                key={item}
                onClick={() => setFilter(item)}
              >
                {item}
                {item === "All" ? (
                  <span className="filter-count">{integrations.length}</span>
                ) : null}
              </button>
            ))}
          </div>
          <label className="search-field">
            <Search size={15} />
            <span className="sr-only">Search integrations</span>
            <input
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search integrations..."
              value={search}
            />
          </label>
        </div>
        <div className="table-scroll">
          <table className="data-table integrations-table">
            <thead>
              <tr>
                <th>INTEGRATION</th>
                <th>STATUS</th>
                <th>SUCCESS RATE</th>
                <th>LATENCY</th>
                <th>REQUESTS / 24H</th>
                <th>LAST EVENT</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {visibleIntegrations.map((integration) => (
                <tr key={integration.name}>
                  <td>
                    <div className="integration-name-cell">
                      <span className={`provider-mark provider-${integration.accent}`}>
                        {integration.initials}
                      </span>
                      <span>
                        <strong>{integration.name}</strong>
                        <small>{integration.provider} · Production</small>
                      </span>
                    </div>
                  </td>
                  <td>
                    <StatusBadge status={integration.status} />
                  </td>
                  <td className="table-number">{integration.successRate}</td>
                  <td className="table-number">{integration.latency}</td>
                  <td className="table-number">{integration.requests}</td>
                  <td className="table-muted">{integration.updated}</td>
                  <td>
                    <button aria-label={`Open ${integration.name}`} className="icon-button">
                      <ArrowUpRight size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {visibleIntegrations.length === 0 ? (
            <div className="empty-state">
              <Search size={20} />
              <strong>No integrations found</strong>
              <span>Try a different search or status filter.</span>
            </div>
          ) : null}
        </div>
        <div className="table-caption">
          Showing <strong>{visibleIntegrations.length}</strong> of {integrations.length} sample
          integrations
        </div>
      </section>
    </div>
  );
}

function StatusBadge({ status }: { status: IntegrationStatus }) {
  const className =
    status === "Healthy"
      ? "status-healthy"
      : status === "Degraded"
        ? "status-degraded"
        : "status-failing";
  return (
    <span className={`status-badge ${className}`}>
      <span className="status-dot" />
      {status}
    </span>
  );
}
