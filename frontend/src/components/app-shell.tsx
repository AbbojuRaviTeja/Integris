"use client";

import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Blocks,
  Box,
  CircleHelp,
  Command,
  LayoutDashboard,
  Menu,
  Plus,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

const navigation = [
  { label: "Overview", href: "/", icon: LayoutDashboard },
  { label: "Integrations", href: "/integrations", icon: Blocks },
  { label: "Incidents", href: "/incidents", icon: AlertTriangle },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="app-frame">
      {mobileMenuOpen && (
        <button
          aria-label="Close navigation menu"
          className="mobile-backdrop"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}
      <aside className={`sidebar ${mobileMenuOpen ? "sidebar-open" : ""}`}>
        <div className="brand-row">
          <div className="brand-symbol">
            <Activity size={19} strokeWidth={2.5} />
          </div>
          <span className="brand-name">integris</span>
          <button
            aria-label="Close navigation menu"
            className="icon-button mobile-close"
            onClick={() => setMobileMenuOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <button className="workspace-switcher">
          <span className="workspace-avatar">A</span>
          <span className="workspace-copy">
            <strong>Acme, Inc.</strong>
            <span>Free workspace</span>
          </span>
          <Command className="workspace-menu-icon" size={15} />
        </button>

        <div className="nav-section-label">WORKSPACE</div>
        <nav aria-label="Main navigation" className="side-nav">
          {navigation.map(({ label, href, icon: Icon }) => {
            const active = pathname === href || (href !== "/" && pathname.startsWith(href));
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`nav-link ${active ? "nav-link-active" : ""}`}
                href={href}
                key={href}
                onClick={() => setMobileMenuOpen(false)}
              >
                <Icon size={17} strokeWidth={1.9} />
                <span>{label}</span>
                {label === "Incidents" && <span className="nav-count">2</span>}
              </Link>
            );
          })}
        </nav>

        <div className="nav-section-label tools-label">DEVELOPER TOOLS</div>
        <div className="side-nav">
          <div className="nav-link nav-link-muted" aria-disabled="true">
            <Box size={17} strokeWidth={1.9} />
            <span>API keys</span>
            <span className="soon-label">SOON</span>
          </div>
          <div className="nav-link nav-link-muted" aria-disabled="true">
            <ShieldCheck size={17} strokeWidth={1.9} />
            <span>Audit log</span>
            <span className="soon-label">SOON</span>
          </div>
        </div>

        <div className="sidebar-bottom">
          <div className="plan-card">
            <div className="plan-card-icon">
              <Activity size={15} />
            </div>
            <strong>Make integrations reliable</strong>
            <span>Connect your first API to get started.</span>
            <Link href="/integrations" className="plan-card-link">
              View integrations <ArrowUpRight size={14} />
            </Link>
          </div>
          <div className="sidebar-links">
            <a href="mailto:support@integris.ai" className="sidebar-help">
              <CircleHelp size={16} />
              Help &amp; support
              <ArrowUpRight size={13} />
            </a>
            <button className="profile-button">
              <span className="profile-avatar">RT</span>
              <span className="profile-copy">
                <strong>Ravi Teja</strong>
                <span>Owner</span>
              </span>
              <Settings size={16} />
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
          >
            {mobileMenuOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
          <div className="breadcrumb">
            <span>Acme, Inc.</span>
            <span className="breadcrumb-separator">/</span>
            <span className="breadcrumb-current">
              {pathname === "/"
                ? "Overview"
                : pathname.startsWith("/integrations")
                  ? "Integrations"
                  : "Incidents"}
            </span>
          </div>
          <div className="topbar-actions">
            <span className="environment-pill">
              <span className="environment-dot" />
              Production
            </span>
            <Link
              aria-label="Add an integration"
              className="button button-primary topbar-add"
              href="/integrations"
            >
              <Plus size={16} />
              <span>Add integration</span>
            </Link>
          </div>
        </header>
        <main className="main-content">{children}</main>
      </div>
    </div>
  );
}
