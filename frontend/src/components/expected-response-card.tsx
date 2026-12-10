"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Notice } from "@/components/ui";
import {
  fetchResponseVersions,
  removeExpectedResponse,
  saveExpectedResponse,
} from "@/lib/product-api";

const placeholder = `{
  "id": "ch_123",
  "amount": 500,
  "paid": true
}`;

/** Lets a person say what a response should look like, instead of having it learned. */
export function ExpectedResponseCard({ integrationId }: { integrationId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ["response-versions"];
  const versions = useQuery({ queryKey, queryFn: fetchResponseVersions });
  const expected = (versions.data ?? []).filter(
    (version) => version.integrationId === integrationId && version.pinned,
  );

  const [operation, setOperation] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [example, setExample] = useState("");

  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const save = useMutation({
    mutationFn: async () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(example);
      } catch {
        throw new Error("The example is not valid JSON.");
      }
      await saveExpectedResponse(integrationId, {
        operation,
        ...(endpoint.trim() ? { endpoint } : {}),
        example: parsed,
      });
    },
    onSuccess: () => {
      setExample("");
      return refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (versionId: string) => removeExpectedResponse(integrationId, versionId),
    onSuccess: refresh,
  });

  return (
    <section className="detail-card detail-card-wide">
      <div className="section-heading">
        <div>
          <h2>Expected responses</h2>
          <p>
            Paste an example of a good response and be warned when real ones differ. Only the field
            names and types are saved. Needs captureResponseShape turned on in the SDK.
          </p>
        </div>
      </div>
      {remove.isError ? <Notice variant="error">{remove.error.message}</Notice> : null}
      {expected.length ? (
        <div className="api-key-list">
          {expected.map((version) => (
            <div className="api-key-row" key={version.id}>
              <div className="api-key-main">
                <strong>{version.operation}</strong>
                <span className="api-key-scopes">{version.endpoint ?? "No endpoint"}</span>
              </div>
              <button
                aria-label={`Stop expecting the response of ${version.operation}`}
                className="button button-secondary"
                disabled={remove.isPending}
                onClick={() => remove.mutate(version.id)}
                type="button"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <form
        className="form-grid"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div className="form-field">
          <label htmlFor="expected-operation">Operation name</label>
          <input
            id="expected-operation"
            maxLength={128}
            onChange={(event) => setOperation(event.target.value)}
            placeholder="create-charge"
            required
            value={operation}
          />
        </div>
        <div className="form-field">
          <label htmlFor="expected-endpoint">Endpoint, if your app sends one</label>
          <input
            id="expected-endpoint"
            maxLength={2048}
            onChange={(event) => setEndpoint(event.target.value)}
            placeholder="/v1/charges"
            value={endpoint}
          />
        </div>
        <div className="form-field form-field-wide">
          <label htmlFor="expected-example">Example response (JSON)</label>
          <textarea
            id="expected-example"
            onChange={(event) => setExample(event.target.value)}
            placeholder={placeholder}
            required
            rows={7}
            spellCheck={false}
            value={example}
          />
        </div>
        <div className="form-footer form-field-wide">
          <span className="form-footnote" role="status">
            {save.isError ? save.error.message : save.isSuccess ? "Expected response saved." : ""}
          </span>
          <button className="button button-primary" disabled={save.isPending} type="submit">
            {save.isPending ? "Saving…" : "Save expected response"}
          </button>
        </div>
      </form>
    </section>
  );
}
