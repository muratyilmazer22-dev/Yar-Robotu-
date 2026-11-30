const CACHE_NAME = "race-analysis-shell-v47";
const APP_FILES = ["./", "./index.html", "./script.js", "./firebase-memory-loader.js", "./aygir_veritabani.json", "./parser.js", "./scoring.js", "./class-history.js", "./lib/sire-profiles.js", "./lib/pedigree-history.js", "./lib/personal-race-archive.js", "./lib/race-context.js", "./lib/race-relations.js", "./lib/coupon-optimizer.js", "./lib/ekuri.js", "./lib/bulletin-quality.js", "./lib/coupon-results.js", "./lib/memory-merge.js", "./lib/coupon-learning.js", "./lib/learning-evaluation.js", "./lib/model-selection.js", "./lib/recovery.js", "./lib/result-evidence.js", "./manifest.webmanifest", "./horse-icon-192.png", "./horse-icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("race-analysis-shell-") && key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);
  if (request.method !== "GET" || requestUrl.origin !== self.location.origin || requestUrl.pathname.startsWith("/api/")) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      return await caches.match(request) || (request.mode === "navigate" ? await caches.match("./index.html") : Response.error());
    }
  })());
});
