"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Notice } from "@/components/ui";
import { changePassword, signOutEverywhere } from "@/lib/product-api";

/** Change password and end every sign-in. Both send you back to sign in. */
export function SecurityCard() {
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [problem, setProblem] = useState("");
  const signedOut = () => router.replace("/login");

  const change = useMutation({
    mutationFn: () => changePassword(current, next),
    onSuccess: signedOut,
  });
  const everywhere = useMutation({ mutationFn: signOutEverywhere, onSuccess: signedOut });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (next.length < 12) {
      setProblem("Use at least 12 characters for the new password.");
      return;
    }
    setProblem("");
    change.mutate();
  }
  const error = problem || change.error?.message || everywhere.error?.message;

  return (
    <section className="settings-card">
      <div className="settings-card-header">
        <h2>Password and sign-ins</h2>
      </div>
      {error ? <Notice variant="error">{error}</Notice> : null}
      <form className="form-grid" onSubmit={submit}>
        <div className="form-field">
          <label htmlFor="current-password">Password you use now</label>
          <input
            autoComplete="current-password"
            id="current-password"
            onChange={(event) => setCurrent(event.target.value)}
            required
            type="password"
            value={current}
          />
        </div>
        <div className="form-field">
          <label htmlFor="new-password">New password</label>
          <input
            autoComplete="new-password"
            id="new-password"
            onChange={(event) => setNext(event.target.value)}
            required
            type="password"
            value={next}
          />
        </div>
        <div className="form-footer form-field-wide">
          <button className="button button-primary" disabled={change.isPending} type="submit">
            {change.isPending ? "Saving…" : "Change password"}
          </button>
          <button
            className="button button-secondary"
            disabled={everywhere.isPending}
            onClick={() => everywhere.mutate()}
            type="button"
          >
            Sign out everywhere
          </button>
        </div>
      </form>
      <p>Changing your password or signing out everywhere ends every sign-in, including this one.</p>
    </section>
  );
}
