import { defineConfig, devices } from "@playwright/test";
import { E2E } from "./e2e/env";

const baseURL = `http://localhost:${E2E.port}`;

// One production build served by `next start`, on a throwaway PGlite database that e2e/seed.mts recreates on
// every run. The env below is passed to the server directly; Next.js never lets .env files override it.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    // Skips the opening animation, which plays once per tab.
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx tsx e2e/seed.mts && npx next build && npx next start --port ${E2E.port}`,
    url: `${baseURL}/login`,
    timeout: 300_000,
    reuseExistingServer: false,
    stdout: "pipe",
    env: {
      DATABASE_URL: `pglite:${E2E.pgliteDir}`,
      DATABASE_URL_UNPOOLED: "",
      APP_USER_EMAIL: E2E.email,
      SESSION_SECRET: E2E.sessionSecret,
      APP_URL: baseURL,
      RESEND_API_KEY: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
