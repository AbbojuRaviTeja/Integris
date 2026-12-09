"use client";

import { createContext, useContext, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";

export type Environment = "Development" | "Staging" | "Production";

type WorkspacePreferences = {
  environment: Environment;
  setEnvironment: Dispatch<SetStateAction<Environment>>;
};

const WorkspacePreferencesContext = createContext<WorkspacePreferences | null>(null);

export function WorkspacePreferencesProvider({ children }: { children: ReactNode }) {
  const [environment, setEnvironment] = useState<Environment>("Production");
  const value = useMemo(() => ({ environment, setEnvironment }), [environment]);
  return <WorkspacePreferencesContext.Provider value={value}>{children}</WorkspacePreferencesContext.Provider>;
}

export function useWorkspacePreferences() {
  const context = useContext(WorkspacePreferencesContext);
  if (!context) throw new Error("useWorkspacePreferences must be used within WorkspacePreferencesProvider.");
  return context;
}

export function getIntegrationPresentation(provider: string) {
  const normalized = provider.toLowerCase();
  const knownProviders: Record<string, { initials: string; accent: string }> = {
    stripe: { initials: "S", accent: "stripe" },
    github: { initials: "GH", accent: "github" },
    slack: { initials: "SL", accent: "slack" },
    shopify: { initials: "SH", accent: "shopify" },
    "google maps": { initials: "G", accent: "maps" },
    "generic rest api": { initials: "API", accent: "neutral" },
  };
  return knownProviders[normalized] ?? { initials: provider.slice(0, 2).toUpperCase(), accent: "neutral" };
}
