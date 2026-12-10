import { createServer, type Server, type ServerResponse } from "node:http";
import { runScenario, type Target } from "./controllers/run-scenario";
import { answer } from "./providers/fake-provider";
import { findScenario, scenarios } from "./scenarios";

export type Simulator = { url: string; close: () => Promise<void> };

/**
 * Serves the fake provider. With a target, scenarios can also be started over HTTP.
 * It listens on this machine only.
 */
export async function startSimulator(port = 0, target?: Target): Promise<Simulator> {
  let url = "";
  const server: Server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? "/", "http://localhost");
    const [, area, name, action] = pathname.split("/");
    const scenario = name ? findScenario(name) : undefined;

    if (request.method === "GET" && area === "provider" && scenario) {
      answer(scenario, Number(searchParams.get("call") ?? 0), request, response);
    } else if (request.method === "GET" && area === "scenarios" && !name) {
      json(
        response,
        200,
        scenarios.map(({ name, summary, expected }) => ({ name, summary, expected })),
      );
    } else if (request.method === "POST" && area === "scenarios" && action === "run" && scenario) {
      if (!target) {
        json(response, 409, { message: "Start the simulator with an Integris API key first." });
        return;
      }
      runScenario(scenario, url, target).then(
        (result) => json(response, 200, result),
        (error: unknown) => json(response, 500, { message: String(error) }),
      );
    } else {
      json(response, 404, { message: "Not found." });
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : port}`;
  return {
    url,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}
