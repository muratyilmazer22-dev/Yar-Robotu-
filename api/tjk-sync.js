const { timingSafeEqual } = require('node:crypto');

function isAuthorized(authorization, secret) {
  if (typeof authorization !== 'string' || typeof secret !== 'string' || !secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authorization);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function dateInTurkey(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map(({ type, value }) => [type, value]));
}

function shiftDate(isoDate, days) {
  const date = new Date(`${isoDate}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function createTjkSyncHandler({
  sync,
  getSecret = () => process.env.CRON_SECRET,
  now = () => new Date(),
  close = null
} = {}) {
  return async function tjkSyncHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({ error: 'Method not allowed.' });
    }

    if (!getSecret()) return res.status(503).json({ error: 'Scheduled TJK sync is not configured.' });
    if (!isAuthorized(req.headers?.authorization, getSecret())) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }

    const current = dateInTurkey(now());
    const today = `${current.year}-${current.month}-${current.day}`;
    const from = shiftDate(today, -3);

    try {
      const runner = sync || require('../import-tjk-history').importArchive;
      const summary = await runner({ startDate: from, endDate: today, refreshModel: false });
      return res.status(200).json({ ok: true, ...summary });
    } catch (error) {
      console.error('[tjk-sync] Scheduled TJK sync failed:', error?.code || error?.name || 'TJK_SYNC_FAILED');
      return res.status(500).json({ error: 'Scheduled TJK sync failed.' });
    } finally {
      const cleanup = close || (async () => {
        try {
          await require('../lib/db').pool.end();
        } catch {}
      });
      await cleanup().catch(() => {});
    }
  };
}

module.exports = createTjkSyncHandler();
module.exports.createTjkSyncHandler = createTjkSyncHandler;
module.exports.isAuthorized = isAuthorized;
module.exports.dateInTurkey = dateInTurkey;
module.exports.shiftDate = shiftDate;
