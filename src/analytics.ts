import type { Context } from "hono";
import { PostHog } from "posthog-node";
import type { AppEnv } from "./app-types";
import { inBackground } from "./background";
import { b64url } from "./encoding";
import type { Env } from "./env";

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
/** PostHog Cloud US ingestion, when POSTHOG_HOST isn't set. */
export const DEFAULT_HOST = "https://us.i.posthog.com";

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
  return analyticsEnabled(c.env);
}

/** analyticsOn, for code that has the bindings but no request. */
export function analyticsEnabled(env: Env): boolean {
  return Boolean(env.POSTHOG_KEY && env.ANALYTICS_ID_SECRET);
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

// "<" escaped so nothing in the values can close the script element.
const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

/**
 * Loads posthog-js from `host`'s assets and inits it with `config`. `beforeInit` is JS run on the config (`c`)
 * first; `afterInit` is JS run once posthog is initialised.
 */
function loader(
  key: string,
  host: string,
  config: Record<string, unknown>,
  { beforeInit = "", afterInit = "" }: { beforeInit?: string; afterInit?: string } = {},
): string {
  const assets = `${host.replace(".i.posthog.com", "-assets.i.posthog.com")}/static/array.js`;
  return `(function(){var c=${json(config)};${beforeInit}var t=document.createElement("script");t.src=${json(assets)};t.async=true;t.crossOrigin="anonymous";t.onload=function(){if(window.posthog){window.posthog.init(${json(key)},c);${afterInit}}};document.head.appendChild(t)})();`;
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
    // Lejar lives on a subdomain of simpanresit.com: keep its cookie on lejar.simpanresit.com, not every subdomain.
    cross_subdomain_cookie: false,
    session_recording: { maskAllInputs: true, maskTextSelector: "*", blockSelector: "img" },
    ...(distinctId === null ? { persistence: "memory" } : { bootstrap: { distinctID: distinctId } }),
  };
  const stripQueries = `c.before_send=function(e){var o=location.origin;function s(p){if(!p)return;for(var k in p){var v=p[k];if(typeof v==="string"&&v.indexOf(o)===0)p[k]=v.split("?")[0].split("#")[0]}}s(e.properties);s(e.$set);s(e.$set_once);return e};`;
  return loader(key, host, config, { beforeInit: stripQueries });
}

/**
 * The posthog-js loader for the page after Account deletion: it reads the browser's stored id only to forget
 * it, so the browser stops sending under the deleted Owner's id. Nothing is captured, and flags, surveys and
 * replay stay off, so nothing goes to PostHog under that id first.
 */
export function browserResetScript(key: string, host: string): string {
  const config = {
    api_host: host,
    person_profiles: "never",
    // The same cookie browserScript wrote, so reset clears it.
    cross_subdomain_cookie: false,
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_surveys: true,
    disable_session_recording: true,
    advanced_disable_flags: true,
    advanced_disable_decide: true,
  };
  return loader(key, host, config, { afterInit: "window.posthog.reset(true);" });
}

/** The posthog-js loader for this response's page, or null when analytics are off. */
export async function pageScript(c: Context<AppEnv>): Promise<string | null> {
  if (!analyticsOn(c)) return null;
  const key = c.env.POSTHOG_KEY!;
  const host = c.env.POSTHOG_HOST || DEFAULT_HOST;
  // The Owner is gone: forget their id rather than bootstrap the browser with it.
  if (c.get("accountDeleted")) return browserResetScript(key, host);
  const userId = c.get("userId");
  const id = userId === undefined ? null : await analyticsId(userId, c.env.ANALYTICS_ID_SECRET!);
  return browserScript(key, host, id);
}
