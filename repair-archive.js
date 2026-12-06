const { and, eq } = require('drizzle-orm');
const { db, pool } = require('./lib/db');
const { raceHistory } = require('./lib/db/schema');
const { assessRaceQuality } = require('./lib/archive-quality');
const { repairRaceNumbers } = require('./lib/archive-repair');

function label(record) {
  return `${record.raceDate} ${record.city} R${record.raceNo}`;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const rows = await db.select().from(raceHistory);
  const complete = [];
  const repaired = [];
  const unresolved = [];

  for (const row of rows) {
    if (assessRaceQuality(row).status === 'complete') {
      complete.push(row);
      continue;
    }
    const result = repairRaceNumbers(row);
    if (result.repaired) repaired.push(result.record);
    else unresolved.push({ row, quality: result.quality });
  }

  console.log(`Toplam ${rows.length} kayıt · ${complete.length} zaten tam · ${repaired.length} onarılabilir · ${unresolved.length} çözülemedi.`);
  for (const record of repaired) console.log(`  onarılacak: ${label(record)}`);
  for (const entry of unresolved) console.log(`  karantina: ${label(entry.row)} · ${entry.quality.issues.join(', ')}`);

  if (!apply) {
    console.log('Dry run tamamlandı. Yazmak için: node repair-archive.js --apply');
    return;
  }

  for (const record of repaired) {
    await db.update(raceHistory)
      .set({ program: record.program, results: record.results })
      .where(and(
        eq(raceHistory.raceDate, record.raceDate),
        eq(raceHistory.city, record.city),
        eq(raceHistory.raceNo, record.raceNo)
      ));
  }
  console.log(`${repaired.length} kayıt onarıldı.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
