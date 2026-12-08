# Web Push from a Cloudflare Worker cron (research, 2026-12-08)

Question: how do we send Web Push notifications from Lejar's `scheduled` handler (daily cron, `0 1 * * *` UTC = 09:00 MYT) to browser push subscriptions (endpoint + `p256dh` + `auth`), including iPhone Home Screen web apps, on the Workers Free plan?

Sources are primary: RFCs, W3C specs, Cloudflare/Apple/Mozilla/Firebase docs, MDN, and the published npm tarballs of each library. Where I use something that isn't primary, I say so. "Verified locally" means I ran it. The scratch probe was in the session scratchpad and is not in the repo.

---

## Answer / recommendation

- **Write our own sender, about 60 lines of TypeScript, using only `crypto.subtle`.** Every step Web Push needs is a standard Web Crypto operation that Workers supports: ECDH P-256, HKDF-SHA-256, AES-128-GCM, and ECDSA P-256/SHA-256. ECDSA in Web Crypto already outputs the raw `r||s` signature that JWT ES256 needs, so no DER conversion is required. The sketch in [Appendix A](#appendix-a-hand-rolled-sender-verified) reproduces the RFC 8291 §5 test vector byte for byte. I checked this in Node 24 and in local `wrangler dev` (workerd, `compatibility_date` 2026-11-01, `nodejs_compat`). Its JWT also verifies as ES256. It bundles to 1.5 KiB gzip and has no dependencies.
- **If we'd rather use a library, use `@block65/webcrypto-web-push` 2.0.0.** It's MIT on npm, depends only on `uint8array-extras`, bundles to 3.4 KiB gzip, uses `aes128gcm` and `crypto.subtle` throughout, and ran fine in local workerd. Two defaults need care: it pads every message to 4096 bytes, and its default TTL is 60 s, so set `ttl` explicitly.
- **Don't use `@pushforge/builder` or `webpush-webcrypto`.** Both send the legacy `aesgcm` content encoding (draft-era `Crypto-Key`/`Encryption` headers). RFC 8291 §4 says an application server "MUST NOT use other content encodings" than `aes128gcm`.
- **Avoid `web-push` 4.0.0.** It's the reference library and its `generateRequestDetails()` did run in local workerd under `nodejs_compat`. But it is built on Node `crypto`, `https` and `https-proxy-agent`, and it adds about 47 KiB gzip to the bundle. That's no better than a 60-line file, and I couldn't test it in production.
- **The real constraint is the Free plan: 10 ms CPU and 50 subrequests per cron invocation, and D1 queries count toward the 50.** Each push costs about 1.1 ms CPU to encrypt and 0.45 ms to sign a JWT (Node on an i5-6500, used as a stand-in, not measured on Workers). So one cron run can safely send only a handful of pushes, around 5–6. To stay within that:
  - sign one JWT per push-service origin per run, not per message (Apple also says "Don't refresh your JWT more frequently than once per hour");
  - batch the D1 reads;
  - if users grow, move to the Paid plan (30 s default CPU, 10,000 subrequests) or fan the work out (for example a Queue). That's beyond this note.
- **After each send:** on 404 or 410, delete the subscription. On 429 or 5xx, leave it and let tomorrow's run send again (or retry with backoff). On 400, 403 or 413, log it: it's our bug, not a dead subscription.
- **iPhone:** push works only once the app is added to the Home Screen (iOS 16.4+). The manifest needs `display: standalone`, which `public/manifest.webmanifest` already has. `subscribe()` must be called straight from a tap handler. Every push must show a notification, or Safari revokes permission. The JWT must have a `sub` claim that is a `mailto:` or `https:` URL, or Apple returns 403 `BadJwtToken`.

---

## 1. What a Web Push send requires

### 1.1 The HTTP request (RFC 8030)

- The application server POSTs the encrypted body to the subscription's `endpoint` URL (the "push resource"). [RFC 8030 §5](https://www.rfc-editor.org/rfc/rfc8030#section-5)
- A `201 Created` means the push service accepted the message, not that it was delivered. [RFC 8030 §5](https://www.rfc-editor.org/rfc/rfc8030#section-5)
- **`TTL` is required.** It's a non-negative integer number of seconds, and the push service MUST return 400 if it's missing. [RFC 8030 §5.2](https://www.rfc-editor.org/rfc/rfc8030#section-5.2)
  - Apple returns `BadTtl` when TTL "is either missing or isn't a positive number". [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Review-responses-for-push-notification-errors) So don't send `TTL: 0` to Apple.
  - Mozilla accepts 0–2,592,000 (30 days). [autopush errors](https://mozilla-services.github.io/autopush-rs/errors.html)
  - For a daily reminder, something like `TTL: 86400` fits.
- **`Urgency` is optional:** `very-low`, `low`, `normal` or `high`. [RFC 8030 §5.3](https://www.rfc-editor.org/rfc/rfc8030#section-5.3) Apple: "To attempt to deliver the notification immediately, specify `high`." [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Send-your-notification-request-to-the-recipients-endpoint)
- **`Topic` is optional.** It lets a newer message replace an undelivered one. [RFC 8030 §5.4](https://www.rfc-editor.org/rfc/rfc8030#section-5.4) Apple limits it to at most 32 base64url characters. [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Send-your-notification-request-to-the-recipients-endpoint) A per-user topic such as `reminders` would mean an offline phone gets only the latest daily reminder.
- **`Content-Encoding: aes128gcm`**, exactly one value. [RFC 8291 §4](https://www.rfc-editor.org/rfc/rfc8291#section-4) Add `Content-Type: application/octet-stream`. The RFC examples don't require it; it's what every library sends. [`@block65` payload.js L21-23, npm 2.0.0](https://www.npmjs.com/package/@block65/webcrypto-web-push/v/2.0.0)
- **`Authorization: vapid t=<JWT>, k=<base64url public key>`** ([§1.2](#12-vapid-rfc-8292)).
- **Size:** push services MUST NOT return 413 for bodies of 4096 bytes or less. [RFC 8030 §7.2](https://www.rfc-editor.org/rfc/rfc8030#section-7.2) After the 86-byte header, at least 1 byte of padding delimiter and the 16-byte tag, that leaves **at most 3993 bytes of plaintext**. [RFC 8291 §4](https://www.rfc-editor.org/rfc/rfc8291#section-4) Apple: "The payload size is over the limit of 4 KB." [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Review-responses-for-push-notification-errors)

### 1.2 VAPID (RFC 8292)

1. **Key pair.** Keep one long-lived ECDSA P-256 key pair. [RFC 8292 §2](https://www.rfc-editor.org/rfc/rfc8292#section-2) It must be different from the per-message ECDH key. A push service SHOULD reject with 400 if they're the same. [RFC 8292 §3.2](https://www.rfc-editor.org/rfc/rfc8292#section-3.2)
2. **JWT header:** `{"typ":"JWT","alg":"ES256"}`. [RFC 8292 §2.4](https://www.rfc-editor.org/rfc/rfc8292#section-2.4)
3. **JWT claims:**
   - `aud`: MUST be the **origin** of the endpoint URL, for example `https://web.push.apple.com` or `https://fcm.googleapis.com`. [RFC 8292 §2](https://www.rfc-editor.org/rfc/rfc8292#section-2)
   - `exp`: MUST be included and MUST NOT be more than 24 h after the request. [RFC 8292 §2](https://www.rfc-editor.org/rfc/rfc8292#section-2) Use 12 h to allow for clock skew. That's what `web-push`, `@block65` and `web-push-browser` do; this is from the library sources, not a requirement.
   - `sub`: optional in the RFC. It "SHOULD include a contact URI … either a `mailto:` … or an `https:` URI". [RFC 8292 §2.1](https://www.rfc-editor.org/rfc/rfc8292#section-2.1) **Apple effectively requires it**: `BadJwtToken` is returned when "The JWT subject claim isn't a URL or `mailto:`". [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Review-responses-for-push-notification-errors)
4. **Signing.** Sign `base64url(header) + "." + base64url(claims)` with ECDSA P-256 / SHA-256. [RFC 8292 §2](https://www.rfc-editor.org/rfc/rfc8292#section-2) The JWS signature is the **64-byte `R||S`**, each 32 bytes big-endian and not shortened. It is not DER. [RFC 7518 §3.4](https://www.rfc-editor.org/rfc/rfc7518#section-3.4) Encode it base64url without padding.
5. **Header:** `Authorization: vapid t=<jwt>, k=<key>`. `k` is the **65-byte uncompressed X9.62 public key** (`0x04||X||Y`), base64url. [RFC 8292 §3.1–3.2](https://www.rfc-editor.org/rfc/rfc8292#section-3.2) It must match the `applicationServerKey` the browser subscribed with. [RFC 8292 §4.2](https://www.rfc-editor.org/rfc/rfc8292#section-4.2) Apple: `VapidPkHashMismatch`. [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Review-responses-for-push-notification-errors)
6. **Reuse.** A token is valid for every endpoint on the same origin. [RFC 8292 §2](https://www.rfc-editor.org/rfc/rfc8292#section-2) Apple: "Don't refresh your JWT more frequently than once per hour." [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Send-your-notification-request-to-the-recipients-endpoint) So cache one JWT per origin per cron run.

### 1.3 Payload encryption: `aes128gcm` (RFC 8291 + RFC 8188)

Inputs from the subscription: `ua_public` is the 65-byte `p256dh` (base64url-decoded) and `auth_secret` is the 16-byte `auth`. [RFC 8291 §3.1–3.2](https://www.rfc-editor.org/rfc/rfc8291#section-3.1) In the browser, `PushSubscription.toJSON()` produces both as unpadded base64url. [Push API, PushSubscription](https://w3c.github.io/push-api/#pushsubscription-interface)

Steps per message ([RFC 8291 §3.4](https://www.rfc-editor.org/rfc/rfc8291#section-3.4) pseudocode):

1. Generate a **fresh** ECDH P-256 key pair `(as_private, as_public)` and a **random 16-byte `salt`**. [RFC 8291 §3.1](https://www.rfc-editor.org/rfc/rfc8291#section-3.1), [RFC 8188 §2.1](https://www.rfc-editor.org/rfc/rfc8188#section-2.1)
2. `ecdh_secret = ECDH(as_private, ua_public)`, 32 bytes.
3. `IKM = HKDF-SHA256(salt = auth_secret, ikm = ecdh_secret, info = "WebPush: info" || 0x00 || ua_public || as_public, L = 32)`. [RFC 8291 §3.3](https://www.rfc-editor.org/rfc/rfc8291#section-3.3)
4. `CEK = HKDF-SHA256(salt = salt, ikm = IKM, info = "Content-Encoding: aes128gcm" || 0x00, L = 16)`.
5. `NONCE = HKDF-SHA256(salt = salt, ikm = IKM, info = "Content-Encoding: nonce" || 0x00, L = 12)`. With a single record, sequence number 0, so no XOR is needed. [RFC 8291 §3.4](https://www.rfc-editor.org/rfc/rfc8291#section-3.4), [RFC 8188 §2.2–2.3](https://www.rfc-editor.org/rfc/rfc8188#section-2.2)
6. **Padding.** Plaintext `|| 0x02` (last-record delimiter) `||` zero or more `0x00` bytes. [RFC 8188 §2](https://www.rfc-editor.org/rfc/rfc8188#section-2) The receiver MUST reject a delimiter other than `0x02`. [RFC 8291 §4](https://www.rfc-editor.org/rfc/rfc8291#section-4) Extra zero padding is optional; it hides the length.
7. `ciphertext = AES-128-GCM(key = CEK, iv = NONCE, aad = empty)`, which adds 16 bytes for the tag. [RFC 8188 §2](https://www.rfc-editor.org/rfc/rfc8188#section-2)
8. **Body** = header `salt(16) || rs(4, uint32 BE) || idlen(1) = 65 || keyid = as_public(65)`, then a **single record**. That's 86 header bytes. [RFC 8188 §2.1](https://www.rfc-editor.org/rfc/rfc8188#section-2.1), [RFC 8291 §4](https://www.rfc-editor.org/rfc/rfc8291#section-4) `rs` must be larger than the padded plaintext plus 16. 4096 is the usual value (the RFC example uses it).

Test vectors: [RFC 8291 Appendix A](https://www.rfc-editor.org/rfc/rfc8291#appendix-A). The §5 example says `Content-Length: 145`, but the body is really 144 bytes. That's a reported erratum: [Errata 5230](https://errata.rfc-editor.org/rfc8291). My implementation produces the exact 144-byte §5 body.

---

## 2. Can Workers' Web Crypto do all of it?

Yes. The Workers docs list ECDSA (sign/verify, generate/import/export), ECDH (deriveBits, generate/import/export), HKDF (deriveBits, import), HMAC and AES-GCM as supported. ECDSA supports P-256, P-384 and P-521. [Workers Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/) Web Crypto doesn't need `nodejs_compat`. [Workers node:crypto](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/)

| Step | Web Crypto call | Notes / source |
|---|---|---|
| Import `p256dh` | `importKey("raw", bytes65, {name:"ECDH", namedCurve:"P-256"}, false, [])` | The uncompressed point MUST be supported for raw EC public keys. [WebCrypto ECDH import](https://w3c.github.io/webcrypto/#ecdh-operations-import-key) |
| Ephemeral key + its public bytes | `generateKey({name:"ECDH",namedCurve:"P-256"}, true, ["deriveBits"])`, then `exportKey("raw", pub)`, which gives 65 bytes `0x04…` | [WebCrypto ECDH export](https://w3c.github.io/webcrypto/#ecdh-operations-export-key) |
| ECDH secret | `deriveBits({name:"ECDH", public}, priv, 256)` | [WebCrypto ECDH deriveBits](https://w3c.github.io/webcrypto/#ecdh-operations-derive-bits) |
| HKDF | `importKey("raw", ikm, "HKDF", false, ["deriveBits"])`, then `deriveBits({name:"HKDF", hash:"SHA-256", salt, info}, key, L*8)` | A one-block HKDF-Expand (L ≤ 32) equals the RFC's `HMAC(PRK, info‖0x01)`. [WebCrypto HKDF](https://w3c.github.io/webcrypto/#hkdf-operations-derive-bits), [RFC 5869 §2.3](https://www.rfc-editor.org/rfc/rfc5869#section-2.3) |
| AES-GCM | `importKey("raw", cek, "AES-GCM", …)`, then `encrypt({name:"AES-GCM", iv: nonce}, key, padded)` | The output has the 16-byte tag appended, as RFC 8188 expects. [WebCrypto AES-GCM](https://w3c.github.io/webcrypto/#aes-gcm) |
| VAPID sign | `sign({name:"ECDSA", hash:"SHA-256"}, priv, data)` | **Returns r‖s (raw, 64 bytes), not DER.** The spec converts r and s to fixed-length byte strings and concatenates them. [WebCrypto ECDSA sign](https://w3c.github.io/webcrypto/#ecdsa-operations-sign) That is exactly JWS ES256. [RFC 7518 §3.4](https://www.rfc-editor.org/rfc/rfc7518#section-3.4) |

**Key formats:**

- **Public VAPID key**, `"raw"`: 65 bytes uncompressed. That's also the `k=` value and the client's `applicationServerKey`.
- **Private VAPID key:** Web Crypto has **no raw import for EC private keys**. Only `pkcs8` and `jwk` are allowed. [WebCrypto ECDSA import](https://w3c.github.io/webcrypto/#ecdsa-operations-import-key) The neat option is to store the 32-byte scalar `d` as base64url, which is what `web-push generate-vapid-keys` prints ([§7](#7-generating-and-storing-the-vapid-key-pair)). Then import it as JWK `{kty:"EC", crv:"P-256", x, y, d}`, with `x` and `y` sliced from the public key (bytes 1–32 and 33–64). That's what `@block65` does (`vapid.js` L13-22, npm 2.0.0), and what Appendix A does.

**Verified locally:** the Appendix A code passes the RFC 8291 vector, and its JWT verifies with `crypto.subtle.verify`. I ran it under `wrangler dev` 4.169.0 with `compatibility_date: 2026-11-01` and `nodejs_compat`, the same settings as Lejar. In Node, `crypto.verify(…, {dsaEncoding:"ieee-p1363"})` also accepts it, confirming the r‖s format.

**Gaps specific to Workers:**

- None found for these algorithms.
- Workers notes that its algorithm support "differs in some ways from most browsers" without listing which ones. [Workers Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/) I saw no difference for anything used here.
- `performance.now()` is coarse in Workers, so you can't benchmark CPU inside the Worker. See §5.

---

## 3. Libraries

I installed each package from the npm registry and read the published tarball, since that's the code that would actually run. Release dates come from `registry.npmjs.org/<pkg>` `time`. Stars and last push come from the GitHub API (`gh api repos/...`) on 2026-12-08. Bundle sizes are from `wrangler deploy --dry-run` with only that import, on 2026-11-01 with `nodejs_compat`.

| Package (version) | Crypto | Encoding | Last release | Deps | Bundle (gzip) | License | Verdict |
|---|---|---|---|---|---|---|---|
| **hand-rolled** (Appendix A) | `crypto.subtle` | aes128gcm | — | 0 | **1.5 KiB** | ours | **Recommended** |
| [`@block65/webcrypto-web-push`](https://github.com/block65/webcrypto-web-push) 2.0.0 | `crypto.subtle` only (`encrypt.js`, `hkdf.js`, `jwt.js`, `vapid.js`) | aes128gcm | 2026-09-03; repo pushed 2026-10-21; 49★ | `uint8array-extras` | 3.4 KiB | MIT (npm; GitHub shows no SPDX detection) | Good fallback |
| [`web-push`](https://github.com/web-push-libs/web-push) 4.0.0 | **Node** `crypto.createECDH`, `createHmac`, `createCipheriv` (via `http_ece`), `jws`, `asn1.js` | aes128gcm (default) or aesgcm | 2026-11-06; 3.6k★, active | `jws`, `asn1.js`, `http_ece`, `https-proxy-agent` | 47 KiB | MPL-2.0 | Works locally, too heavy |
| [`@pushforge/builder`](https://github.com/draphy/pushforge) 2.0.5 | `crypto.subtle` | **aesgcm (legacy)** | 2026-04-23; 67★ | 0 | not measured | MIT | Reject |
| [`webpush-webcrypto`](https://github.com/alastaircoote/webpush-webcrypto) 1.0.5 | `crypto.subtle` | **aesgcm (legacy)** | 2025-04-22; 16★ | 0 | not measured | MIT | Reject |
| [`web-push-browser`](https://github.com/colecrouter/web-push-browser) 1.4.2 | `crypto.subtle` | aes128gcm or aesgcm (option) | 2025-08-18; 2★ | 0 | not measured | ISC | Too small a project to depend on |

Notes from the source:

- **`web-push`**
  - `src/web-push-lib.js` L2 does `import https from 'node:https'`, and L3 imports `https-proxy-agent`. `sendNotification` uses `https.request` (L363).
  - `src/vapid-helper.js` uses `node:crypto` `createECDH` (L39) and `jws.sign` (L234). `src/encryption-helper.js` uses `createECDH` (L38) and `http_ece`, which uses `createHmac` and `createCipheriv` (`ece.js` L47, L401).
  - Under `nodejs_compat` this *can* work:
    - Workers says "All `node:crypto` APIs are fully supported" except DSA/DH keypair generation, ed448/x448, argon2 and randomUUIDv7. [Workers node:crypto](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/)
    - `https.request` is available when `nodejs_compat` is on and `compatibility_date` ≥ 2025-08-15. It's wrapped around `fetch` and the custom-agent options are mostly unsupported. [Workers node:https](https://developers.cloudflare.com/workers/runtime-apis/nodejs/https/)
  - I ran `generateRequestDetails()` (exported from `src/index.js`) in local workerd and it produced correct-looking `aes128gcm` headers and body. I did **not** test `sendNotification()` or anything in production.
- **`@block65/webcrypto-web-push` 2.0.0**
  - `encryptNotification` pads every plaintext to `4096 - 86 - 17 = 3993` bytes unless `{pad:false}` (`encrypt.js` L7-12, L38-42). So every request body is 4096 bytes, which is allowed by RFC 8030 §7.2.
  - `buildPushPayload` defaults `ttl` to **60 s** (`payload.js` L14). Pass e.g. `ttl: 86400` for reminders.
  - JWT `exp` is +12 h and it includes `iat` (`vapid.js` L23-27, `jwt.js` L9-12).
  - The private key is the base64url `d` and the public key is the base64url raw 65 bytes, the same format as `web-push generate-vapid-keys`.
  - It returns `{headers, body}`; you call `fetch` yourself.
- **`@pushforge/builder` 2.0.5:** `dist/lib/vapid.js` L29-35 sets `Content-Encoding: 'aesgcm'` with `Encryption: salt=` and `Crypto-Key: dh=` headers. `payload.js` derives with `"Content-Encoding: aesgcm\0"`. That's the pre-RFC draft scheme, which RFC 8291 §4 rules out.
- **`webpush-webcrypto` 1.0.5:** `lib/payload.js` L263-267 uses the same legacy `aesgcm` headers.

**Recommendation:** hand-roll. It's about 60 non-blank lines (Appendix A), verified against the RFC vector, has no dependency to watch, and the logic is fixed by RFCs that won't change. Add a unit test that checks the RFC 8291 §5 vector (Appendix A shows how to inject the fixed key and salt). If we'd rather not own the crypto, `@block65/webcrypto-web-push` is the only candidate I'd accept, with an explicit `ttl`.

---

## 4. Push service responses

**RFC 8030:**

- `201` means accepted. [§5](https://www.rfc-editor.org/rfc/rfc8030#section-5)
- A push service "MUST return a 404 (Not Found)" for an expired subscription. [§7.3](https://www.rfc-editor.org/rfc/rfc8030#section-7.3)
- `413` is allowed only for bodies over 4096 bytes. [§7.2](https://www.rfc-editor.org/rfc/rfc8030#section-7.2)
- `429` means rate limited, and SHOULD carry `Retry-After`. [§8.4](https://www.rfc-editor.org/rfc/rfc8030#section-8.4)
- A missing TTL gives `400`. [§5.2](https://www.rfc-editor.org/rfc/rfc8030#section-5.2)
- An invalid VAPID token MAY give `403`. [RFC 8292 §2](https://www.rfc-editor.org/rfc/rfc8292#section-2)
- `410` appears in RFC 8030 only for receipts (§6.2–6.3). In practice push services use it for unsubscribed endpoints (below).

| Status | Apple ([doc](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Review-responses-for-push-notification-errors)) | Mozilla autopush ([errors](https://mozilla-services.github.io/autopush-rs/errors.html)) | FCM / Chrome | Action for Lejar |
|---|---|---|---|---|
| 201 | Success | 20x accepted | 201 | done |
| 404 | "invalid `:path` value" | errno 102 "Invalid URL endpoint … should not be used again" | "delete the PushSubscription" ¹ | **delete subscription** |
| 410 | "The device token has expired." | errno 103/105/106: user "permanently unavailable" | "no longer valid and should be removed" ¹ | **delete subscription** |
| 400 | Bad request (`BadTtl`, `BadUrgency`, `BadWebPushRequest`, …) | errno 101/110–113 | `UnauthorizedRegistration` for VAPID problems ¹ | log: our bug |
| 401/403 | 403 auth (`BadJwtToken`, `BadVapidPublicKey`, `VapidPkHashMismatch`, `BadAuthorizationHeader`) | 401 errno 109 | — | log: our bug (key/JWT) |
| 413 | `PayloadTooLarge` (over 4 KB) | errno 104 | 413 ¹ | log: shrink payload |
| 429 | `TooManyRequests` | `Retry-After`; back off (errno 201) | Retry-After, default 60 s ² | **keep**, retry later |
| 5xx | 500 / 503 | 500, 502, 503 (errno 201 back off, 202 retry now) | 500: exponential backoff ² | **keep**, retry later |

¹ This comes from [web.dev "Common issues and reporting bugs"](https://web.dev/articles/push-notifications-common-issues-and-reporting-bugs) by Matt Gaunt. It's a first-party Google/Chrome article, but **not** a spec or API reference. I use it because I couldn't find a Firebase reference page for the legacy web-push endpoint `fcm.googleapis.com/fcm/send/…` (see Open questions).

² [FCM "Scale"](https://firebase.google.com/docs/cloud-messaging/scale-fcm). This is written for FCM's own HTTP v1 API, not the Web Push endpoint. I'm assuming the same advice applies.

For a daily cron, the simple policy is: delete on 404/410; on any other non-2xx, log it and rely on tomorrow's run. Note that because a Reminder is "decided" per Due point, tomorrow's run may not re-send the same Reminder. Check how `src/reminders.ts` marks a Reminder as sent before choosing "retry tomorrow".

**Apple specifics:**

- **Endpoints and setup.** Endpoints are on `https://*.push.apple.com` (e.g. `web.push.apple.com`). You don't need Apple Developer Program membership. [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Prepare-your-server-to-send-push-notifications), [WebKit blog, 2023-02-16](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- **`sub`** must be a URL or `mailto:`. **`aud`** must be the push-service origin, and **`exp`** no more than a day ahead. Otherwise Apple returns `BadJwtToken`. [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Review-responses-for-push-notification-errors)
- **Payload:** at most 4 KB (`PayloadTooLarge`). **TTL:** must be positive; Apple stores for up to 30 days. Don't refresh the JWT more than hourly. [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)
- **iOS/iPadOS 16.4+, Home Screen only.** "Add web push to Home Screen web apps in iOS 16.4 or later." [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Overview) The manifest's `display` must be `standalone` or `fullscreen`; otherwise the site is saved as a bookmark. [WebKit blog](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) Lejar's `public/manifest.webmanifest` already has `"display": "standalone"`.
- **User gesture.** "Provide a method for the user to grant permission with a gesture, such as clicking or tapping a button. When the user completes the gesture, call the push subscription method immediately from the gesture's event handler code." [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Enable-push-notifications-for-your-webpage-or-web-app) Also: "in response to direct user interaction". [WebKit blog](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- **No silent push.** "Safari doesn't support invisible push notifications … If you don't [show one], Safari revokes the push notification permission for your site." [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Enable-push-notifications-for-your-webpage-or-web-app)

---

## 5. Cloudflare Workers Free plan limits

All from [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) unless noted.

- **CPU time per Cron Trigger invocation: 10 ms on Free.** Paid gets 30 s by default (up to 5 min), and 15 min for intervals of 1 h or more. Waiting on `fetch()`/D1 doesn't count. Going over gives `exceededCpu` (error 1102).
- **Subrequests per invocation: 50 on Free** (10,000 on Paid). "A subrequest is any request a Worker makes using the Fetch API or to Cloudflare services like R2, KV, or D1." So **each push and each D1 query count toward the same 50**.
- **Simultaneous open connections: 6** per invocation. Limit concurrency to 6 when sending in parallel; more will queue.
- **Wall time:** 15 min per scheduled invocation, on both plans.
- **Cron Triggers:** 5 per account on Free.
- **Cron behaviour** ([Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/), [scheduled handler](https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/)):
  - Crons run on **UTC**. Lejar's `0 1 * * *` is 09:00 Asia/Kuala_Lumpur (UTC+8), as `wrangler.jsonc` notes.
  - Changes take up to 15 min to propagate, and "Scheduled invocations can be missed until propagation completes."
  - The status shown in Past Events is the first `waitUntil` promise that fails.
  - Test locally with `/cdn-cgi/local/scheduled`.
  - **Retries:** Cloudflare's docs don't describe a production retry policy. `ScheduledController.noRetry()` exists in `@cloudflare/workers-types` (`index.d.ts` L2621). In **workerd's own self-hosted cron runner** (`src/workerd/server/cron/cron.js`, commit `42182a3`, 2026-11-13), a failed run is retried unless `noRetry` was called, and runs are "at least once". That file is for self-hosted workerd, so it doesn't prove what Cloudflare's edge does. Assume a run could repeat, and make sends idempotent (the existing per-Due-point marks probably cover this).
- **CPU cost estimate** (my measurement, not Cloudflare's): in Node 24 on an i5-6500, the Appendix A code takes about **1.1 ms CPU per `encrypt()`** and **0.45 ms per VAPID sign**. Workers uses BoringSSL and Node uses OpenSSL; I'm assuming they're in the same ballpark, but this is unverified on the edge.
  - Signing once per push-service origin, 10 ms is enough for roughly **5–7 pushes plus D1 work** per run.
  - The 50-subrequest cap minus D1 queries is a similar ceiling.
  - Fine for a handful of users. Past that, Paid plan or a Queue fan-out is needed.

---

## 6. Service worker side

- **Subscribe** (in a tap/click handler):

  ```js
  reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID_PUBLIC_B64URL })
  ```

  - `applicationServerKey` is the 65-byte uncompressed P-256 point, as a BufferSource or a base64url string. A string that won't decode rejects with `InvalidCharacterError`, and a bad point rejects with `InvalidAccessError`. [Push API, subscribe()](https://w3c.github.io/push-api/#subscribe-method)
  - A user agent may require `userVisibleOnly: true` and reject `false` with `NotAllowedError`. [Push API](https://w3c.github.io/push-api/#pushsubscriptionoptionsinit-dictionary) Chrome requires `applicationServerKey`. [MDN BCD api.PushManager.subscribe](https://github.com/mdn/browser-compat-data/blob/main/api/PushManager.json)
  - MDN: call it "in response to a user gesture"; Firefox enforces this from v72. [MDN subscribe()](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe)
  - Send `subscription.toJSON()` (endpoint + base64url `p256dh`/`auth`) to the server. [Push API](https://w3c.github.io/push-api/#pushsubscription-interface)
- **`push` event** (in the SW):
  - Read the payload with `event.data.json()` or `.text()`. Call `event.waitUntil(self.registration.showNotification(title, {body, icon, data, tag}))`. [Push API, PushMessageData](https://w3c.github.io/push-api/#pushmessagedata-interface)
  - If decryption fails, no `push` event fires at all. [Push API](https://w3c.github.io/push-api/)
  - On Safari, every push **must** show a notification ([§4](#4-push-service-responses)).
- **`notificationclick`:** `event.notification.close()`, then `event.waitUntil(clients.openWindow(url))`, or focus an existing client.
- **`pushsubscriptionchange`:** fires when the UA refreshes or revokes the subscription outside the app's control. [Push API](https://w3c.github.io/push-api/#the-pushsubscriptionchange-event) Per MDN BCD, it is **not supported on iOS Safari** (Chrome 138+, and Firefox only partly). [BCD ServiceWorkerGlobalScope.json](https://github.com/mdn/browser-compat-data/blob/main/api/ServiceWorkerGlobalScope.json) So don't rely on it. Rely on 404/410 cleanup plus re-subscribing on app open (compare `getSubscription()` with what the server has).
- **Safari / iOS differences:**
  - Home Screen only, iOS 16.4+, gesture required, no invisible push (§4).
  - BCD lists `push_event` and `showNotification` on Safari iOS 16.4 ("web apps saved to the home screen").
  - BCD lists **`notificationclick_event` as `false` for Safari iOS**, and the `showNotification` options `actions`, `badge`, `data`, `image`, `renotify`, `requireInteraction` and `vibrate` as unsupported on Safari. [BCD](https://github.com/mdn/browser-compat-data/blob/main/api/ServiceWorkerRegistration.json) I couldn't confirm these from WebKit itself (see Open questions). Until it's tested on a device, keep the notification to `title`/`body`/`icon`/`tag`, and don't put essential state in `data`.
- **Declarative Web Push** (WebKit, iOS/iPadOS 18.4):
  - A JSON payload with `"web_push": 8030` and `notification: { title, navigate, … }` is shown **without running a service worker**. A SW `push` handler can still change it, with the declarative content as the fallback.
  - Older browsers handle the same message with the normal SW path. [WebKit blog, 2025-03-27](https://webkit.org/blog/16535/meet-declarative-web-push/)
  - Sending this payload shape from the start would let iOS users get a notification that opens `navigate`, without depending on `notificationclick`.

---

## 7. Generating and storing the VAPID key pair

- **Generate** with either option. Both output the base64url **raw 65-byte public key** and the base64url **32-byte private scalar `d`**:
  - `npx web-push generate-vapid-keys`. In `src/vapid-helper.js` L38-63 it pads to 32/65 bytes and outputs base64url.
  - Or plain Web Crypto, e.g. a one-off `node -e` script:

    ```js
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
    const pub = Buffer.from(await crypto.subtle.exportKey("raw", kp.publicKey)).toString("base64url");
    const priv = (await crypto.subtle.exportKey("jwk", kp.privateKey)).d; // already base64url
    ```

- **Store:**
  - `VAPID_PRIVATE_KEY` (the `d` string) as a secret: `npx wrangler secret put VAPID_PRIVATE_KEY`. Locally, put it in `.dev.vars`, which is already in Lejar's `.gitignore`. [Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
  - `VAPID_PUBLIC_KEY` isn't secret. It can be a plain `vars` entry in `wrangler.jsonc`, since the browser needs it too.
  - `VAPID_SUBJECT` (e.g. `mailto:…`) can also be a var.
  - The sender rebuilds the JWK from `d` plus `x`/`y` sliced out of the public key (§2).
  - Optionally, store the whole private JWK JSON as the secret instead. That's what `@pushforge` expects, but it's not needed.
- **Don't rotate the key casually.** Every existing subscription is bound to the public key. A different key gives `VapidPkHashMismatch` (Apple) or a 403/401 elsewhere, and all users would have to re-subscribe. [RFC 8292 §4.2](https://www.rfc-editor.org/rfc/rfc8292#section-4.2), [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers#Review-responses-for-push-notification-errors)

---

## Open questions / couldn't verify

1. **Real CPU cost on Workers.** The 1.1 ms + 0.45 ms figures come from Node on a desktop CPU. Inside workerd, `performance.now()` doesn't measure CPU time, and local `wrangler dev` doesn't enforce the 10 ms limit. After deploying, check `cpuTime` in Workers Logs/analytics for the cron run.
2. **Production cron retry semantics.** Cloudflare's docs say nothing about whether a failed scheduled run is retried, or whether one can run twice. The only source is workerd's self-hosted cron runner (at least once, retries unless `noRetry()`), which may differ from the edge.
3. **FCM legacy web-push endpoint error codes.** I couldn't find a Firebase reference page for `fcm.googleapis.com/fcm/send/*` (Web Push protocol) responses. The 404/410/400 meanings come from Google's web.dev article (secondary, first-party). The FCM v1 docs describe a different API.
4. **`web-push` on the production edge.** It worked locally through `generateRequestDetails()` only. I didn't run `sendNotification()` (`https.request` + `https-proxy-agent`) or deploy it.
5. **iOS `notificationclick` and notification options.** MDN BCD marks `notificationclick` unsupported on iOS Safari, and `data`/`actions`/`badge`/etc. unsupported on Safari. I couldn't find a WebKit or Apple source that confirms or contradicts this. Test on a real iPhone. Declarative `navigate` (iOS 18.4+) is the documented way to open a URL.
6. **D1 counting toward the 50 subrequests.** The limits page says so explicitly. I didn't test whether a `batch()` of statements counts once or per statement.
7. **Apple's GitHub-reported strictness on `sub`.** For example, `.local` domains or `https://localhost` being rejected. Apple only says "isn't a URL or `mailto:`". Use a real `mailto:` address to be safe.
8. **`@block65/webcrypto-web-push` license.** npm metadata says MIT, but GitHub's license detection shows none. I didn't check the repo's LICENSE file.

---

## Appendix A: hand-rolled sender (verified)

I checked this in the scratchpad: it produces the RFC 8291 §5 body exactly (with the §A sender key and salt injected), and its JWT verifies as ES256 under both Web Crypto and Node `crypto.verify({dsaEncoding:"ieee-p1363"})`. It ran in `wrangler dev` (workerd, 2026-11-01, `nodejs_compat`). It is about 60 non-blank lines and bundles to 1.5 KiB gzip.

```ts
// Minimal Web Push sender: RFC 8291 (aes128gcm) + RFC 8292 (VAPID). Web Crypto only.
const enc = new TextEncoder();

export const b64u = (b: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64u = (s: string): Uint8Array =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

export interface Subscription { endpoint: string; keys: { p256dh: string; auth: string } }

/** RFC 8291 §3.4 + RFC 8188 §2.1. `local`/`salt` injectable only for test vectors. */
export async function encrypt(sub: Subscription, plaintext: Uint8Array,
  local?: CryptoKeyPair, salt = crypto.getRandomValues(new Uint8Array(16))): Promise<Uint8Array> {
  const uaPublic = unb64u(sub.keys.p256dh);
  const authSecret = unb64u(sub.keys.auth);
  const ua = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  local ??= (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", local.publicKey));
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: ua }, local.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const record = concat(plaintext, new Uint8Array([2])); // last-record delimiter, no extra padding
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, record));
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, ct);
}

/** RFC 8292 §2-3. publicKey = base64url 65-byte point; privateKey = base64url 32-byte scalar (JWK "d"). */
export async function vapidAuth(endpoint: string, publicKey: string, privateKey: string, subject: string) {
  const pub = unb64u(publicKey);
  const key = await crypto.subtle.importKey("jwk",
    { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: privateKey },
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const header = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  // Web Crypto ECDSA output is already IEEE P1363 r||s (64 bytes), which is what JWS ES256 wants.
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64u(sig)}, k=${publicKey}`;
}

export async function sendPush(sub: Subscription, payload: string,
  vapid: { publicKey: string; privateKey: string; subject: string }, ttl = 86400, urgency = "normal") {
  const body = await encrypt(sub, enc.encode(payload));
  return fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuth(sub.endpoint, vapid.publicKey, vapid.privateKey, vapid.subject),
      TTL: String(ttl), Urgency: urgency,
      "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
    },
    body,
  });
}
```

Before production:

- cache `vapidAuth` per `new URL(endpoint).origin` for the run;
- check that `p256dh` is 65 bytes starting with `0x04` and `auth` is 16 bytes (as `@block65` `client-keys.js` does);
- reject plaintext over 3993 bytes;
- optionally pad to a fixed size to hide message length.

Test vector inputs for a unit test: [RFC 8291 Appendix A](https://www.rfc-editor.org/rfc/rfc8291#appendix-A). Import `as_private`/`as_public` as an ECDH JWK `{x,y,d}` and pass `{privateKey, publicKey}` plus `salt = DGv6ra1nlYgDCS1FRnbzlw`. The expected output is the §5 body.
