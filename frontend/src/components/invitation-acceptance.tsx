"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { acceptInvitation } from "@/lib/product-api";
import { ApiRequestError } from "@/lib/api-client";
import { Notice } from "@/components/ui";

export function InvitationAcceptance({ token }: { token: string | null }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const loginHref = useMemo(() => {
    const destination = `/accept-invitation${token ? `?token=${encodeURIComponent(token)}` : ""}`;
    return `/login?next=${encodeURIComponent(destination)}`;
  }, [token]);
  const mutation = useMutation({
    mutationFn: () => {
      if (!token) throw new Error("The invitation link is missing its token.");
      return acceptInvitation(token);
    },
    onSuccess: (session) => {
      queryClient.setQueryData(["auth-session"], session);
      void queryClient.invalidateQueries();
      router.replace("/dashboard");
    },
  });
  const needsLogin = mutation.error instanceof ApiRequestError && mutation.error.status === 401;

  return (
    <main className="auth-layout">
      <section className="auth-pitch">
        <span className="hero-eyebrow">Integris workspace</span>
        <h1>Join an organization</h1>
        <p>Accept an invitation to join the workspace you were invited to.</p>
        <Link className="button button-secondary" href="/">Return to Integris</Link>
      </section>
      <section className="auth-card">
        <h2>Accept invitation</h2>
        <p>Sign in with the email address that received this invitation.</p>
        {!token ? <Notice title="Invalid invitation link" variant="error">This invitation link is missing its token.</Notice> : null}
        {mutation.isError ? (
          <Notice title={needsLogin ? "Sign in required" : "Invitation could not be accepted"} variant="error">
            {needsLogin ? "Sign in with the invitee’s account, then return to this link." : mutation.error.message}
          </Notice>
        ) : null}
        {needsLogin ? <Link className="button button-secondary auth-submit" href={loginHref}>Sign in to continue</Link> : null}
        {!needsLogin ? (
          <button className="button button-primary auth-submit" disabled={!token || mutation.isPending} onClick={() => mutation.mutate()} type="button">
            {mutation.isPending ? "Accepting invitation…" : "Accept invitation"}
          </button>
        ) : null}
      </section>
    </main>
  );
}
