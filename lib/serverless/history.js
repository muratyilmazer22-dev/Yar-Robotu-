const { sql } = require('drizzle-orm');
const { raceHistory } = require('../db/schema');
const { loadArchiveQualitySummary } = require('../archive-quality-summary');
const { domesticCondition, classifyDatabaseError } = require('./race-history');
const { loadArchiveData, summarizeArchiveRows } = require('../archive-file');

function createHistoryHandler({ database, archiveFile = true } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({ error: 'Automatic archive imports are disabled. Add your own bulletin through the app.' });
    }

    try {
      const activeDatabase = database || require('../db').db;
      const [summary] = await activeDatabase.select({
        raceCount: sql`count(*)::int`,
        firstDate: sql`min(${raceHistory.raceDate})`,
        lastDate: sql`max(${raceHistory.raceDate})`,
        domesticCount: sql`count(*) filter (where ${domesticCondition})::int`,
        foreignCount: sql`count(*) filter (where not ${domesticCondition})::int`
      }).from(raceHistory);
      const qualitySummary = await loadArchiveQualitySummary(activeDatabase);
      return res.status(200).json({
        raceCount: summary?.raceCount ?? 0,
        firstDate: summary?.firstDate ?? null,
        lastDate: summary?.lastDate ?? null,
        scopeCounts: {
          domestic: Number(summary?.domesticCount || 0),
          foreign: Number(summary?.foreignCount || 0)
        },
        qualitySummary
      });
    } catch (error) {
      console.error('history database error', error?.code || 'no_code', String(error?.message || error).slice(0, 300));
      const data = archiveFile ? loadArchiveData() : null;
      if (data) {
        const summary = summarizeArchiveRows(data.rows);
        const eligible = Number.isFinite(Number(data.meta?.eligible)) ? Number(data.meta.eligible) : 0;
        res.setHeader('X-Archive-Source', 'file');
        res.setHeader('X-Archive-File-Quality', data.meta?.complete ? 'complete' : 'partial');
        return res.status(200).json({
          raceCount: summary.total,
          firstDate: summary.firstDate,
          lastDate: summary.lastDate,
          scopeCounts: { domestic: summary.domesticCount, foreign: summary.foreignCount },
          qualitySummary: {
            auditedCount: summary.total,
            needsReview: Math.max(0, summary.total - eligible),
            analysisEligible: eligible
          },
          source: 'file',
          quality: data.meta?.complete ? 'complete' : 'partial'
        });
      }
      return res.status(503).json({ error: 'The history archive is temporarily unavailable.', code: classifyDatabaseError(error) });
    }
  };
}

module.exports = createHistoryHandler();
module.exports.createHistoryHandler = createHistoryHandler;
