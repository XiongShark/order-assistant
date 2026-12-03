// Change the cache name when publishing changes to these files.
const PREFIX = `order-assistant:${new URL(self.registration.scope).pathname}:`;
const CACHE = `${PREFIX}v4`;
// Cache the directory URL for hosts that redirect index.html.
const SHELL = "./";
const ASSETS = ["./styles.css", "./app.js", "./orders.js", "./storage.js"];

self.addEventListener("install", (event) => {
  const requests = [SHELL, ...ASSETS].map((file) => new Request(new URL(file, self.registration.scope), {
    cache: "reload", redirect: "error",
  }));
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(requests);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(PREFIX) && name !== CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;
  const asset = ASSETS.find((file) => new URL(file, self.registration.scope).href === request.url);
  if (request.mode !== "navigate" && !asset) return;

  const file = request.mode === "navigate" ? SHELL : asset;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(new URL(file, self.registration.scope));
    return cached ?? fetch(request);
  })());
});
