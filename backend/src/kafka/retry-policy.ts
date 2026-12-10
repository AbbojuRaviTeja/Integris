/** The same patience as the Redis queue: eight attempts, about two minutes in all. */
export const maxAttempts = 8;
const maxDelayMs = 60_000;

/**
 * How long to wait before the next attempt, after `attempt` attempts have failed: 1, 2, 4 …
 * seconds, shortened by a random amount (up to half) so that batches which failed together
 * do not all retry together. Null means give up.
 */
export function retryDelayMs(attempt: number, random = Math.random()): number | null {
  if (attempt >= maxAttempts) return null;
  const full = Math.min(1000 * 2 ** (attempt - 1), maxDelayMs);
  return Math.round(full * (1 - random / 2));
}
