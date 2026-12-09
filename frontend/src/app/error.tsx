"use client";

import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Frontend route failed to render.", error);
  }, [error]);

  return (
    <div className="route-error" role="alert">
      <div className="eyebrow">UNEXPECTED ERROR</div>
      <h1>This page could not be loaded</h1>
      <p>{error.message || "An unexpected frontend error occurred."}</p>
      {error.digest ? <small>Reference: {error.digest}</small> : null}
      <button className="button button-primary" onClick={reset} type="button">Try again</button>
    </div>
  );
}
