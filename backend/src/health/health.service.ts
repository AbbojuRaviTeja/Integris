import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { groupLag } from "../kafka/client";
import { ConsumerHeartbeats } from "../kafka/consumer-heartbeats.service";
import { KafkaService } from "../kafka/kafka.service";
import { consumerGroups, topics, usingKafka } from "../kafka/topics";

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kafka: KafkaService,
    private readonly heartbeats: ConsumerHeartbeats,
  ) {}

  check() {
    return {
      status: "ok",
      service: "integris-api",
      timestamp: new Date().toISOString(),
    };
  }

  /** How events travel, and with Kafka, how far behind the consumers are. */
  async pipeline() {
    if (!usingKafka()) return { status: "ok", pipeline: "redis" };
    try {
      const kafka = await this.kafka.client();
      const partitions = await groupLag(kafka, consumerGroups.processor, topics.events);
      const lag = partitions.reduce((total, item) => total + item.lag, 0);
      const consumers = await this.heartbeats.count();
      // With no consumers, events are stored safely but nothing processes them.
      return { status: consumers ? "ok" : "degraded", pipeline: "kafka", consumers, lag };
    } catch (error) {
      throw new ServiceUnavailableException(
        { status: "error", pipeline: "kafka", broker: "unavailable" },
        { cause: error },
      );
    }
  }

  async readiness() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (error) {
      throw new ServiceUnavailableException(
        { status: "error", service: "integris-api", database: "unavailable" },
        { cause: error },
      );
    }

    return {
      status: "ok",
      service: "integris-api",
      database: "ok",
      timestamp: new Date().toISOString(),
    };
  }
}
