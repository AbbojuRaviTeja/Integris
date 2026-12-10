/** Thrown without calling anything, because recent calls kept failing. */
export class CircuitOpenError extends Error {
  constructor() {
    super("Not called: recent calls kept failing.");
    this.name = "CircuitOpenError";
  }
}

/**
 * After several failures in a row, stops calling a service for a while, like an electrical
 * fuse. Callers get an answer at once instead of each waiting for a timeout. After the
 * pause one call is let through to see whether the service is back.
 */
export class CircuitBreaker {
  private failures = 0;
  private openUntil = 0;

  constructor(
    private readonly failuresToOpen = 5,
    private readonly pauseMs = 30_000,
    private readonly now: () => number = Date.now,
  ) {}

  async run<T>(call: () => Promise<T>): Promise<T> {
    const broken = this.failures >= this.failuresToOpen;
    if (broken) {
      if (this.now() < this.openUntil) throw new CircuitOpenError();
      // This call is the test. Others keep being turned away until it has answered.
      this.openUntil = this.now() + this.pauseMs;
    }
    try {
      const result = await call();
      this.failures = 0;
      return result;
    } catch (error) {
      this.failures += 1;
      if (this.failures >= this.failuresToOpen) this.openUntil = this.now() + this.pauseMs;
      throw error;
    }
  }
}
