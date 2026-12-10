# Failure simulator

A fake third-party API that fails on command, so you can watch Integris react without waiting for a real provider to break.

It plays two parts: the **provider** that misbehaves, and a **customer application** that calls it and reports each call with the [Node.js SDK](../../packages/sdk-node/README.md). Events are reported to the `DEVELOPMENT` environment.

Use it on a development workspace only, because it creates real incidents there.

## Run a scenario

1. Start Integris (see the [main README](../../README.md)).
2. In the dashboard, create an integration and copy its **Integration ID**.
3. Under **API keys**, create a key with the `events:write` scope.
4. Run, in PowerShell:

```powershell
$env:INTEGRIS_API_KEY = "paste-the-key"
$env:INTEGRIS_INTEGRATION_ID = "paste-the-id"
pnpm --filter @integris/integration-simulator simulate run http-500
```

Then open **Incidents**. Use `run all` for every scenario, or `list` to see them.

## Scenarios

| Group        | Scenarios                                                                          |
| ------------ | ---------------------------------------------------------------------------------- |
| Normal       | `healthy`                                                                          |
| HTTP errors  | `http-401`, `http-403`, `http-429`, `http-500`, `http-502`, `http-503`, `http-504` |
| Network      | `timeout`, `dns-failure`, `connection-reset`, `tls-failure`                        |
| Performance  | `high-latency`, `error-spike`                                                      |
| Changed data | `missing-field`, `renamed-field`, `type-change`, `nested-change`, `array-change`   |
| Delivery     | `duplicate-events`, `delayed-events`                                               |

Each changed-data scenario answers normally five times, so Integris learns the shape, and then changes it.

## Outages

These stop a service from the local `docker compose` setup for a few seconds while events are being reported, then start it again. All events should still arrive.

```powershell
pnpm --filter @integris/integration-simulator simulate outage database
pnpm --filter @integris/integration-simulator simulate outage redis
pnpm --filter @integris/integration-simulator simulate outage kafka   # needs EVENT_PIPELINE=kafka
```

To try a worker crash, stop the worker with Ctrl+C, run any scenario, then start the worker again: the events are processed then.

With `EVENT_PIPELINE=kafka` this is a consumer interruption. While the worker is stopped, <http://localhost:3001/v1/health/pipeline> shows `consumers: 0` and a growing `lag`. Start the worker and the lag returns to 0.

## Over HTTP

`simulate serve` listens on `http://127.0.0.1:4010`:

- `GET /scenarios` lists them.
- `POST /scenarios/<name>/run` runs one, if the key and ID were set when it started.
- `GET /provider/<name>` is the fake provider, which you can call from your own code.
