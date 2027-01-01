// Deprecated: Firebase Cloud Messaging has been replaced by OneSignal Web Push.
// This stub ensures any previously registered FCM service worker unregisters cleanly.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    self.registration.unregister().catch(() => undefined)
  );
});
