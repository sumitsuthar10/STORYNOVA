import { defineConfig } from "@playwright/test";
export default defineConfig({
  webServer: process.env.DEVICE_TEST
    ? {
        command: process.env.PUBLIC_TEST
          ? "node server.mjs"
          : "npm run serve:device -- --port 13030",
        url: "http://127.0.0.1:13030",
        reuseExistingServer: false,
      }
    : undefined,
  testDir: "tests",
  workers: 1,
  timeout: 90000,
  expect: { timeout: 15000 },
  use: {
    actionTimeout: 15000,
    channel: "chrome",
    baseURL: "http://127.0.0.1:13030",
    viewport: { width: 1440, height: 900 },
  },
});
