import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { IntegrisClient } from "@integris/sdk-node";
import type { Target } from "./run-scenario";

export const services = ["database", "redis", "kafka"] as const;
export type Service = (typeof services)[number];

const containers: Record<Service, string> = {
  database: "postgres",
  redis: "redis",
  kafka: "redpanda",
};
const repository = resolve(__dirname, "../../../..");

function compose(action: "stop" | "start", service: Service): void {
  // The profile makes the optional Kafka service visible to Compose.
  execFileSync("docker", ["compose", "--profile", "kafka", action, containers[service]], {
    cwd: repository,
    stdio: "ignore",
  });
}

/**
 * Stops a local service while an application is reporting events, then starts it again.
 * Everything reported should still arrive: the SDK holds events Integris cannot take.
 */
export async function runOutage(
  service: Service,
  target: Target,
  log: (message: string) => void,
): Promise<{ sent: number; undelivered: number }> {
  let sent = 0;
  let dropped = 0;
  const client = new IntegrisClient({
    ...target,
    environment: "DEVELOPMENT",
    onError: (error, lost) => {
      dropped += lost;
      log(`  Integris did not take the events yet: ${error.message}`);
    },
  });
  const report = async () => {
    for (let index = 0; index < 5; index += 1) {
      client.capture({ operation: `${service}-outage`, statusCode: 200, latencyMs: 100 });
      sent += 1;
    }
    await client.flush();
  };

  log("Reporting 5 events while everything works.");
  await report();
  log(`Stopping the ${service}.`);
  compose("stop", service);
  try {
    log("Reporting 5 events during the outage.");
    await report();
  } finally {
    log(`Starting the ${service} again.`);
    compose("start", service);
  }
  const deadline = Date.now() + 60_000;
  while (client.pending > 0 && Date.now() < deadline) {
    await sleep(3000);
    await client.flush();
  }
  await client.shutdown();
  return { sent, undelivered: dropped + client.pending };
}
