export type Env = {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Receipt photos, keyed receipts/<userId>/<uuid>.<ext>. Never public. */
  RECEIPTS: R2Bucket;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  SESSION_SECRET: string;
  /** Secret for the HMAC that makes the key scans are counted under (ADR 0005). Changing it restarts the day's counts. */
  SCAN_QUOTA_KEY: string;
  OPENROUTER_API_KEY: string;
  /** OpenRouter vision model for receipt scans. */
  SCAN_MODEL: string;
  /** AI scans allowed per user per Malaysia day (reaching it never stops manual logging). */
  SCAN_CAP_PER_USER: string;
  /** AI scans allowed per Malaysia day across all users: a backstop on the OpenRouter bill. */
  SCAN_CAP_GLOBAL: string;
  /** Shown on the Terms and Privacy pages for questions and deletion requests. A secret, to keep the address out of the repo. */
  CONTACT_EMAIL: string;
  /** Web Push (VAPID) public key: the raw P-256 point, base64url. Devices subscribe with it, so never change it casually. */
  VAPID_PUBLIC_KEY: string;
  /** Web Push (VAPID) private key: the 32-byte scalar, base64url. A secret. */
  VAPID_PRIVATE_KEY: string;
  /** Where the app is served, for links in Reminders (a cron run has no request to take it from). */
  APP_ORIGIN: string;
  /** PostHog project token (public by design). Unset or empty: no analytics, Worker or browser. */
  POSTHOG_KEY?: string;
  /** PostHog ingestion host, e.g. https://us.i.posthog.com. */
  POSTHOG_HOST?: string;
  /** Secret the owner's PostHog distinct_id is an HMAC under (ADR 0002). A secret; analytics are off without it. */
  ANALYTICS_ID_SECRET?: string;
  /**
   * PostHog personal API key, for purging a deleted Owner's usage data (ADR 0002). A secret: scoped to the Lejar
   * project, person read and write only. Unset: the purge sends nothing and the queue waits.
   */
  POSTHOG_PERSONAL_API_KEY?: string;
  /** The Lejar PostHog project's id, for the purge's private API calls. */
  POSTHOG_PROJECT_ID?: string;
  /**
   * Local development only: "1" in .dev.vars offers "Sign in as local dev user" on localhost, since
   * Google sign-in can't complete there. Never set in production; it also refuses any non-local host.
   */
  DEV_LOGIN?: string;
};
