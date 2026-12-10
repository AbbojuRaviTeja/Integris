import {
  HttpException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from "@nestjs/common";
import type { KafkaJS } from "@confluentinc/kafka-javascript";
import { setTimeout as sleep } from "node:timers/promises";
import type { IngestJob } from "../events/event-queue";
import { parseBatch } from "../kafka/batch-message";
import { groupLag } from "../kafka/client";
import { ConsumerHeartbeats, heartbeatMs } from "../kafka/consumer-heartbeats.service";
import { KafkaService } from "../kafka/kafka.service";
import { retryDelayMs } from "../kafka/retry-policy";
import { consumerGroups, maxMessageBytes, topics, usingKafka } from "../kafka/topics";
import { DeadLetterService } from "./dead-letter.service";
import { EventProcessor } from "./event.processor";
import { failureReason } from "./failure-reason";

const reportMs = 60_000;

type Handler = (message: KafkaJS.KafkaMessage) => Promise<void>;

/**
 * Reads batches from Kafka. A message counts as done (its offset is committed) only after
 * its handler returns, so a crash means it is read again, never skipped.
 */
@Injectable()
export class BatchConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(BatchConsumer.name);
  private readonly consumers: KafkaJS.Consumer[] = [];
  private readonly stopping = new AbortController();
  private timer: NodeJS.Timeout | undefined;
  private heartbeat: NodeJS.Timeout | undefined;
  private processed = 0;

  constructor(
    private readonly kafka: KafkaService,
    private readonly processor: EventProcessor,
    private readonly deadLetters: DeadLetterService,
    private readonly heartbeats: ConsumerHeartbeats,
  ) {}

  onApplicationBootstrap() {
    if (usingKafka()) void this.start();
  }

  async onModuleDestroy() {
    this.stopping.abort();
    clearInterval(this.timer);
    clearInterval(this.heartbeat);
    await this.heartbeats.stop();
    await Promise.all(this.consumers.map((consumer) => consumer.disconnect()));
  }

  /** Keeps trying, so the worker can start before Kafka does. */
  private async start(): Promise<void> {
    while (!this.stopping.signal.aborted) {
      try {
        await this.consume(consumerGroups.processor, topics.events, (message) =>
          this.process(message),
        );
        await this.consume(consumerGroups.retrier, topics.retries, (message) =>
          this.retry(message),
        );
        await this.consume(consumerGroups.deadLetters, topics.deadLetters, (message) =>
          this.keep(message),
        );
        const beat = () =>
          void this.heartbeats.beat().catch((error) => {
            this.logger.warn(`Heartbeat failed: ${String(error)}`);
          });
        beat();
        this.heartbeat = setInterval(beat, heartbeatMs);
        this.timer = setInterval(() => void this.reportLag(), reportMs);
        this.logger.log("Reading events from Kafka.");
        return;
      } catch (error) {
        this.logger.warn(`Cannot reach Kafka; will retry: ${String(error)}`);
        await Promise.all(this.consumers.splice(0).map((consumer) => consumer.disconnect()));
        await sleep(5000);
      }
    }
  }

  private async consume(groupId: string, topic: string, handle: Handler): Promise<void> {
    const kafka = await this.kafka.client();
    const consumer = kafka.consumer({
      kafkaJS: { groupId, fromBeginning: true, autoCommitInterval: 500 },
      // A worker that stops answering loses its partitions to the others after this long.
      "session.timeout.ms": 10_000,
      "fetch.message.max.bytes": maxMessageBytes,
    });
    await consumer.connect();
    this.consumers.push(consumer);
    await consumer.subscribe({ topics: [topic] });
    await consumer.run({
      // Different partitions at the same time; within one partition, one after another.
      partitionsConsumedConcurrently: Number(process.env.WORKER_CONCURRENCY ?? 5),
      eachMessage: async ({ message }) => handle(message),
    });
  }

  private async process(message: KafkaJS.KafkaMessage): Promise<void> {
    const job = parseBatch(message.value?.toString() ?? "");
    if (!job) {
      this.logger.error("Skipped a message that is not a batch of events.");
      return;
    }
    await this.attempt(job, 1);
  }

  private async retry(message: KafkaJS.KafkaMessage): Promise<void> {
    const job = parseBatch(message.value?.toString() ?? "");
    if (!job) return;
    const wait = Number(message.headers?.notBefore?.toString() ?? 0) - Date.now();
    if (wait > 0) await sleep(wait, undefined, { signal: this.stopping.signal });
    await this.attempt(job, Number(message.headers?.attempt?.toString() ?? 2));
  }

  /** Processes a batch; on failure passes it to the retry topic or gives up on it. */
  private async attempt(job: IngestJob, attempt: number): Promise<void> {
    try {
      const result = await this.processor.processBatch(job);
      this.processed += 1;
      this.logger.log(`Batch ${job.batchId} processed: ${JSON.stringify(result)}`);
    } catch (error) {
      this.logger.warn(`Batch ${job.batchId} attempt ${attempt} failed: ${String(error)}`);
      // A rejected batch (for example, a deleted integration) will never succeed.
      const rejected = error instanceof HttpException && error.getStatus() < 500;
      const delay = rejected ? null : retryDelayMs(attempt);
      const message = { key: job.apiKey.organizationId, value: JSON.stringify(job) };
      if (delay === null) {
        // The reason is shown to the workspace, so it must not carry internal details.
        const reason = rejected ? error.message : failureReason(error);
        await this.kafka.publish(topics.deadLetters, [
          { ...message, headers: { attempt: String(attempt), reason } },
        ]);
      } else {
        await this.kafka.publish(topics.retries, [
          {
            ...message,
            headers: { attempt: String(attempt + 1), notBefore: String(Date.now() + delay) },
          },
        ]);
      }
    }
  }

  /** Puts a given-up batch in the failed events table, where its owner can replay it. */
  private async keep(message: KafkaJS.KafkaMessage): Promise<void> {
    const job = parseBatch(message.value?.toString() ?? "");
    if (!job) return;
    try {
      await this.deadLetters.keep(job, {
        reason: message.headers?.reason?.toString() || "Processing failed unexpectedly.",
        attempts: Number(message.headers?.attempt?.toString() ?? 1),
        failedAt: new Date(Number(message.timestamp) || Date.now()),
      });
    } catch (error) {
      this.logger.error(`Could not keep batch ${job.batchId}; will retry: ${String(error)}`);
      await sleep(5000, undefined, { signal: this.stopping.signal });
      throw error;
    }
  }

  /** Lag is how far behind the consumers are. It should stay near zero. */
  private async reportLag(): Promise<void> {
    try {
      const kafka = await this.kafka.client();
      const partitions = await groupLag(kafka, consumerGroups.processor, topics.events);
      const total = partitions.reduce((sum, item) => sum + item.lag, 0);
      this.logger.log(
        `Kafka lag: ${total} messages ${JSON.stringify(partitions.map((item) => item.lag))}, processed since last report: ${this.processed}`,
      );
      this.processed = 0;
    } catch (error) {
      this.logger.warn(`Lag report failed: ${String(error)}`);
    }
  }
}
