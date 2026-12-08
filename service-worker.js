const CACHE_NAME = "race-analysis-shell-v145";
const APP_FILES = ["./", "./index.html", "./script.js", "./firebase-memory-loader.js", "./aygir_veritabani.json", "./parser.js", "./lib/model-version.js", "./scoring.js", "./class-history.js", "./lib/sire-profiles.js", "./lib/pedigree-history.js", "./lib/pedigree-dosage.js", "./lib/pre-race-check.js", "./lib/result-context.js", "./lib/personal-race-archive.js", "./lib/race-context.js", "./lib/race-relations.js", "./lib/coupon-optimizer.js", "./lib/ekuri.js", "./lib/workout.js", "./lib/pipeline.js", "./lib/small-kurgu.js", "./lib/archive-numbering.js", "./lib/consensus.js", "./lib/bulletin-quality.js", "./lib/coupon-results.js", "./lib/result-verification.js", "./lib/memory-merge.js", "./lib/coupon-learning.js", "./lib/learning-evaluation.js", "./lib/model-selection.js", "./lib/recovery.js", "./lib/result-evidence.js", "./kurgu/", "./kurgu/index.html", "./kurgu/app.js", "./kurgu/styles.css", "./manifest.webmanifest", "./horse-icon-192.png", "./horse-icon-512.png"];
const APP_PATHS = new Set(APP_FILES.map((file) => new URL(file, self.registration.scope).pathname));

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("race-analysis-shell-") && key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);
  if (request.method !== "GET" || requestUrl.origin !== self.location.origin || requestUrl.pathname.startsWith("/api/") || !APP_PATHS.has(requestUrl.pathname)) return;

  const cachePromise = caches.open(CACHE_NAME);
  const network = fetch(request).then(async (response) => {
    if (response.ok) {
      const cache = await cachePromise;
      await cache.put(request, response.clone());
    }
    return response;
  });
  event.waitUntil(network.catch(() => {}));
  event.respondWith((async () => {
    const cache = await cachePromise;
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      return await network;
    } catch {
      return request.mode === "navigate" ? await cache.match("./index.html") || Response.error() : Response.error();
    }
  })());
});
