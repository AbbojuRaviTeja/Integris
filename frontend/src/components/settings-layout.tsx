"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui";

const sections = [
  { label: "Organization", href: "/settings" },
  { label: "API keys", href: "/settings/api-keys" },
  { label: "Billing", href: "/settings/billing" },
  { label: "Notifications", href: "/settings/notifications" },
  { label: "Activity", href: "/settings/activity" },
  { label: "Failed events", href: "/failed-events" },
  { label: "Response changes", href: "/schema-history" },
  { label: "My profile", href: "/profile" },
];

/** A page under Settings: its title, the Settings menu, and its content. */
export function SettingsLayout({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  return (
    <div className="page-stack">
      <PageHeader title={title} {...(description ? { description } : {})} />
      <div className="settings-layout">
        <nav aria-label="Settings" className="settings-nav">
          {sections.map(({ label, href }) => (
            <Link aria-current={pathname === href ? "page" : undefined} href={href} key={href}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="settings-content">{children}</div>
      </div>
    </div>
  );
}
