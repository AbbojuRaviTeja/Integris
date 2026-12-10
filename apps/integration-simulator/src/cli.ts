import { runOutage, services, type Service } from "./controllers/run-outage";
import { runScenario, type Target } from "./controllers/run-scenario";
import { findScenario, scenarios } from "./scenarios";
import { startSimulator } from "./server";

const usage = `Usage:
  simulate list               Show the scenarios
  simulate run <name|all>     Run a scenario and report it to Integris
  simulate serve              Serve the fake provider on port 4010
  simulate outage <service>   Stop the local database, redis or kafka while reporting events

\`run\` and \`outage\` need INTEGRIS_API_KEY and INTEGRIS_INTEGRATION_ID.
INTEGRIS_URL defaults to http://localhost:3001.`;

function target(): Target | undefined {
  const { INTEGRIS_API_KEY: apiKey, INTEGRIS_INTEGRATION_ID: integrationId } = process.env;
  if (!apiKey || !integrationId) return undefined;
  return { apiKey, integrationId, baseUrl: process.env.INTEGRIS_URL ?? "http://localhost:3001" };
}

async function main([command, name]: string[]): Promise<number> {
  if (command === "list") {
    for (const scenario of scenarios) {
      console.log(`${scenario.name.padEnd(18)} ${scenario.summary} ${scenario.expected}`);
    }
    return 0;
  }
  if (command === "serve") {
    const simulator = await startSimulator(Number(process.env.SIMULATOR_PORT ?? 4010), target());
    console.log(`Fake provider on ${simulator.url}. Press Ctrl+C to stop.`);
    return 0;
  }
  if (command === "outage" && services.includes(name as Service)) {
    const integris = target();
    if (!integris) {
      console.error("Set INTEGRIS_API_KEY and INTEGRIS_INTEGRATION_ID first.");
      return 1;
    }
    const { sent, undelivered } = await runOutage(name as Service, integris, console.log);
    console.log(`Reported ${sent} events; ${undelivered} could not be delivered.`);
    return undelivered === 0 ? 0 : 1;
  }
  const chosen =
    name === "all" ? scenarios : [findScenario(name ?? "")].filter((s) => s !== undefined);
  if (command !== "run" || chosen.length === 0) {
    console.error(usage);
    return 1;
  }
  const integris = target();
  if (!integris) {
    console.error("Set INTEGRIS_API_KEY and INTEGRIS_INTEGRATION_ID first.");
    return 1;
  }
  const simulator = await startSimulator();
  let undelivered = 0;
  try {
    for (const scenario of chosen) {
      const result = await runScenario(scenario, simulator.url, integris);
      undelivered += result.undelivered;
      console.log(`${scenario.name}: made ${result.calls} calls. ${scenario.expected}`);
    }
  } finally {
    await simulator.close();
  }
  return undelivered === 0 ? 0 : 1;
}

void main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
