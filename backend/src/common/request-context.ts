import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

/** Facts about the request being handled, available anywhere below it without passing them along. */
export type RequestContext = {
  requestId: string;
  ip: string;
};

const storage = new AsyncLocalStorage<RequestContext>();

export function currentRequest(): RequestContext | undefined {
  return storage.getStore();
}

// A caller may supply its own ID so one action can be followed across services. Anything
// that is not a short, plain token is replaced, so it cannot smuggle text into our logs.
const acceptableRequestId = /^[A-Za-z0-9._-]{8,64}$/;

export function requestContext(request: Request, response: Response, next: NextFunction): void {
  const supplied = request.header("x-request-id");
  const requestId = supplied && acceptableRequestId.test(supplied) ? supplied : randomUUID();
  response.setHeader("x-request-id", requestId);
  storage.run({ requestId, ip: request.ip ?? "unknown" }, next);
}
