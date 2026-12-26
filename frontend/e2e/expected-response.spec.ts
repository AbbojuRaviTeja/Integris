import { expect, test } from "@playwright/test";
import { createIntegration, register } from "./helpers";

test("saves an expected response from an example, then removes it", async ({ page }) => {
  await register(page);
  await createIntegration(page, "Expected check");

  await page.getByRole("tab", { name: "Expected responses" }).click();
  await page.getByLabel("Operation name").fill("create-charge");
  const example = page.getByLabel("Example response (JSON)");
  await example.fill("{ not json");
  await page.getByRole("button", { name: "Save expected response" }).click();
  await expect(page.getByText("The example is not valid JSON.")).toBeVisible();

  await example.fill('{ "id": "ch_1", "amount": 500 }');
  await page.getByRole("button", { name: "Save expected response" }).click();
  await expect(page.getByText("Expected response saved.")).toBeVisible();

  const remove = page.getByRole("button", {
    name: "Stop expecting the response of create-charge",
  });
  await remove.click();
  await expect(remove).toHaveCount(0);
});
