import { expect, test } from "@playwright/test";
import { register } from "./helpers";

test("opens the analytics page from the sidebar", async ({ page }) => {
  await register(page);

  await page.getByRole("link", { name: "Analytics" }).click();
  await expect(page.getByRole("heading", { name: "Analytics", level: 1 })).toBeVisible();
  // A new workspace has no calls; without ClickHouse the page says so instead of failing.
  await expect(page.getByText(/No calls in this period|Analytics is not available/)).toBeVisible();
});
