import { b64url, fromB64url } from "./encoding";

// Session cookie value: base64url("<userId>|<expiresMs>|<version>") + "." + base64url(HMAC-SHA256).

/** Who a session is for, and the user's session_version when they signed in: it's over once theirs has moved on. */
export type Session = { userId: number; version: number };

export const SESSION_DAYS = 30;
export const SESSION_TTL_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

const enc = new TextEncoder();

export async function hmac(secret: string, payload: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, enc.encode(payload));
}

export async function signSession({ userId, version }: Session, secret: string, now = Date.now()): Promise<string> {
  const payload = b64url(`${userId}|${now + SESSION_TTL_MS}|${version}`);
  return `${payload}.${b64url(await hmac(secret, payload))}`;
}

/**
 * The session in a cookie we signed that hasn't expired, or null. Whether its version is still the user's current one
 * is for the caller to check. Cookies from before versions existed have none, and count as version 0.
 */
export async function verifySession(
  cookie: string | undefined,
  secret: string,
  now = Date.now(),
): Promise<Session | null> {
  if (!cookie) return null;
  const parts = cookie.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;

  const expected = b64url(await hmac(secret, payload));
  if (!timingSafeEqual(sig, expected)) return null;

  const decoded = fromB64url(payload);
  const match = decoded?.match(/^(\d+)\|(\d+)(?:\|(\d+))?$/);
  if (!match) return null;
  const [, id, expires, version] = match;
  if (Number(expires) < now) return null;
  return { userId: Number(id), version: Number(version ?? 0) };
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
