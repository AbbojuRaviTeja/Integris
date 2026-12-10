# Schema detection

Noticing when a third-party API starts answering differently.

## The problem

A provider can change a response while every call still returns `200 OK`:

```json
{ "id": 101, "name": "Ravi" }
{ "id": "101", "full_name": "Ravi" }
```

Nothing fails at the provider, but code that expects a number called `id` and a field called `name` breaks.

## Ideas used here

- **Schema.** A description of data without the data: which fields exist and what type each one is. Like the blank form, not the filled-in one.
- **Baseline.** What normal looks like, learned before anything is judged.
- **False positive.** An alarm when nothing is wrong. Too many, and people stop reading alarms.

## How it works

1. With `captureResponseShape` on, the SDK reads a copy of each successful JSON response and sends only field names and types. It uses a small part of [JSON Schema](https://json-schema.org).
2. The first **5** responses of an endpoint are merged into version 1. A field that only some of them had is optional.
3. Each later response is compared with the current version.
4. A difference becomes a new version only after **3 responses in a row** show the same one. One normal response in between starts the count again.

## What counts as breaking

| Change                                             | Verdict           | Incident        |
| -------------------------------------------------- | ----------------- | --------------- |
| A field that was always there is gone              | Breaking          | High severity   |
| A type changes, including inside lists and objects | Breaking          | High severity   |
| A field appears to be renamed                      | Possibly breaking | Medium severity |
| A field can now be `null`                          | Possibly breaking | Medium severity |
| A new field                                        | Harmless          | None            |

A rename is a guess: one field disappears and another of the same type appears with a similar name, or they are the only two changes.

There is one open incident per endpoint; further changes are added to it. It does not resolve by itself, because successful calls do not mean the response changed back.

## Saying what to expect

Learning assumes the first responses were good ones. You can instead tell Integris what a good response looks like: open the integration, and under **Expected responses** paste an example.

```json
{ "id": "ch_123", "amount": 500, "paid": true }
```

Only the field names and types are saved. The values are thrown away.

- Every field in the example is expected in every response. Leave out fields that are sometimes absent; extra fields in real responses are ignored.
- A field cannot be `null` in the example, because that says nothing about its type.
- The operation name and endpoint must match what your application sends.
- A difference is reported once it has been seen 3 times in a row, as above. Unlike a learned shape, yours is **never replaced** by what is observed.
- **Remove** goes back to learning.

An example was chosen over writing JSON Schema by hand because everyone already has one: it can be copied from the provider's documentation.

## Privacy

Observed values never leave your application. (An example you paste as an expected response is sent to Integris, which keeps only its names and types, so do not paste real customer data.) The API accepts only the keys `type`, `properties`, `required` and `items` in a shape, so a value cannot be attached by mistake. Field names that look like data (emails, IDs, tokens) are replaced with `*` by the SDK.

## API

- `GET /v1/response-schemas` lists the versions.
- `GET /v1/response-schemas/:id` returns one, with its JSON Schema.
- `GET /v1/response-schemas/compare?from=:id&to=:id` compares any two.
- `PUT /v1/integrations/:id/expected-response` with `{ "operation", "endpoint", "example" }` sets an expected response.
- `DELETE /v1/integrations/:id/expected-response/:versionId` removes it.

## Limits

- A learned shape describes what was **observed**. It is not the provider's official contract.
- A field that is rarely absent, and happens not to be during learning, is reported when it is missing three times in a row.
- Learning and confirmation counts, and the severities, are fixed. They are not configurable yet.
- Shapes over 8 kB are not sent.

## Alternatives and trade-offs

- **Sending response bodies** would allow richer checks but would put customers' data into Integris.
- **Alerting on the first difference** is faster but reports every optional field and one-off error page.
- **Requiring consecutive responses** stays quiet about APIs that return two shapes at random, which may never show the new one three times running.
