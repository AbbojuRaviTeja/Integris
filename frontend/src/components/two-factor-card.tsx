"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toDataURL } from "qrcode";
import { useState, type FormEvent } from "react";
import { Notice } from "@/components/ui";
import {
  disableTwoFactor,
  enableTwoFactor,
  fetchTwoFactor,
  setupTwoFactor,
} from "@/lib/product-api";

/** Turns two-step verification on and off from the profile page. */
export function TwoFactorCard() {
  const queryClient = useQueryClient();
  const statusQuery = useQuery({ queryKey: ["two-factor"], queryFn: fetchTwoFactor });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["two-factor"] });

  const setup = useMutation({
    mutationFn: async () => {
      const result = await setupTwoFactor(password);
      // Drawn in the browser, so the secret is not sent to a QR code service.
      return { ...result, qrCode: await toDataURL(result.otpauthUrl, { margin: 1, width: 180 }) };
    },
    gcTime: 0,
    onSuccess: () => setPassword(""),
  });
  const enable = useMutation({
    mutationFn: () => enableTwoFactor(code),
    gcTime: 0,
    onSuccess: async (result) => {
      setRecoveryCodes(result.recoveryCodes);
      setCode("");
      setup.reset();
      await refresh();
    },
  });
  const disable = useMutation({
    mutationFn: () => disableTwoFactor(password, code),
    onSuccess: async () => {
      setPassword("");
      setCode("");
      setRecoveryCodes(null);
      await refresh();
    },
  });

  const submit = (action: () => void) => (event: FormEvent) => {
    event.preventDefault();
    action();
  };
  const error = statusQuery.error ?? setup.error ?? enable.error ?? disable.error;
  const enabled = statusQuery.data?.enabled;

  const passwordField = (
    <div className="form-field">
      <label htmlFor="two-factor-password">Current password</label>
      <input
        autoComplete="current-password"
        id="two-factor-password"
        onChange={(event) => setPassword(event.target.value)}
        type="password"
        value={password}
      />
    </div>
  );
  const codeField = (
    <div className="form-field">
      <label htmlFor="two-factor-code">Verification code</label>
      <input
        autoComplete="one-time-code"
        id="two-factor-code"
        maxLength={32}
        onChange={(event) => setCode(event.target.value)}
        value={code}
      />
    </div>
  );

  return (
    <section className="settings-card">
      <div className="settings-card-header">
        <h2>Two-step verification</h2>
        <p>Ask for a code from your phone when you sign in, so a stolen password is not enough.</p>
      </div>
      {error ? <Notice variant="error">{error.message}</Notice> : null}
      {recoveryCodes ? (
        <Notice title="Save your recovery codes now" variant="warning">
          Each works once if you lose your phone. They are not shown again.
          <span className="recovery-codes">
            {recoveryCodes.map((value) => (
              <code key={value}>{value}</code>
            ))}
          </span>
        </Notice>
      ) : null}

      {statusQuery.isPending ? <p className="form-help">Loading…</p> : null}

      {enabled === false && !setup.data ? (
        <form className="two-factor-form" onSubmit={submit(() => setup.mutate())}>
          {passwordField}
          <button
            className="button button-primary"
            disabled={!password || setup.isPending}
            type="submit"
          >
            Set up two-step verification
          </button>
        </form>
      ) : null}

      {enabled === false && setup.data ? (
        <form className="two-factor-form" onSubmit={submit(() => enable.mutate())}>
          <p className="form-help">
            Scan this with Google Authenticator, Microsoft Authenticator or a similar app, then
            enter the 6-digit code it shows.
          </p>
          {/* A generated data URL, which next/image cannot optimise. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="QR code for your authenticator app" height={180} src={setup.data.qrCode} width={180} />
          <p className="form-help">
            Can’t scan it? Enter this key: <code data-testid="two-factor-secret">{setup.data.secret}</code>
          </p>
          {codeField}
          <button
            className="button button-primary"
            disabled={!code || enable.isPending}
            type="submit"
          >
            Turn on
          </button>
        </form>
      ) : null}

      {enabled ? (
        <form className="two-factor-form" onSubmit={submit(() => disable.mutate())}>
          <p className="form-help">
            <strong>Two-step verification is on.</strong> {statusQuery.data?.recoveryCodesLeft}{" "}
            recovery codes left.
          </p>
          {passwordField}
          {codeField}
          <button
            className="button button-danger"
            disabled={!password || !code || disable.isPending}
            type="submit"
          >
            Turn off
          </button>
        </form>
      ) : null}
    </section>
  );
}
