// JARVIS PWA shell: makes the HUD installable. No push here - closed-app push
// needs Elyon's own VAPID keys step (parked in the roadmap). Pass-through fetch.
self.addEventListener('install', (e) => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
