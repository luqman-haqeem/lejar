import type { Env } from "./env";

/**
 * `today` is the signed-in request's date in Asia/Kuala_Lumpur (ISO), set once by the auth middleware.
 * `analyticsFetch` is the fetch PostHog events go out through, when a test injects one.
 * `analyticsReset` asks this page's analytics loader to forget the browser's id (after Account deletion).
 */
export type AppEnv = {
  Bindings: Env;
  Variables: { userId: number; today: string; analyticsFetch?: typeof fetch; analyticsReset?: true };
};
