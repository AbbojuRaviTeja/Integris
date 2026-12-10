import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { CircuitBreaker, CircuitOpenError } from "../common/circuit-breaker";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PrismaService } from "../database/prisma.service";
import type { Environment } from "../generated/prisma/client";
import { analyticsEnabled } from "./analytics-event";
import type { AnalyticsQueryDto } from "./analytics.dto";
import { ClickHouseService } from "./clickhouse.service";
import { milliseconds, percent, ranges, type Range } from "./ranges";

type Totals = {
  requests: number;
  failures: number;
  successes: number;
  latency: Array<number | null>;
};

/** The summed columns of the per-minute table. */
const totals = `
  uniqExactMerge(requests) AS requests,
  uniqExactIfMerge(failures) AS failures,
  uniqExactIfMerge(successes) AS successes,
  quantilesTDigestMerge(0.5, 0.95, 0.99)(latency) AS latency
`;

/** Every query is limited to one workspace: ClickHouse has no row-level security. */
const scope = `
  organization_id = {organization:UUID}
  AND environment = {environment:String}
`;

type Filter = {
  organization: string;
  environment: Environment;
  range: Range;
  since: number;
  bucket: number;
};

function measured(row: Totals) {
  const [p50, p95, p99] = row.latency ?? [];
  return {
    requests: row.requests,
    failures: row.failures,
    errorRatePercent: percent(row.failures, row.failures + row.successes),
    p50LatencyMs: milliseconds(p50),
    p95LatencyMs: milliseconds(p95),
    p99LatencyMs: milliseconds(p99),
  };
}

/** Answers questions about many events at once, from ClickHouse. */
@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);
  /** While ClickHouse is down, pages say so at once instead of waiting for it. */
  private readonly breaker = new CircuitBreaker();

  constructor(
    private readonly clickhouse: ClickHouseService,
    private readonly prisma: PrismaService,
  ) {}

  async overview(user: AuthenticatedUser, query: AnalyticsQueryDto) {
    const filter = this.filter(user, query);
    const [row] = await this.ask<Totals>(
      `SELECT ${totals} FROM events_per_minute
       WHERE ${scope} AND minute >= toDateTime({since:UInt32}, 'UTC')`,
      filter,
    );
    // Incidents live in PostgreSQL; there are few of them and they change.
    const since = new Date(filter.since * 1000);
    const incidents = await this.prisma.withOrganization(user.organizationId, (transaction) =>
      transaction.incident.findMany({
        where: { environment: filter.environment, firstSeenAt: { gte: since } },
        select: { firstSeenAt: true, resolvedAt: true },
      }),
    );
    const durations = incidents.flatMap((incident) =>
      incident.resolvedAt
        ? [(incident.resolvedAt.getTime() - incident.firstSeenAt.getTime()) / 60_000]
        : [],
    );
    const metrics = measured(row ?? { requests: 0, failures: 0, successes: 0, latency: [] });
    return {
      ...this.header(filter),
      ...metrics,
      requestsPerMinute: Number((metrics.requests / ranges[filter.range].minutes).toFixed(2)),
      incidents: {
        opened: incidents.length,
        resolved: durations.length,
        averageMinutesToResolve: durations.length
          ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length)
          : null,
      },
    };
  }

  /** Which errors happened: by status code and by error type. */
  async errors(user: AuthenticatedUser, query: AnalyticsQueryDto) {
    const filter = this.filter(user, query);
    const where = `${scope} AND timestamp >= toDateTime({since:UInt32}, 'UTC')`;
    const statusCodes = await this.ask<{ statusCode: number; requests: number }>(
      `SELECT status_code AS statusCode, uniqExact(event_id) AS requests
       FROM events WHERE ${where} AND status_code > 0
       GROUP BY status_code ORDER BY requests DESC, statusCode LIMIT 20`,
      filter,
    );
    const errorTypes = await this.ask<{ errorType: string; requests: number }>(
      `SELECT error_type AS errorType, uniqExact(event_id) AS requests
       FROM events WHERE ${where} AND error_type != ''
       GROUP BY error_type ORDER BY requests DESC, errorType LIMIT 20`,
      filter,
    );
    return { ...this.header(filter), statusCodes, errorTypes };
  }

  /** Response times over time. */
  async latency(user: AuthenticatedUser, query: AnalyticsQueryDto) {
    const { filter, series } = await this.series(user, query);
    return {
      ...this.header(filter),
      points: series.map(({ time, p50LatencyMs, p95LatencyMs, p99LatencyMs }) => ({
        time,
        p50LatencyMs,
        p95LatencyMs,
        p99LatencyMs,
      })),
    };
  }

  /** Calls and failures over time. */
  async requestVolume(user: AuthenticatedUser, query: AnalyticsQueryDto) {
    const { filter, series } = await this.series(user, query);
    const width = ranges[filter.range].bucketMinutes;
    return {
      ...this.header(filter),
      bucketMinutes: width,
      points: series.map(({ time, requests, failures, errorRatePercent }) => ({
        time,
        requests,
        failures,
        errorRatePercent,
        requestsPerMinute: Number((requests / width).toFixed(2)),
      })),
    };
  }

  /** How reliable each provider has been. */
  async providers(user: AuthenticatedUser, query: AnalyticsQueryDto) {
    const filter = this.filter(user, query);
    const rows = await this.ask<Totals & { provider: string }>(
      `SELECT provider, ${totals} FROM events_per_minute
       WHERE ${scope} AND minute >= toDateTime({since:UInt32}, 'UTC')
       GROUP BY provider ORDER BY requests DESC, provider LIMIT 50`,
      filter,
    );
    return {
      ...this.header(filter),
      providers: rows.map((row) => ({ provider: row.provider, ...measured(row) })),
    };
  }

  /** The same, for each operation of each integration. Worst first. */
  async endpoints(user: AuthenticatedUser, query: AnalyticsQueryDto) {
    const filter = this.filter(user, query);
    const rows = await this.ask<
      Totals & { integrationId: string; operation: string; endpoint: string }
    >(
      `SELECT integration_id AS integrationId, operation, endpoint, ${totals}
       FROM events_per_minute
       WHERE ${scope} AND minute >= toDateTime({since:UInt32}, 'UTC')
       GROUP BY integration_id, operation, endpoint
       ORDER BY failures DESC, requests DESC, operation LIMIT 50`,
      filter,
    );
    const names = await this.prisma.withOrganization(user.organizationId, (transaction) =>
      transaction.integration.findMany({ select: { id: true, name: true } }),
    );
    const nameById = new Map(names.map((item) => [item.id, item.name]));
    return {
      ...this.header(filter),
      endpoints: rows.map((row) => ({
        integrationId: row.integrationId,
        integration: nameById.get(row.integrationId) ?? "Deleted integration",
        operation: row.operation,
        endpoint: row.endpoint || null,
        ...measured(row),
      })),
    };
  }

  private async series(user: AuthenticatedUser, query: AnalyticsQueryDto) {
    const filter = this.filter(user, query);
    const rows = await this.ask<Totals & { time: number }>(
      `SELECT
         toUnixTimestamp(toStartOfInterval(minute, toIntervalMinute({bucket:UInt32}), 'UTC')) AS time,
         ${totals}
       FROM events_per_minute
       WHERE ${scope} AND minute >= toDateTime({since:UInt32}, 'UTC')
       GROUP BY time ORDER BY time`,
      filter,
    );
    return {
      filter,
      series: rows.map((row) => ({
        time: new Date(row.time * 1000).toISOString(),
        ...measured(row),
      })),
    };
  }

  private filter(user: AuthenticatedUser, query: AnalyticsQueryDto): Filter {
    const range = query.range ?? "24h";
    const { minutes, bucketMinutes } = ranges[range];
    // Whole minutes, because the summary table is kept per minute.
    const since = Math.floor(Date.now() / 60_000 - minutes) * 60;
    return {
      organization: user.organizationId,
      environment: query.environment ?? "PRODUCTION",
      range,
      since,
      bucket: bucketMinutes,
    };
  }

  private header({ environment, range }: Filter) {
    return { environment, range, generatedAt: new Date().toISOString() };
  }

  private async ask<Row>(sql: string, filter: Filter): Promise<Row[]> {
    if (!analyticsEnabled()) {
      throw new ServiceUnavailableException(
        "Analytics is not switched on. Set CLICKHOUSE_URL to use it.",
      );
    }
    try {
      return await this.breaker.run(() => this.clickhouse.query<Row>(sql, filter));
    } catch (error) {
      if (!(error instanceof CircuitOpenError)) {
        this.logger.error(`ClickHouse query failed: ${String(error)}`);
      }
      throw new ServiceUnavailableException("Analytics is temporarily unavailable.");
    }
  }
}
