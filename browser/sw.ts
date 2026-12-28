export {};
declare const self: ServiceWorkerGlobalScope;
const shell = "leaflow-reader-shell",
  images = "leaflow-reader-images";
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
  if (req.method !== "GET") return;
  if (req.destination === "image" && url.origin !== location.origin) {
    event.respondWith(
      caches.match(req, { cacheName: images }).then((hit) => hit || fetch(req)),
    );
    return;
  }
  if (url.origin !== location.origin) return;
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(
        async () =>
          (url.pathname === "/" || url.pathname.startsWith("/timeline/")
            ? await caches.match("/", { cacheName: shell })
            : undefined) ??
          (await (await caches.open(cacheName)).match("/offline")) ??
          Response.error(),
      ),
    );
  } else if (
    ["script", "style", "image"].includes(req.destination) &&
    /^\/(assets\/|dev\.)/.test(url.pathname)
  ) {
    event.respondWith(
      fetch(req).catch(
        async () =>
          (await caches.match(req, { cacheName: shell, ignoreVary: true })) ??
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
self.addEventListener("push", (event) => {
  const data = event.data?.json();
  if (!data || !/^[0-9]{18}$/.test(data.id)) return;
  event.waitUntil(
    self.registration.showNotification(data.feed || "Leaflow", {
      body: data.title,
      tag: "leaflow-" + data.id,
      data: data.id,
      icon: "/icon-192.png",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const id = event.notification.data;
  if (/^[0-9]{18}$/.test(id))
    event.waitUntil(self.clients.openWindow("/?article=" + id));
});
