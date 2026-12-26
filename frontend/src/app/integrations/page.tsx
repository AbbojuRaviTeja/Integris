"use client";

import { Blocks, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getIntegrationPresentation } from "@/components/workspace-preferences";
import { EmptyState, PageHeader, Pagination, StatusBadge } from "@/components/ui";
import { environmentLabels, formatLatency, formatPercent, statusLabels } from "@/lib/format";
import { fetchIntegrations } from "@/lib/product-api";
import type { IntegrationRecord } from "@/lib/product-contracts";

const statuses = ["All", "FAILING", "DEGRADED", "HEALTHY", "NO_DATA", "DISABLED"] as const;
const worstFirst = { FAILING: 0, DEGRADED: 1, HEALTHY: 2, NO_DATA: 3, DISABLED: 4 };
const pageSize = 10;

const emptyIntegrations: IntegrationRecord[] = [];

export default function IntegrationsPage() {
  const integrationsQuery = useQuery({
    queryKey: ["integrations"],
    queryFn: fetchIntegrations,
    staleTime: 15_000,
  });
  const [filter, setFilter] = useState<(typeof statuses)[number]>("All");
  const [search, setSearch] = useState("");
  const [environmentFilter, setEnvironmentFilter] = useState("All");
  const [sort, setSort] = useState("status");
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
        if (sort === "status") {
          return (
            worstFirst[left.status] - worstFirst[right.status] ||
            (left.successRatePercent ?? 101) - (right.successRatePercent ?? 101) ||
            left.name.localeCompare(right.name)
          );
        }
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
        <PageHeader title="Integrations" />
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
        actions={<Link className="button button-primary" href="/integrations/new">Add integration</Link>}
        description="The APIs your app depends on."
        title="Integrations"
      />
      <section aria-label="Integration list" className="panel list-panel">
        <div className="list-toolbar">
          <div aria-label="Filter integrations by status" className="filter-tabs" role="group">
            {statuses.filter((item) => item === "All" || item === filter || integrations.some((integration) => integration.status === item)).map((item) => {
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
              <option value="status">Worst first</option><option value="name">Name A–Z</option><option value="provider">Provider A–Z</option>
            </select>
            <label className="search-field">
              <Search aria-hidden="true" size={15} />
              <span className="sr-only">Search integrations</span>
              <input onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search" value={search} />
            </label>
          </div>
        </div>
        {pageIntegrations.length > 0 ? (
          <div className="table-scroll">
            <table className="data-table integrations-table">
              <thead>
                <tr>
                  <th scope="col">Name</th><th scope="col">Status</th><th scope="col">Success</th>
                  <th scope="col">Average time</th><th scope="col">Calls, 24h</th><th scope="col">Environment</th>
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            action={integrations.length === 0 ? <Link className="button button-secondary" href="/integrations/new">Add integration</Link> : undefined}
            description={integrations.length === 0 ? "Add the first API you want to keep an eye on." : "Try another status, environment, or search term."}
            icon={<Blocks size={20} />}
            title={integrations.length === 0 ? "No integrations yet" : "No matching integrations"}
          />
        )}
        {pageCount > 1 ? (
          <div className="list-footer">
            <span className="table-caption">{visibleIntegrations.length} integrations</span>
            <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
          </div>
        ) : null}
      </section>
    </div>
  );
}
