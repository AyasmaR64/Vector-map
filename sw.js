const CACHE_NAME = "balangodaBaseMap-v1";
const ASSETS = [
  "./index.html",
  "./lib/custom-style.json",
  "./lib/maplibre-gl.css",
  "./lib/maplibre-gl.js",
  "./lib/pmtiles.js",
  "./manifest.json",
  "./balangoda.pmtiles",
  "./assets/fonts/Noto Sans Bold/0-255.pbf",
  "./assets/fonts/Noto Sans Italic/0-255.pbf",
  "./assets/fonts/Noto Sans Regular/0-255.pbf",
  "./assets/fonts/Noto Sans Regular/256-511.pbf",
  "./assets/fonts/Noto Sans Regular/3328-3583.pbf",
  "./assets/fonts/Noto Sans Regular/7680-7935.pbf",
  "./assets/fonts/Noto Sans Regular/8192-8447.pbf",
  "./assets/sprites/osm-liberty.json",
  "./assets/sprites/osm-liberty.png",
  "./assets/sprites/osm-liberty@2x.json",
  "./assets/sprites/osm-liberty@2x.png",
  "./assets/sprites/ofm@2x.json",
  "./assets/sprites/ofm@2x.png",
  "./images/icon-192.png",
  "./images/icon-512.png",
];

// Install: Cache assets individually so a single missing/large file does not block SW install
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const asset of ASSETS) {
        try {
          const response = await fetch(asset, { cache: "no-cache" });
          if (response.ok) {
            await cache.put(asset, response);
          } else {
            console.warn(
              "Skipped non-OK asset during install:",
              asset,
              response.status,
            );
          }
        } catch (err) {
          console.warn("Failed to cache asset during install:", asset, err);
        }
      }
    }),
  );
  self.skipWaiting();
});

// Activate: Clean up old cache versions and take control immediately
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        }),
      ),
    ),
  );
  self.clients.claim();
});

// Fetch: Serve HTTP 206 byte-range chunks for PMTiles and Cache-First for everything else
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  if (event.request.headers.has("range") || url.pathname.endsWith(".pmtiles")) {
    event.respondWith(handleRangeRequest(event.request));
    return;
  }

  event.respondWith(
    caches
      .match(event.request, {
        ignoreSearch: true,
      })
      .then((cachedResponse) => {
        if (cachedResponse) {
          return cachedResponse;
        }
        return fetch(event.request)
          .then((networkResponse) => {
            if (
              !networkResponse ||
              networkResponse.status !== 200 ||
              networkResponse.type !== "basic"
            ) {
              return networkResponse;
            }
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseToCache);
            });
            return networkResponse;
          })
          .catch(() => {
            if (event.request.mode === "navigate") {
              return caches.match("./index.html");
            }
          });
      }),
  );
});

// Serve partial content (206) from cached ArrayBuffer so PMTiles works 100% offline
async function handleRangeRequest(request) {
  const cache = await caches.open(CACHE_NAME);
  const cachedResponse = await cache.match(request, {
    ignoreSearch: true,
  });

  if (!cachedResponse) {
    try {
      const networkResponse = await fetch(request);
      if (networkResponse && networkResponse.status === 200) {
        cache.put(request, networkResponse.clone());
      }
      return networkResponse;
    } catch (err) {
      return new Response("Offline and PMTiles not cached", {
        status: 404,
      });
    }
  }

  const rangeHeader = request.headers.get("range");
  if (!rangeHeader) {
    return cachedResponse;
  }

  const arrayBuffer = await cachedResponse.arrayBuffer();
  const bytesRange = rangeHeader.replace(/bytes=/, "").split("-");
  const start = parseInt(bytesRange[0], 10);
  const end = bytesRange[1]
    ? parseInt(bytesRange[1], 10)
    : arrayBuffer.byteLength - 1;
  const chunk = arrayBuffer.slice(start, end + 1);

  const headers = new Headers(cachedResponse.headers);
  headers.set(
    "Content-Range",
    `bytes ${start}-${end}/${arrayBuffer.byteLength}`,
  );
  headers.set("Content-Length", chunk.byteLength);

  return new Response(chunk, {
    status: 206,
    statusText: "Partial Content",
    headers,
  });
}
