// First, so that tracing can watch everything loaded after it.
import "./tracing/start";
import { NestFactory } from "@nestjs/core";
import { StructuredLogger } from "./observability/logger";
import { startMetricsServer } from "./observability/metrics";
import { WorkerModule } from "./worker/worker.module";

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    logger: new StructuredLogger(process.env.LOG_FORMAT === "json", "integris-worker"),
  });
  app.enableShutdownHooks();
  const metricsPort = Number(process.env.WORKER_METRICS_PORT ?? "9465");
  if (metricsPort > 0) {
    const metrics = startMetricsServer(metricsPort, process.env.METRICS_HOST ?? "127.0.0.1");
    process.once("SIGTERM", () => metrics.close());
  }
}

void bootstrap();
