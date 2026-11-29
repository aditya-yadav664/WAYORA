import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.js",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:5197",
    channel: process.env.WAYORA_TEST_BROWSER || undefined,
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  webServer: {
    command:
      "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5197 --strictPort",
    url: "http://127.0.0.1:5197",
    env: {
      VITE_GEOAPIFY_API_KEY: "fixture",
      VITE_SUPABASE_URL: "https://fixture.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "fixture",
      VITE_GOOGLE_MAPS_API_KEY: "fixture",
    },
  },
});
