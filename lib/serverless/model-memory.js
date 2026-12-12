const { desc, eq, sql } = require('drizzle-orm');
const { raceHistory, robotMemory, modelTrainingRuns } = require('../db/schema');
const { MODEL_KEY, MODEL_VERSION } = require('../model-version');
const { loadArchiveQualitySummary, summarizeArchiveQuality } = require('../archive-quality-summary');
const { loadArchiveData } = require('../archive-file');

function createModelMemoryHandler({ database } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({ error: 'Method not allowed.' });
    }

    try {
      const activeDatabase = database || require('../db').db;
      const [archive] = await activeDatabase.select({
        raceCount: sql`count(*)::int`,
        completedRaceCount: sql`count(*) FILTER (WHERE CASE WHEN jsonb_typeof(${raceHistory.results}->'runners') = 'array' THEN jsonb_array_length(${raceHistory.results}->'runners') > 0 ELSE false END)::int`,
        distinctRaceDays: sql`count(DISTINCT ${raceHistory.raceDate})::int`,
        firstDate: sql`min(${raceHistory.raceDate})`,
        lastDate: sql`max(${raceHistory.raceDate})`
      }).from(raceHistory);
      const qualitySummary = await loadArchiveQualitySummary(activeDatabase);
      const [automaticModel] = await activeDatabase.select({ memoryValue: robotMemory.memoryValue }).from(robotMemory).where(eq(robotMemory.memoryKey, MODEL_KEY)).limit(1);
      const trainingRunFields = {
        id: modelTrainingRuns.id,
        modelVersion: modelTrainingRuns.modelVersion,
        trainedAt: modelTrainingRuns.trainedAt,
        sampleCounts: modelTrainingRuns.sampleCounts,
        metrics: modelTrainingRuns.metrics,
        accepted: modelTrainingRuns.accepted
      };
      const [latestTrainingRun] = await activeDatabase.select(trainingRunFields).from(modelTrainingRuns).orderBy(desc(modelTrainingRuns.trainedAt)).limit(1);
      const recentTrainingRuns = await activeDatabase.select(trainingRunFields).from(modelTrainingRuns).where(eq(modelTrainingRuns.modelVersion, MODEL_VERSION)).orderBy(desc(modelTrainingRuns.trainedAt)).limit(5);
      const value = {
        version: 3,
        source: 'official-tjk-archive',
        model: automaticModel?.memoryValue?.model || MODEL_VERSION,
        raceCount: Number(archive.raceCount || 0),
        completedRaceCount: Number(archive.completedRaceCount || 0),
        analysisEligibleRaces: qualitySummary.analysisEligible,
        qualityExcludedRaces: qualitySummary.needsReview,
        qualitySummary,
        distinctRaceDays: Number(archive.distinctRaceDays || 0),
        firstDate: archive.firstDate || null,
        lastDate: archive.lastDate || null,
        automaticModel: automaticModel?.memoryValue || null,
        latestTrainingRun: latestTrainingRun || null,
        recentTrainingRuns,
        refreshedAt: new Date().toISOString()
      };

      return res.status(200).json(value);
    } catch {
      // Neon can be unavailable while the committed snapshot is still readable. The archive
      // panel already falls back to it; model memory should not turn into a 503 just because the
      // shared model row cannot be read. Report the snapshot quality and no shared model.
      const data = loadArchiveData();
      if (!data || !Array.isArray(data.rows) || !data.rows.length) {
        return res.status(503).json({ error: 'Shared model memory is temporarily unavailable.' });
      }
      const qualitySummary = summarizeArchiveQuality(data.rows);
      const completedRaceCount = data.rows.filter((row) => Array.isArray(row?.results?.runners) && row.results.runners.length > 0).length;
      const distinctRaceDays = new Set(data.rows.map((row) => String(row?.race_date || '').slice(0, 10)).filter(Boolean)).size;
      return res.status(200).json({
        version: 3,
        source: 'file',
        model: MODEL_VERSION,
        raceCount: data.rows.length,
        completedRaceCount,
        analysisEligibleRaces: qualitySummary.analysisEligible,
        qualityExcludedRaces: qualitySummary.needsReview,
        qualitySummary,
        distinctRaceDays,
        firstDate: data.meta?.firstDate || null,
        lastDate: data.meta?.lastDate || null,
        automaticModel: null,
        latestTrainingRun: null,
        recentTrainingRuns: [],
        note: 'Neon kalıcı hafızasına ulaşılamadı; yerleşik arşiv anlık görüntüsü okundu. Ortak model durumu bu görünümde yok.',
        refreshedAt: new Date().toISOString()
      });
    }
  };
}

module.exports = createModelMemoryHandler();
module.exports.createModelMemoryHandler = createModelMemoryHandler;
