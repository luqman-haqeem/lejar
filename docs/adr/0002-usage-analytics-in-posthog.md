# Usage analytics go to PostHog, under a pseudonymous ID

Lejar said "no tracking" and kept everything on Cloudflare. To choose next priorities from evidence (does anyone come back, how often is the receipt scan right), it now sends usage data to PostHog (US cloud, its own "Lejar" project). Daily totals in D1 were the alternative: fully private and cheap, but they can't answer retention or funnels, and every chart would be built by hand.

The limits that make this acceptable, and that a later change should not quietly loosen:

- **Pseudonymous ID.** The `distinct_id` is an HMAC of the user id under a Worker-only secret, never the email or the raw id. No person profiles; the browser is bootstrapped with the same ID so browser and Worker events join.
- **Business events come from the Worker**, which is the source of truth for saves. They carry counts and enums only: never email, plate, workshop, amounts, notes, Service line text, receipt keys or photos. Scan accuracy is sent as counts of fields changed, not the values.
- **The browser script** sends page views, taps with element text and attributes masked, and the feedback survey. Replay masking (all text and inputs, images blocked) ships, but replay itself is off.
- **IP addresses are discarded**; the approximate state from GeoIP is kept. Worker events disable GeoIP, since their IP is Cloudflare's.
- **PostHog is optional.** With no key nothing is sent, and a PostHog failure never fails or slows a request.

Consequences: the privacy page names PostHog and lists what it receives, and deleting an account (#35) must also delete that owner's PostHog data. Since PostHog deletes events only by person, the purge (#43) is the one exception to "no person profiles": it sends a `$set` that makes PostHog create a person for the deleted owner's ID, only so it can delete that person with their events and recordings. Undoing this means removing the script and events and deleting the PostHog project.

See issue #31.
