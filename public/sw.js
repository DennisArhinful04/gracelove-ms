// Deprecated: replaced by OneSignal Web SDK v16 (/OneSignalSDKWorker.js).
// This stub ensures any previously registered legacy /sw.js worker unregisters cleanly
// without conflicting with OneSignal push notifications.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    self.registration.unregister().catch(() => undefined)
  );
});
