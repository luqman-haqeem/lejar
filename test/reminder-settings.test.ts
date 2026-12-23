import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createVehicle } from "../src/db";
import { createApp } from "../src/index";
import { reminderSender } from "../src/reminder-devices";
import { runReminders } from "../src/reminders";
import { makeUser, postForm, sessionHeaders } from "./helpers";
import { type Device, decrypt, newDevice, pushService, vapidKeys } from "./push";

async function addCar(userId: number, roadtaxExpiry: string) {
  return createVehicle(env.DB, userId, {
    type: "car",
    name: "Myvi",
    plate: "",
    make: "",
    model: "",
    year: null,
    roadtax_expiry: roadtaxExpiry,
    insurance_expiry: null,
    insurer: "",
  });
}

/** The app on `day`, mid-morning in Kuala Lumpur, with pushes going to `fetchFn`. */
const appOn = (day: string, pushFetch?: typeof fetch) => createApp({ now: () => new Date(`${day}T02:00:00Z`), pushFetch });

/** Posts JSON as the given user, as public/app.js does. */
async function postJson(app: ReturnType<typeof createApp>, path: string, userId: number, body: unknown) {
  return app.request(
    path,
    {
      method: "POST",
      headers: { ...(await sessionHeaders(userId)), "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    env,
  );
}

/** What the browser sends after subscribing: PushSubscription.toJSON(). */
const subscription = (d: Device) => ({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } });

/** The titles one 09:00 run on `day` sends to each of `devices`, decrypted. */
async function remindersOn(day: string, ...devices: Device[]) {
  const service = pushService();
  const now = new Date(`${day}T01:00:00Z`);
  const vapid = await vapidKeys();
  await runReminders(env.DB, now, reminderSender(env.DB, { vapid, origin: "https://lejar.example", fetchFn: service.fetchFn, now }), 1000);
  const titles = (device: Device) =>
    Promise.all(
      service.pushes
        .filter((p) => p.endpoint === device.endpoint)
        .map(async (p) => ((await decrypt(device, p.body)) as { notification: { title: string } }).notification.title),
    );
  return Promise.all(devices.map(titles));
}

describe("turning reminders on for a device", () => {
  it("sends it later Reminders, but not a status already showing when it was turned on", async () => {
    const user = await makeUser();
    await addCar(user, "2050-01-10");
    const phone = await newDevice();

    // On 20/12 road tax is already Due soon.
    const res = await postJson(appOn("2049-12-20"), "/reminders/devices", user, subscription(phone));
    expect(res.ok).toBe(true);

    expect(await remindersOn("2049-12-21", phone)).toEqual([[]]);
    expect(await remindersOn("2050-01-07", phone)).toEqual([["Myvi: road tax expires in 3 days"]]);
  });
});

describe("which push services a device can use", () => {
  const turnOn = async (endpoint: string) => {
    const device = { ...(await newDevice()), endpoint };
    return (await postJson(appOn("2049-12-20"), "/reminders/devices", await makeUser(), subscription(device))).status;
  };

  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://jmt17.google.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://wns2-sg2p.notify.windows.com/w/?token=abc",
  ])("accepts a browser's: %s", async (endpoint) => {
    expect(await turnOn(endpoint)).toBe(204);
  });

  it.each([
    "https://example.com/push",
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com.example.com/abc",
    "https://evilnotify.windows.com/abc",
    "https://fcm.googleapis.com@example.com/abc",
    "https://fcm.googleapis.com:8443/abc",
  ])("refuses anything else: %s", async (endpoint) => {
    expect(await turnOn(endpoint)).toBe(400);
  });
});

describe("turning reminders on for a sixth device", () => {
  it("replaces the one turned on longest ago", async () => {
    const user = await makeUser();
    await addCar(user, "2054-01-10");
    const app = appOn("2053-12-01");
    const devices = await Promise.all(Array.from({ length: 6 }, () => newDevice()));
    for (const d of devices) await postJson(app, "/reminders/devices", user, subscription(d));

    const told = ["Myvi: road tax expires in 3 days"];
    expect(await remindersOn("2054-01-07", ...devices)).toEqual([[], told, told, told, told, told]);
  });

  it("keeps the browser just moved over from another account, however long ago that account turned it on", async () => {
    const [before, now] = [await makeUser(), await makeUser()];
    await addCar(now, "2055-01-10");
    const app = appOn("2054-12-01");
    const shared = await newDevice();
    await postJson(app, "/reminders/devices", before, subscription(shared));
    const own = await Promise.all(Array.from({ length: 5 }, () => newDevice()));
    for (const d of own) await postJson(app, "/reminders/devices", now, subscription(d));
    await postJson(app, "/reminders/devices", now, subscription(shared));

    const told = ["Myvi: road tax expires in 3 days"];
    expect(await remindersOn("2055-01-07", shared, ...own)).toEqual([told, [], told, told, told, told]);
  });
});

describe("turning reminders off for a device", () => {
  it("stops its Reminders, and only the owner's own device can be turned off", async () => {
    const me = await makeUser();
    const them = await makeUser();
    await addCar(me, "2051-01-10");
    await addCar(them, "2051-01-10");
    const myPhone = await newDevice();
    const theirPhone = await newDevice();
    const app = appOn("2050-12-01");
    await postJson(app, "/reminders/devices", me, subscription(myPhone));
    await postJson(app, "/reminders/devices", them, subscription(theirPhone));

    await postJson(app, "/reminders/devices/delete", me, { endpoint: myPhone.endpoint });
    await postJson(app, "/reminders/devices/delete", me, { endpoint: theirPhone.endpoint });

    expect(await remindersOn("2051-01-07", myPhone, theirPhone)).toEqual([[], ["Myvi: road tax expires in 3 days"]]);
  });
});

describe("signing out on a device with reminders on", () => {
  it("stops its Reminders, but not those of the owner's other devices or another owner's", async () => {
    const me = await makeUser();
    const them = await makeUser();
    await addCar(me, "2054-01-10");
    await addCar(them, "2054-01-10");
    const [myPhone, myLaptop, theirPhone] = [await newDevice(), await newDevice(), await newDevice()];
    const app = appOn("2053-12-01");
    await postJson(app, "/reminders/devices", me, subscription(myPhone));
    await postJson(app, "/reminders/devices", me, subscription(myLaptop));
    await postJson(app, "/reminders/devices", them, subscription(theirPhone));

    await postForm(app, "/logout", me, { endpoint: theirPhone.endpoint });
    const res = await postForm(app, "/logout", me, { endpoint: myPhone.endpoint });
    expect(res.headers.get("location")).toBe("/login");

    const told = ["Myvi: road tax expires in 3 days"];
    expect(await remindersOn("2054-01-07", myPhone, myLaptop, theirPhone)).toEqual([[], told, told]);
  });
});

describe("sending a test reminder", () => {
  it("sends one to this device right away, and never to another owner's device", async () => {
    const me = await makeUser();
    const them = await makeUser();
    const myPhone = await newDevice();
    const theirPhone = await newDevice();
    const service = pushService();
    const app = appOn("2052-01-01", service.fetchFn);
    await postJson(app, "/reminders/devices", me, subscription(myPhone));
    await postJson(app, "/reminders/devices", them, subscription(theirPhone));

    const mine = await postJson(app, "/reminders/test", me, { endpoint: myPhone.endpoint });
    const theirs = await postJson(app, "/reminders/test", me, { endpoint: theirPhone.endpoint });

    expect(mine.status).toBe(204);
    expect(theirs.status).toBe(404);
    expect(service.pushes.map((p) => p.endpoint)).toEqual([myPhone.endpoint]);
    expect(await decrypt(myPhone, service.pushes[0].body)).toEqual({
      web_push: 8030,
      notification: {
        title: "Lejar reminders are on",
        body: "You'll hear from Lejar here when something on your vehicles falls due.",
        navigate: "https://lejar.example/",
      },
    });
    expect(service.pushes[0].headers.get("authorization")).toContain(`k=${env.VAPID_PUBLIC_KEY}`);
  });
});

describe("the profile page", () => {
  const profile = async (userId: number) =>
    (await appOn("2053-01-01").request("/profile", { headers: await sessionHeaders(userId) }, env)).text();

  it("says how many of the owner's devices get reminders", async () => {
    const user = await makeUser();
    const app = appOn("2053-01-01");
    expect(await profile(user)).toContain("No device gets reminders yet.");

    await postJson(app, "/reminders/devices", user, subscription(await newDevice()));
    expect(await profile(user)).toContain("Reminders go to 1 of your devices.");

    await postJson(app, "/reminders/devices", user, subscription(await newDevice()));
    await postJson(app, "/reminders/devices", await makeUser(), subscription(await newDevice()));
    expect(await profile(user)).toContain("Reminders go to 2 of your devices.");
  });

  it("has a sign-out form that can say which device is signing out", async () => {
    const form = (await profile(await makeUser())).match(/<form[^>]*action="\/logout".*?<\/form>/s)![0];
    expect(form).toMatch(/<input[^>]*type="hidden"[^>]*name="endpoint"/);
    expect(form).toContain("Sign out on all devices");
  });

  it("offers to turn reminders on with our push key", async () => {
    const html = await profile(await makeUser());
    expect(html).toContain("Turn on reminders");
    expect(html).toContain(`data-vapid-key="${env.VAPID_PUBLIC_KEY}"`);
  });
});
