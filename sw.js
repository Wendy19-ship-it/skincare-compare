"use strict";
/* 《护肤品对比》service worker.
   Bump CACHE_VERSION on every release so installed phones pick up the update.
   localStorage (the product records) is never touched by cache updates. */

var CACHE_VERSION = "v3";
var SHELL_CACHE = "skincare-shell-" + CACHE_VERSION;
var IMAGE_CACHE = "skincare-images-" + CACHE_VERSION;

var PRECACHE = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-maskable.svg"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(function (cache) { return cache.addAll(PRECACHE); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== SHELL_CACHE && key !== IMAGE_CACHE) return caches.delete(key);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;

  var url = new URL(request.url);
  var isImage = request.destination === "image" ||
    /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(url.pathname);

  /* Images (incl. cross-origin product photos): stale-while-revalidate. */
  if (isImage) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then(function (cache) {
        return cache.match(request).then(function (cached) {
          var network = fetch(request).then(function (response) {
            if (response && (response.ok || response.type === "opaque")) {
              cache.put(request, response.clone());
            }
            return response;
          }).catch(function () { return cached; });
          return cached || network;
        });
      })
    );
    return;
  }

  /* App shell: stale-while-revalidate so updates land on the next open,
     with cache fallback when offline. */
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then(function (cached) {
        var network = fetch(request).then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(SHELL_CACHE).then(function (cache) { cache.put(request, copy); });
          }
          return response;
        }).catch(function () {
          if (cached) return cached;
          if (request.mode === "navigate") return caches.match("./index.html");
          return new Response("", { status: 504, statusText: "Offline" });
        });
        return cached || network;
      })
    );
  }
});
