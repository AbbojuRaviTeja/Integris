"use client";

import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Blocks,
  BookOpen,
  Box,
  CircleHelp,
  Command,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Settings,
  UserRound,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { BackendStatus } from "@/components/backend-status";
import { useWorkspacePreferences } from "@/components/workspace-preferences";
import { EmptyState, Notice } from "@/components/ui";
import { ApiRequestError, fetchAuthSession } from "@/lib/api-client";

const navigation = [
  { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
  { label: "Integrations", href: "/integrations", icon: Blocks },
  { label: "Incidents", href: "/incidents", icon: AlertTriangle },
  { label: "Analytics", href: "/analytics", icon: BarChart3 },
  { label: "Schema history", href: "/schema-history", icon: BookOpen },
];

const publicPaths = ["/", "/features", "/pricing", "/docs", "/login", "/register", "/accept-invitation"];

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
          <Link href="/features" onClick={() => setMenuOpen(false)}>
            Features
          </Link>
          <Link href="/pricing" onClick={() => setMenuOpen(false)}>
            Pricing
          </Link>
          <Link href="/docs" onClick={() => setMenuOpen(false)}>
            Documentation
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
      <footer className="public-footer">
        <span>Integris AI</span>
        <span>Integration failure intelligence · Product preview</span>
      </footer>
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

  const pageTitle =
    pathname === "/dashboard"
      ? "Overview"
      : pathname.startsWith("/integrations")
        ? "Integrations"
        : pathname.startsWith("/incidents")
          ? "Incidents"
          : pathname.startsWith("/settings")
            ? "Settings"
            : pathname.startsWith("/profile")
              ? "Profile"
              : pathname === "/analytics"
                ? "Analytics"
              : pathname === "/failed-events"
                ? "Failed events"
              : "Schema history";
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

        <Link className="workspace-switcher" href="/settings">
          <span className="workspace-avatar">
            {session.organization.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="workspace-copy">
            <strong>{session.organization.name}</strong>
            <span>{session.organization.slug}</span>
          </span>
          <Command aria-hidden="true" className="workspace-menu-icon" size={15} />
        </Link>

        <div className="nav-section-label">WORKSPACE</div>
        <nav aria-label="Workspace navigation" className="side-nav">
          {navigation.map(({ label, href, icon: Icon }) => {
            const active =
              pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`nav-link ${active ? "nav-link-active" : ""}`}
                href={href}
                key={href}
                onClick={() => setMobileMenuOpen(false)}
              >
                <Icon aria-hidden="true" size={17} strokeWidth={1.9} />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="nav-section-label tools-label">DEVELOPER TOOLS</div>
        <nav aria-label="Developer tools" className="side-nav">
          <Link
            aria-current={pathname === "/failed-events" ? "page" : undefined}
            className={`nav-link ${pathname === "/failed-events" ? "nav-link-active" : ""}`}
            href="/failed-events"
            onClick={() => setMobileMenuOpen(false)}
          >
            <Inbox aria-hidden="true" size={17} strokeWidth={1.9} />
            <span>Failed events</span>
          </Link>
          <Link
            aria-current={pathname.startsWith("/settings/api-keys") ? "page" : undefined}
            className={`nav-link ${pathname.startsWith("/settings/api-keys") ? "nav-link-active" : ""}`}
            href="/settings/api-keys"
            onClick={() => setMobileMenuOpen(false)}
          >
            <Box aria-hidden="true" size={17} strokeWidth={1.9} />
            <span>API keys</span>
          </Link>
          <Link
            className={`nav-link ${pathname.startsWith("/settings") && !pathname.startsWith("/settings/api-keys") ? "nav-link-active" : ""}`}
            href="/settings"
            onClick={() => setMobileMenuOpen(false)}
          >
            <Settings aria-hidden="true" size={17} strokeWidth={1.9} />
            <span>Organization</span>
          </Link>
          <Link
            className={`nav-link ${pathname.startsWith("/profile") ? "nav-link-active" : ""}`}
            href="/profile"
            onClick={() => setMobileMenuOpen(false)}
          >
            <UserRound aria-hidden="true" size={17} strokeWidth={1.9} />
            <span>My profile</span>
          </Link>
        </nav>

        <div className="sidebar-bottom">
          <div className="plan-card">
            <div className="plan-card-icon">
              <Activity size={15} />
            </div>
            <strong>Workspace data</strong>
            <span>Metrics and configuration are loaded from your organization.</span>
          </div>
          <div className="sidebar-links">
            <Link className="sidebar-help" href="/docs">
              <CircleHelp size={16} />
              Help &amp; documentation
              <ArrowUpRight size={13} />
            </Link>
            <Link className="profile-button" href="/profile">
              <span className="profile-avatar">{session.user.name.slice(0, 1).toUpperCase()}</span>
              <span className="profile-copy">
                <strong>{session.user.name}</strong>
                <span>{session.user.email}</span>
              </span>
              <Settings aria-hidden="true" size={16} />
            </Link>
            <button
              className="sidebar-logout"
              disabled={logoutMutation.isPending}
              onClick={() => logoutMutation.mutate()}
              type="button"
            >
              <LogOut size={15} />
              {logoutMutation.isPending ? "Signing out…" : "Sign out"}
            </button>
          </div>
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
            {mobileMenuOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
          <div className="breadcrumb">
            <span>{session.organization.name}</span>
            <span className="breadcrumb-separator">/</span>
            <span className="breadcrumb-current">{pageTitle}</span>
          </div>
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
            <Link
              aria-label="Add an integration"
              className="button button-primary topbar-add"
              href="/integrations/new"
            >
              <Plus size={16} />
              <span>Add integration</span>
            </Link>
          </div>
        </header>
        <main className="main-content">
          {logoutMutation.isError ? (
            <Notice title="Sign out failed" variant="error">
              {logoutMutation.error.message}
            </Notice>
          ) : null}
          {children}
        </main>
      </div>
    </div>
  );
}
