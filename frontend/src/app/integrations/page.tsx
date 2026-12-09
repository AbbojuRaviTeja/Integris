"use client";

import { ArrowUpRight, Blocks, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getIntegrationPresentation } from "@/components/workspace-preferences";
import { EmptyState, Notice, PageHeader, Pagination, StatusBadge } from "@/components/ui";
import { fetchIntegrations } from "@/lib/product-api";
import type { IntegrationRecord } from "@/lib/product-contracts";

const statuses = ["All", "HEALTHY", "DEGRADED", "FAILING", "DISABLED"] as const;
const pageSize = 10;

const statusLabels: Record<Exclude<(typeof statuses)[number], "All">, "Healthy" | "Degraded" | "Failing" | "Disabled"> = {
  HEALTHY: "Healthy",
  DEGRADED: "Degraded",
  FAILING: "Failing",
  DISABLED: "Disabled",
};

const environmentLabels = {
  DEVELOPMENT: "Development",
  STAGING: "Staging",
  PRODUCTION: "Production",
} as const;
const emptyIntegrations: IntegrationRecord[] = [];

function formatPercent(value: number | null | undefined) {
  return value == null ? "No data" : `${value.toFixed(2)}%`;
}

function formatLatency(value: number | null | undefined) {
  if (value == null) return "No data";
  return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(2)} s`;
}

export default function IntegrationsPage() {
  const integrationsQuery = useQuery({
    queryKey: ["integrations"],
    queryFn: fetchIntegrations,
    staleTime: 15_000,
  });
  const [filter, setFilter] = useState<(typeof statuses)[number]>("All");
  const [search, setSearch] = useState("");
  const [environmentFilter, setEnvironmentFilter] = useState("All");
  const [sort, setSort] = useState("name");
  const [page, setPage] = useState(1);
  const integrations = integrationsQuery.data ?? emptyIntegrations;

  const visibleIntegrations = useMemo(() => {
    const query = search.trim().toLowerCase();
    return integrations
      .filter((integration) => {
        const matchesStatus = filter === "All" || integration.status === filter;
        const matchesEnvironment =
          environmentFilter === "All" || environmentLabels[integration.environment] === environmentFilter;
        const matchesSearch =
          query.length === 0 ||
          `${integration.name} ${integration.provider} ${integration.environment}`
            .toLowerCase()
            .includes(query);
        return matchesStatus && matchesEnvironment && matchesSearch;
      })
      .sort((left, right) => {
        if (sort === "provider") return left.provider.localeCompare(right.provider);
        if (sort === "status") return left.status.localeCompare(right.status);
        return left.name.localeCompare(right.name);
      });
  }, [environmentFilter, filter, integrations, search, sort]);

  const pageCount = Math.max(1, Math.ceil(visibleIntegrations.length / pageSize));
  const pageIntegrations = visibleIntegrations.slice((page - 1) * pageSize, page * pageSize);

  if (integrationsQuery.isPending) {
    return <div className="page-stack"><div className="dashboard-loading" role="status">Loading integrations…</div></div>;
  }
  if (integrationsQuery.isError) {
    return (
      <div className="page-stack">
        <PageHeader description="Manage integrations and endpoint configuration." eyebrow="MONITORING" title="Integrations" />
        <EmptyState
          title="Integrations could not be loaded"
          description={integrationsQuery.error.message}
          action={<button className="button button-secondary" onClick={() => void integrationsQuery.refetch()} type="button">Retry</button>}
        />
      </div>
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        actions={<Link className="button button-primary" href="/integrations/new"><span>+&nbsp; Add integration</span></Link>}
        description="Review provider health and manage persisted integration records."
        eyebrow="MONITORING"
        title="Integrations"
      />
      <Notice title="Telemetry-driven status" variant="info">
        Status and performance are based on recorded events. Integris does not probe third-party
        providers or fabricate health values.
      </Notice>
      <section aria-label="Integration list" className="panel list-panel">
        <div className="list-toolbar">
          <div aria-label="Filter integrations by status" className="filter-tabs" role="group">
            {statuses.map((item) => {
              const count =
                item === "All"
                  ? integrations.length
                  : integrations.filter((integration) => integration.status === item).length;
              const label = item === "All" ? item : statusLabels[item];
              return (
                <button
                  aria-pressed={filter === item}
                  className={`filter-tab ${filter === item ? "filter-tab-active" : ""}`}
                  key={item}
                  onClick={() => {
                    setFilter(item);
                    setPage(1);
                  }}
                  type="button"
                >
                  {label}<span className="filter-count">{count}</span>
                </button>
              );
            })}
          </div>
          <div className="list-controls">
            <label className="sr-only" htmlFor="integration-environment">Environment</label>
            <select
              id="integration-environment"
              onChange={(event) => {
                setEnvironmentFilter(event.target.value);
                setPage(1);
              }}
              value={environmentFilter}
            >
              <option value="All">All environments</option>
              <option value="Development">Development</option>
              <option value="Staging">Staging</option>
              <option value="Production">Production</option>
            </select>
            <label className="sr-only" htmlFor="integration-sort">Sort integrations</label>
            <select id="integration-sort" onChange={(event) => setSort(event.target.value)} value={sort}>
              <option value="name">Name A–Z</option><option value="provider">Provider A–Z</option><option value="status">Status</option>
            </select>
            <label className="search-field">
              <Search aria-hidden="true" size={15} />
              <span className="sr-only">Search integrations</span>
              <input onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search integrations..." value={search} />
            </label>
          </div>
        </div>
        {pageIntegrations.length > 0 ? (
          <div className="table-scroll">
            <table className="data-table integrations-table">
              <thead>
                <tr>
                  <th scope="col">INTEGRATION</th><th scope="col">STATUS</th><th scope="col">SUCCESS RATE</th>
                  <th scope="col">LATENCY</th><th scope="col">REQUESTS / 24H</th><th scope="col">ENVIRONMENT</th>
                  <th scope="col"><span className="sr-only">Details</span></th>
                </tr>
              </thead>
              <tbody>
                {pageIntegrations.map((integration: IntegrationRecord) => {
                  const presentation = getIntegrationPresentation(integration.provider);
                  return (
                    <tr key={integration.id}>
                      <td>
                        <Link className="integration-name-cell integration-name-link" href={`/integrations/${integration.id}`}>
                          <span className={`provider-mark provider-${presentation.accent}`}>{presentation.initials}</span>
                          <span><strong>{integration.name}</strong><small>{integration.provider}</small></span>
                        </Link>
                      </td>
                      <td><StatusBadge status={statusLabels[integration.status]} /></td>
                      <td className="table-number">{formatPercent(integration.successRatePercent)}</td>
                      <td className="table-number">{formatLatency(integration.averageLatencyMs)}</td>
                      <td className="table-number">{(integration.requestCount ?? 0).toLocaleString()}</td>
                      <td className="table-muted">{environmentLabels[integration.environment]}</td>
                      <td><Link aria-label={`View ${integration.name}`} className="icon-button" href={`/integrations/${integration.id}`}><ArrowUpRight size={16} /></Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            action={integrations.length === 0 ? <Link className="button button-secondary" href="/integrations/new">Add integration</Link> : undefined}
            description={integrations.length === 0 ? "Create your first integration and configure its monitored endpoints." : "Try another status, environment, or search term."}
            icon={<Blocks size={20} />}
            title={integrations.length === 0 ? "No integrations yet" : "No matching integrations"}
          />
        )}
        <div className="list-footer">
          <div className="table-caption">Showing <strong>{pageIntegrations.length}</strong> of {visibleIntegrations.length} integrations</div>
          <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
        </div>
      </section>
    </div>
  );
}
