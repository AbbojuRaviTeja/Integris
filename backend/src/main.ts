// First, so that tracing can watch everything loaded after it.
import "./tracing/start";
import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpAdapterHost, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { requestContext } from "./common/request-context";
import { httpDuration, httpRequests, startMetricsServer } from "./observability/metrics";
import { StructuredLogger } from "./observability/logger";
import { DatabaseBusyFilter } from "./database/database-busy.filter";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // The payment provider's signature covers the exact bytes it sent, so they are kept.
    rawBody: true,
    logger: new StructuredLogger(process.env.LOG_FORMAT === "json", "integris-api"),
  });
  // The web app calls this API from the same host or private network and forwards the
  // visitor's address, which the sign-in limit needs. Public callers are not trusted.
  app.set("trust proxy", "loopback, uniquelocal");
  const config = app.get(ConfigService);
  const port = Number(config.get("API_PORT", "3001"));

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("API_PORT must be an integer between 1 and 65535.");
  }

  // Browsers are never meant to call this API directly: the web app does it on their behalf.
  // CORS is therefore left off (no origin is allowed), so another website cannot read answers
  // with a visitor's credentials. Do not call app.enableCors() without a written reason.
  app.disable("x-powered-by");
  app.use(requestContext);
  // Counts and times every request, labelled by the route pattern (never the real URL).
  app.use((request: Request, response: Response, next: NextFunction) => {
    const stop = httpDuration.startTimer();
    response.on("finish", () => {
      const route = request.route?.path
        ? `${request.baseUrl}${String(request.route.path)}`
        : "unmatched";
      stop({ method: request.method, route });
      httpRequests.inc({ method: request.method, route, status: String(response.statusCode) });
    });
    next();
  });
  // Swagger's page needs inline scripts, so it gets a looser content policy than the JSON API.
  const apiHeaders = helmet({ hsts: { maxAge: 63_072_000, includeSubDomains: true } });
  const docsHeaders = helmet({ contentSecurityPolicy: false, hsts: false });
  app.use((request: Request, response: Response, next: NextFunction) =>
    (request.path.startsWith("/docs") ? docsHeaders : apiHeaders)(request, response, next),
  );
  // Answers hold tokens and private data: nothing along the way may keep a copy.
  app.use("/v1", (_request: Request, response: Response, next: NextFunction) => {
    response.setHeader("cache-control", "no-store");
    next();
  });
  // A request that takes this long is stuck; free its connection instead of waiting forever.
  const requestTimeoutMs = Number(config.get("REQUEST_TIMEOUT_MS", "30000"));
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setTimeout(requestTimeoutMs, () => {
      if (!response.headersSent) {
        response.status(503).json({ message: "The request took too long. Try again." });
      }
    });
    next();
  });

  // A batch of 100 events with response shapes is larger than the default 100 kB.
  app.useBodyParser("json", { limit: "1mb" });
  app.setGlobalPrefix("v1");
  app.useGlobalFilters(new DatabaseBusyFilter(app.get(HttpAdapterHost).httpAdapter));
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle("Integris API")
    .setDescription("API for monitoring third-party integration health.")
    .setVersion("1.0")
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup("docs", app, document);

  app.enableShutdownHooks();
  const metricsPort = Number(config.get("METRICS_PORT", "9464"));
  if (metricsPort > 0) {
    const metrics = startMetricsServer(metricsPort, config.get("METRICS_HOST", "127.0.0.1"));
    app.getHttpServer().on("close", () => metrics.close());
  }
  const server = await app.listen(port);
  // Slow senders (slowloris) are cut off. The keep-alive time is longer than the load
  // balancer's 60-second idle time, so it never closes a connection the balancer still reuses.
  server.requestTimeout = Number(config.get("REQUEST_BODY_TIMEOUT_MS", "30000"));
  server.headersTimeout = 66_000;
  server.keepAliveTimeout = 65_000;
}

void bootstrap();
