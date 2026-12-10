import { KafkaJS } from "@confluentinc/kafka-javascript";
import { defaultBrokers, maxMessageBytes, topicSettings } from "./topics";

export function createKafka(brokers = process.env.KAFKA_BROKERS ?? defaultBrokers) {
  return new KafkaJS.Kafka({
    kafkaJS: {
      brokers: brokers.split(",").map((broker) => broker.trim()),
      clientId: "integris",
      logLevel: KafkaJS.logLevel.ERROR,
    },
  });
}

/** Creates the topics that do not exist yet. Safe to call from several processes. */
export async function ensureTopics(kafka: KafkaJS.Kafka): Promise<void> {
  const admin = kafka.admin();
  await admin.connect();
  try {
    // One copy of each message: right for one local broker. Production needs three.
    const replicationFactor = Number(process.env.KAFKA_REPLICATION_FACTOR ?? 1);
    await admin.createTopics({
      topics: topicSettings.map(({ topic, partitions, retentionMs }) => ({
        topic,
        numPartitions: partitions,
        replicationFactor,
        configEntries: [
          { name: "retention.ms", value: String(retentionMs) },
          { name: "max.message.bytes", value: String(maxMessageBytes) },
        ],
      })),
    });
  } finally {
    await admin.disconnect();
  }
}

export type PartitionLag = { partition: number; lag: number };

const queryTimeoutMs = 3000;

/**
 * Messages in each partition that the group has not finished processing. Uses a new
 * connection each time: one kept open through a broker restart stops answering.
 */
export async function groupLag(
  kafka: KafkaJS.Kafka,
  groupId: string,
  topic: string,
): Promise<PartitionLag[]> {
  const admin = kafka.admin();
  await admin.connect();
  try {
    const ends = await admin.fetchTopicOffsets(topic, {
      timeout: queryTimeoutMs,
      // Only count messages that are really there to be read.
      isolationLevel: KafkaJS.IsolationLevel.READ_COMMITTED,
    });
    const committed = await admin.fetchOffsets({
      groupId,
      topics: [topic],
      timeout: queryTimeoutMs,
    });
    return ends.map(({ partition, high, low }) => {
      const offset = Number(
        committed[0]?.partitions.find((item) => item.partition === partition)?.offset ?? -1,
      );
      // A negative offset means the group has not finished anything here yet.
      return { partition, lag: Number(high) - (offset < 0 ? Number(low) : offset) };
    });
  } finally {
    await admin.disconnect();
  }
}
