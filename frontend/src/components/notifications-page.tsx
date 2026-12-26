"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { SettingsLayout } from "@/components/settings-layout";
import { EmptyState, Notice } from "@/components/ui";
import {
  connectTracker,
  disconnectTracker,
  fetchTrackers,
  createChannel,
  deleteChannel,
  fetchChannels,
  fetchDeliveries,
  setChannelEnabled,
  testChannel,
  type NotificationChannel,
} from "@/lib/product-api";

const typeLabels = { SLACK: "Slack", EMAIL: "Email", WEBHOOK: "Webhook" } as const;
const targetLabels = {
  SLACK: "Slack webhook address (https://hooks.slack.com/…)",
  EMAIL: "Email address",
  WEBHOOK: "Address that receives the notification (https://…)",
} as const;

/** Where to tell people when an incident opens or resolves. */
function TrackerCard() {
  const queryClient = useQueryClient();
  const trackers = useQuery({ queryKey: ["issue-trackers"], queryFn: fetchTrackers });
  const [provider, setProvider] = useState<"github" | "jira">("github");
  const [project, setProject] = useState("");
  const [token, setToken] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [accountEmail, setAccountEmail] = useState("");
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["issue-trackers"] });
  const connect = useMutation({
    mutationFn: () =>
      connectTracker(provider, {
        project,
        token,
        ...(provider === "jira" ? { baseUrl, accountEmail } : {}),
      }),
    onSuccess: () => {
      setToken("");
      setProject("");
      refresh();
    },
  });
  const disconnect = useMutation({ mutationFn: disconnectTracker, onSuccess: refresh });
  return (
    <section className="settings-card">
      <div className="settings-card-header">
        <h2>GitHub and Jira</h2>
      </div>
      <p>Connect a project to create an issue from any incident with one click. Tokens are stored encrypted and never shown again.</p>
      {connect.error ?? disconnect.error ? <Notice variant="error">{(connect.error ?? disconnect.error)?.message}</Notice> : null}
      {trackers.data?.map((tracker) => (
        <div className="incident-row" key={tracker.provider}>
          <div className="incident-row-main">
            <div className="incident-row-title">
              <h2>{tracker.provider === "GITHUB" ? "GitHub" : "Jira"}</h2>
              <span className="code-chip">{tracker.project}</span>
            </div>
          </div>
          <button className="button button-secondary" onClick={() => disconnect.mutate(tracker.provider === "GITHUB" ? "github" : "jira")} type="button">
            Disconnect
          </button>
        </div>
      ))}
      <form className="form-grid" onSubmit={(event) => { event.preventDefault(); connect.mutate(); }}>
        <div className="form-field">
          <label htmlFor="tracker-provider">Tracker</label>
          <select id="tracker-provider" onChange={(event) => setProvider(event.target.value as "github" | "jira")} value={provider}>
            <option value="github">GitHub</option>
            <option value="jira">Jira</option>
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="tracker-project">{provider === "github" ? "Repository (owner/name)" : "Project key (for example OPS)"}</label>
          <input id="tracker-project" onChange={(event) => setProject(event.target.value)} required value={project} />
        </div>
        {provider === "jira" ? (
          <>
            <div className="form-field">
              <label htmlFor="tracker-url">Jira site address</label>
              <input id="tracker-url" onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://your-team.atlassian.net" required value={baseUrl} />
            </div>
            <div className="form-field">
              <label htmlFor="tracker-email">Account email for the token</label>
              <input id="tracker-email" onChange={(event) => setAccountEmail(event.target.value)} required type="email" value={accountEmail} />
            </div>
          </>
        ) : null}
        <div className="form-field form-field-wide">
          <label htmlFor="tracker-token">{provider === "github" ? "Access token with permission to create issues" : "Jira API token"}</label>
          <input autoComplete="off" id="tracker-token" onChange={(event) => setToken(event.target.value)} required type="password" value={token} />
        </div>
        <div className="form-footer form-field-wide">
          <button className="button button-primary" disabled={connect.isPending} type="submit">
            {connect.isPending ? "Connecting…" : "Connect"}
          </button>
        </div>
      </form>
    </section>
  );
}

export function NotificationsPage() {
  const queryClient = useQueryClient();
  const channels = useQuery({ queryKey: ["channels"], queryFn: fetchChannels });
  const deliveries = useQuery({ queryKey: ["deliveries"], queryFn: fetchDeliveries });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["channels"] });
    void queryClient.invalidateQueries({ queryKey: ["deliveries"] });
  };

  const [type, setType] = useState<NotificationChannel["type"]>("SLACK");
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [minSeverity, setMinSeverity] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, string>>({});

  const create = useMutation({
    mutationFn: () =>
      createChannel({ type, name, target, ...(minSeverity ? { minSeverity } : {}) }),
    onSuccess: (channel) => {
      setName("");
      setTarget("");
      setSecret(channel.signingSecret ?? null);
      refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: (channel: NotificationChannel) => setChannelEnabled(channel.id, !channel.enabled),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: deleteChannel, onSuccess: refresh });
  const test = useMutation({
    mutationFn: async (id: string) => ({ id, result: await testChannel(id) }),
    onSuccess: ({ id, result }) => {
      setTestResult((previous) => ({
        ...previous,
        [id]: result.ok ? "Sent. Check the channel." : `Failed: ${result.error ?? "unknown error"}`,
      }));
      refresh();
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  const error = create.error ?? toggle.error ?? remove.error ?? test.error ?? channels.error;

  return (
    <SettingsLayout
      description="Tell your team when an incident opens or is resolved. Owners and admins can change these."
      title="Notifications"
    >
      {error ? <Notice variant="error">{error.message}</Notice> : null}
      {secret ? (
        <Notice title="Copy the signing secret now" variant="warning">
          Your receiver uses it to check that a request really came from Integris. It is shown
          only once: <code>{secret}</code>
        </Notice>
      ) : null}

      <section className="settings-card">
        <div className="settings-card-header">
          <h2>Channels</h2>
        </div>
        {channels.data?.length ? (
          <div className="incident-rows">
            {channels.data.map((channel) => (
              <article className="incident-row" key={channel.id}>
                <div className="incident-row-main">
                  <div className="incident-row-title">
                    <h2>{channel.name}</h2>
                    <span className="code-chip">{typeLabels[channel.type]}</span>
                    {channel.enabled ? null : <span className="code-chip">Off</span>}
                  </div>
                  <div className="incident-row-meta">
                    <span>{channel.destination}</span>
                    <i />
                    <span>
                      {channel.minSeverity ? `${channel.minSeverity.toLowerCase()} and above` : "All severities"}
                    </span>
                    {testResult[channel.id] ? (
                      <>
                        <i />
                        <span>{testResult[channel.id]}</span>
                      </>
                    ) : null}
                  </div>
                </div>
                <button className="button button-secondary" onClick={() => test.mutate(channel.id)} type="button">
                  Send a test
                </button>
                <button className="button button-secondary" onClick={() => toggle.mutate(channel)} type="button">
                  {channel.enabled ? "Turn off" : "Turn on"}
                </button>
                <button className="button button-secondary" onClick={() => remove.mutate(channel.id)} type="button">
                  Delete
                </button>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState description="Add one below to be told about new incidents." title="No channels yet" />
        )}
      </section>

      <section className="settings-card">
        <div className="settings-card-header">
          <h2>Add a channel</h2>
        </div>
        <form className="form-grid" onSubmit={submit}>
          <div className="form-field">
            <label htmlFor="channel-type">Where</label>
            <select
              id="channel-type"
              onChange={(event) => setType(event.target.value as NotificationChannel["type"])}
              value={type}
            >
              <option value="SLACK">Slack</option>
              <option value="EMAIL">Email</option>
              <option value="WEBHOOK">Webhook</option>
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="channel-name">Name</label>
            <input id="channel-name" maxLength={80} onChange={(event) => setName(event.target.value)} required value={name} />
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="channel-target">{targetLabels[type]}</label>
            <input id="channel-target" onChange={(event) => setTarget(event.target.value)} required value={target} />
          </div>
          <div className="form-field">
            <label htmlFor="channel-severity">Only tell me about</label>
            <select id="channel-severity" onChange={(event) => setMinSeverity(event.target.value)} value={minSeverity}>
              <option value="">All incidents</option>
              <option value="MEDIUM">Medium and above</option>
              <option value="HIGH">High and above</option>
              <option value="CRITICAL">Critical only</option>
            </select>
          </div>
          <div className="form-footer form-field-wide">
            <button className="button button-primary" disabled={create.isPending} type="submit">
              {create.isPending ? "Adding…" : "Add channel"}
            </button>
          </div>
        </form>
        <p>
          Each message links to the incident. A webhook gets JSON and an <code>X-Integris-Signature</code>{" "}
          header so you can check where it came from.
        </p>
      </section>

      <TrackerCard />

      <section className="settings-card">
        <div className="settings-card-header">
          <h2>What was sent</h2>
        </div>
        {deliveries.data?.length ? (
          <div className="incident-rows">
            {deliveries.data.map((delivery) => (
              <article className="incident-row" key={delivery.id}>
                <div className="incident-row-main">
                  <div className="incident-row-title">
                    <h2>{delivery.channel}</h2>
                    <span className="code-chip">{delivery.status.toLowerCase()}</span>
                  </div>
                  <div className="incident-row-meta">
                    <span>{delivery.event.replace("incident.", "Incident ")}</span>
                    <i />
                    <span>{new Date(delivery.createdAt).toLocaleString()}</span>
                    {delivery.attempts > 1 ? (
                      <>
                        <i />
                        <span>{delivery.attempts} tries</span>
                      </>
                    ) : null}
                    {delivery.lastError && delivery.status !== "SENT" ? (
                      <>
                        <i />
                        <span>{delivery.lastError}</span>
                      </>
                    ) : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p>Nothing has been sent yet.</p>
        )}
      </section>
    </SettingsLayout>
  );
}
