const { MODEL_KEY, MODEL_VERSION } = require('../model-version');
const { loadArchive } = require('../archive-store');
const { summarizeArchiveQuality } = require('../archive-quality-summary');
const { createCloudStore } = require('../cloud-store');
const { sharedKey } = require('../automatic-learning');

function createModelMemoryHandler({ archive = loadArchive, store = createCloudStore } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    const { rows, source, cloud } = await archive();
    if (!rows.length) return res.status(503).json({ error: 'Shared model memory is temporarily unavailable.' });
    // Ortak model raporu okunamazsa arşiv özeti yine döner; model alanı boş kalır.
    const model = await Promise.resolve(store()?.get(sharedKey(MODEL_KEY))).catch((error) => {
      console.error('[model-memory] Ortak model raporu okunamadı:', error?.code || error?.message);
      return null;
    });
    const qualitySummary = summarizeArchiveQuality(rows);
    const dates = [...new Set(rows.map((row) => row.race_date))].sort();
    return res.status(200).json({
      version: 4,
      source,
      model: model?.value?.model || MODEL_VERSION,
      raceCount: rows.length,
      completedRaceCount: rows.filter((row) => row.results?.runners?.length > 0).length,
      analysisEligibleRaces: qualitySummary.analysisEligible,
      qualityExcludedRaces: qualitySummary.needsReview,
      qualitySummary,
      distinctRaceDays: dates.length,
      firstDate: dates[0] || null,
      lastDate: dates.at(-1) || null,
      automaticModel: model?.value || null,
      recentTrainingRuns: model?.value?.runs || [],
      cloud,
      refreshedAt: new Date().toISOString()
    });
  };
}

module.exports = createModelMemoryHandler();
module.exports.createModelMemoryHandler = createModelMemoryHandler;
