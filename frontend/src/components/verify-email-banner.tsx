"use client";

import { useMutation } from "@tanstack/react-query";
import { Notice } from "@/components/ui";
import { resendVerification } from "@/lib/product-api";

/** Shown until the person has opened the link we emailed them. */
export function VerifyEmailBanner() {
  const resend = useMutation({ mutationFn: resendVerification });
  return (
    <Notice variant="warning">
      Confirm your email address using the link we sent you.{" "}
      {resend.isSuccess ? (
        "A new link is on its way."
      ) : (
        <button
          className="link-button"
          disabled={resend.isPending}
          onClick={() => resend.mutate()}
          type="button"
        >
          {resend.isPending ? "Sending…" : "Send it again"}
        </button>
      )}
      {resend.isError ? ` ${resend.error.message}` : null}
    </Notice>
  );
}
