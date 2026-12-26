import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createIntegration, register } from "./helpers";

const apiUrl = process.env.API_URL ?? "http://localhost:3001/v1";

test("adds an integration with an endpoint, then deletes it", async ({ page }) => {
  await register(page);
  await createIntegration(page, "Billing API");

  await page.getByLabel("Path").fill("/v1/invoices");
  await page.getByRole("button", { name: "Add endpoint" }).click();
  await expect(page.getByRole("cell", { name: "/v1/invoices", exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete integration" }).click();
  await expect(page).toHaveURL(/\/integrations$/);
  await expect(page.getByText("Billing API")).toHaveCount(0);
});

test("creates and rotates a key, then works an incident from its events", async ({
  page,
  request,
}) => {
  await register(page);
  const integrationId = await createIntegration(page, "Payments API");

  await page.goto("/settings/api-keys");
  await page.getByLabel("Key name").fill("Browser key");
  await page.getByRole("button", { name: "Create API key" }).click();
  const shownKey = page.locator(".copy-key-box code");
  await expect(shownKey).toBeVisible();
  const firstKey = (await shownKey.innerText()).trim();

  await page.getByRole("button", { name: "Rotate Browser key" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Rotate key" }).click();
  await expect(shownKey).not.toHaveText(firstKey);
  const rotatedKey = (await shownKey.innerText()).trim();

  // Three timeouts are enough to open an incident.
  const sent = await request.post(`${apiUrl}/events/ingest`, {
    headers: { authorization: `Bearer ${rotatedKey}` },
    data: {
      events: [1, 2, 3].map(() => ({
        eventId: randomUUID(),
        integrationId,
        operation: "charge-card",
        environment: "PRODUCTION",
        errorType: "TIMEOUT",
      })),
    },
  });
  expect(sent.status()).toBe(202);

  const incidentLink = page.getByRole("link", { name: /charge-card/ }).first();
  await expect(async () => {
    await page.goto("/incidents");
    await expect(incidentLink).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 40_000 });
  await incidentLink.click();
  // A click that lands while the development server is still compiling is lost.
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "Start investigating" }).click();
  await expect(page.getByText("Status changed to Investigating")).toBeVisible();
  await page.getByRole("button", { name: "Resolve incident" }).click();
  await expect(page.getByRole("button", { name: "Reopen incident" })).toBeVisible();
});
