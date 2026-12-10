import { expect, test } from "@playwright/test";
import { register } from "./helpers";

test("opens the failed events page from the sidebar", async ({ page }) => {
  await register(page);

  await page.getByRole("link", { name: "Failed events" }).click();
  await expect(page.getByRole("heading", { name: "Failed events", level: 1 })).toBeVisible();
  await expect(page.getByText("Nothing has failed")).toBeVisible();
});
