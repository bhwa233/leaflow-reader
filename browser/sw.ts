export {};
declare const self: ServiceWorkerGlobalScope;
// Only public, explicitly named assets belong in Cache Storage.
declare const CACHE_VERSION: string;
const cacheName = "leaflow-static-" + CACHE_VERSION;
const assets = [
  "/offline",
  "/offline.js",
  "/icon-192.png",
  "/icon-512.png",
  "/manifest.webmanifest",
];
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll(assets))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith("leaflow-static-") && key !== cacheName)
          await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(
        async () =>
          (await (await caches.open(cacheName)).match("/offline")) ??
          Response.error(),
      ),
    );
  } else if (assets.includes(url.pathname) && !url.search) {
    event.respondWith(
      (async () =>
        (await (await caches.open(cacheName)).match(req)) || fetch(req))(),
    );
  }
});
