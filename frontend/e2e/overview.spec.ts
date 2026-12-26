import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createIntegration, register } from "./helpers";

const apiUrl = process.env.API_URL ?? "http://localhost:3001/v1";

test("says which integration is failing, even before there is an incident", async ({
  page,
  request,
}) => {
  await register(page);
  const integrationId = await createIntegration(page, "Payments API");
  // Nothing has been heard from it yet, so it is neither healthy nor broken.
  await expect(page.getByText("No data", { exact: true })).toBeVisible();

  await page.goto("/settings/api-keys");
  await page.getByLabel("Key name").fill("Overview key");
  await page.getByRole("button", { name: "Create API key" }).click();
  const key = (await page.locator(".copy-key-box code").innerText()).trim();

  // One call in four fails, each on a different operation, so no incident opens.
  const sent = await request.post(`${apiUrl}/events/ingest`, {
    headers: { authorization: `Bearer ${key}` },
    data: {
      events: Array.from({ length: 20 }, (_, index) => ({
        eventId: randomUUID(),
        integrationId,
        operation: `operation-${index}`,
        environment: "PRODUCTION",
        statusCode: index % 4 === 0 ? 500 : 200,
        latencyMs: 120,
      })),
    },
  });
  expect(sent.status()).toBe(202);

  await expect(async () => {
    await page.goto("/dashboard");
    await expect(page.getByText("is failing 1 in 4 calls")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await expect(page.getByRole("cell", { name: "Degraded" })).toBeVisible();
});

test("fits on a phone without scrolling sideways", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await register(page);
  const id = await createIntegration(page, "A fairly long integration name");

  const paths = [
    "/dashboard",
    "/integrations",
    `/integrations/${id}`,
    "/incidents",
    "/analytics",
    "/settings",
    "/settings/api-keys",
    "/failed-events",
    "/schema-history",
    "/profile",
    "/settings/activity",
    "/forgot-password",
    "/",
    "/docs",
    "/login",
  ];
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `${path} is wider than the screen`).toBeLessThanOrEqual(0);
  }
});
