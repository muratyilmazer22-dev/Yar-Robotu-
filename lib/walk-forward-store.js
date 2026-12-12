const { and, desc, eq, gte, lte } = require('drizzle-orm');
const { raceHistory, robotMemory } = require('./db/schema');
const { domesticCondition } = require('./serverless/race-history');
const { normalizeArchiveRows } = require('./archive-normalization');
const { todayInTurkey } = require('./race-dates');
const { computeWalkForwardReport } = require('./walk-forward-report');

const WALK_FORWARD_KEY = 'backtest:walk-forward:v1';

async function readStoredWalkForward({ database } = {}) {
  const db = database || require('./db').db;
  const [row] = await db.select({ memoryValue: robotMemory.memoryValue })
    .from(robotMemory)
    .where(eq(robotMemory.memoryKey, WALK_FORWARD_KEY))
    .limit(1);
  const value = row?.memoryValue;
  return value && typeof value === 'object' && value.fingerprint && value.report ? value : null;
}

async function computeAndStoreWalkForward({ database, from = '1900-01-01', to = todayInTurkey(), limit = 2000 } = {}) {
  const db = database || require('./db').db;
  const rows = await db.select().from(raceHistory)
    .where(and(gte(raceHistory.raceDate, from), lte(raceHistory.raceDate, to), domesticCondition))
    .orderBy(desc(raceHistory.raceDate), desc(raceHistory.city), desc(raceHistory.raceNo))
    .limit(limit);
  const normalized = normalizeArchiveRows(rows.slice().reverse());
  const result = computeWalkForwardReport(normalized);
  const payload = {
    fingerprint: result.fingerprint,
    computedAt: new Date().toISOString(),
    races: result.races,
    report: result.report
  };
  await db.insert(robotMemory).values({ memoryKey: WALK_FORWARD_KEY, memoryValue: payload, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: robotMemory.memoryKey,
      set: { memoryValue: payload, updatedAt: new Date() }
    });
  return payload;
}

module.exports = { WALK_FORWARD_KEY, readStoredWalkForward, computeAndStoreWalkForward };
