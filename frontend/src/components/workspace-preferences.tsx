"use client";

import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";

const environments = ["Development", "Staging", "Production"] as const;
export type Environment = (typeof environments)[number];

type WorkspacePreferences = {
  environment: Environment;
  setEnvironment: (environment: Environment) => void;
};

const WorkspacePreferencesContext = createContext<WorkspacePreferences | null>(null);

// The chosen environment is remembered by the browser, so a reload keeps it.
const storageKey = "integris.environment";
const listeners = new Set<() => void>();
// Used when the browser will not let us store anything.
let unsaved: Environment = "Production";

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function read(): Environment {
  try {
    const saved = window.localStorage.getItem(storageKey);
    return environments.find((name) => name === saved) ?? unsaved;
  } catch {
    return unsaved;
  }
}

function setEnvironment(environment: Environment) {
  unsaved = environment;
  try {
    window.localStorage.setItem(storageKey, environment);
  } catch {
    // Private browsing: the choice lasts until the page is reloaded.
  }
  listeners.forEach((listener) => listener());
}

export function WorkspacePreferencesProvider({ children }: { children: ReactNode }) {
  const environment = useSyncExternalStore(subscribe, read, (): Environment => "Production");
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
