import type { Context } from "hono";
import { PostHog } from "posthog-node";
import type { AppEnv } from "./app-types";
import { inBackground } from "./background";
import { b64url } from "./encoding";

// Usage analytics (ADR 0002): business events go to PostHog under a pseudonymous id, carrying counts
// and enums only. Never an email, plate, workshop, amount, note, Service line text or receipt key.

/** The events the Worker sends, with the properties each carries. */
export type AnalyticsEvents = {
  "signed up": Record<string, never>;
  "vehicle added": { type: "car" | "motorbike" };
  "service saved":
    | { source: "typed"; with_km: boolean }
    | { source: "scan"; with_km: boolean; fields_prefilled: number; fields_changed: number; fields_left_blank: number };
  "receipt scanned": { read: boolean };
  "scan cap hit": { cap: "per_user" | "global" };
  "data exported": Record<string, never>;
};

const enc = new TextEncoder();
const DEFAULT_HOST = "https://us.i.posthog.com";

/**
 * The owner's PostHog distinct_id: HMAC-SHA256 of their user id under ANALYTICS_ID_SECRET, base64url.
 * Stable for one owner, unlinkable to the id or email without the secret.
 */
export async function analyticsId(userId: number, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(String(userId))));
}

/** True when analytics are on: a project key and an id secret are both set. */
export function analyticsOn(c: Context<AppEnv>): boolean {
  return Boolean(c.env.POSTHOG_KEY && c.env.ANALYTICS_ID_SECRET);
}

/**
 * Sends one event for `userId` (default: the signed-in owner) after the response. Does nothing when
 * analytics are off; a PostHog failure is logged and never reaches the request. Properties that take a
 * lookup are given as a function, run only when analytics are on and inside the same guard.
 */
export async function track<E extends keyof AnalyticsEvents>(
  c: Context<AppEnv>,
  event: E,
  properties: AnalyticsEvents[E] | (() => Promise<AnalyticsEvents[E]>),
  userId: number = c.get("userId"),
): Promise<void> {
  if (!analyticsOn(c)) return;
  const { POSTHOG_KEY: key, POSTHOG_HOST: host, ANALYTICS_ID_SECRET: secret } = c.env;
  const fetchFn = c.get("analyticsFetch") ?? fetch;
  const send = async () => {
    const client = new PostHog(key!, {
      host: host || DEFAULT_HOST,
      fetch: fetchFn,
      flushAt: 1,
      flushInterval: 0,
      fetchRetryCount: 0,
      disableCompression: true,
      disableGeoip: true,
    });
    let failure: unknown = null;
    client.on("error", (e) => {
      failure = e;
    });
    await client.captureImmediate({
      distinctId: await analyticsId(userId, secret!),
      event,
      properties: {
        ...(typeof properties === "function" ? await properties() : properties),
        $process_person_profile: false,
        $geoip_disable: true,
      },
      disableGeoip: true,
    });
    if (failure !== null) throw failure;
  };
  await inBackground(
    c,
    send().catch((e) => console.warn(`analytics: "${event}" not sent`, e instanceof Error ? e.message : e)),
  );
}

/**
 * The posthog-js loader for a page: anonymous (kept in memory only, so it never picks up a signed-in
 * id) when `distinctId` is null, else bootstrapped with the owner's id so browser and Worker events
 * join. Taps are captured with text and attributes masked; replay masking is set for the day replay is
 * turned on. Query strings are dropped from the app's own URLs, since some carry what was typed
 * (/services/new?workshop=…).
 */
export function browserScript(key: string, host: string, distinctId: string | null): string {
  const config = {
    api_host: host,
    person_profiles: "never",
    autocapture: true,
    capture_pageview: true,
    mask_all_text: true,
    mask_all_element_attributes: true,
    session_recording: { maskAllInputs: true, maskTextSelector: "*", blockSelector: "img" },
    ...(distinctId === null ? { persistence: "memory" } : { bootstrap: { distinctID: distinctId } }),
  };
  const assets = `${host.replace(".i.posthog.com", "-assets.i.posthog.com")}/static/array.js`;
  // "<" escaped so nothing in the values can close the script element.
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
  return `(function(){var c=${json(config)};c.before_send=function(e){var o=location.origin;function s(p){if(!p)return;for(var k in p){var v=p[k];if(typeof v==="string"&&v.indexOf(o)===0)p[k]=v.split("?")[0].split("#")[0]}}s(e.properties);s(e.$set);s(e.$set_once);return e};var t=document.createElement("script");t.src=${json(assets)};t.async=true;t.crossOrigin="anonymous";t.onload=function(){window.posthog&&window.posthog.init(${json(key)},c)};document.head.appendChild(t)})();`;
}

/** The posthog-js loader for this response's page, or null when analytics are off. */
export async function pageScript(c: Context<AppEnv>): Promise<string | null> {
  if (!analyticsOn(c)) return null;
  const userId = c.get("userId");
  const id = userId === undefined ? null : await analyticsId(userId, c.env.ANALYTICS_ID_SECRET!);
  return browserScript(c.env.POSTHOG_KEY!, c.env.POSTHOG_HOST || DEFAULT_HOST, id);
}
