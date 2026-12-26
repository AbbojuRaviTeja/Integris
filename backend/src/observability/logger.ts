import { ConsoleLogger, type LogLevel } from "@nestjs/common";
import { currentRequest } from "../common/request-context";

/**
 * Removes things that must never reach a log: tokens, API keys, passwords, long random strings
 * that look like secrets, and the password part of connection URLs.
 */
export function redact(text: string): string {
  return text
    .replace(/(authorization["']?\s*[:=]\s*["']?)(bearer\s+)?[A-Za-z0-9._~+/=-]{8,}/gi, "$1[redacted]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g, "Bearer [redacted]")
    .replace(/\bintegris_live_[A-Za-z0-9_-]+/g, "integris_live_[redacted]")
    .replace(/\binvite_[A-Za-z0-9_-]{20,}/g, "invite_[redacted]")
    .replace(/\bwhsec_[A-Za-z0-9_-]+/g, "whsec_[redacted]")
    .replace(/\b(sk|rk)_(live|test)_[A-Za-z0-9]+/g, "$1_$2_[redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, "[redacted jwt]")
    .replace(/((?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, "$1[redacted]")
    .replace(/(:\/\/[^:/\s]+:)[^@/\s]+(@)/g, "$1[redacted]$2")
    .replace(/https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+/g, "https://hooks.slack.com/services/[redacted]");
}

const severity: Record<string, number> = { verbose: 0, debug: 1, log: 2, warn: 3, error: 4, fatal: 5 };

/**
 * One JSON object per line, with the request id, so a log search can follow one request through
 * the API, and every line is redacted. Turn on with LOG_FORMAT=json (the container default).
 * Without it, the readable Nest format is used, also redacted.
 */
export class StructuredLogger extends ConsoleLogger {
  constructor(
    private readonly json: boolean,
    private readonly service: string,
    levels: LogLevel[] = ["log", "warn", "error", "fatal"],
  ) {
    super({ logLevels: levels });
  }

  protected override printMessages(
    messages: unknown[],
    context = "",
    logLevel: LogLevel = "log",
    writeStreamType?: "stdout" | "stderr",
  ): void {
    const text = redact(
      messages.map((message) => (typeof message === "string" ? message : JSON.stringify(message))).join(" "),
    );
    if (!this.json) {
      super.printMessages([text], context, logLevel, writeStreamType);
      return;
    }
    const line = JSON.stringify({
      time: new Date().toISOString(),
      level: logLevel,
      severity: severity[logLevel] ?? 2,
      service: this.service,
      context,
      requestId: currentRequest()?.requestId,
      message: text,
    });
    (writeStreamType === "stderr" ? process.stderr : process.stdout).write(`${line}\n`);
  }
}
