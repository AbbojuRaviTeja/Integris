# SDK

The Node SDK is documented where it lives: [`packages/sdk-node/README.md`](../../packages/sdk-node/README.md)
(setup, `monitor`, reporting a call you already measured, batching and failure behaviour).

When pointing it at a deployed installation, set `baseUrl` to the public address (for example
`https://app.example.com`). Only `/v1/events/ingest` is reachable from the internet there, which is all the SDK needs.
Plans limit events per month: when a workspace reaches its limit, ingestion answers **429** with a message saying so,
the same code as the per-key rate limit. Retry later, or upgrade the plan.
