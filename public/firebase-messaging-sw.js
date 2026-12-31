/* eslint-disable no-undef */
// GraceLove Chapel — Firebase Cloud Messaging Background Service Worker
// Loaded only when the user enables push notifications with a configured VAPID key.
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'INIT_FIREBASE' && event.data.config) {
    if (!firebase.apps.length) {
      firebase.initializeApp(event.data.config);
      const messaging = firebase.messaging();
      messaging.onBackgroundMessage((payload) => {
        const title = (payload.notification && payload.notification.title) || 'GraceLove Chapel';
        const options = {
          body: (payload.notification && payload.notification.body) || 'You have a new church reminder.',
          icon: '/assets/aistudio/glc_logo_with_stroke_fbdd524a.png',
          badge: '/assets/aistudio/glc_logo_with_stroke_fbdd524a.png',
          data: payload.data || {},
        };
        self.registration.showNotification(title, options);
      });
    }
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const targetUrl = data.url || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
