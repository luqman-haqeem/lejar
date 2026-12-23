import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createVehicle } from "../src/db";
import { countReminderDevices, reminderSender } from "../src/reminder-devices";
import { runReminders, turnOnReminders } from "../src/reminders";
import type { Vapid } from "../src/web-push";
import { makeUser } from "./helpers";
import { addDevice, decrypt, pushService, vapidKeys } from "./push";

/** An owner with reminders on since `turnedOn`, and road tax expiring on `expiry`. */
async function ownerWithRoadTaxDue(expiry: string, turnedOn: string) {
  const user = await makeUser();
  const car = await createVehicle(env.DB, user, {
    type: "car",
    name: "Myvi",
    plate: "",
    make: "",
    model: "",
    year: null,
    roadtax_expiry: expiry,
    insurance_expiry: null,
    insurer: "",
  });
  await turnOnReminders(env.DB, user, turnedOn);
  return { user, car };
}

/** One 09:00 Kuala Lumpur run on `day`, sending through the push service. */
async function runOn(day: string, fetchFn: typeof fetch, vapid: Vapid) {
  const now = new Date(`${day}T01:00:00Z`);
  await runReminders(env.DB, now, reminderSender(env.DB, { vapid, origin: "https://lejar.example", fetchFn, now }), 1000);
}

describe("delivering a Reminder by Web Push", () => {
  it("sends it encrypted to each of the owner's devices, opening the vehicle when tapped", async () => {
    const vapid = await vapidKeys();
    const { user, car } = await ownerWithRoadTaxDue("2040-01-04", "2039-12-01");
    const phone = await addDevice(user, "https://web.push.apple.com");
    const laptop = await addDevice(user, "https://fcm.googleapis.com");
    const { pushes, fetchFn } = pushService();

    await runOn("2040-01-01", fetchFn, vapid);

    const mine = pushes.filter((p) => p.endpoint === phone.endpoint || p.endpoint === laptop.endpoint);
    expect(mine.map((p) => p.endpoint).sort()).toEqual([phone.endpoint, laptop.endpoint].sort());
    for (const push of mine) {
      expect(push.headers.get("content-encoding")).toBe("aes128gcm");
      expect(Number(push.headers.get("ttl"))).toBeGreaterThan(0);
      expect(push.headers.get("authorization")).toMatch(new RegExp(`^vapid t=[^,]+, k=${vapid.publicKey}$`));
      const device = push.endpoint === phone.endpoint ? phone : laptop;
      expect(await decrypt(device, push.body)).toEqual({
        web_push: 8030,
        notification: { title: "Myvi: road tax expires in 3 days", body: "", navigate: `https://lejar.example/#vehicle-${car}` },
      });
    }
  });

  it("drops a device its push service says is gone, and keeps sending to the others", async () => {
    const vapid = await vapidKeys();
    const { user } = await ownerWithRoadTaxDue("2041-01-04", "2040-12-01");
    const sold = await addDevice(user);
    const expired = await addDevice(user);
    const kept = await addDevice(user);
    const gone = new Map([[sold.endpoint, 404], [expired.endpoint, 410]]);
    const service = pushService((endpoint) => gone.get(endpoint) ?? 201);
    await runOn("2041-01-01", service.fetchFn, vapid);

    // The next Reminder (Overdue, on the expiry day) reaches only the device still there.
    const next = pushService();
    await runOn("2041-01-04", next.fetchFn, vapid);
    const mine = [sold, expired, kept].map((d) => d.endpoint);
    expect(next.pushes.map((p) => p.endpoint).filter((e) => mine.includes(e))).toEqual([kept.endpoint]);
  });

  it("tells it again the next day when no device could take it", async () => {
    const vapid = await vapidKeys();
    const { user } = await ownerWithRoadTaxDue("2042-01-04", "2041-12-01");
    const phone = await addDevice(user);
    const down = pushService((endpoint) => (endpoint === phone.endpoint ? 503 : 201));
    await runOn("2042-01-01", down.fetchFn, vapid);

    const next = pushService();
    await runOn("2042-01-02", next.fetchFn, vapid);
    const push = next.pushes.find((p) => p.endpoint === phone.endpoint)!;
    expect(await decrypt(phone, push.body)).toMatchObject({ notification: { title: "Myvi: road tax expires in 2 days" } });
  });

  it("counts it told once any device has it, even when another couldn't be reached", async () => {
    const vapid = await vapidKeys();
    const { user } = await ownerWithRoadTaxDue("2043-01-04", "2042-12-01");
    const unreachable = await addDevice(user, "https://updates.push.services.mozilla.com");
    const phone = await addDevice(user);
    const service = pushService();
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === unreachable.endpoint) throw new TypeError("network connection lost");
      return service.fetchFn(input, init);
    }) as typeof fetch;
    await runOn("2043-01-01", fetchFn, vapid);
    expect(service.pushes.map((p) => p.endpoint)).toContain(phone.endpoint);

    const next = pushService();
    await runOn("2043-01-02", next.fetchFn, vapid);
    expect(next.pushes.map((p) => p.endpoint)).not.toContain(phone.endpoint);
  });

  it("sends nothing to a saved device that isn't on a browser's push service, and forgets it", async () => {
    const vapid = await vapidKeys();
    const { user } = await ownerWithRoadTaxDue("2044-01-04", "2043-12-01");
    const elsewhere = await addDevice(user, "https://push.example");
    const phone = await addDevice(user);
    const { pushes, fetchFn } = pushService();
    await runOn("2044-01-01", fetchFn, vapid);

    const mine = [elsewhere.endpoint, phone.endpoint];
    expect(pushes.map((p) => p.endpoint).filter((e) => mine.includes(e))).toEqual([phone.endpoint]);
    expect(await countReminderDevices(env.DB, user)).toBe(1);
  });

  it("sends to at most five of an owner's devices in one run", async () => {
    const vapid = await vapidKeys();
    const { user } = await ownerWithRoadTaxDue("2045-01-04", "2044-12-01");
    const devices: string[] = [];
    for (let n = 0; n < 7; n++) devices.push((await addDevice(user)).endpoint);
    const { pushes, fetchFn } = pushService();
    await runOn("2045-01-01", fetchFn, vapid);
    expect(pushes.filter((p) => devices.includes(p.endpoint))).toHaveLength(5);
  });
});
