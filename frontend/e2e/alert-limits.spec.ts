import { expect, test } from "@playwright/test";
import { createIntegration, register } from "./helpers";

test("saves an integration's alert limits", async ({ page }) => {
  await register(page);
  const id = await createIntegration(page, "Limits check");

  await page.getByRole("tab", { name: "Alerts" }).click();
  await page.getByLabel("A call is slow after (ms)").fill("1500");
  await page.getByLabel("Status codes that are fine").fill("404, 409");
  await page.getByLabel("Alert when this % of calls fail").fill("10");
  await page.getByLabel(/unusual for this integration/).check();
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText("Limits saved.")).toBeVisible();

  await page.goto(`/integrations/${id}`);
  await page.getByRole("tab", { name: "Alerts" }).click();
  await expect(page.getByLabel("A call is slow after (ms)")).toHaveValue("1500");
  await expect(page.getByLabel("Status codes that are fine")).toHaveValue("404, 409");
  await expect(page.getByLabel("Alert when this % of calls fail")).toHaveValue("10");
  await expect(page.getByLabel(/unusual for this integration/)).toBeChecked();
});
