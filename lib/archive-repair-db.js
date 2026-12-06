const { and, eq } = require('drizzle-orm');
const { raceHistory } = require('./db/schema');
const { assessRaceQuality } = require('./archive-quality');
const { repairRaceNumbers } = require('./archive-repair');

async function repairArchiveDatabase(database) {
  const activeDatabase = database || require('./db').db;
  const rows = await activeDatabase.select().from(raceHistory);
  const repaired = [];
  const unresolved = [];

  for (const row of rows) {
    if (assessRaceQuality(row).status === 'complete') continue;
    const result = repairRaceNumbers(row);
    if (result.repaired) repaired.push(result.record);
    else unresolved.push({
      raceDate: row.raceDate,
      city: row.city,
      raceNo: row.raceNo,
      issues: result.quality.issues
    });
  }

  for (const record of repaired) {
    await activeDatabase.update(raceHistory)
      .set({ program: record.program, results: record.results })
      .where(and(
        eq(raceHistory.raceDate, record.raceDate),
        eq(raceHistory.city, record.city),
        eq(raceHistory.raceNo, record.raceNo)
      ));
  }

  return {
    scanned: rows.length,
    repaired: repaired.length,
    unresolved: unresolved.length,
    unresolvedDetails: unresolved.slice(0, 20)
  };
}

module.exports = { repairArchiveDatabase };
