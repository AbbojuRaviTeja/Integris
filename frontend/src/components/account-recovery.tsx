"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Notice } from "@/components/ui";

async function post(path: string, body: unknown): Promise<void> {
  const response = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let message = "That did not work. Try again.";
    try {
      const payload: unknown = await response.json();
      if (typeof payload === "object" && payload !== null && "message" in payload) {
        if (typeof payload.message === "string") message = payload.message;
      }
    } catch {
      // Keep the general message.
    }
    throw new Error(message);
  }
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="auth-layout">
      <section className="auth-card">
        <h1>{title}</h1>
        {children}
        <div className="auth-switch">
          <Link href="/login">Back to sign in</Link>
        </div>
      </section>
    </main>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setState("sending");
    try {
      await post("forgot-password", { email: email.trim() });
      setState("sent");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not work.");
      setState("error");
    }
  }

  return (
    <Card title="Reset your password">
      {state === "sent" ? (
        <Notice variant="success">
          If an account uses {email.trim()}, an email with a reset link is on its way. The link
          works once and expires in one hour.
        </Notice>
      ) : (
        <>
          <p>Enter your email address and we will send you a link to choose a new password.</p>
          {state === "error" ? <Notice variant="error">{error}</Notice> : null}
          <form className="auth-form" onSubmit={submit}>
            <div className="form-field">
              <label htmlFor="forgot-email">Email address</label>
              <input
                autoComplete="email"
                id="forgot-email"
                onChange={(event) => setEmail(event.target.value)}
                required
                type="email"
                value={email}
              />
            </div>
            <button className="button button-primary auth-submit" disabled={state === "sending"} type="submit">
              {state === "sending" ? "Sending…" : "Send reset link"}
            </button>
          </form>
        </>
      )}
    </Card>
  );
}

function ResetPasswordForm() {
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 12) {
      setError("Use at least 12 characters.");
      setState("error");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      setState("error");
      return;
    }
    setState("saving");
    try {
      await post("reset-password", { token, password });
      setState("done");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not work.");
      setState("error");
    }
  }

  if (!token) {
    return (
      <Notice variant="error">
        This link is incomplete. <Link href="/forgot-password">Ask for a new one.</Link>
      </Notice>
    );
  }
  if (state === "done") {
    return (
      <Notice variant="success">
        Your password was changed and every other sign-in was ended.{" "}
        <Link href="/login">Sign in</Link> with the new password.
      </Notice>
    );
  }
  return (
    <>
      {state === "error" ? <Notice variant="error">{error}</Notice> : null}
      <form className="auth-form" onSubmit={submit}>
        <div className="form-field">
          <label htmlFor="reset-password">New password</label>
          <input
            autoComplete="new-password"
            id="reset-password"
            onChange={(event) => setPassword(event.target.value)}
            required
            type="password"
            value={password}
          />
        </div>
        <div className="form-field">
          <label htmlFor="reset-confirm">Confirm new password</label>
          <input
            autoComplete="new-password"
            id="reset-confirm"
            onChange={(event) => setConfirm(event.target.value)}
            required
            type="password"
            value={confirm}
          />
        </div>
        <button className="button button-primary auth-submit" disabled={state === "saving"} type="submit">
          {state === "saving" ? "Saving…" : "Change password"}
        </button>
      </form>
    </>
  );
}

export function ResetPasswordPage() {
  return (
    <Card title="Choose a new password">
      <Suspense>
        <ResetPasswordForm />
      </Suspense>
    </Card>
  );
}

function VerifyEmail() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<"working" | "done" | "error">(token ? "working" : "error");
  const [error, setError] = useState(token ? "" : "This link is incomplete.");
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    post("verify-email", { token }).then(
      () => setState("done"),
      (caught: unknown) => {
        setError(caught instanceof Error ? caught.message : "That did not work.");
        setState("error");
      },
    );
  }, [token]);

  if (state === "working") return <p>Confirming your email address…</p>;
  if (state === "done") return <Notice variant="success">Your email address is confirmed.</Notice>;
  return <Notice variant="error">{error} You can ask for a new link from your profile.</Notice>;
}

export function VerifyEmailPage() {
  return (
    <Card title="Confirm your email">
      <Suspense>
        <VerifyEmail />
      </Suspense>
    </Card>
  );
}
