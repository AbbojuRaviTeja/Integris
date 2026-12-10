// First, so that tracing can watch everything loaded after it.
import "./tracing/start";
import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpAdapterHost, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";
import { DatabaseBusyFilter } from "./database/database-busy.filter";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // The web app calls this API from the same host or private network and forwards the
  // visitor's address, which the sign-in limit needs. Public callers are not trusted.
  app.set("trust proxy", "loopback, uniquelocal");
  const config = app.get(ConfigService);
  const port = Number(config.get("API_PORT", "3001"));

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("API_PORT must be an integer between 1 and 65535.");
  }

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
  await app.listen(port);
}

void bootstrap();
