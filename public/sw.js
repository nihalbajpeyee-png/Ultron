const CACHE_NAME = "ultron-shell-v3";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(["/manifest.json", "/pwa-192x192.png", "/pwa-512x512.png"]).catch(() => {})
    )
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

// Pure network pass-through for all API, downloads, cross-origin, and HTML navigation requests
// so installed PWA always talks live to the server over mobile 4G/5G or Wi-Fi
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/downloads/")) return;
  if (req.mode === "navigate") return;

  event.respondWith(
    fetch(req).catch(() => caches.match(req))
  );
});
