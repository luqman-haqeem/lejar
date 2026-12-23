import { b64url } from "./encoding";
import type { Env } from "./env";
import { hmac } from "./session";
import { getGoogleSub } from "./users";

/**
 * The key an Owner's scans are counted under (ADR 0005): HMAC-SHA256 of their Google sub under SCAN_QUOTA_KEY,
 * base64url. The same Google account always gets the same key, whatever its user id.
 */
export async function scanAccountKey(env: Env, userId: number): Promise<string> {
  if (!env.SCAN_QUOTA_KEY) throw new Error("SCAN_QUOTA_KEY is not set");
  const sub = await getGoogleSub(env.DB, userId);
  if (sub === null) throw new Error("no such Owner to count a scan for");
  return b64url(await hmac(env.SCAN_QUOTA_KEY, sub));
}
