// Sending Web Push with Web Crypto only: RFC 8291 (aes128gcm message encryption) and RFC 8292 (VAPID).
// See docs/research/2026-12-08-web-push-on-workers.md.

import { b64url, bytesFromB64url } from "./encoding";

const enc = new TextEncoder();
const P256_ECDH = { name: "ECDH", namedCurve: "P-256" } as const;
/** ECDH with the other side's public key. Workers' types call the standard `public` member `$public`. */
const ecdhWith = (key: CryptoKey) => ({ name: "ECDH", public: key }) as unknown as SubtleCryptoDeriveKeyAlgorithm;

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** A device's push keys, as the browser's PushSubscription.toJSON() gives them (base64url). */
export type PushKeys = { p256dh: string; auth: string };

/**
 * The request body for one push message (RFC 8291 §3.4, RFC 8188 §2.1): a fresh sender key and salt each time.
 * `fixed` is for the RFC's worked example only.
 */
export async function encrypt(
  keys: PushKeys,
  plaintext: Uint8Array,
  fixed?: { sender: CryptoKeyPair; salt: Uint8Array },
): Promise<Uint8Array> {
  const uaPublic = bytesFromB64url(keys.p256dh);
  const authSecret = bytesFromB64url(keys.auth);
  const ua = await crypto.subtle.importKey("raw", uaPublic, P256_ECDH, false, []);
  const sender =
    fixed?.sender ?? ((await crypto.subtle.generateKey(P256_ECDH, true, ["deriveBits"])) as CryptoKeyPair);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const asPublic = new Uint8Array((await crypto.subtle.exportKey("raw", sender.publicKey)) as ArrayBuffer);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits(ecdhWith(ua), sender.privateKey, 256));

  const ikm = await hkdf(authSecret, ecdh, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // One record: the plaintext and the last-record delimiter, no extra padding.
  const record = concat(plaintext, new Uint8Array([2]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, record));

  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096);
  return concat(salt, recordSize, new Uint8Array([asPublic.length]), asPublic, ciphertext);
}

/** Our VAPID key pair (base64url: the raw 65-byte public point, the 32-byte private scalar) and contact URL. */
export type Vapid = { publicKey: string; privateKey: string; subject: string };

/**
 * The Authorization header for pushes to `endpoint`'s push service (RFC 8292 §2-3). It's good for every endpoint on
 * that origin for 12 hours. Web Crypto's ECDSA signature is already the raw r||s that ES256 wants.
 */
export async function vapidAuth(endpoint: string, vapid: Vapid, now: Date): Promise<string> {
  const pub = bytesFromB64url(vapid.publicKey);
  const jwk = { kty: "EC", crv: "P-256", x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)), d: vapid.privateKey };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const header = b64url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const exp = Math.floor(now.getTime() / 1000) + 12 * 3600;
  const claims = b64url(JSON.stringify({ aud: new URL(endpoint).origin, exp, sub: vapid.subject }));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64url(sig)}, k=${vapid.publicKey}`;
}

/**
 * The push services browsers use: Chrome (two), Firefox, Safari and Edge. "*." stands for any subdomain. From
 * https://github.com/pushpad/known-push-services, without its staging hosts and the retired GCM one.
 */
const PUSH_SERVICES = [
  "fcm.googleapis.com",
  "jmt17.google.com",
  "updates.push.services.mozilla.com",
  "*.push.services.mozilla.com",
  "*.push.apple.com",
  "*.notify.windows.com",
];

/** Whether an endpoint is on a browser's push service. Lejar sends nowhere else, whatever a subscription says. */
export function isPushEndpoint(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const { protocol, hostname, port } = new URL(endpoint);
  if (protocol !== "https:" || port !== "") return false;
  return PUSH_SERVICES.some((s) => (s.startsWith("*.") ? hostname.endsWith(s.slice(1)) : hostname === s));
}

/** A device's push subscription: where to POST, and its keys. */
export type PushSubscriptionJSON = PushKeys & { endpoint: string };

/** How long a push service keeps a message for a device that's offline: a day, until the next Reminder. */
const TTL_SECONDS = 86_400;

/** POSTs one encrypted message to a device's push service, returning its response (201 when accepted). */
export async function sendPush(
  sub: PushSubscriptionJSON,
  payload: string,
  authorization: string,
  fetchFn: typeof fetch,
): Promise<Response> {
  return fetchFn(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: authorization,
      TTL: String(TTL_SECONDS),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
    },
    body: await encrypt(sub, enc.encode(payload)),
  });
}
