const { timingSafeEqual } = require('node:crypto');
const { refreshAutomaticModel } = require('../lib/automatic-learning');
const { repairArchiveDatabase } = require('../lib/archive-repair-db');
const { syncRecentTjkResults } = require('../lib/tjk-sync');
const { MODEL_VERSION } = require('../lib/model-version');

function isAuthorized(authorization, secret) {
  if (typeof authorization !== 'string' || typeof secret !== 'string' || !secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authorization);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function createModelRefreshHandler({ refresh = refreshAutomaticModel, sync = syncRecentTjkResults, repair = repairArchiveDatabase, getSecret = () => process.env.CRON_SECRET } = {}) {
  return async function modelRefreshHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({ error: 'Method not allowed.' });
    }

    if (!getSecret()) return res.status(503).json({ error: 'Scheduled model refresh is not configured.' });
    if (!isAuthorized(req.headers?.authorization, getSecret())) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }

    let syncResult = null;
    let syncError = null;
    try {
      syncResult = await sync();
    } catch (error) {
      syncError = error?.code || error?.name || 'TJK_SYNC_FAILED';
      console.error('[model-refresh] TJK result sync failed:', syncError);
    }

    let archiveRepair = null;
    let repairError = null;
    try {
      archiveRepair = await repair();
    } catch (error) {
      repairError = error?.code || error?.name || 'ARCHIVE_REPAIR_FAILED';
      console.error('[model-refresh] Archive repair failed:', repairError);
    }

    try {
      const model = await refresh();
      return res.status(200).json({
        ok: true,
        model: model.model || MODEL_VERSION,
        runId: model.runId,
        refreshedAt: model.refreshedAt,
        report: model.report,
        sync: syncResult,
        syncError,
        archiveRepair,
        repairError
      });
    } catch (error) {
      console.error('[model-refresh] Scheduled model refresh failed:', error?.code || error?.name || 'MODEL_REFRESH_FAILED');
      return res.status(500).json({ error: 'Scheduled model refresh failed.' });
    }
  };
}

module.exports = createModelRefreshHandler();
module.exports.createModelRefreshHandler = createModelRefreshHandler;
module.exports.isAuthorized = isAuthorized;
