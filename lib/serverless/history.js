const { sql } = require('drizzle-orm');
const { raceHistory } = require('../db/schema');
const { loadArchiveQualitySummary } = require('../archive-quality-summary');
const { domesticCondition, classifyDatabaseError } = require('./race-history');

function createHistoryHandler({ database } = {}) {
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
      return res.status(503).json({ error: 'The history archive is temporarily unavailable.', code: classifyDatabaseError(error) });
    }
  };
}

module.exports = createHistoryHandler();
module.exports.createHistoryHandler = createHistoryHandler;
