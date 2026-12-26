import { expect, test } from "@playwright/test";
import { register, signIn } from "./helpers";

test("sends a signed-out visitor to the sign-in page", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("creates an account, signs out and signs back in", async ({ page }) => {
  const email = await register(page);

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login/);

  await signIn(page, email, "wrong-password-123");
  await expect(page.getByText("Authentication failed")).toBeVisible();

  await signIn(page, email);
  await expect(page).toHaveURL(/\/dashboard$/);
});
