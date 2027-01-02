const { timingSafeEqual } = require('node:crypto');
const { refreshAutomaticModel } = require('../lib/automatic-learning');
const { syncRecentTjkResults } = require('../lib/tjk-sync');
const { MODEL_VERSION } = require('../lib/model-version');
const { computeAndStoreWalkForward } = require('../lib/walk-forward-store');
const { collectWorkouts } = require('../lib/workout-collector');
const { collectForeignResults } = require('../lib/foreign-form-store');

const STEPS = new Set(['all', 'prepare', 'refresh', 'walkforward']);

function isAuthorized(authorization, secret) {
  if (typeof authorization !== 'string' || typeof secret !== 'string' || !secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authorization);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function errorCode(error, fallback) {
  return error?.code || error?.name || fallback;
}

function createModelRefreshHandler({ refresh = refreshAutomaticModel, sync = syncRecentTjkResults, walkForward = computeAndStoreWalkForward, collect = null, collectForeign = null, getSecret = () => process.env.CRON_SECRET } = {}) {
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

    const requested = String(req.query?.step || 'all').toLowerCase();
    if (!STEPS.has(requested)) return res.status(400).json({ error: 'Unknown step.' });

    const startedAt = Date.now();
    const steps = {};
    const elapsed = () => Date.now() - startedAt;
    let syncResult = null;
    let syncError = null;

    // Each step is separately callable so one slow step can never starve the next one out of
    // the 300s function budget: the daily cron runs prepare (TJK sync) and a later cron
    // runs refresh on its own.
    if (requested === 'all' || requested === 'prepare') {
      const stepStart = elapsed();
      try {
        syncResult = await sync();
        // Okunan koşular yazıldı, ama okunamayan toplantı varsa iş tamamlanmış sayılmaz.
        if (syncResult?.failedMeetings > 0) {
          syncError = 'TJK_SYNC_INCOMPLETE';
          console.error('[model-refresh] TJK result sync incomplete, unread meetings:', syncResult.failedMeetings);
        }
      } catch (error) {
        syncError = errorCode(error, 'TJK_SYNC_FAILED');
        console.error('[model-refresh] TJK result sync failed:', syncError);
      }
      steps.sync = {
        ms: elapsed() - stepStart,
        ok: !syncError,
        error: syncError,
        from: syncResult?.from ?? null,
        to: syncResult?.to ?? null,
        fetchedCompleteRaces: syncResult?.fetchedCompleteRaces ?? null,
        writtenRaces: syncResult?.writtenRaces ?? null,
        failedMeetings: syncResult?.failedMeetings ?? null,
        warningCount: syncResult?.warningCount ?? null
      };
      // Galop toplama yan iştir: TJK idman sayfasını reddederse sonuç eşitlemesi başarısız sayılmaz,
      // ama ret burada ve günlükte açıkça görünür.
      if (collect) {
        const workoutStart = elapsed();
        try {
          const workouts = await collect();
          steps.workouts = { ms: elapsed() - workoutStart, ok: !workouts.error, ...workouts };
        } catch (error) {
          steps.workouts = { ms: elapsed() - workoutStart, ok: false, error: errorCode(error, 'WORKOUT_COLLECT_FAILED') };
        }
        if (steps.workouts.error) console.error('[model-refresh] Workout collection stopped:', steps.workouts.error);
      }
      // Yabancı at defteri en sonda ve ayrı çalışır: hatası yerli sonuç eşitlemesini ne geciktirir ne başarısız sayar.
      if (collectForeign) {
        const foreignStart = elapsed();
        try {
          const foreign = await collectForeign();
          steps.foreign = { ms: elapsed() - foreignStart, ok: !foreign.error, ...foreign };
        } catch (error) {
          steps.foreign = { ms: elapsed() - foreignStart, ok: false, error: errorCode(error, 'FOREIGN_SYNC_FAILED') };
        }
        if (steps.foreign.error) console.error('[model-refresh] Foreign result collection:', steps.foreign.error);
      }
    }

    if (requested === 'walkforward') {
      const stepStart = elapsed();
      try {
        const report = await walkForward();
        steps.walkforward = { ms: elapsed() - stepStart, ok: true, error: null, races: report?.races ?? null, computedAt: report?.computedAt ?? null };
        return res.status(200).json({ ok: true, step: requested, walkForward: report, steps, durationMs: elapsed() });
      } catch (error) {
        const code = errorCode(error, 'WALK_FORWARD_FAILED');
        steps.walkforward = { ms: elapsed() - stepStart, ok: false, error: code };
        console.error('[model-refresh] Walk-forward precompute failed:', code);
        return res.status(500).json({ ok: false, step: requested, error: 'Walk-forward precompute failed.', code, steps, durationMs: elapsed() });
      }
    }

    if (requested === 'all' || requested === 'refresh') {
      const stepStart = elapsed();
      try {
        const model = await refresh();
        steps.refresh = { ms: elapsed() - stepStart, ok: true, error: null, runId: model.runId ?? null };
        // The same daily cron refreshes the stored walk-forward report after the model refresh,
        // so /api/backtest does not have to refit 27 s inside its request. Keeping it here avoids
        // a third Vercel cron entry (Hobby allows two).
        let walkForwardResult = null;
        let walkForwardError = null;
        const walkForwardStart = elapsed();
        try {
          walkForwardResult = await walkForward();
          steps.walkforward = { ms: elapsed() - walkForwardStart, ok: true, error: null, races: walkForwardResult?.races ?? null, computedAt: walkForwardResult?.computedAt ?? null };
        } catch (error) {
          walkForwardError = errorCode(error, 'WALK_FORWARD_FAILED');
          steps.walkforward = { ms: elapsed() - walkForwardStart, ok: false, error: walkForwardError };
          console.error('[model-refresh] Walk-forward precompute failed:', walkForwardError);
        }
        return res.status(200).json({
          ok: true,
          step: requested,
          model: model.model || MODEL_VERSION,
          runId: model.runId,
          refreshedAt: model.refreshedAt,
          report: model.report,
          sync: syncResult,
          syncError,
          walkForward: walkForwardResult,
          walkForwardError,
          steps,
          durationMs: elapsed()
        });
      } catch (error) {
        const code = errorCode(error, 'MODEL_REFRESH_FAILED');
        steps.refresh = { ms: elapsed() - stepStart, ok: false, error: code };
        console.error('[model-refresh] Scheduled model refresh failed:', code);
        return res.status(500).json({
          ok: false,
          step: requested,
          error: 'Scheduled model refresh failed.',
          code,
          sync: syncResult,
          syncError,
          steps,
          durationMs: elapsed()
        });
      }
    }

    // Yalnız eşitleme istendi: hata 200 altında saklanmaz, zamanlanmış iş kaydında kırmızı görünür.
    return res.status(syncError ? 502 : 200).json({
      ok: !syncError,
      step: requested,
      sync: syncResult,
      syncError,
      steps,
      durationMs: elapsed()
    });
  };
}

module.exports = createModelRefreshHandler({ collect: collectWorkouts, collectForeign: collectForeignResults });
module.exports.createModelRefreshHandler = createModelRefreshHandler;
module.exports.isAuthorized = isAuthorized;
module.exports.STEPS = STEPS;
