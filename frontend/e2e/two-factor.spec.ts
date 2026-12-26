import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { password, register, signIn } from "./helpers";

/** Plays the part of the authenticator app (RFC 6238). */
function authenticatorCode(secret: string, stepOffset = 0) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret].map((c) => alphabet.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + stepOffset));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const offset = hmac.readUInt8(hmac.length - 1) & 0x0f;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

test("turns on two-step verification and signs in with a code", async ({ page }) => {
  const email = await register(page);

  await page.goto("/profile");
  await page.getByLabel("Current password").fill(password);
  await page.getByRole("button", { name: "Set up two-step verification" }).click();
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
  const secret = await page.getByTestId("two-factor-secret").innerText();
  await page.getByLabel("Verification code").fill(authenticatorCode(secret));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Save your recovery codes now")).toBeVisible();

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, email);
  await expect(page.getByText("Enter the code from your authenticator app.")).toBeVisible();

  // A code works once, so use the next one.
  await page.getByLabel("Verification code").fill(authenticatorCode(secret, 1));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
