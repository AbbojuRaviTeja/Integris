# API

The API describes itself: start it and open **`/docs`** (Swagger) for every route, field and response.
That page is generated from the code, so it is never out of date. This file explains the rules around it.

* Base path `/v1`. JSON in and out. Requests are validated; unknown fields are rejected (400).
* **Two kinds of credentials.** People use a short-lived access token (`Authorization: Bearer ...`, 15 minutes,
  renewed with a single-use refresh token). Software that sends events uses an **API key** with the
  `events:write` scope. Neither works for the other's routes.
* **Workspaces are separate.** Every query runs inside the caller's workspace and the database itself refuses
  rows of other workspaces (row-level security).
* **Errors** are `{ "message": "...", "statusCode": n }`. 401 not signed in, 403 not allowed (role or plan),
  404 not found (also for other workspaces' items), 429 too many requests or plan limit (`retry-after` header
  for rate limits), 503 a dependency is down.
* **Request ids.** Send `x-request-id` (8 to 64 plain characters) or one is made; it comes back in the response header.
* **No cross-origin access.** Browsers do not call the API directly.

## Main groups
| Area | Routes |
| --- | --- |
| Sign-in and account | `/auth/register`, `login`, `refresh`, `logout`, `logout-all`, `me`, `forgot-password`, `reset-password`, `verify-email`, `resend-verification`, `change-password`, `/auth/two-factor/*` |
| Workspace | `/organization`, `/organization/members`, `/organization/invitations`, `/organization/transfer-ownership`, `DELETE /organization`, `/profile`, `/audit-logs` |
| Monitoring | `/integrations`, `/incidents`, `/failed-events`, `/schema-history`, `/response-schemas`, `/analytics/*`, `/dashboard` |
| Sending events | `POST /events/ingest` (API key) |
| Telling people | `/notification-channels`, `/notification-deliveries`, `/issue-trackers`, `/incidents/:id/issues` |
| Plans | `/billing`, `/billing/checkout`, `/billing/portal`, `POST /billing/webhook` (Stripe only, signature checked) |
| Health | `/health`, `/health/ready`, `/health/pipeline` |

## Webhooks from Integris
A webhook channel receives `POST` JSON `{ id, type, createdAt, incident, url }` with headers
`X-Integris-Signature: t=<unix seconds>,v1=<hex>`, `X-Integris-Event` and `X-Integris-Delivery`.
`v1` is HMAC-SHA256 over `<t>.<raw body>` with the channel's signing secret (shown once when the channel is made).
Reject requests whose `t` is more than five minutes old. Node example:

```js
const crypto = require("node:crypto");
function verify(secret, rawBody, header) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${rawBody}`).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1));
}
```
Deliveries are retried up to five times (5, 10, 20, 40 seconds) on network errors, 5xx, 408 and 429. Other 4xx
answers are final. The same incident event reaches a channel at most once per ten minutes. A receiver must treat
`id` as the idempotency key. Redirects are not followed.
