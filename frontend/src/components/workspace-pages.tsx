"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowUpRight, Clock3, Copy, KeyRound, Plus, Shield, Trash2, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  createApiKey,
  createInvitation,
  fetchApiKeys,
  fetchInvitations,
  fetchMembers,
  fetchOrganization,
  fetchProfile,
  fetchSchemaHistory,
  removeMember,
  revokeApiKey,
  rotateApiKey,
  revokeInvitation,
  updateMemberRole,
  updateOrganization,
  updateProfile,
} from "@/lib/product-api";
import type { ApiKeyRecord, InvitationRecord, MemberRecord } from "@/lib/product-contracts";
import {
  ConfirmDialog,
  EmptyState,
  FieldError,
  Notice,
  PageHeader,
} from "@/components/ui";
import { ResponseVersions } from "@/components/response-versions";
import { TwoFactorCard } from "@/components/two-factor-card";

const organizationSchema = z.object({
  name: z.string().trim().min(2, "Organization name must have at least 2 characters.").max(60),
  slug: z.string().trim().min(2, "Workspace slug must have at least 2 characters.").max(48)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens."),
});
const inviteSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  role: z.enum(["ADMIN", "DEVELOPER", "VIEWER"]),
});
const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(60),
  email: z.string().trim().email("Enter a valid email address."),
});

const roleLabels = { OWNER: "Owner", ADMIN: "Admin", DEVELOPER: "Developer", VIEWER: "Viewer" } as const;
const queryKeys = {
  organization: ["organization"],
  members: ["organization-members"],
  invitations: ["organization-invitations"],
  apiKeys: ["api-keys"],
  profile: ["profile"],
  schemaHistory: ["schema-history"],
};

function SettingsNavigation({ current }: { current: "organization" | "api-keys" | "profile" }) {
  return (
    <nav aria-label="Settings navigation" className="settings-nav">
      <Link aria-current={current === "organization" ? "page" : undefined} href="/settings">Organization</Link>
      <Link aria-current={current === "api-keys" ? "page" : undefined} href="/settings/api-keys">API keys</Link>
      <Link aria-current={current === "profile" ? "page" : undefined} href="/profile">My profile</Link>
    </nav>
  );
}

function QueryError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <EmptyState
      action={<button className="button button-secondary" onClick={retry} type="button">Retry</button>}
      description={message}
      title="Unable to load data"
    />
  );
}

function MutationError({ error }: { error: Error | null }) {
  return error ? <Notice variant="error">{error.message}</Notice> : null;
}

export function OrganizationSettingsPage() {
  const queryClient = useQueryClient();
  const organizationQuery = useQuery({ queryKey: queryKeys.organization, queryFn: fetchOrganization });
  const membersQuery = useQuery({ queryKey: queryKeys.members, queryFn: fetchMembers });
  const invitationsQuery = useQuery({ queryKey: queryKeys.invitations, queryFn: fetchInvitations });
  const [invitationUrl, setInvitationUrl] = useState<string | null>(null);

  const [emailedTo, setEmailedTo] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [memberToRemove, setMemberToRemove] = useState<MemberRecord | null>(null);
  const [invitationToRevoke, setInvitationToRevoke] = useState<InvitationRecord | null>(null);
  const organizationForm = useForm<z.infer<typeof organizationSchema>>({
    resolver: zodResolver(organizationSchema),
    defaultValues: { name: "", slug: "" },
  });
  const inviteForm = useForm<z.infer<typeof inviteSchema>>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: "", role: "DEVELOPER" },
  });
  const { reset: resetOrganizationForm } = organizationForm;

  useEffect(() => {
    if (organizationQuery.data) resetOrganizationForm(organizationQuery.data);
  }, [organizationQuery.data, resetOrganizationForm]);

  const saveOrganization = useMutation({
    mutationFn: updateOrganization,
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: queryKeys.organization }); },
  });
  const inviteMember = useMutation({
    mutationFn: createInvitation,
    onSuccess: async (created) => {
      setInvitationUrl(`${window.location.origin}/accept-invitation?token=${encodeURIComponent(created.token)}`);
      setCopyMessage(null);
      setEmailedTo(created.emailSent ? created.email : null);
      inviteForm.reset({ email: "", role: "DEVELOPER" });
      await queryClient.invalidateQueries({ queryKey: queryKeys.invitations });
    },
  });
  const changeRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: "ADMIN" | "DEVELOPER" | "VIEWER" }) => updateMemberRole(id, role),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: queryKeys.members }); },
  });
  const deleteMember = useMutation({
    mutationFn: removeMember,
    onSuccess: async () => {
      setMemberToRemove(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.members });
    },
  });
  const deleteInvitation = useMutation({
    mutationFn: revokeInvitation,
    onSuccess: async () => {
      setInvitationToRevoke(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.invitations });
    },
  });

  if (organizationQuery.isPending || membersQuery.isPending || invitationsQuery.isPending) {
    return <div className="page-stack"><div className="dashboard-loading" role="status">Loading workspace settings…</div></div>;
  }
  if (organizationQuery.isError || membersQuery.isError || invitationsQuery.isError) {
    const error = organizationQuery.error ?? membersQuery.error ?? invitationsQuery.error;
    return <div className="page-stack"><PageHeader title="Organization settings" /><QueryError message={error?.message ?? "Workspace settings are unavailable."} retry={() => {
      void organizationQuery.refetch(); void membersQuery.refetch(); void invitationsQuery.refetch();
    }} /></div>;
  }

  const activeInvitations = invitationsQuery.data.filter((invitation) => !invitation.acceptedAt && !invitation.revokedAt);

  return (
    <div className="page-stack">
      <PageHeader description="Manage your organization, member access, and invitations." eyebrow="WORKSPACE" title="Organization settings" />
      {saveOrganization.isSuccess ? <Notice variant="success">Organization details saved.</Notice> : null}
      <MutationError error={saveOrganization.error ?? inviteMember.error ?? changeRole.error ?? deleteMember.error ?? deleteInvitation.error} />
      <div className="settings-layout">
        <SettingsNavigation current="organization" />
        <div className="settings-content">
          <section className="settings-card">
            <div className="settings-card-header"><h2>General</h2><p>Update your organization name and workspace slug.</p></div>
            <form className="form-grid" noValidate onSubmit={organizationForm.handleSubmit((values) => saveOrganization.mutate(values))}>
              <div className="form-field">
                <label htmlFor="organization-name">Organization name</label>
                <input id="organization-name" {...organizationForm.register("name")} />
                <FieldError>{organizationForm.formState.errors.name?.message}</FieldError>
              </div>
              <div className="form-field">
                <label htmlFor="organization-slug">Workspace slug</label>
                <input id="organization-slug" {...organizationForm.register("slug")} />
                <FieldError>{organizationForm.formState.errors.slug?.message}</FieldError>
              </div>
              <div className="form-footer form-field-wide">
                <span className="form-footnote">Changes apply to this organization.</span>
                <button className="button button-primary" disabled={saveOrganization.isPending} type="submit">
                  {saveOrganization.isPending ? "Saving…" : "Save changes"}
                </button>
              </div>
            </form>
          </section>

          <section className="settings-card">
            <div className="settings-card-header"><h2>Members &amp; roles</h2><p>Manage organization access and role assignments.</p></div>
            <form className="inline-form invite-form" noValidate onSubmit={inviteForm.handleSubmit((values) => inviteMember.mutate(values))}>
              <div className="form-field">
                <label htmlFor="invite-email">Invite by email</label>
                <input autoComplete="off" id="invite-email" placeholder="teammate@example.com" type="email" {...inviteForm.register("email")} />
                <FieldError>{inviteForm.formState.errors.email?.message}</FieldError>
              </div>
              <div className="form-field invite-role-field">
                <label htmlFor="invite-role">Role</label>
                <select id="invite-role" {...inviteForm.register("role")}>
                  <option value="ADMIN">Admin</option><option value="DEVELOPER">Developer</option><option value="VIEWER">Viewer</option>
                </select>
              </div>
              <button className="button button-primary" disabled={inviteMember.isPending} type="submit">
                <UserPlus size={14} /> {inviteMember.isPending ? "Creating…" : "Create invitation"}
              </button>
            </form>
            {invitationUrl ? (
              <div className="copy-key-box">
                <div><strong>Invitation link</strong><br /><code>{invitationUrl}</code><p className="form-help">{emailedTo ? `We emailed this one-time link to ${emailedTo}.` : "Share this one-time link with the invitee. No email was sent."}</p></div>
                <button className="button button-secondary" onClick={async () => {
                  try { await navigator.clipboard.writeText(invitationUrl); setCopyMessage("Invitation link copied."); }
                  catch { setCopyMessage("Clipboard access was denied. Select and copy the link manually."); }
                }} type="button"><Copy size={14} /> Copy</button>
              </div>
            ) : null}
            {copyMessage ? <p aria-live="polite" className="form-help">{copyMessage}</p> : null}
            <div className="member-list">
              {membersQuery.data.map((member) => (
                <div className="member-row" key={member.id}>
                  <div className="member-identity">
                    <span className="member-avatar">{member.name.slice(0, 1).toUpperCase()}</span>
                    <div><strong>{member.name}</strong><span>{member.email}</span></div>
                  </div>
                  {member.role === "OWNER" ? <span className="role-owner">{roleLabels[member.role]}</span> : (
                    <select aria-label={`Role for ${member.email}`} disabled={changeRole.isPending} onChange={(event) => {
                      const role = event.target.value;
                      if (role === "ADMIN" || role === "DEVELOPER" || role === "VIEWER") changeRole.mutate({ id: member.id, role });
                    }} value={member.role}>
                      <option value="ADMIN">Admin</option><option value="DEVELOPER">Developer</option><option value="VIEWER">Viewer</option>
                    </select>
                  )}
                  <span className="member-status">{member.status}</span>
                  {member.role !== "OWNER" ? (
                    <button aria-label={`Remove ${member.email}`} className="icon-button table-action" onClick={() => setMemberToRemove(member)} type="button"><Trash2 size={14} /></button>
                  ) : <span aria-hidden="true" />}
                </div>
              ))}
            </div>
            {activeInvitations.length > 0 ? (
              <div className="member-list invitation-list">
                {activeInvitations.map((invitation) => (
                  <div className="member-row" key={invitation.id}>
                    <div className="member-identity"><span className="member-avatar"><UserPlus size={15} /></span>
                      <div><strong>{invitation.email}</strong><span>Invited · expires {new Date(invitation.expiresAt).toLocaleDateString()}</span></div>
                    </div>
                    <span className="role-owner">{roleLabels[invitation.role]}</span><span className="member-status">Pending</span>
                    <button aria-label={`Revoke invitation for ${invitation.email}`} className="icon-button table-action" onClick={() => setInvitationToRevoke(invitation)} type="button"><Trash2 size={14} /></button>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="role-summary"><Shield size={15} /><span><strong>Roles:</strong> Owner (full control), Admin (members and integrations), Developer (integrations and incidents), Viewer (read only).</span></div>
          </section>
        </div>
      </div>
      <ConfirmDialog confirmLabel="Remove member" description={`Remove ${memberToRemove?.email ?? "this member"} from the organization?`} destructive
        onCancel={() => setMemberToRemove(null)} onConfirm={() => memberToRemove && deleteMember.mutate(memberToRemove.id)}
        open={Boolean(memberToRemove)} title="Remove member" />
      <ConfirmDialog confirmLabel="Revoke invitation" description={`Revoke the invitation for ${invitationToRevoke?.email ?? "this member"}?`} destructive
        onCancel={() => setInvitationToRevoke(null)} onConfirm={() => invitationToRevoke && deleteInvitation.mutate(invitationToRevoke.id)}
        open={Boolean(invitationToRevoke)} title="Revoke invitation" />
    </div>
  );
}

export function ApiKeysPage() {
  const queryClient = useQueryClient();
  const keysQuery = useQuery({ queryKey: queryKeys.apiKeys, queryFn: fetchApiKeys });
  const [keyName, setKeyName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<string[]>(["events:write"]);
  const [lifetime, setLifetime] = useState<"never" | "30" | "90">("never");
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [keyToRevoke, setKeyToRevoke] = useState<ApiKeyRecord | null>(null);
  const [keyToRotate, setKeyToRotate] = useState<ApiKeyRecord | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const createKey = useMutation({
    mutationFn: createApiKey,
    onSuccess: async (created) => {
      setGeneratedKey(created.key);
      setKeyName("");
      setCopyMessage(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.apiKeys });
    },
  });
  const rotateKey = useMutation({
    mutationFn: rotateApiKey,
    onSuccess: async (created) => {
      setGeneratedKey(created.key);
      setCopyMessage(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.apiKeys });
    },
    onSettled: () => setKeyToRotate(null),
  });
  const deleteKey = useMutation({
    mutationFn: revokeApiKey,
    onSuccess: async () => {
      setKeyToRevoke(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.apiKeys });
    },
  });

  function toggleScope(scope: string) {
    setSelectedScopes((current) => current.includes(scope) ? current.filter((value) => value !== scope) : [...current, scope]);
  }

  if (keysQuery.isPending) return <div className="page-stack"><div className="dashboard-loading" role="status">Loading API keys…</div></div>;
  if (keysQuery.isError) return <div className="page-stack"><PageHeader title="API keys" /><QueryError message={keysQuery.error.message} retry={() => void keysQuery.refetch()} /></div>;

  return (
    <div className="page-stack">
      <PageHeader description="Create and revoke credentials used to access the Integris APIs." eyebrow="DEVELOPER TOOLS" title="API keys" />
      <Notice title="Treat keys like passwords" variant="warning">A new key is shown only once. Copy and store it securely; Integris stores only its hash.</Notice>
      <MutationError error={createKey.error ?? rotateKey.error ?? deleteKey.error} />
      <div className="settings-layout">
        <SettingsNavigation current="api-keys" />
        <div className="settings-content">
          <section className="settings-card">
            <div className="settings-card-header"><h2>Create an API key</h2><p>Grant only the scopes required by your integration.</p></div>
            <div className="key-create-form">
              <div className="form-field"><label htmlFor="key-name">Key name</label><input id="key-name" maxLength={50} onChange={(event) => setKeyName(event.target.value)} placeholder="e.g. Production telemetry" value={keyName} /></div>
              <fieldset className="scope-fieldset"><legend>Scopes</legend>
                {["events:write", "integrations:read"].map((scope) => (
                  <label className="checkbox-label" key={scope}><input checked={selectedScopes.includes(scope)} onChange={() => toggleScope(scope)} type="checkbox" /><span>{scope}</span></label>
                ))}
              </fieldset>
              <div className="form-field"><label htmlFor="key-expiration">Expiration</label>
                <select id="key-expiration" onChange={(event) => {
                  if (event.target.value === "never" || event.target.value === "30" || event.target.value === "90") setLifetime(event.target.value);
                }} value={lifetime}><option value="30">30 days</option><option value="90">90 days</option><option value="never">Never</option></select>
              </div>
              <button className="button button-primary" disabled={createKey.isPending || keyName.trim().length < 2 || selectedScopes.length === 0} onClick={() => createKey.mutate({
                name: keyName.trim(), scopes: selectedScopes, ...(lifetime === "never" ? {} : { expiresInDays: Number(lifetime) as 30 | 90 }),
              })} type="button"><Plus size={14} /> {createKey.isPending ? "Creating…" : "Create API key"}</button>
            </div>
            {generatedKey ? (
              <div className="copy-key-box"><div><strong>Copy this key now</strong><br /><code>{generatedKey}</code></div>
                <button className="button button-secondary" onClick={async () => {
                  try { await navigator.clipboard.writeText(generatedKey); setCopyMessage("API key copied."); }
                  catch { setCopyMessage("Clipboard access was denied. Select and copy the key manually."); }
                }} type="button"><Copy size={14} /> Copy</button>
              </div>
            ) : null}
            {copyMessage ? <p aria-live="polite" className="form-help">{copyMessage}</p> : null}
          </section>
          <section className="settings-card">
            <div className="settings-card-header"><h2>API keys</h2><p>Revoked and expired keys remain listed for auditability.</p></div>
            {keysQuery.data.length ? <div className="api-key-list">
              {keysQuery.data.map((key) => {
                return <div className="api-key-row" key={key.id}>
                  <div className="api-key-main"><strong>{key.name}</strong><code>{key.prefix}…</code>
                    <span className="api-key-scopes">{key.scopes.join(" · ")}</span>
                    <span className="api-key-scopes">{key.expiresAt ? `Expires ${new Date(key.expiresAt).toLocaleDateString()}` : "No expiration"}</span>
                    {key.lastUsedAt ? <span className="api-key-scopes">Last used {new Date(key.lastUsedAt).toLocaleString()}</span> : null}
                  </div>
                  <span className="api-key-meta">{new Date(key.createdAt).toLocaleDateString()}</span>
                  <span className={`api-key-meta ${key.revokedAt ? "key-revoked" : ""}`}>{key.revokedAt ? "Revoked" : "Not revoked"}</span>
                  {!key.revokedAt && !key.rotatedAt && (!key.expiresAt || new Date(key.expiresAt) > new Date()) ? (
                    <button aria-label={`Rotate ${key.name}`} className="button button-secondary" disabled={rotateKey.isPending} onClick={() => setKeyToRotate(key)} type="button">Rotate</button>
                  ) : <span className="api-key-meta">{key.rotatedAt ? "Rotated" : ""}</span>}
                  {key.revokedAt ? <span aria-hidden="true" className="icon-button"><Shield size={15} /></span> : (
                    <button aria-label={`Revoke ${key.name}`} className="icon-button table-action" onClick={() => setKeyToRevoke(key)} type="button"><Trash2 size={15} /></button>
                  )}
                </div>;
              })}
            </div> : <EmptyState description="Create a server-side API key to ingest telemetry or read integrations." icon={<KeyRound size={20} />} title="No API keys yet" />}
          </section>
          <Link className="text-link" href="/docs">Read API documentation <ArrowUpRight size={14} /></Link>
        </div>
      </div>
      <ConfirmDialog confirmLabel="Rotate key" description={`Create a new key to replace ${keyToRotate?.name ?? "this API key"}? The old key keeps working for up to 24 hours.`}
        onCancel={() => setKeyToRotate(null)} onConfirm={() => keyToRotate && !rotateKey.isPending && rotateKey.mutate(keyToRotate.id)}
        open={Boolean(keyToRotate)} title="Rotate API key" />
      <ConfirmDialog confirmLabel="Revoke key" description={`Revoke ${keyToRevoke?.name ?? "this API key"}? Applications using it will no longer be able to authenticate.`} destructive
        onCancel={() => setKeyToRevoke(null)} onConfirm={() => keyToRevoke && deleteKey.mutate(keyToRevoke.id)}
        open={Boolean(keyToRevoke)} title="Revoke API key" />
    </div>
  );
}

export function ProfilePage() {
  const queryClient = useQueryClient();
  const profileQuery = useQuery({ queryKey: queryKeys.profile, queryFn: fetchProfile });
  const form = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: "", email: "" },
  });
  const saveProfile = useMutation({
    mutationFn: updateProfile,
    onSuccess: async (profile) => {
      form.reset(profile);
      await queryClient.invalidateQueries({ queryKey: queryKeys.profile });
    },
  });
  useEffect(() => { if (profileQuery.data) form.reset(profileQuery.data); }, [form, profileQuery.data]);

  if (profileQuery.isPending) return <div className="page-stack"><div className="dashboard-loading" role="status">Loading profile…</div></div>;
  if (profileQuery.isError) return <div className="page-stack"><PageHeader title="My profile" /><QueryError message={profileQuery.error.message} retry={() => void profileQuery.refetch()} /></div>;
  const profile = profileQuery.data;

  return (
    <div className="page-stack">
      <PageHeader description="Manage the personal details associated with your account." eyebrow="ACCOUNT" title="My profile" />
      <MutationError error={saveProfile.error} />
      {saveProfile.isSuccess ? <Notice variant="success">Profile saved.</Notice> : null}
      <div className="settings-layout">
        <SettingsNavigation current="profile" />
        <div className="settings-content">
        <section className="settings-card">
          <div className="profile-summary"><span className="profile-avatar-large">{profile.name.slice(0, 1).toUpperCase()}</span><div><h2>{profile.name}</h2><p>{profile.email}</p></div></div>
          <form className="form-grid" noValidate onSubmit={form.handleSubmit((values) => saveProfile.mutate(values))}>
            <div className="form-field"><label htmlFor="profile-name">Full name</label><input autoComplete="name" id="profile-name" {...form.register("name")} /><FieldError>{form.formState.errors.name?.message}</FieldError></div>
            <div className="form-field"><label htmlFor="profile-email">Email address</label><input autoComplete="email" id="profile-email" type="email" {...form.register("email")} /><FieldError>{form.formState.errors.email?.message}</FieldError></div>
            <div className="form-footer form-field-wide"><span className="form-footnote">Password and authentication settings are managed separately.</span><button className="button button-primary" disabled={saveProfile.isPending} type="submit">{saveProfile.isPending ? "Saving…" : "Save profile"}</button></div>
          </form>
        </section>
        <TwoFactorCard />
        </div>
      </div>
    </div>
  );
}

export function SchemaHistoryPage() {
  const historyQuery = useQuery({ queryKey: queryKeys.schemaHistory, queryFn: fetchSchemaHistory });
  if (historyQuery.isPending) return <div className="page-stack"><div className="dashboard-loading" role="status">Loading schema history…</div></div>;
  if (historyQuery.isError) return <div className="page-stack"><PageHeader description="Review integration configuration version history." eyebrow="INTEGRATIONS" title="Schema history" /><QueryError message={historyQuery.error.message} retry={() => void historyQuery.refetch()} /></div>;
  return (
    <div className="page-stack">
      <PageHeader description="See how API responses have changed, and how your integration settings have." eyebrow="INTEGRATIONS" title="Schema history" />
      <ResponseVersions />
      <section className="settings-card">
        <div className="settings-card-header"><h2>Integration settings</h2><p>Snapshots saved each time a configuration changes.</p></div>
        {historyQuery.data.length ? <div className="incident-rows">
          {historyQuery.data.map((entry) => (
            <article className="incident-row schema-history-row" key={entry.id}>
              <Clock3 aria-hidden="true" size={18} />
              <div className="incident-row-main"><div className="incident-row-title"><h2>{entry.integration.name}</h2><span className="code-chip">Version {entry.version}</span></div>
                <div className="incident-row-meta"><span>Configuration snapshot</span><i /><span>{new Date(entry.updatedAt).toLocaleString()}</span></div>
              </div>
              <Link className="button button-secondary" href={`/integrations/${entry.integrationId}`}>View integration <ArrowUpRight size={14} /></Link>
            </article>
          ))}
        </div> : <EmptyState description="Integration configuration snapshots will appear here after changes are saved." icon={<Clock3 size={20} />} title="No configuration history yet" />}
      </section>
    </div>
  );
}
