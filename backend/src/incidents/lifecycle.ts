import type { IncidentSeverity, IncidentStatus } from "../generated/prisma/client";

/** Which stage a person may move an incident to from each stage. */
export const allowedTransitions: Record<IncidentStatus, IncidentStatus[]> = {
  DETECTED: ["INVESTIGATING", "IDENTIFIED", "RESOLVED"],
  REOPENED: ["INVESTIGATING", "IDENTIFIED", "RESOLVED"],
  INVESTIGATING: ["IDENTIFIED", "RESOLVED"],
  IDENTIFIED: ["INVESTIGATING", "RESOLVED"],
  RESOLVED: ["REOPENED"],
};

/** A problem that returns this soon after being resolved is the same incident. */
export const reopenWindowMs = 60 * 60 * 1000;

/** An incident with this many events counts as large. */
export const largeIncidentEvents = 100;

export type Importance = "low" | "normal" | "critical";

export type Impact = {
  importance: Importance;
  events: number;
  minutes: number;
  /** Operations of this integration with an unresolved incident of the same kind. */
  operationsAffected: number;
};

const levels: IncidentSeverity[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

export function higher(a: IncidentSeverity, b: IncidentSeverity): IncidentSeverity {
  return levels.indexOf(a) >= levels.indexOf(b) ? a : b;
}

/**
 * Starts from how serious this kind of problem usually is, and raises it for wide, long or
 * important ones.
 */
export function severityFor(base: IncidentSeverity, impact: Impact): IncidentSeverity {
  let level = levels.indexOf(base);
  if (impact.importance === "critical") level += 1;
  if (impact.importance === "low") level -= 1;
  // Large or long-running.
  if (impact.events >= largeIncidentEvents || impact.minutes >= 60) level += 1;
  // Several operations failing the same way suggests the whole provider is affected.
  if (impact.operationsAffected >= 3) level += 1;
  return levels[Math.min(levels.length - 1, Math.max(0, level))]!;
}
