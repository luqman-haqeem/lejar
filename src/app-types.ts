import type { Env } from "./env";

/**
 * `today` is the signed-in request's date in Asia/Kuala_Lumpur (ISO), set once by the auth middleware.
 * `analyticsFetch` is the fetch PostHog events go out through, when a test injects one.
 * `accountDeleted` is set once this request deleted the Owner: the page forgets the browser's analytics id and
 * no after-save work runs for them.
 */
export type AppEnv = {
  Bindings: Env;
  Variables: { userId: number; today: string; analyticsFetch?: typeof fetch; accountDeleted?: true };
};
