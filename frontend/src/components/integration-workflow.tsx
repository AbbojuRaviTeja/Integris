"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowUpRight, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { DetectionCard } from "@/components/detection-card";
import { ExpectedResponseCard } from "@/components/expected-response-card";
import { getIntegrationPresentation } from "@/components/workspace-preferences";
import {
  ConfirmDialog,
  EmptyState,
  FieldError,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/ui";
import {
  createIntegration,
  createIntegrationEndpoint,
  deleteIntegration,
  deleteIntegrationEndpoint,
  fetchIncidents,
  fetchIntegration,
  fetchIntegrations,
  fetchProviders,
  updateIntegration,
  updateIntegrationEndpoint,
} from "@/lib/product-api";
import type { IntegrationRecord } from "@/lib/product-contracts";

const integrationSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(60),
  provider: z.string().trim().min(2, "Choose a provider.").max(80),
  environment: z.enum(["Development", "Staging", "Production"]),
});

type IntegrationFormValues = z.infer<typeof integrationSchema>;
type IntegrationUpdateValues = Partial<{
  name: string;
  provider: string;
  environment: keyof typeof environmentCodes;
  monitoringEnabled: boolean;
}>;

const endpointSchema = z.object({
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  path: z
    .string()
    .trim()
    .min(1, "Enter an endpoint path.")
    .max(180)
    .regex(/^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/, "Enter a relative path starting with /."),
  expectedStatus: z.string().regex(/^[1-5]\d{2}$/, "Enter an HTTP status from 100 to 599."),
});

type EndpointFormValues = z.infer<typeof endpointSchema>;

const environmentCodes = {
  Development: "DEVELOPMENT",
  Staging: "STAGING",
  Production: "PRODUCTION",
} as const;

const environmentLabels = {
  DEVELOPMENT: "Development",
  STAGING: "Staging",
  PRODUCTION: "Production",
} as const;

const statusLabels = {
  HEALTHY: "Healthy",
  DEGRADED: "Degraded",
  FAILING: "Failing",
  DISABLED: "Disabled",
} as const;

function errorText(error: unknown): string | null {
  return error instanceof Error ? error.message : null;
}

function formatPercent(value: number | null | undefined) {
  return value == null ? "No data" : `${value.toFixed(2)}%`;
}

function formatLatency(value: number | null | undefined) {
  if (value == null) return "No data";
  return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(2)} s`;
}

function IntegrationForm({
  initial,
  onSave,
  cancelHref,
  error,
}: {
  initial?: Pick<IntegrationRecord, "name" | "provider" | "environment">;
  onSave: (values: IntegrationFormValues) => Promise<void>;
  cancelHref: string;
  error?: string | null;
}) {
  const providersQuery = useQuery({ queryKey: ["providers"], queryFn: fetchProviders });
  // Keep the saved provider selectable while the list is still loading.
  const providerNames =
    providersQuery.data?.map((provider) => provider.name) ?? (initial ? [initial.provider] : []);
  const form = useForm<IntegrationFormValues>({
    resolver: zodResolver(integrationSchema),
    defaultValues: {
      name: initial?.name ?? "",
      provider: initial?.provider ?? "",
      environment: initial ? environmentLabels[initial.environment] : "Development",
    },
  });

  return (
    <form className="form-card" noValidate onSubmit={form.handleSubmit(onSave)}>
      <Notice title="Provider credentials stay private" variant="info">
        This configures the integration record and monitored paths. Credentials are not collected;
        send telemetry using a workspace API key.
      </Notice>
      {error ? <Notice title="Save failed" variant="error">{error}</Notice> : null}
      <div className="form-grid integration-form-grid">
        <div className="form-field form-field-wide">
          <label htmlFor="integration-name">Integration name</label>
          <input
            autoComplete="off"
            id="integration-name"
            maxLength={60}
            placeholder="e.g. Billing API"
            {...form.register("name")}
          />
          <FieldError>{form.formState.errors.name?.message}</FieldError>
        </div>
        <div className="form-field">
          <label htmlFor="integration-provider">Provider</label>
          <select id="integration-provider" {...form.register("provider")}>
            <option value="">Select a provider</option>
            {providerNames.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
          <FieldError>
            {form.formState.errors.provider?.message ??
              (providersQuery.isError ? "Providers could not be loaded. Refresh to retry." : undefined)}
          </FieldError>
        </div>
        <div className="form-field">
          <label htmlFor="integration-environment">Environment</label>
          <select id="integration-environment" {...form.register("environment")}>
            <option value="Development">Development</option>
            <option value="Staging">Staging</option>
            <option value="Production">Production</option>
          </select>
        </div>
      </div>
      <div className="form-footer">
        <span className="form-footnote">Changes are saved to your organization.</span>
        <Link className="button button-secondary" href={cancelHref}>Cancel</Link>
        <button className="button button-primary" disabled={form.formState.isSubmitting} type="submit">
          {form.formState.isSubmitting ? "Saving…" : initial ? "Save changes" : "Create integration"}
        </button>
      </div>
    </form>
  );
}

export function NewIntegrationPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (values: IntegrationFormValues) =>
      createIntegration({
        ...values,
        environment: environmentCodes[values.environment],
      }),
    onSuccess: async (integration) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["integrations"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["schema-history"] }),
      ]);
      router.push(`/integrations/${integration.id}`);
    },
  });

  return (
    <div className="page-stack">
      <Link className="back-link" href="/integrations"><ArrowLeft size={14} /> Back to integrations</Link>
      <PageHeader
        description="Add a persistent integration record to your organization."
        eyebrow="MONITORING"
        title="Add integration"
      />
      <IntegrationForm
        error={errorText(mutation.error)}
        onSave={async (values) => { await mutation.mutateAsync(values); }}
        cancelHref="/integrations"
      />
    </div>
  );
}

export function IntegrationDetailsPage({ integrationId }: { integrationId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const endpointForm = useForm<EndpointFormValues>({
    resolver: zodResolver(endpointSchema),
    defaultValues: { method: "GET", path: "", expectedStatus: "200" },
  });
  const integrationQuery = useQuery({
    queryKey: ["integration", integrationId],
    queryFn: () => fetchIntegration(integrationId),
  });
  const integrationsQuery = useQuery({
    queryKey: ["integrations"],
    queryFn: fetchIntegrations,
  });
  const incidentsQuery = useQuery({
    queryKey: ["incidents"],
    queryFn: fetchIncidents,
  });
  const invalidateIntegrationData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["integration", integrationId] }),
      queryClient.invalidateQueries({ queryKey: ["integrations"] }),
      queryClient.invalidateQueries({ queryKey: ["incidents"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
      queryClient.invalidateQueries({ queryKey: ["schema-history"] }),
    ]);
  };
  const updateMutation = useMutation({
    mutationFn: (values: IntegrationUpdateValues) => {
      const { environment, ...fields } = values;
      return updateIntegration(integrationId, {
        ...fields,
        ...(environment ? { environment: environmentCodes[environment] } : {}),
      });
    },
    onSuccess: async () => {
      setEditing(false);
      await invalidateIntegrationData();
    },
  });
  const endpointMutation = useMutation({
    mutationFn: (values: EndpointFormValues) =>
      createIntegrationEndpoint(integrationId, {
        ...values,
        expectedStatus: Number(values.expectedStatus),
      }),
    onSuccess: async () => {
      endpointForm.reset({ method: "GET", path: "", expectedStatus: "200" });
      await invalidateIntegrationData();
    },
  });
  const endpointUpdateMutation = useMutation({
    mutationFn: ({ endpointId, enabled }: { endpointId: string; enabled: boolean }) =>
      updateIntegrationEndpoint(integrationId, endpointId, { enabled }),
    onSuccess: invalidateIntegrationData,
  });
  const endpointDeleteMutation = useMutation({
    mutationFn: (endpointId: string) => deleteIntegrationEndpoint(integrationId, endpointId),
    onSuccess: invalidateIntegrationData,
  });
  const deleteMutation = useMutation({
    mutationFn: () => deleteIntegration(integrationId),
    onSuccess: async () => {
      await invalidateIntegrationData();
      router.push("/integrations");
    },
  });

  if (integrationQuery.isPending) {
    return <div className="page-stack"><div className="dashboard-loading" role="status">Loading integration…</div></div>;
  }
  if (integrationQuery.isError) {
    return (
      <div className="page-stack">
        <EmptyState
          title="Integration could not be loaded"
          description={integrationQuery.error.message}
          action={<button className="button button-secondary" onClick={() => void integrationQuery.refetch()} type="button">Retry</button>}
        />
      </div>
    );
  }

  const integration = integrationQuery.data;
  const presentation = getIntegrationPresentation(integration.provider);
  const metrics = integrationsQuery.data?.find((item) => item.id === integration.id);
  const relatedIncidents = incidentsQuery.data?.filter((item) => item.integrationId === integration.id) ?? [];
  const mutationError =
    errorText(updateMutation.error) ??
    errorText(endpointMutation.error) ??
    errorText(endpointUpdateMutation.error) ??
    errorText(endpointDeleteMutation.error) ??
    errorText(deleteMutation.error);

  return (
    <div className="page-stack">
      <Link className="back-link" href="/integrations"><ArrowLeft size={14} /> Back to integrations</Link>
      <div className="integration-detail-header">
        <span className={`provider-mark provider-${presentation.accent} provider-mark-large`}>
          {presentation.initials}
        </span>
        <div className="detail-heading-copy">
          <div className="eyebrow">{integration.provider} · {environmentLabels[integration.environment]}</div>
          <h1>{integration.name}</h1>
          <p>Organization configuration · Updated {new Date(integration.updatedAt).toLocaleString()}</p>
        </div>
        <div className="detail-heading-actions">
          <StatusBadge status={statusLabels[integration.status]} />
          <button className="button button-secondary" onClick={() => setEditing((current) => !current)} type="button">
            {editing ? "Cancel edit" : "Edit"}
          </button>
          <button className="button button-danger" onClick={() => setDeleteOpen(true)} type="button">Delete</button>
        </div>
      </div>
      {mutationError ? <Notice title="Update failed" variant="error">{mutationError}</Notice> : null}
      {editing ? (
        <IntegrationForm
          cancelHref={`/integrations/${integration.id}`}
          initial={integration}
          onSave={async (values) => { await updateMutation.mutateAsync(values); }}
          error={errorText(updateMutation.error)}
        />
      ) : (
        <div className="detail-grid">
          <section className="detail-card">
            <h2>Configuration</h2>
            <dl className="detail-list">
              <div><dt>Provider</dt><dd>{integration.provider}</dd></div>
              <div><dt>Environment</dt><dd>{environmentLabels[integration.environment]}</dd></div>
              <div><dt>Monitoring</dt><dd>{integration.monitoringEnabled ? "Enabled" : "Disabled"}</dd></div>
              <div><dt>Success rate / 24h</dt><dd>{formatPercent(metrics?.successRatePercent)}</dd></div>
              <div><dt>Last updated</dt><dd>{new Date(integration.updatedAt).toLocaleString()}</dd></div>
            </dl>
            <button
              className="button button-secondary demo-toggle"
              disabled={updateMutation.isPending}
              onClick={() => updateMutation.mutate({
                name: integration.name,
                provider: integration.provider,
                environment: environmentLabels[integration.environment],
                monitoringEnabled: !integration.monitoringEnabled,
              })}
              type="button"
            >
              {integration.monitoringEnabled ? "Disable monitoring" : "Enable monitoring"}
            </button>
          </section>
          <section className="detail-card">
            <h2>Performance · 24 hours</h2>
            <dl className="detail-list">
              <div><dt>Average latency</dt><dd>{formatLatency(metrics?.averageLatencyMs)}</dd></div>
              <div><dt>Requests</dt><dd>{(metrics?.requestCount ?? 0).toLocaleString()}</dd></div>
              <div><dt>Monitored endpoints</dt><dd>{integration.endpoints.filter((endpoint) => endpoint.enabled).length}</dd></div>
              <div><dt>Integration ID</dt><dd><code>{integration.id}</code></dd></div>
            </dl>
          </section>
          <section className="detail-card detail-card-wide">
            <div className="section-heading">
              <div><h2>Monitored endpoints</h2><p>Endpoint definitions are versioned with each configuration change.</p></div>
              <span className="code-chip">{integration.endpoints.length} total</span>
            </div>
            <form className="endpoint-form" noValidate onSubmit={endpointForm.handleSubmit(async (values) => {
              await endpointMutation.mutateAsync(values);
            })}>
              <div className="form-field">
                <label htmlFor="endpoint-method">Method</label>
                <select id="endpoint-method" {...endpointForm.register("method")}>
                  <option>GET</option><option>POST</option><option>PUT</option><option>PATCH</option><option>DELETE</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="endpoint-path">Path</label>
                <input id="endpoint-path" placeholder="/v1/resource" {...endpointForm.register("path")} />
                <FieldError>{endpointForm.formState.errors.path?.message}</FieldError>
              </div>
              <div className="form-field">
                <label htmlFor="endpoint-status">Expected status</label>
                <input id="endpoint-status" inputMode="numeric" {...endpointForm.register("expectedStatus")} />
                <FieldError>{endpointForm.formState.errors.expectedStatus?.message}</FieldError>
              </div>
              <button className="button button-primary" disabled={endpointMutation.isPending} type="submit">
                <Plus size={14} /> Add endpoint
              </button>
            </form>
            {integration.endpoints.length ? (
              <div className="table-scroll">
                <table className="endpoint-table">
                  <thead><tr><th>METHOD</th><th>PATH</th><th>EXPECTED</th><th>ENABLED</th><th>ACTIONS</th></tr></thead>
                  <tbody>
                    {integration.endpoints.map((endpoint) => (
                      <tr key={endpoint.id}>
                        <td><span className="method-code">{endpoint.method}</span></td>
                        <td><code>{endpoint.endpoint}</code></td>
                        <td>{endpoint.expectedStatus ?? "—"}</td>
                        <td>
                          <label className="switch-label">
                            <input
                              checked={endpoint.enabled}
                              disabled={endpointUpdateMutation.isPending}
                              onChange={() => endpointUpdateMutation.mutate({
                                endpointId: endpoint.id,
                                enabled: !endpoint.enabled,
                              })}
                              type="checkbox"
                            />
                            <span>{endpoint.enabled ? "On" : "Off"}</span>
                          </label>
                        </td>
                        <td>
                          <button
                            aria-label={`Remove ${endpoint.endpoint}`}
                            className="icon-button table-action"
                            disabled={endpointDeleteMutation.isPending}
                            onClick={() => endpointDeleteMutation.mutate(endpoint.id)}
                            type="button"
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState description="Add an endpoint to track its configuration." title="No endpoint definitions" />
            )}
          </section>
          <DetectionCard integrationId={integrationId} />
          <ExpectedResponseCard integrationId={integrationId} />
          <section className="detail-card detail-card-wide">
            <div className="section-heading">
              <div><h2>Related incidents</h2><p>Incidents detected from submitted telemetry.</p></div>
              <Link className="text-link" href="/incidents">All incidents <ArrowUpRight size={14} /></Link>
            </div>
            {relatedIncidents.length ? (
              <div className="related-list">
                {relatedIncidents.map((incident) => (
                  <Link className="related-row" href={`/incidents/${incident.id}`} key={incident.id}>
                    <span>{incident.title}</span><span>{incident.status}</span><ArrowUpRight size={14} />
                  </Link>
                ))}
              </div>
            ) : <p className="form-help">{incidentsQuery.isPending ? "Loading incidents…" : "No incidents are linked to this integration."}</p>}
          </section>
        </div>
      )}
      <ConfirmDialog
        confirmLabel={deleteMutation.isPending ? "Deleting…" : "Delete integration"}
        description={`Delete ${integration.name} and its related incidents, events, and configuration history? This cannot be undone.`}
        destructive
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
        open={deleteOpen}
        title="Delete integration"
      />
    </div>
  );
}
