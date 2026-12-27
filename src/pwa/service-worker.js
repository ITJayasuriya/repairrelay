const shellCache = "__SHELL_CACHE__";
const shellAssets = "__SHELL_ASSETS__";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(shellCache).then(async (cache) => {
      try {
        await cache.addAll(
          shellAssets.map((path) => new Request(path, { cache: "reload" })),
        );
      } catch (error) {
        await caches.delete(shellCache);
        throw error;
      }
    }),
  );
});

// Natural activation waits for ALL old tabs to close. Never skipWaiting/claim:
// no cross-tab write or unsaved form needs to race an application reload.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("repairrelay-shell-") && key !== shellCache,
            )
            .map((key) => caches.delete(key)),
        ),
      ),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // OAuth callbacks, queries, API traffic and unknown paths always use network.
  if (url.search) return;
  const isApp =
    request.mode === "navigate" &&
    (url.pathname === "/" ||
      url.pathname === "/demo" ||
      url.pathname === "/events" ||
      url.pathname.startsWith("/events/"));
  if (!isApp && !shellAssets.includes(url.pathname)) return;
  event.respondWith(
    caches
      .open(shellCache)
      .then(
        async (cache) =>
          (await cache.match(isApp ? "/index.html" : url.pathname)) ||
          fetch(request),
      ),
  );
});
