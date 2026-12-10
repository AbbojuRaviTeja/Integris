import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.WEB_URL ?? "http://localhost:3000";

// Browser tests need the database, Redis, the API and the worker to be running.
// The web app is started here if it is not running already.
export default defineConfig({
  testDir: "./e2e",
  // The first visit to each page compiles it in development mode.
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: "list",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      // PLAYWRIGHT_CHANNEL=msedge or chrome uses an installed browser instead.
      use: { ...devices["Desktop Chrome"], channel: process.env.PLAYWRIGHT_CHANNEL },
    },
  ],
  webServer: {
    command: "npm run dev",
    url: baseURL,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
