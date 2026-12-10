# @integris/sdk-node

Reports your application's third-party API calls to Integris, so failures show up as incidents. Requires Node.js 20 or later and has no runtime dependencies.

The package is not published to npm. Use it from this workspace and build it first:

```sh
pnpm --filter @integris/sdk-node build
```

## Setup

1. In Integris, create an integration and copy its **Integration ID**.
2. Under **API keys**, create a key with the `events:write` scope.

```js
const { IntegrisClient } = require("@integris/sdk-node");

const integris = new IntegrisClient({
  apiKey: process.env.INTEGRIS_API_KEY,
  baseUrl: "http://localhost:3001",
  integrationId: process.env.INTEGRIS_INTEGRATION_ID,
  environment: "DEVELOPMENT", // or "STAGING", "PRODUCTION"
});
```

## Record a call

Wrap the call with `monitor`. It returns the call's own result, or rethrows its error.

```js
const response = await integris.monitor(
  { operation: "list-customers", method: "GET", endpoint: "/v1/customers" },
  () => fetch("https://api.stripe.com/v1/customers", { headers }),
);
```

The status is read from `status` or `statusCode` on the result or the thrown error. Errors without a status are classified as `TIMEOUT`, `DNS_ERROR`, `TLS_ERROR`, `CONNECTION_ERROR` or `UNKNOWN_ERROR`.

To report a call you have already measured:

```js
integris.capture({ operation: "create-charge", statusCode: 502, latencyMs: 840 });
```

## Notice changed responses

A provider can rename or remove a field while every call still succeeds. Turn this on to have Integris warn you:

```js
const integris = new IntegrisClient({ /* … */ captureResponseShape: true });
```

For successful JSON responses from `fetch`, `monitor` then reads a copy of the body and sends only its field names and types, for example `{ id: number, email: string }`. **Values are never sent.** Field names that look like data, such as an email address used as a key, are replaced with `*`.

With `capture`, pass the parsed body as `responseBody`.

## Shut down

Events are buffered in memory. Send what is left before your process exits:

```js
await integris.shutdown();
```

## Compatibility

Newer versions send fields that older Integris servers reject, so upgrade the server before the SDK. Older SDK versions keep working with a newer server.

## Delivery

- Events are sent in batches of 50, or every 5 seconds.
- Network errors, `408`, `429` and `5xx` responses are retried 3 times with exponential backoff and random jitter. Events that still fail stay buffered for the next attempt.
- Other `4xx` responses are not retried, and the batch is dropped.
- The buffer holds 1000 events. When it is full, the oldest are dropped.
- Delivery problems never throw into your code. Pass `onError` to be told about them.

## What is sent

Operation name, method, path, status code, latency, error code, trace ID, timestamp, SDK version and, if you give one, the version of the API you called (`apiVersion`). Request and response bodies, headers and error messages are never sent. With `captureResponseShape`, the names and types of response fields are sent as well.

Paths are cleaned first: the host, query string and fragment are removed, and segments that look like IDs, email addresses or tokens are replaced. `operation` and `traceId` are sent as you provide them, so do not put personal data in them.

## Options

`captureResponseShape` (default off) reports response field names and types; see above.

| Option            | Default | Description                       |
| ----------------- | ------- | --------------------------------- |
| `apiKey`          |         | Key with the `events:write` scope |
| `baseUrl`         |         | Integris API URL                  |
| `integrationId`   |         | Integration the calls belong to   |
| `environment`     |         | Environment of your application   |
| `batchSize`       | 50      | Events per request, up to 100     |
| `flushIntervalMs` | 5000    | Time between automatic sends      |
| `maxQueueSize`    | 1000    | Buffer limit                      |
| `maxRetries`      | 3       | Retries per batch                 |
| `retryDelayMs`    | 500     | First retry delay                 |
| `timeoutMs`       | 5000    | Time limit per request            |
| `onError`         |         | `(error, droppedCount) => void`   |
