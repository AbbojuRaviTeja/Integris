import type { IncomingMessage, ServerResponse } from "node:http";
import type { Scenario } from "../scenarios";

/** Plays the part of the third-party API. `call` numbers the request within a run. */
export function answer(
  scenario: Scenario,
  call: number,
  request: IncomingMessage,
  response: ServerResponse,
): void {
  const reply = scenario.reply(call);
  const send = () => {
    if (reply.reset) {
      request.socket.destroy();
      return;
    }
    response.writeHead(reply.status, { "content-type": "application/json" });
    response.end(JSON.stringify(reply.body ?? {}));
  };
  if (!reply.delayMs) {
    send();
    return;
  }
  const timer = setTimeout(send, reply.delayMs);
  // The caller may give up first.
  response.on("close", () => clearTimeout(timer));
}
