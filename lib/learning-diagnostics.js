// ============================================================================
// v326.0 — HAFIZA VE ÖĞRENME DOĞRULUK TEŞHİSİ (window.RaceLearningDiagnostics)
// ----------------------------------------------------------------------------
// İki bağımsız, tek tıkla çalışan teşhis motoru:
//   A. Hafıza Kayıt & Kalıcılık Testi: WRITE → READ → VERIFY → PERSIST → CLEANUP.
//      Hangi katmanın aktif olduğunu (Bulut DB / Yerel IndexedDB), gecikmeyi (ms),
//      toplam kayıtlı yarış/robot logu adedini ve yazma hatasını raporlar.
//   B. Öğrenme Doğruluk & Geriye Dönük Başarı Testi: arşivi kronolojik ikiye
//      böler (eğitim/test), ham çekirdek motor ile kalibre edilmiş öğrenen motorun
//      top-1 / top-2 / top-3 ve tek/banko isabetini yan yana koyar.
//
// KIRMIZI ÇİZGİ: yalnız okur ve raporlar; puanlama ağırlıklarını, kupon
// matematiğini ve KURAL A bütçe dağıtımını değiştirmez.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.RaceLearningDiagnostics = factory(root);
})(typeof globalThis === 'undefined' ? this : globalThis, function (root) {
  const isNode = typeof module === 'object' && module.exports;
  const storage = (() => {
    try { return isNode ? require('./learning-storage') : root.RaceLearningStorage; } catch { return null; }
  })();
  const engine = (() => {
    try { return isNode ? require('./learning-engine') : root.RaceLearningEngine; } catch { return null; }
  })();

  const VERSION = 'learning-diagnostics-1.0.0';

  function num(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function round(value, digits = 4) {
    const factor = 10 ** digits;
    return Math.round(Number(value) * factor) / factor;
  }

  function percent(value) {
    const parsed = num(value);
    return parsed === null ? '—' : `%${(parsed * 100).toFixed(1)}`;
  }

  // A. Hafıza Kayıt & Kalıcılık Testi
  async function memoryProbe(options = {}) {
    const store = options.store;
    if (!store || typeof store.probe !== 'function') {
      return {
        ok: false,
        active: 'Depolama Yok',
        error: 'Öğrenme hafızası bağlı değil.',
        steps: [],
        recordCount: { races: 0, outcomes: 0, robots: 0, ledger: 0, bulletins: 0, linkedBulletins: 0 },
        checkedAt: new Date(num(options.now) || Date.now()).toISOString()
      };
    }
    const result = await store.probe({});
    const steps = Array.isArray(result.steps) ? result.steps : [];
    const failed = steps.filter((step) => !step.ok);
    return {
      ok: Boolean(result.ok),
      active: result.active,
      source: result.source,
      latencyMs: num(result.latencyMs) ?? 0,
      steps,
      failedSteps: failed,
      cloud: result.cloud || { available: false, ok: false },
      local: result.local || { ok: false },
      recordCount: result.recordCount || { races: 0, outcomes: 0, robots: 0, ledger: 0, bulletins: 0, linkedBulletins: 0 },
      error: result.error || (failed.length ? failed.map((step) => `${step.step}: ${step.note || 'hata'}`).join(' · ') : null),
      checkedAt: result.checkedAt || new Date(num(options.now) || Date.now()).toISOString()
    };
  }

  // B. Öğrenme Doğruluk & Geriye Dönük Başarı Testi
  function accuracyAudit(options = {}) {
    const predictions = Array.isArray(options.predictions) ? options.predictions : [];
    const outcomes = Array.isArray(options.outcomes) ? options.outcomes : [];
    if (!engine) {
      return { ok: false, reason: 'learning_engine_missing', message: 'Öğrenme motoru yüklenemedi.' };
    }
    const walk = engine.walkForward({
      predictions,
      outcomes,
      baseWeights: options.baseWeights,
      splitRatio: options.splitRatio,
      previousState: options.previousState,
      now: options.now,
      storage: options.storage
    });
    if (!walk.ok) {
      return {
        ok: false,
        reason: walk.reason,
        pairs: walk.pairs,
        minTrain: walk.minTrain,
        message: `En az ${Number(walk.minTrain) + 1} eşleşmiş yarış gerekir; şu an ${walk.pairs} var.`
      };
    }
    const raw = walk.raw;
    const learned = walk.learned;
    return {
      ok: true,
      pairs: walk.pairs,
      trainRaces: walk.trainRaces,
      testRaces: walk.testRaces,
      splitRatio: walk.splitRatio,
      raw: {
        ...raw,
        singleHit: raw.top1,
        bankoHit: raw.top1,
        couponEfficiency: raw.top2
      },
      learned: {
        ...learned,
        singleHit: learned.top1,
        bankoHit: learned.top1,
        couponEfficiency: learned.top2
      },
      improvement: {
        top1: walk.improvement.top1,
        top2: walk.improvement.top2,
        top3: walk.improvement.top3,
        singleHit: walk.improvement.top1,
        couponEfficiency: walk.improvement.top2
      },
      marketWeightedRaces: walk.marketWeightedRaces,
      robots: (walk.robots || []).map((row) => ({
        botId: row.botId,
        label: row.label,
        samples: row.samples,
        hitRate: row.hitRate,
        top3Rate: row.top3Rate,
        factor: row.factor,
        bestContext: row.bestContext
      })),
      orchestrator: walk.report?.orchestrator || null,
      rootCauses: walk.report?.rootCauses || [],
      drift: walk.report?.drift || { excludedWinners: 0, wrongSingles: 0 },
      learnedState: walk.learnedState
    };
  }

  async function runAll(options = {}) {
    const memory = await memoryProbe(options);
    const accuracy = accuracyAudit(options);
    return {
      ok: Boolean(memory.ok) && (accuracy.ok || accuracy.reason === 'yetersiz_orneklem'),
      memory,
      accuracy,
      checkedAt: new Date(num(options.now) || Date.now()).toISOString()
    };
  }

  function formatMemoryReport(report) {
    if (!report) return ['Hafıza testi çalıştırılmadı.'];
    const lines = [
      `Aktif katman: ${report.active || 'bilinmiyor'}`,
      `Gecikme: ${report.latencyMs ?? 0} ms`,
      `Kayıtlı: ${report.recordCount?.races ?? 0} yarış · ${report.recordCount?.robots ?? 0} robot · ${report.recordCount?.ledger ?? 0} karar kaydı · ${report.recordCount?.bulletins ?? 0} ham bülten (${report.recordCount?.linkedBulletins ?? 0} sonuç bağlı)`,
      `Adımlar: ${(report.steps || []).map((step) => `${step.step}${step.ok ? ' ✓' : ' ✗'}`).join(' · ') || '—'}`
    ];
    if (report.error) lines.push(`Hata: ${report.error}`);
    return lines;
  }

  function formatAccuracyReport(report) {
    if (!report) return ['Doğruluk testi çalıştırılmadı.'];
    if (!report.ok) return [report.message || 'Doğruluk testi için yeterli eşleşmiş yarış yok.'];
    return [
      `Eğitim: ${report.trainRaces} yarış · Test: ${report.testRaces} yarış`,
      `Ham çekirdek: top-1 ${percent(report.raw.top1)} · top-2 ${percent(report.raw.top2)} · top-3 ${percent(report.raw.top3)}`,
      `Öğrenen motor: top-1 ${percent(report.learned.top1)} · top-2 ${percent(report.learned.top2)} · top-3 ${percent(report.learned.top3)}`,
      `İyileşme: top-1 ${report.improvement.top1 === null ? '—' : `${(report.improvement.top1 * 100).toFixed(1)} puan`} · top-3 ${report.improvement.top3 === null ? '—' : `${(report.improvement.top3 * 100).toFixed(1)} puan`}`,
      `Orkestratör sapması: ${report.drift?.excludedWinners ?? 0} kaçırılan kazanan · ${report.drift?.wrongSingles ?? 0} yanlış tek/banko`
    ];
  }

  return {
    VERSION,
    memoryProbe,
    accuracyAudit,
    runAll,
    formatMemoryReport,
    formatAccuracyReport,
    percent
  };
});
