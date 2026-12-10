/** Everything about how Integris uses Kafka is named here. */
export const topics = {
  /** Batches of events waiting to be processed. */
  events: "integration.events",
  /** Batches whose processing failed and will be tried again. */
  retries: "integration.events.failed",
  /** Batches given up on. */
  deadLetters: "integration.dlq",
  incidents: "integration.incidents",
  schemaChanges: "integration.schema.changed",
  anomalies: "integration.anomalies",
} as const;

export const consumerGroups = {
  processor: "integris-processor",
  retrier: "integris-retrier",
  deadLetters: "integris-dead-letters",
} as const;

const dayMs = 24 * 60 * 60 * 1000;

export const topicSettings = [
  { topic: topics.events, partitions: 6, retentionMs: 7 * dayMs },
  { topic: topics.retries, partitions: 3, retentionMs: 7 * dayMs },
  { topic: topics.deadLetters, partitions: 1, retentionMs: 14 * dayMs },
  { topic: topics.incidents, partitions: 3, retentionMs: 7 * dayMs },
  { topic: topics.schemaChanges, partitions: 3, retentionMs: 7 * dayMs },
  { topic: topics.anomalies, partitions: 3, retentionMs: 7 * dayMs },
];

/** Room for a batch of 100 events with response shapes. */
export const maxMessageBytes = 2 * 1024 * 1024;

export const defaultBrokers = "127.0.0.1:19092";

/** Redis (BullMQ) carries events unless Kafka is switched on. */
export function usingKafka(): boolean {
  return process.env.EVENT_PIPELINE === "kafka";
}
