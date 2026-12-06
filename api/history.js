const { sql } = require('drizzle-orm');
const { raceHistory } = require('../lib/db/schema');
const { loadArchiveQualitySummary } = require('../lib/archive-quality-summary');

function createHistoryHandler({ database } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({ error: 'Automatic archive imports are disabled. Add your own bulletin through the app.' });
    }

    try {
      const activeDatabase = database || require('../lib/db').db;
      const [summary] = await activeDatabase.select({
        raceCount: sql`count(*)::int`,
        firstDate: sql`min(${raceHistory.raceDate})`,
        lastDate: sql`max(${raceHistory.raceDate})`
      }).from(raceHistory);
      const qualitySummary = await loadArchiveQualitySummary(activeDatabase);
      return res.status(200).json({ ...summary, qualitySummary });
    } catch {
      return res.status(503).json({ error: 'The history archive is temporarily unavailable.' });
    }
  };
}

module.exports = createHistoryHandler();
module.exports.createHistoryHandler = createHistoryHandler;
