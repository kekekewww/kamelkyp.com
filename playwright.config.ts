import { defineConfig, devices } from "@playwright/test";

const loopback = process.env.E2E_LOOPBACK === "1";

const deck = process.env.E2E_DECK === "1";
if (
  deck &&
  !loopback &&
  !/^https:\/\/kamelkyp-com-pr-[1-9]\d*\.[a-z0-9-]+\.workers\.dev$/.test(
    process.env.PREVIEW_URL ?? "",
  )
) {
  throw new Error("The deployed deck suite needs a PR Worker origin");
}

export default defineConfig({
  ...(deck
    ? {
        testDir: "./tests",
        testMatch: [
          "**/e2e-deck/*.spec.ts",
          "**/e2e/{admin-legacy,studio-access,preview,smoke,security-headers}.spec.ts",
        ],
      }
    : { testDir: "./tests/e2e" }),
  workers: 4,
  webServer: loopback
    ? {
        command: "npm run preview:ci",
        url: "http://127.0.0.1:8787/health",
        reuseExistingServer: false,
        timeout: 120_000,
      }
    : undefined,
  use: {
    baseURL: loopback ? "http://127.0.0.1:8787" : process.env.PREVIEW_URL,
    trace: deck && !loopback ? "off" : "retain-on-failure",
  },
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "chromium-mobile", use: { ...devices["Pixel 7"] } },
  ],
});
