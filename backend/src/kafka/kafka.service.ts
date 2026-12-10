import { Injectable, OnModuleDestroy } from "@nestjs/common";
import type { KafkaJS } from "@confluentinc/kafka-javascript";
import { createKafka, ensureTopics } from "./client";
import { maxMessageBytes } from "./topics";

export type OutgoingMessage = {
  /** Messages with the same key go to the same partition, so they stay in order. */
  key: string;
  value: string;
  headers?: Record<string, string>;
};

/** The shared connection used to publish messages. Connects when first needed. */
@Injectable()
export class KafkaService implements OnModuleDestroy {
  private connection: Promise<{ kafka: KafkaJS.Kafka; producer: KafkaJS.Producer }> | undefined;

  async publish(topic: string, messages: OutgoingMessage[]): Promise<void> {
    const { producer } = await this.connect();
    await producer.send({ topic, messages });
  }

  async client(): Promise<KafkaJS.Kafka> {
    return (await this.connect()).kafka;
  }

  async onModuleDestroy() {
    const connection = await this.connection?.catch(() => undefined);
    await connection?.producer.disconnect();
  }

  private connect() {
    this.connection ??= this.open().catch((error) => {
      // Try afresh next time.
      this.connection = undefined;
      throw error;
    });
    return this.connection;
  }

  private async open() {
    const kafka = createKafka();
    await ensureTopics(kafka);
    const producer = kafka.producer({
      // Wait for every copy to be saved, and never write a retried send twice.
      kafkaJS: { acks: -1, idempotent: true },
      "message.max.bytes": maxMessageBytes,
      // Fail fast: the sender is waiting and will retry.
      "message.timeout.ms": 5000,
      "linger.ms": 5,
    });
    await producer.connect();
    return { kafka, producer };
  }
}
