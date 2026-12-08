import { describe, expect, it } from "vitest";
import { b64url as b64u, bytesFromB64url as unb64u } from "../src/encoding";
import { encrypt, vapidAuth } from "../src/web-push";

// RFC 8291 §5 and Appendix A: the worked example, verbatim.
const RFC = {
  authSecret: "BTBZMqHH6r4Tts7J_aSIgg",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  plaintext: "When I grow up, I want to be a watermelon",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
    "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
    "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

describe("push message encryption", () => {
  it("produces the RFC 8291 example body for its keys and salt", async () => {
    const pub = unb64u(RFC.asPublic);
    const jwk = { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)) };
    const algo = { name: "ECDH", namedCurve: "P-256" };
    const sender = {
      publicKey: await crypto.subtle.importKey("jwk", jwk, algo, true, []),
      privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: RFC.asPrivate }, algo, false, ["deriveBits"]),
    };

    const body = await encrypt(
      { p256dh: RFC.uaPublic, auth: RFC.authSecret },
      new TextEncoder().encode(RFC.plaintext),
      { sender, salt: unb64u(RFC.salt) },
    );

    expect(b64u(body)).toBe(RFC.body);
  });
});

/** A VAPID key pair in the form it's stored: the raw public point and the private scalar, both base64url. */
async function vapidKeys() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  return {
    verifyKey: pair.publicKey,
    publicKey: b64u((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer),
    privateKey: ((await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey).d!,
  };
}

describe("VAPID authorization", () => {
  it("signs an ES256 JWT for the push service's origin, valid under 24 hours, naming our contact", async () => {
    const keys = await vapidKeys();
    const now = new Date("2026-12-09T01:00:00Z");

    const header = await vapidAuth(
      "https://web.push.apple.com/QGuQyavXutnMH5V8/abc",
      { publicKey: keys.publicKey, privateKey: keys.privateKey, subject: "mailto:reminders@example.com" },
      now,
    );

    const [, jwt, k] = header.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(keys.publicKey);
    const [head, claims, sig] = jwt.split(".");
    const json = (part: string) => JSON.parse(new TextDecoder().decode(unb64u(part)));
    expect(json(head)).toEqual({ typ: "JWT", alg: "ES256" });
    const { aud, sub, exp } = json(claims);
    expect(aud).toBe("https://web.push.apple.com");
    expect(sub).toBe("mailto:reminders@example.com");
    const nowS = now.getTime() / 1000;
    expect(exp).toBeGreaterThan(nowS);
    expect(exp).toBeLessThanOrEqual(nowS + 24 * 3600);
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      keys.verifyKey,
      unb64u(sig),
      new TextEncoder().encode(`${head}.${claims}`),
    );
    expect(valid).toBe(true);
  });
});
