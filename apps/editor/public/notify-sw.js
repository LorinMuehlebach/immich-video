// The editor's service worker: only there so an installed web app can show the export's progress
// as a notification (phones allow notifications only from a service worker). It handles no
// requests, so nothing is cached and every page load goes to the network as before.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// A tap on the notification brings the editor back to the front.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const editor = windows.find((w) => w.url.startsWith(self.registration.scope));
      return editor ? editor.focus() : self.clients.openWindow(self.registration.scope);
    }),
  );
});
