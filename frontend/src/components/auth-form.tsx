"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { authSessionSchema } from "@/lib/auth-contracts";
import { FieldError, Notice } from "@/components/ui";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(254),
  password: z.string().min(12, "Password must be at least 12 characters.").max(128),
  code: z.string().trim().max(32).optional(),
});

const registerSchema = z
  .object({
    name: z.string().trim().min(2, "Enter your name.").max(80),
    email: z.string().trim().email("Enter a valid email address.").max(254),
    password: z.string().min(12, "Use at least 12 characters.").max(128),
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

type LoginValues = z.infer<typeof loginSchema>;
type RegisterValues = z.infer<typeof registerSchema>;
type AuthMutationValues =
  | { mode: "login"; values: LoginValues }
  | { mode: "register"; values: RegisterValues };

function getErrorMessage(payload: unknown): string {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "message" in payload &&
    typeof payload.message === "string"
  ) {
    return payload.message;
  }
  return "The authentication request could not be completed.";
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const isRegister = mode === "register";
  const router = useRouter();
  const queryClient = useQueryClient();
  const login = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  const register = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: "", email: "", password: "", confirmPassword: "" },
  });
  // Set once the password is accepted and a second step is needed.
  const [needsCode, setNeedsCode] = useState(false);
  const authMutation = useMutation({
    mutationFn: async (input: AuthMutationValues) => {
      const body =
        input.mode === "register"
          ? {
              name: input.values.name,
              email: input.values.email,
              password: input.values.password,
            }
          : { ...input.values, code: input.values.code || undefined };
      const response = await fetch(`/api/auth/${input.mode}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new Error("The authentication service returned an unreadable response.");
      }
      if (!response.ok) {
        if (typeof payload === "object" && payload !== null && "twoFactorRequired" in payload) {
          setNeedsCode(true);
        }
        throw new Error(getErrorMessage(payload));
      }
      const parsed = authSessionSchema.safeParse(payload);
      if (!parsed.success) {
        throw new Error("The authentication service returned an invalid session.");
      }
      return parsed.data;
    },
    gcTime: 0,
    onSuccess: (session) => {
      queryClient.setQueryData(["auth-session"], session);
      login.reset();
      register.reset();
      const requestedNext = new URLSearchParams(window.location.search).get("next");
      const safeNext =
        requestedNext?.startsWith("/") && !requestedNext.startsWith("//") && !requestedNext.includes("\\")
          ? requestedNext
          : "/dashboard";
      router.replace(safeNext);
    },
  });

  return (
    <main className="auth-layout">
      <section className="auth-pitch">
        <span className="hero-eyebrow">Integris workspace</span>
        <h1>{isRegister ? "Create your workspace" : "Welcome back"}</h1>
        <p>
          {isRegister
            ? "Create a user account and a private workspace for your integrations."
            : "Sign in to view your organization’s API-backed dashboard."}
        </p>
        <Link className="button button-secondary" href="/">
          Return to Integris
        </Link>
      </section>
      <section className="auth-card">
        <h2>{isRegister ? "Create an account" : "Sign in"}</h2>
        <p>
          {isRegister
            ? "Your password is hashed by the API; browser storage receives only an HttpOnly session cookie."
            : "Your session is held in an HttpOnly cookie and is not exposed to browser JavaScript."}
        </p>
        {authMutation.isError ? (
          <Notice
            title={
              authMutation.error.message.startsWith("Enter the code")
                ? "Two-step verification"
                : "Authentication failed"
            }
            variant={authMutation.error.message.startsWith("Enter the code") ? "info" : "error"}
          >
            {authMutation.error.message}
          </Notice>
        ) : null}
        {isRegister ? (
          <form
            className="auth-form"
            noValidate
            onSubmit={register.handleSubmit((values) =>
              authMutation.mutate({ mode: "register", values }),
            )}
          >
            <div className="form-field">
              <label htmlFor="register-name">Full name</label>
              <input autoComplete="name" id="register-name" {...register.register("name")} />
              <FieldError>{register.formState.errors.name?.message}</FieldError>
            </div>
            <div className="form-field">
              <label htmlFor="register-email">Email address</label>
              <input
                autoComplete="email"
                id="register-email"
                type="email"
                {...register.register("email")}
              />
              <FieldError>{register.formState.errors.email?.message}</FieldError>
            </div>
            <div className="form-field">
              <label htmlFor="register-password">Password</label>
              <input
                autoComplete="new-password"
                id="register-password"
                type="password"
                {...register.register("password")}
              />
              <FieldError>{register.formState.errors.password?.message}</FieldError>
            </div>
            <div className="form-field">
              <label htmlFor="register-confirm-password">Confirm password</label>
              <input
                autoComplete="new-password"
                id="register-confirm-password"
                type="password"
                {...register.register("confirmPassword")}
              />
              <FieldError>{register.formState.errors.confirmPassword?.message}</FieldError>
            </div>
            <button
              className="button button-primary auth-submit"
              disabled={authMutation.isPending}
              type="submit"
            >
              {authMutation.isPending ? "Creating account…" : "Create account"}
            </button>
          </form>
        ) : (
          <form
            className="auth-form"
            noValidate
            onSubmit={login.handleSubmit((values) =>
              authMutation.mutate({ mode: "login", values }),
            )}
          >
            <div className="form-field">
              <label htmlFor="login-email">Email address</label>
              <input
                autoComplete="email"
                id="login-email"
                type="email"
                {...login.register("email")}
              />
              <FieldError>{login.formState.errors.email?.message}</FieldError>
            </div>
            <div className="form-field">
              <label htmlFor="login-password">Password</label>
              <input
                autoComplete="current-password"
                id="login-password"
                type="password"
                {...login.register("password")}
              />
              <FieldError>{login.formState.errors.password?.message}</FieldError>
            </div>
            {needsCode ? (
              <div className="form-field">
                <label htmlFor="login-code">Verification code</label>
                <input
                  autoComplete="one-time-code"
                  autoFocus
                  id="login-code"
                  maxLength={32}
                  placeholder="6-digit or recovery code"
                  {...login.register("code")}
                />
              </div>
            ) : null}
            <button
              className="button button-primary auth-submit"
              disabled={authMutation.isPending}
              type="submit"
            >
              {authMutation.isPending ? "Signing in…" : "Sign in"}
            </button>
          </form>
        )}
        <div className="auth-switch">
          {isRegister ? "Already have an account? " : "New to Integris? "}
          <Link href={isRegister ? "/login" : "/register"}>
            {isRegister ? "Sign in" : "Create an account"}
          </Link>
        </div>
      </section>
    </main>
  );
}
