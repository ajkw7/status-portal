import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3100",
    env: {
      DATABASE_URL: "file:./data/e2e-test.db",
      // The tests use plain http.
      COOKIE_SECURE: "false",
      PUBLIC_BASE_URL: "https://status.example.test",
    },
    url: "http://127.0.0.1:3100/api/v1/status.json",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
