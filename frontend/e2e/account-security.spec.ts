import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { newEmail, register, signIn } from "./helpers";

// The API writes the emails it would send to this file when the test setting is on.
const mailFile = path.resolve(__dirname, "../../backend", process.env.MAIL_CAPTURE_FILE ?? ".mail-capture.jsonl");

async function linkTo(email: string, subject: string) {
  await expect
    .poll(() => {
      try {
        return readFileSync(mailFile, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line) as { to: string; subject: string; text: string })
          .filter((mail) => mail.to === email && mail.subject.includes(subject)).length;
      } catch {
        return 0;
      }
    })
    .toBeGreaterThan(0);
  const mails = readFileSync(mailFile, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { to: string; subject: string; text: string })
    .filter((mail) => mail.to === email && mail.subject.includes(subject));
  const url = new URL(mails.at(-1)!.text.match(/https?:\/\/\S+/)![0]);
  return url.pathname + url.search;
}

test("resets a forgotten password from the emailed link", async ({ page, context }) => {
  const email = newEmail();
  await register(page, email);
  await context.clearCookies();

  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(/email with a reset link is on its way/)).toBeVisible();

  await page.goto(await linkTo(email, "Reset"));
  const fresh = "a-brand-new-passphrase-9";
  await page.getByLabel("New password", { exact: true }).fill(fresh);
  await page.getByLabel("Confirm new password").fill(fresh);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText(/password was changed/)).toBeVisible();

  await page.goto("/login");
  await signIn(page, email, fresh);
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("confirms the email address from the emailed link", async ({ page }) => {
  const email = await register(page);
  await expect(page.getByText(/Confirm your email address/)).toBeVisible();
  await page.goto(await linkTo(email, "Confirm"));
  await expect(page.getByText("Your email address is confirmed.")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByText(/Confirm your email address/)).toHaveCount(0);
});

test("signing out everywhere ends the session and shows the activity log", async ({ page }) => {
  const email = await register(page);
  // Registering is not a sign-in, so sign in once to leave a record.
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, email);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/settings/activity");
  await expect(page.getByRole("heading", { name: "Signed in" }).first()).toBeVisible();

  await page.goto("/profile");
  await page.getByRole("button", { name: "Sign out everywhere" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("sends the security headers", async ({ request }) => {
  const response = await request.get("/login");
  const headers = response.headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-powered-by"]).toBeUndefined();
});
