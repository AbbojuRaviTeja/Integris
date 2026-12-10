/**
 * A short description of why processing failed that is safe to show to a workspace.
 * Database error messages can contain queries and host names, so only their type is kept.
 */
export function failureReason(error: unknown): string {
  if (!(error instanceof Error)) return "Processing failed unexpectedly.";
  const { code } = error as Error & { code?: unknown };
  const detail = typeof code === "string" && /^[A-Z0-9_]{2,40}$/.test(code) ? ` (${code})` : "";
  return `Processing failed with ${error.name}${detail}.`;
}
