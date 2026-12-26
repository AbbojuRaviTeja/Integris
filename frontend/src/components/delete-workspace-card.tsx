"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Notice } from "@/components/ui";
import { deleteWorkspace } from "@/lib/product-api";

/** Permanently removes the workspace. Only the owner can do it. */
export function DeleteWorkspaceCard({ workspaceName }: { workspaceName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const remove = useMutation({
    mutationFn: () => deleteWorkspace(password, name),
    onSuccess: () => router.replace("/"),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    remove.mutate();
  };

  return (
    <section className="settings-card">
      <div className="settings-card-header">
        <h2>Delete this workspace</h2>
      </div>
      <p>
        This removes every integration, event, incident and key in {workspaceName}, and cannot be
        undone. Only the owner can do it.
      </p>
      {!open ? (
        <button className="button button-secondary" onClick={() => setOpen(true)} type="button">
          Delete workspace…
        </button>
      ) : (
        <form className="form-grid" onSubmit={submit}>
          {remove.isError ? <Notice variant="error">{remove.error.message}</Notice> : null}
          <div className="form-field">
            <label htmlFor="delete-password">Your password</label>
            <input
              autoComplete="current-password"
              id="delete-password"
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </div>
          <div className="form-field">
            <label htmlFor="delete-name">Type “{workspaceName}” to confirm</label>
            <input id="delete-name" onChange={(event) => setName(event.target.value)} required value={name} />
          </div>
          <div className="form-footer form-field-wide">
            <button
              className="button button-primary"
              disabled={remove.isPending || name !== workspaceName}
              type="submit"
            >
              {remove.isPending ? "Deleting…" : "Delete forever"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
