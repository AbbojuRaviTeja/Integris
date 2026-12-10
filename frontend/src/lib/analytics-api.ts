import { z } from "zod";
import { parseResponse, requestProduct } from "@/lib/product-api";

const nullableNumber = z.number().nullable();

const measuredSchema = z.object({
  requests: z.number(),
  failures: z.number(),
  errorRatePercent: nullableNumber,
  p50LatencyMs: nullableNumber,
  p95LatencyMs: nullableNumber,
  p99LatencyMs: nullableNumber,
});

const overviewSchema = measuredSchema.extend({
  requestsPerMinute: z.number(),
  incidents: z.object({
    opened: z.number(),
    resolved: z.number(),
    averageMinutesToResolve: nullableNumber,
  }),
});

const volumeSchema = z.object({
  points: z.array(z.object({ time: z.string(), requests: z.number(), failures: z.number() })),
});

const latencySchema = z.object({
  points: z.array(
    z.object({
      time: z.string(),
      p50LatencyMs: nullableNumber,
      p95LatencyMs: nullableNumber,
      p99LatencyMs: nullableNumber,
    }),
  ),
});

const errorsSchema = z.object({
  statusCodes: z.array(z.object({ statusCode: z.number(), requests: z.number() })),
  errorTypes: z.array(z.object({ errorType: z.string(), requests: z.number() })),
});

const providersSchema = z.object({
  providers: z.array(measuredSchema.extend({ provider: z.string() })),
});

const endpointsSchema = z.object({
  endpoints: z.array(
    measuredSchema.extend({
      integrationId: z.string(),
      integration: z.string(),
      operation: z.string(),
      endpoint: z.string().nullable(),
    }),
  ),
});

export type AnalyticsRange = "1h" | "24h" | "7d" | "30d";

/** Everything the Analytics page shows, for one environment and time range. */
export async function fetchAnalytics(environment: string, range: AnalyticsRange) {
  const get = async <T>(name: string, schema: z.ZodType<T>) =>
    parseResponse(
      schema,
      await requestProduct(`analytics/${name}?environment=${environment}&range=${range}`),
    );
  const [overview, volume, latency, errors, providers, endpoints] = await Promise.all([
    get("overview", overviewSchema),
    get("request-volume", volumeSchema),
    get("latency", latencySchema),
    get("errors", errorsSchema),
    get("providers", providersSchema),
    get("endpoints", endpointsSchema),
  ]);
  return {
    overview,
    volume: volume.points,
    latency: latency.points,
    errors,
    providers: providers.providers,
    endpoints: endpoints.endpoints,
  };
}
