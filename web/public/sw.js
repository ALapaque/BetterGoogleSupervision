/* Service worker Vigie : cache offline Angular (ngsw) + notifications FCM. */
importScripts('./ngsw-worker.js');

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  // FCM web : { data: {...}, from, fcmMessageId } ; on accepte aussi un objet à plat.
  const d = payload.data || payload;
  if (!d.title) return; // pas une notification Vigie (ngsw gère le reste)
  event.waitUntil(
    self.registration.showNotification(d.title, {
      body: d.body || '',
      tag: d.tag,
      renotify: true,
      image: d.image,
      icon: '/icons/icon-192x192.png',
      badge: '/icons/badge-72x72.png',
      data: { url: d.url || '/events' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/events', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const win = wins.find((w) => w.url.startsWith(self.location.origin));
      if (win) {
        win.postMessage({ type: 'vigie-navigate', url });
        return win.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
