import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import "./dashboard.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Integris — Integration health",
  description: "Monitor the health and reliability of your third-party API integrations.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
