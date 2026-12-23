import { env } from "cloudflare:workers";
import { expect } from "vitest";
import { b64url, bytesFromB64url } from "../src/encoding";
import type { Vapid } from "../src/web-push";

const P256_ECDH = { name: "ECDH", namedCurve: "P-256" } as const;

export async function vapidKeys(): Promise<Vapid> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"])) as CryptoKeyPair;
  return {
    publicKey: b64url((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer),
    privateKey: ((await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey).d!,
    subject: "mailto:reminders@example.com",
  };
}

/** A browser that turned reminders on: its push subscription, and what it can decrypt. */
export type Device = { endpoint: string; p256dh: string; auth: string; privateKey: CryptoKey; authSecret: Uint8Array };

/** A browser's fresh push subscription, not yet saved anywhere. */
export async function newDevice(origin = "https://fcm.googleapis.com"): Promise<Device> {
  const pair = (await crypto.subtle.generateKey(P256_ECDH, true, ["deriveBits"])) as CryptoKeyPair;
  const authSecret = crypto.getRandomValues(new Uint8Array(16));
  const device = {
    endpoint: `${origin}/${crypto.randomUUID()}`,
    p256dh: b64url((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer),
    auth: b64url(authSecret),
    privateKey: pair.privateKey,
    authSecret,
  };
  return device;
}

/** A device the owner already turned reminders on for. */
export async function addDevice(userId: number, origin = "https://fcm.googleapis.com"): Promise<Device> {
  const device = await newDevice(origin);
  await env.DB.prepare(
    "INSERT INTO reminder_devices (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(userId, device.endpoint, device.p256dh, device.auth, new Date().toISOString())
    .run();
  return device;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: string | Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const infoBytes = typeof info === "string" ? new TextEncoder().encode(info) : info;
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: infoBytes }, key, bytes * 8));
}

/** What the device reads from a push body: the receiving side of RFC 8291 §3.4. */
export async function decrypt(device: Device, body: Uint8Array): Promise<unknown> {
  const salt = body.slice(0, 16);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const sender = await crypto.subtle.importKey("raw", asPublic, P256_ECDH, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: sender } as unknown as SubtleCryptoDeriveKeyAlgorithm, device.privateKey, 256));
  const uaPublic = bytesFromB64url(device.p256dh);
  const info = new Uint8Array([...new TextEncoder().encode("WebPush: info\0"), ...uaPublic, ...asPublic]);
  const ikm = await hkdf(device.authSecret, ecdh, info, 32);
  const cek = await crypto.subtle.importKey("raw", await hkdf(salt, ikm, "Content-Encoding: aes128gcm\0", 16), "AES-GCM", false, ["decrypt"]);
  const nonce = await hkdf(salt, ikm, "Content-Encoding: nonce\0", 12);
  const record = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, cek, body.slice(21 + idlen)));
  expect(record.at(-1)).toBe(2);
  return JSON.parse(new TextDecoder().decode(record.slice(0, -1)));
}

export type Push = { endpoint: string; headers: Headers; body: Uint8Array };

/** A push service that answers each endpoint with `statusFor` (201 by default), recording every request. */
export function pushService(statusFor: (endpoint: string) => number = () => 201) {
  const pushes: Push[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const endpoint = String(input);
    pushes.push({ endpoint, headers: new Headers(init?.headers), body: new Uint8Array(init?.body as Uint8Array) });
    return new Response(null, { status: statusFor(endpoint) });
  }) as typeof fetch;
  return { pushes, fetchFn };
}

