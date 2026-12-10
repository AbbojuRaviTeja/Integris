import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export const password = "correct-horse-battery-1";

export function newEmail() {
  return `e2e-${randomUUID()}@example.com`;
}

/** Creates an account through the sign-up form and lands on the dashboard. */
export async function register(page: Page, email = newEmail()) {
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Browser Test");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  // A click that lands while the development server is still compiling is lost.
  await page.waitForLoadState("networkidle");
  return email;
}

export async function signIn(page: Page, email: string, secret = password) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Adds an integration through the form and returns its ID. */
export async function createIntegration(page: Page, name: string) {
  await page.goto("/integrations/new");
  await page.getByLabel("Integration name").fill(name);
  const provider = page.getByLabel("Provider", { exact: true });
  // The options are loaded from the API.
  await expect(provider.locator("option").nth(1)).toBeAttached();
  await provider.selectOption({ index: 1 });
  await page.getByRole("button", { name: "Create integration" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  return page.url().split("/").pop()!;
}
