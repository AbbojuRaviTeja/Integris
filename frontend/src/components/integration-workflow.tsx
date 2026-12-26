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
import { getIntegrationPresentation, useWorkspacePreferences } from "@/components/workspace-preferences";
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
  fetchProviders,
  updateIntegration,
  updateIntegrationEndpoint,
} from "@/lib/product-api";
import { environmentLabels, formatLatency, formatPercent, formatTime, statusLabels } from "@/lib/format";
import { incidentStageLabels, type IntegrationRecord } from "@/lib/product-contracts";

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

function errorText(error: unknown): string | null {
  return error instanceof Error ? error.message : null;
}

function IntegrationForm({
  initial,
  onSave,
  cancelHref,
  error,
}: {
  initial?: Pick<IntegrationRecord, "name" | "provider" | "environment">;
  onSave: (values: IntegrationFormValues) => Promise<void>;
  cancelHref?: string;
  error?: string | null;
}) {
  const providersQuery = useQuery({ queryKey: ["providers"], queryFn: fetchProviders });
  const { environment } = useWorkspacePreferences();
  // Keep the saved provider selectable while the list is still loading.
  const providerNames =
    providersQuery.data?.map((provider) => provider.name) ?? (initial ? [initial.provider] : []);
  const form = useForm<IntegrationFormValues>({
    resolver: zodResolver(integrationSchema),
    defaultValues: {
      name: initial?.name ?? "",
      provider: initial?.provider ?? "",
      environment: initial ? environmentLabels[initial.environment] : environment,
    },
  });

  return (
    <form className="form-card" noValidate onSubmit={form.handleSubmit(onSave)}>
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
        <span className="form-footnote">We never ask for the provider’s password or secret key.</span>
        {cancelHref ? <Link className="button button-secondary" href={cancelHref}>Cancel</Link> : null}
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
      <PageHeader description="Name an API your app calls." title="Add integration" />
      <IntegrationForm
        error={errorText(mutation.error)}
        onSave={async (values) => { await mutation.mutateAsync(values); }}
        cancelHref="/integrations"
      />
    </div>
  );
}

const tabs = ["Overview", "Alerts", "Expected responses", "Settings"] as const;
type Tab = (typeof tabs)[number];

export function IntegrationDetailsPage({ integrationId }: { integrationId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("Overview");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const endpointForm = useForm<EndpointFormValues>({
    resolver: zodResolver(endpointSchema),
    defaultValues: { method: "GET", path: "", expectedStatus: "200" },
  });
  const integrationQuery = useQuery({
    queryKey: ["integration", integrationId],
    queryFn: () => fetchIntegration(integrationId),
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
    onSuccess: invalidateIntegrationData,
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
  const relatedIncidents = incidentsQuery.data?.filter((item) => item.integrationId === integration.id) ?? [];
  const mutationError =
    errorText(updateMutation.error) ??
    errorText(endpointMutation.error) ??
    errorText(endpointUpdateMutation.error) ??
    errorText(endpointDeleteMutation.error) ??
    errorText(deleteMutation.error);

  const toggleMonitoring = () =>
    updateMutation.mutate({
      name: integration.name,
      provider: integration.provider,
      environment: environmentLabels[integration.environment],
      monitoringEnabled: !integration.monitoringEnabled,
    });

  return (
    <div className="page-stack">
      <Link className="back-link" href="/integrations"><ArrowLeft size={14} /> Back to integrations</Link>
      <div className="integration-detail-header">
        <span className={`provider-mark provider-${presentation.accent} provider-mark-large`}>
          {presentation.initials}
        </span>
        <div className="detail-heading-copy">
          <h1>{integration.name}</h1>
          <p>{integration.provider} · {environmentLabels[integration.environment]}</p>
        </div>
        <StatusBadge status={statusLabels[integration.status]} />
      </div>
      <div aria-label="Integration sections" className="tabs" role="tablist">
        {tabs.map((name) => (
          <button
            aria-selected={tab === name}
            className="tab"
            key={name}
            onClick={() => setTab(name)}
            role="tab"
            type="button"
          >
            {name}
          </button>
        ))}
      </div>
      {mutationError ? <Notice title="That did not save" variant="error">{mutationError}</Notice> : null}

      {tab === "Overview" ? (
        <div className="detail-grid" role="tabpanel">
          <section aria-label="Last 24 hours" className="stat-grid detail-card-wide">
            <article className="panel stat">
              <span className="stat-label">Success, last 24 hours</span>
              <strong className="stat-value">{formatPercent(integration.successRatePercent)}</strong>
            </article>
            <article className="panel stat">
              <span className="stat-label">Average time</span>
              <strong className="stat-value">{formatLatency(integration.averageLatencyMs)}</strong>
            </article>
            <article className="panel stat">
              <span className="stat-label">Calls</span>
              <strong className="stat-value">{(integration.requestCount ?? 0).toLocaleString()}</strong>
            </article>
          </section>
          {integration.requestCount ? null : (
            <section className="detail-card detail-card-wide">
              <h2>No calls received yet</h2>
              <p className="detail-description">
                Send calls with this integration ID: <code>{integration.id}</code>. <Link className="text-link" href="/docs">See how</Link>
              </p>
            </section>
          )}
          <section className="detail-card detail-card-wide">
            <div className="section-heading">
              <h2>Incidents</h2>
              <Link className="text-link" href="/incidents">All incidents <ArrowUpRight size={14} /></Link>
            </div>
            {relatedIncidents.length ? (
              <div className="related-list">
                {relatedIncidents.map((incident) => (
                  <Link className="related-row" href={`/incidents/${incident.id}`} key={incident.id}>
                    <span>{incident.title}</span><span>{incidentStageLabels[incident.status]}</span><ArrowUpRight size={14} />
                  </Link>
                ))}
              </div>
            ) : <p className="form-help">{incidentsQuery.isPending ? "Loading incidents…" : "No incidents so far."}</p>}
          </section>
          <section className="detail-card detail-card-wide">
            <div className="section-heading">
              <div><h2>Endpoints</h2><p>The paths your app calls on this API. Optional.</p></div>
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
                  <thead><tr><th>Method</th><th>Path</th><th>Expected status</th><th>Watched</th><th><span className="sr-only">Remove</span></th></tr></thead>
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
              <p className="form-help">No endpoints added yet.</p>
            )}
          </section>
        </div>
      ) : tab === "Alerts" ? (
        <div className="detail-grid" role="tabpanel">
          <DetectionCard integrationId={integrationId} />
        </div>
      ) : tab === "Expected responses" ? (
        <div className="detail-grid" role="tabpanel">
          <ExpectedResponseCard integrationId={integrationId} />
        </div>
      ) : (
        <div className="settings-content" role="tabpanel">
          <IntegrationForm
            error={errorText(updateMutation.error)}
            initial={integration}
            key={integration.updatedAt}
            onSave={async (values) => { await updateMutation.mutateAsync(values); }}
          />
          <section className="detail-card">
            <h2>Monitoring</h2>
            <p className="detail-description">
              {integration.monitoringEnabled
                ? "Calls are being watched and can open incidents."
                : "Monitoring is off."}
            </p>
            <button
              className="button button-secondary"
              disabled={updateMutation.isPending}
              onClick={toggleMonitoring}
              type="button"
            >
              {integration.monitoringEnabled ? "Turn off monitoring" : "Turn on monitoring"}
            </button>
            <dl className="detail-list">
              <div><dt>Integration ID</dt><dd><code>{integration.id}</code></dd></div>
              <div><dt>Last changed</dt><dd>{formatTime(integration.updatedAt)}</dd></div>
            </dl>
          </section>
          <section className="detail-card danger-zone">
            <h2>Delete this integration</h2>
            <p className="detail-description">Its calls, incidents and history are deleted too.</p>
            <button className="button button-danger" onClick={() => setDeleteOpen(true)} type="button">Delete</button>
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
