// Sürüm damgası CACHE_NAME ile aynıdır (v322.0 · mesafe ve kilo takip mikro-robotu: önceki arşiv
// koşusuna göre ±kg / ±m değişimi ve birleşik yük/rahatlama rozeti; salt-okur, puanlama/kupon değişmez;
// v323.1 bülten arşivi içerik parmak izi: aynı program/sonuç
// metni tekrar işlendiğinde yeni UUID açılmaz, mevcut kayıt updatedAt ile upsert edilir; v323.0 sonuç/öğrenme bağlantı onarımı: at-no+isim ile bülten
// bağlama, numara farkında isimle kupon öğrenmesi, tarayıcıda kör test; v322.0 izole kalkanlar + 4 otonom robot + gerçeklik/portföy/köken
// denetimleri + çift kapsamlı kupon arşivi; v321.1 yabancı mikro-robotlar + orkestratör sağlık kontrolü;
// v321.0 izole yabancı yarış motoru + çift kilit;
// v320.1 çift AGF devam satırı yarım kopyalama
// güvenli yedek mod kaldırıldı, Strict Parser & Normalizer tek giriş katmanı, Penn National
// çift AGF golden testi, mobil kaydırma/paint düzeltmeleri). Puanlama ağırlıkları, kupon
// matematiği ve birim fiyat değişmedi. Bu yorum SW baytlarını değiştirir; tarayıcı yeni worker'ı
// kurup APP_FILES'ı cache:"reload" ile yeniden önbelleğe alır, böylece dönen istemciler de güncel
// varlıkları alır (cache-first katman bayat kalmasın).
const CACHE_NAME = "race-analysis-shell-v362.0";
const APP_FILES = ["./", "./index.html", "./lib/local-astra-core.js", "./lib/astra-orchestrator.js", "./src/reasoning/validate.js", "./src/reasoning/snapshot.js", "./src/reasoning/text-tr.js", "./src/reasoning/host.js", "./src/reasoning/rules.js", "./src/reasoning/engine.js", "./src/reasoning/worker.js", "./lib/v344-form-chaos.js", "./lib/criteria-report.js", "./lib/v345-kasa-guard.js", "./detective-v2/history.js", "./detective-v2/sensors.js", "./detective-v2/autopsy.js", "./ai-strategist/packet.js", "./ai-strategist/local-weights.js", "./ai-strategist/local-brain.js", "./ai-strategist/gemini-copy.js", "./voltron-council/council.js", "./voltron-council/duel.js", "./voltron-council/panel.js", "./ai-strategist/lab-panel.js", "./script.js", "./firebase-memory-loader.js", "./aygir_veritabani.json", "./config/rules.json", "./lib/rules-config.js", "./lib/unit-price.js", "./lib/parser-guard.js", "./lib/analysis-guard.js", "./lib/coupon-engine.js", "./lib/master-audit-gate.js", "./lib/audit-report.js", "./lib/foreign-engine.js", "./lib/foreign-scoring-helper.js", "./lib/archive-validation.js", "./lib/portfolio-budget.js", "./lib/card-origin-guard.js", "./lib/result-identity-guard.js", "./lib/reality-guard.js", "./lib/coupon-archive.js", "./lib/archive-learning-report.js", "./lib/distance-weight-tracker.js", "./lib/transition-form-bot.js", "./lib/data-sanity-bot.js", "./lib/learning-audit-bot.js", "./lib/loss-scorecard.js", "./lib/intelligence/detective-bot.js", "./data/coupon-blind-summary.json", "./lib/tr-lower.js", "./lib/omni-paste-parser.js", "./lib/smart-paste.js", "./lib/race-type-lock.js", "./lib/learning-rotation.js", "./lib/learning-storage.js", "./lib/robot-telemetry.js", "./lib/learning-engine.js", "./lib/learning-diagnostics.js", "./lib/contextual-reasoning.js", "./lib/contextual-learning.js", "./lib/coupon-context-selection.js", "./lib/six-of-six-optimizer.js", "./lib/race-dynamics-engine.js", "./lib/bulletin-auto-feeder.js", "./parser.js", "./lib/model-version.js", "./lib/form-parser.js", "./lib/banko-decision.js", "./scoring.js", "./class-history.js", "./lib/sire-profiles.js", "./lib/pedigree-history.js", "./lib/pedigree-signals.js", "./lib/pedigree-guard.js", "./lib/pedigree-dosage.js", "./lib/dosage-live.js", "./lib/feature-flags.js", "./lib/error-boundary.js", "./lib/pre-race-check.js", "./lib/result-context.js", "./lib/personal-race-archive.js", "./lib/race-context.js", "./lib/race-relations.js", "./lib/jockey-pair.js", "./lib/chaos-legs.js", "./lib/column-allocation.js", "./lib/v290-locks.js", "./lib/v290-orchestrator.js", "./lib/coupon-optimizer.js", "./lib/ekuri.js", "./lib/workout.js", "./lib/workout-bulletin.js", "./lib/workout-archive.js", "./lib/race-class-dynamics.js", "./lib/distance-time-estimate.js", "./lib/bulletin-status.js", "./lib/bulletin-session.js", "./lib/race-commentary.js", "./lib/pipeline.js", "./lib/coupon-protection.js", "./lib/rest-policy.js", "./lib/coupon-ladder.js", "./lib/value-ladder.js", "./lib/live-chain.js", "./lib/race-day.js", "./lib/race-class-hierarchy.js", "./lib/banko-cap.js", "./lib/state-schema.js", "./lib/engine/normalize.js", "./lib/engine/scoring-robot.js", "./lib/engine/coupon-budget-robot.js", "./lib/engine/index.js", "./lib/v309-engine.js", "./lib/start-experience.js", "./lib/track-records.js", "./lib/active-track.js", "./lib/bulletin-header-repair.js", "./lib/intelligence/support.js", "./lib/intelligence/draw.js", "./lib/intelligence/start-class.js", "./lib/intelligence/coupling.js", "./lib/intelligence/bloodline.js", "./lib/intelligence/surprise.js", "./lib/intelligence/drawWeightAnalyzer.js", "./lib/intelligence/foreignRaceAnalyzer.js", "./lib/intelligence/domesticRaceAnalyzer.js", "./lib/intelligence/index.js", "./lib/ranking-change-watch.js", "./lib/coupon-self-audit.js", "./lib/probability-calibration.js", "./lib/harville.js", "./lib/archive-numbering.js", "./lib/pool-value.js", "./lib/maiden-protection.js", "./lib/data-fallback.js", "./lib/edge-leg-guard.js", "./lib/race-edge-protection.js", "./lib/pool-confidence.js", "./lib/venue-detection.js", "./lib/tempo-proxy.js", "./lib/bulletin-quality.js", "./lib/coupon-results.js", "./lib/result-verification.js", "./lib/result-format-adapter.js", "./lib/memory-merge.js", "./lib/memory-compact.js", "./lib/memory-fifo.js", "./lib/archive-outcome-cache.js", "./lib/coupon-learning.js", "./lib/learning-evaluation.js", "./lib/approved-weights.js", "./lib/model-selection.js", "./lib/recovery.js", "./lib/autonomous-mesh/common.js", "./lib/autonomous-mesh/mesh-kernel.js", "./lib/autonomous-mesh/noise-cleaner-bot.js", "./lib/autonomous-mesh/price-classifier-bot.js", "./lib/autonomous-mesh/scratch-filter-bot.js", "./lib/autonomous-mesh/workout-linker-bot.js", "./lib/autonomous-mesh/form-momentum-bot.js", "./lib/autonomous-mesh/equipment-pedigree-bot.js", "./lib/autonomous-mesh/track-weather-bot.js", "./lib/autonomous-mesh/jockey-apprentice-bot.js", "./lib/autonomous-mesh/maiden-bot.js", "./lib/autonomous-mesh/handicap-bot.js", "./lib/autonomous-mesh/conditional-bot.js", "./lib/autonomous-mesh/stakes-group-bot.js", "./lib/autonomous-mesh/sales-apprentice-bot.js", "./lib/autonomous-mesh/value-hunter-bot.js", "./lib/autonomous-mesh/budget-balancer-bot.js", "./lib/autonomous-mesh/slot-repair-bot.js", "./lib/autonomous-mesh/circuit-guardian-bot.js", "./lib/autonomous-mesh/blind-trainer-bot.js", "./lib/autonomous-mesh/timing-bot.js", "./lib/autonomous-mesh/domestic-weight-bot.js", "./lib/autonomous-mesh/bulletin-drift-bot.js", "./lib/autonomous-mesh/class-delta-bot.js", "./lib/autonomous-mesh/last6-context-bot.js", "./lib/autonomous-mesh/trackside-micro-signal-bot.js", "./lib/autonomous-mesh/pace-style-bot.js", "./lib/autonomous-mesh/apprentice-weight-bot.js", "./lib/autonomous-mesh/market-liquidity-bot.js", "./lib/autonomous-mesh/gallop-quality-bot.js", "./lib/autonomous-mesh/pedigree-track-bot.js", "./lib/autonomous-mesh/calibration.js", "./lib/autonomous-mesh/orchestrator.js", "./docs/SISTEM-SARTNAMESI.md", "./manifest.webmanifest", "./horse-icon-192.png", "./horse-icon-512.png"];
const APP_PATHS = new Set(APP_FILES.map((file) => new URL(file, self.registration.scope).pathname));

async function cacheOne(cache, file) {
  const response = await fetch(file, { cache: "reload" });
  if (!response.ok) throw new Error(`${file} returned ${response.status}`);
  await cache.put(file, response);
}

// install used an all-or-nothing cache.addAll, which rejects as a whole when a file fails. One flaky
// request then left the previous worker active forever, so a fixed build never reached the
// client. Cache every file on its own, retry once, and always take over: a missing file is
// fetched from the network at runtime anyway.
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const failed = [];
    for (const file of APP_FILES) {
      try {
        await cacheOne(cache, file);
      } catch {
        failed.push(file);
      }
    }
    for (const file of [...failed]) {
      try {
        await cacheOne(cache, file);
        failed.splice(failed.indexOf(file), 1);
      } catch { /* Fetched from the network at runtime. */ }
    }
    await self.skipWaiting();
  })());
});

// A waiting worker must be able to take over immediately when the client asks (PWA
// foreground update). The install step already calls skipWaiting; this covers the case
// where a browser keeps the worker waiting until the next navigation.
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    // v328.0: old shell caches are removed as soon as the new worker activates. The
    // current cache is always opened first; runtime fetches fill any missing asset.
    const current = await caches.open(CACHE_NAME);
    const complete = (await current.keys()).length >= APP_FILES.length;
    void complete;
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith("race-analysis-shell-") && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);
  if (request.method !== "GET" || requestUrl.origin !== self.location.origin || requestUrl.pathname.startsWith("/api/") || !APP_PATHS.has(requestUrl.pathname)) return;

  const cachePromise = caches.open(CACHE_NAME);
  // Navigation is network-first: a new deployment must be visible on the next load even when
  // the worker has not been replaced yet. Assets stay cache-first and fall back across caches.
  if (request.mode === "navigate") {
    const network = fetch(request).then(async (response) => {
      if (response.ok) {
        const cache = await cachePromise;
        await cache.put(request, response.clone());
      }
      return response;
    });
    event.waitUntil(network.catch(() => {}));
    event.respondWith((async () => {
      try {
        return await network;
      } catch {
        const cache = await cachePromise;
        return (await cache.match(request)) || (await caches.match("./index.html")) || Response.error();
      }
    })());
    return;
  }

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
    const fallback = await caches.match(request);
    if (fallback) return fallback;
    try {
      return await network;
    } catch {
      return Response.error();
    }
  })());
});
