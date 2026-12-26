import { defineConfig, devices } from "@playwright/test";

const PORT = 4100;
const MOCK_PORT = 4010;
const SUPABASE_PORT = 54322;
/** Published default for local Supabase projects, also in supabase/config.toml. */
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const SUPABASE_SECRET_KEY = "sb_secret_local_only_not_for_hosted_use";
const env = {
  MARKET_DATA_PROVIDER: "nse",
  NSE_MCP_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
  NSE_REQUEST_INTERVAL_MS: "0",
  SUPABASE_URL: `http://127.0.0.1:${SUPABASE_PORT}`,
  SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY,
};
// Set PLAYWRIGHT_CHROMIUM to use a browser that Playwright did not install itself.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM || undefined;

/** Runs the production build against stand-ins for NSE and Supabase, so results do not depend on the market or the network. */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    screenshot: "only-on-failure",
    launchOptions: {
      executablePath,
      // Software WebGL, so the 3D tests also run on machines without a graphics card.
      args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    },
  },
  projects: [
    { name: "desktop", testIgnore: /mobile/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "mobile", testMatch: /mobile/, use: { ...devices["Pixel 7"], deviceScaleFactor: 1 } },
  ],
  webServer: [
    {
      command: "npx tsx tests/support/mock-nse.ts",
      env: { MOCK_PORT: String(MOCK_PORT) },
      port: MOCK_PORT,
      reuseExistingServer: true,
    },
    {
      command: "npx tsx tests/support/supabase.ts",
      env: { SUPABASE_PORT: String(SUPABASE_PORT), SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY },
      port: SUPABASE_PORT,
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: `npm run build && npx next start -H 127.0.0.1 -p ${PORT}`,
      env,
      port: PORT,
      timeout: 240_000,
      reuseExistingServer: true,
    },
  ],
});
