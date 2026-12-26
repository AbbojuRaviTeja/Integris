"use client";

import {
  Activity,
  AlertTriangle,
  BarChart3,
  Blocks,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { VerifyEmailBanner } from "@/components/verify-email-banner";
import { BackendStatus } from "@/components/backend-status";
import { useWorkspacePreferences } from "@/components/workspace-preferences";
import { EmptyState, Notice } from "@/components/ui";
import { ApiRequestError, fetchAuthSession } from "@/lib/api-client";

const navigation = [
  { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
  { label: "Integrations", href: "/integrations", icon: Blocks },
  { label: "Incidents", href: "/incidents", icon: AlertTriangle },
  { label: "Analytics", href: "/analytics", icon: BarChart3 },
  { label: "Settings", href: "/settings", icon: Settings },
];

// Pages that live under Settings but have their own address.
const settingsPaths = ["/settings", "/profile", "/failed-events", "/schema-history"];

const publicPaths = ["/", "/features", "/pricing", "/docs", "/login", "/register", "/accept-invitation", "/forgot-password", "/reset-password", "/verify-email"];

function PublicShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="public-shell">
      <header className="public-header">
        <Link aria-label="Integris home" className="public-brand" href="/">
          <span className="brand-symbol">
            <Activity size={18} strokeWidth={2.5} />
          </span>
          <span className="brand-name">integris</span>
        </Link>
        <button
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          className="icon-button public-menu-button"
          onClick={() => setMenuOpen((open) => !open)}
          type="button"
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <nav
          aria-label="Main navigation"
          className={`public-nav ${menuOpen ? "public-nav-open" : ""}`}
        >
          <Link href="/docs" onClick={() => setMenuOpen(false)}>
            Docs
          </Link>
          <Link className="public-login-link" href="/login" onClick={() => setMenuOpen(false)}>
            Sign in
          </Link>
          <Link
            className="button button-primary"
            href="/register"
            onClick={() => setMenuOpen(false)}
          >
            Get started
          </Link>
        </nav>
      </header>
      {children}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { environment, setEnvironment } = useWorkspacePreferences();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const router = useRouter();
  const queryClient = useQueryClient();
  const isPublicPage = publicPaths.includes(pathname);
  const sessionQuery = useQuery({
    queryKey: ["auth-session"],
    queryFn: fetchAuthSession,
    enabled: !isPublicPage,
    retry: false,
    staleTime: 60_000,
  });
  const logoutMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) {
        throw new Error("Could not sign out. Please try again.");
      }
    },
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["auth-session"] });
      queryClient.removeQueries({ queryKey: ["dashboard-summary"] });
      router.replace("/login");
    },
  });

  useEffect(() => {
    if (
      !isPublicPage &&
      sessionQuery.error instanceof ApiRequestError &&
      sessionQuery.error.status === 401
    ) {
      router.replace("/login");
    }
  }, [isPublicPage, router, sessionQuery.error]);

  if (isPublicPage) {
    return <PublicShell>{children}</PublicShell>;
  }

  if (sessionQuery.isPending) {
    return (
      <div className="session-check-screen">
        <div className="session-check-card">
          <div className="session-check-loading">
            <span className="loading-spinner" /> Checking your workspace session…
          </div>
        </div>
      </div>
    );
  }

  if (sessionQuery.isError) {
    if (sessionQuery.error instanceof ApiRequestError && sessionQuery.error.status === 401) {
      return (
        <div className="session-check-screen">
          <div className="session-check-card">
            <Notice title="Sign-in required" variant="warning">
              Your session is missing or expired. Redirecting to sign in…
            </Notice>
          </div>
        </div>
      );
    }
    return (
      <div className="session-check-screen">
        <div className="session-check-card">
          <EmptyState
            action={
              <button
                className="button button-secondary"
                onClick={() => void sessionQuery.refetch()}
                type="button"
              >
                Retry
              </button>
            }
            description={sessionQuery.error.message}
            title="Workspace session unavailable"
          />
        </div>
      </div>
    );
  }

  const session = sessionQuery.data;
  if (!session) {
    return (
      <div className="session-check-screen">
        <div className="session-check-card">
          <Notice title="Workspace session unavailable" variant="error">
            Sign in again to continue.
          </Notice>
        </div>
      </div>
    );
  }

  const isActive = (href: string) =>
    href === "/settings"
      ? settingsPaths.some((path) => pathname === path || pathname.startsWith(`${path}/`))
      : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="app-frame">
      {mobileMenuOpen ? (
        <button
          aria-label="Close navigation menu"
          className="mobile-backdrop"
          onClick={() => setMobileMenuOpen(false)}
          type="button"
        />
      ) : null}
      <aside className={`sidebar ${mobileMenuOpen ? "sidebar-open" : ""}`}>
        <div className="brand-row">
          <Link aria-label="Integris dashboard" className="brand-lockup" href="/dashboard">
            <span className="brand-symbol">
              <Activity size={19} strokeWidth={2.5} />
            </span>
            <span className="brand-name">integris</span>
          </Link>
          <button
            aria-label="Close navigation menu"
            className="icon-button mobile-close"
            onClick={() => setMobileMenuOpen(false)}
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        <nav aria-label="Workspace navigation" className="side-nav">
          {navigation.map(({ label, href, icon: Icon }) => (
            <Link
              aria-current={isActive(href) ? "page" : undefined}
              className={`nav-link ${isActive(href) ? "nav-link-active" : ""}`}
              href={href}
              key={href}
              onClick={() => setMobileMenuOpen(false)}
            >
              <Icon aria-hidden="true" size={18} strokeWidth={1.9} />
              <span>{label}</span>
            </Link>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <Link className="sidebar-help" href="/docs">
            Help and docs
          </Link>
          <Link
            className="profile-button"
            href="/profile"
            onClick={() => setMobileMenuOpen(false)}
            title={session.user.email}
          >
            <span className="profile-avatar">{session.user.name.slice(0, 1).toUpperCase()}</span>
            <span className="profile-copy">
              <strong>{session.user.name}</strong>
              <span>{session.user.email}</span>
            </span>
          </Link>
          <button
            className="sidebar-logout"
            disabled={logoutMutation.isPending}
            onClick={() => logoutMutation.mutate()}
            type="button"
          >
            <LogOut size={16} />
            {logoutMutation.isPending ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </aside>

      <div className="content-column">
        <header className="topbar">
          <button
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            className="icon-button mobile-menu"
            onClick={() => setMobileMenuOpen((open) => !open)}
            type="button"
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <span className="topbar-workspace">{session.organization.name}</span>
          <div className="topbar-actions">
            <BackendStatus />
            <label className="environment-pill">
              <span className="environment-dot" />
              <span className="sr-only">Environment filter</span>
              <select
                aria-label="Select environment filter"
                onChange={(event) => setEnvironment(event.target.value as typeof environment)}
                value={environment}
              >
                <option value="Development">Development</option>
                <option value="Staging">Staging</option>
                <option value="Production">Production</option>
              </select>
            </label>
          </div>
        </header>
        <main className="main-content">
          {logoutMutation.isError ? (
            <Notice title="Sign out failed" variant="error">
              {logoutMutation.error.message}
            </Notice>
          ) : null}
          {session.user.emailVerified === false ? <VerifyEmailBanner /> : null}
          {children}
        </main>
      </div>
    </div>
  );
}
