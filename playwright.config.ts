import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e", fullyParallel: false, workers: 1, timeout: 120000,
  outputDir: "test-results/browser",
  expect: { timeout: 20000 }, retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL: "http://127.0.0.1:3100", trace: "retain-on-failure", screenshot: "only-on-failure", actionTimeout: 20000, navigationTimeout: 30000, serviceWorkers: "block",
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: { command: "node node_modules/next/dist/bin/next start --port 3100 --hostname 127.0.0.1", url: "http://127.0.0.1:3100/login", reuseExistingServer: false, timeout: 120000 },
});
