#!/usr/bin/env node
// Galop arşivinin kapsamı: hangi sonuçlu koşularda galop var, kör test için ne kadar veri birikti?
//   npm run workout:status -- [--backup=<yedek.json>]
// Yalnız okur; arşive, buluta ve puanlamaya yazmaz.
const fs = require('node:fs');
const { loadArchive } = require('../lib/archive-store');
const { createCloudStore } = require('../lib/cloud-store');
const { PREFIX } = require('../lib/workout-collector');
const workoutArchive = require('../lib/workout-archive');

async function main() {
  const backup = process.argv.find((arg) => arg.startsWith('--backup='))?.slice('--backup='.length);
  const own = backup ? JSON.parse(fs.readFileSync(backup, 'utf8')).workoutArchive || [] : [];
  const store = createCloudStore();
  let cloud = [];
  let cloudNote = store ? 'okundu' : 'yapılandırılmadı';
  if (store) {
    try { cloud = (await store.list(PREFIX)).map((record) => record.value); } catch (error) { cloudNote = `okunamadı (${error.code})`; }
  }
  const records = workoutArchive.combine([cloud, own], Infinity);
  const total = workoutArchive.summary(records);
  const covered = workoutArchive.coverage((await loadArchive({ store })).rows, records);
  console.log(`Kaynak: bulut ${cloudNote}, ${cloud.length} toplantı · yedek ${own.length} toplantı`);
  console.log(`Galop arşivi: ${total.meetings} toplantı · ${total.horses} at · ${total.workouts} idman · ${total.firstDate || '-'} – ${total.lastDate || '-'}`);
  console.log(`Sonuçlu koşular: ${covered.races} · en az bir atında galop ${covered.racesWithAny} · atların yarısında galop ${covered.racesWithHalf} · ${covered.days} yarış günü`);
  console.log(`Atlar: ${covered.runnersWithWorkout}/${covered.runners}`);
}

main().catch((error) => { console.error('[workout-status]', error?.message || error); process.exitCode = 1; });
