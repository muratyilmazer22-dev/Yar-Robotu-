const { getDatabaseUrl } = require('../lib/db/connection-string');

const IMPORT_TARGET = '2026-09-06';
const IMPORT_WINDOW_DAYS = 30;
const TIME_BUDGET_MS = 20 * 60 * 1000;

function addDays(isoDate, days) {
  const date = new Date(`${isoDate}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function importOlderWindows({ db, sql, raceHistory, importArchive }) {
  const deadline = Date.now() + TIME_BUDGET_MS;
  while (Date.now() < deadline) {
    const [row] = await db.select({ minDate: sql`min(${raceHistory.raceDate})` }).from(raceHistory);
    const endDate = addDays(row?.minDate || IMPORT_TARGET, -1);
    if (endDate < IMPORT_TARGET) {
      console.log('[archive-maintenance] Three-month target already reached:', row?.minDate);
      return;
    }
    const startDate = addDays(endDate, -(IMPORT_WINDOW_DAYS - 1)) < IMPORT_TARGET
      ? IMPORT_TARGET
      : addDays(endDate, -(IMPORT_WINDOW_DAYS - 1));
    console.log('[archive-maintenance] Importing TJK window', startDate, '→', endDate);
    const summary = await importArchive({ startDate, endDate, refreshModel: false });
    console.log('[archive-maintenance] import', JSON.stringify({
      from: summary.from,
      to: summary.to,
      fetchedCompleteRaces: summary.fetchedCompleteRaces,
      insertedRaces: summary.insertedRaces,
      updatedRaces: summary.updatedRaces,
      needsReview: summary.needsReview,
      warningCount: summary.warningCount
    }));
  }
  console.log('[archive-maintenance] Time budget reached; the next build will continue.');
}

async function main() {
  if (!getDatabaseUrl()) {
    console.log('[archive-maintenance] No database URL in the build environment; skipping.');
    return;
  }
  const { db, pool } = require('../lib/db');
  const { sql } = require('drizzle-orm');
  const { raceHistory } = require('../lib/db/schema');
  const { repairArchiveDatabase } = require('../lib/archive-repair-db');
  const { importArchive } = require('../import-tjk-history');
  try {
    const repair = await repairArchiveDatabase();
    console.log('[archive-maintenance] repair', JSON.stringify(repair));
    await importOlderWindows({ db, sql, raceHistory, importArchive });
    const after = await repairArchiveDatabase();
    console.log('[archive-maintenance] repairAfterImport', JSON.stringify(after));
    const { refreshAutomaticModel } = require('../lib/automatic-learning');
    const model = await refreshAutomaticModel({ database: db });
    console.log('[archive-maintenance] model', JSON.stringify({
      runId: model.runId,
      refreshedAt: model.refreshedAt,
      updated: model.report?.updated,
      sampleSize: model.report?.sampleSize,
      trainingRaces: model.report?.trainingRaces,
      holdoutRaces: model.report?.holdoutRaces,
      validationPassed: model.report?.validationPassed,
      promotionGatePassed: model.report?.promotionGate?.passed
    }));
  } finally {
    await pool.end().catch(() => {});
  }
}

main().catch((error) => {
  console.error('[archive-maintenance] failed:', error?.code || error?.message || 'UNKNOWN_ERROR');
  process.exitCode = 1;
});
