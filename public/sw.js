// Lejar's service worker: shows Reminders. It caches nothing; the app still needs the network.
// A Reminder arrives as Declarative Web Push ({ web_push: 8030, notification: { title, body, navigate } }), which
// Safari 18.4+ shows without this file; everywhere else this shows it. Every push must show a notification, or
// Safari takes away the permission.

self.addEventListener("push", (event) => {
  let notification = { title: "Lejar", body: "", navigate: "/" };
  try {
    notification = { ...notification, ...event.data.json().notification };
  } catch {}
  event.waitUntil(
    self.registration.showNotification(notification.title, {
      body: notification.body,
      icon: "/icon-192.png",
      tag: "reminder",
      data: { url: notification.navigate },
    }),
  );
});

// Tapping it opens what it's about: focus an open Lejar window if there is one, else open a new one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url ?? "/";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) {
        await open.focus();
        return open.navigate(url);
      }
      return self.clients.openWindow(url);
    })(),
  );
});
