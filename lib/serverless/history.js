const { loadArchive } = require('../archive-store');
const { summarizeArchiveRows } = require('../archive-file');
const { summarizeArchiveQuality } = require('../archive-quality-summary');

function createHistoryHandler({ archive = loadArchive } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({ error: 'Automatic archive imports are disabled. Add your own bulletin through the app.' });
    }
    const { rows, source, complete, cloud } = await archive();
    if (!rows.length) return res.status(503).json({ error: 'The history archive is temporarily unavailable.', code: cloud.error || 'archive_unavailable' });
    const summary = summarizeArchiveRows(rows);
    res.setHeader('X-Archive-Source', source);
    return res.status(200).json({
      raceCount: summary.total,
      firstDate: summary.firstDate,
      lastDate: summary.lastDate,
      scopeCounts: { domestic: summary.domesticCount, foreign: summary.foreignCount },
      qualitySummary: summarizeArchiveQuality(rows),
      source,
      quality: complete ? 'complete' : 'partial',
      cloud
    });
  };
}

module.exports = createHistoryHandler();
module.exports.createHistoryHandler = createHistoryHandler;
