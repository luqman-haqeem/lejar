import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          // An empty database the migration tests apply migrations to step by step, apart from DB.
          d1Databases: ["MIGRATION_DB"],
          bindings: {
            TEST_MIGRATIONS: migrations,
            GOOGLE_CLIENT_ID: "test-client-id",
            GOOGLE_CLIENT_SECRET: "test-client-secret",
            SESSION_SECRET: "test-session-secret",
            SCAN_QUOTA_KEY: "test-scan-quota-key",
            OPENROUTER_API_KEY: "test-openrouter-key",
            CONTACT_EMAIL: "contact@example.com",
            // A key pair for tests only; production's private key is a secret.
            VAPID_PUBLIC_KEY: "BIJrCee4NA2hyk3LCFxd3D6vWsGdqEenSB9ZmJ2ExmBM2aVr7pMehPhZ7DQ_SLOdSTGQMAo8i6S5VfIDMOdmoU0",
            VAPID_PRIVATE_KEY: "V0HgZNrG27mejIDPNNgDgNjiYCROV8k5UiMiAb57BD0",
            APP_ORIGIN: "https://lejar.example",
            // Analytics off unless a test passes a key (and a fake fetch); never the real project.
            POSTHOG_KEY: "",
            ANALYTICS_ID_SECRET: "test-analytics-secret",
            // The PostHog purge sends nothing unless a test passes a key (and a fake fetch).
            POSTHOG_PERSONAL_API_KEY: "",
            // Off unless a test turns it on, whatever .dev.vars says.
            DEV_LOGIN: "",
          },
        },
      }),
    ],
    test: { setupFiles: ["./test/setup.ts"] },
  };
});
