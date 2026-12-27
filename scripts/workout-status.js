#!/usr/bin/env node
// Galop arşivinin kapsamı: hangi sonuçlu koşularda galop var, kör test için ne kadar veri birikti?
//   npm run workout:status -- [--backup=<yedek.json>]
// Yalnız okur; arşive, buluta ve puanlamaya yazmaz.
const fs = require('node:fs');
const { loadArchive } = require('../lib/archive-store');
const { createCloudStore } = require('../lib/cloud-store');
const { PREFIX } = require('../lib/workout-collector');
const workoutArchive = require('../lib/workout-archive');

// Bütün galop kaynakları tek listede: günlük görev (workout:), hesapların kişisel hafızası (u:…:race-memory)
// ve isteğe bağlı uygulama yedeği. Hesap kimliği dışarı verilmez.
async function loadWorkoutRecords({ store = createCloudStore(), backup = '' } = {}) {
  const own = backup ? JSON.parse(fs.readFileSync(backup, 'utf8')).workoutArchive || [] : [];
  let cloud = [];
  let personal = [];
  let note = store ? 'okundu' : 'yapılandırılmadı';
  if (store) {
    try {
      cloud = (await store.list(PREFIX)).map((record) => record.value);
      personal = (await store.list('u:')).filter((record) => record.key.endsWith(':race-memory')).flatMap((record) => record.value?.workoutArchive || []);
    } catch (error) { note = `okunamadı (${error.code || error.name})`; }
  }
  return {
    records: workoutArchive.combine([cloud, personal, own], Infinity),
    source: `Kaynak: bulut ${note} · günlük görev ${cloud.length} · hesap kaydı ${personal.length} · yedek ${own.length} toplantı`
  };
}

async function main() {
  const backup = process.argv.find((arg) => arg.startsWith('--backup='))?.slice('--backup='.length);
  const store = createCloudStore();
  const { records, source } = await loadWorkoutRecords({ store, backup });
  const total = workoutArchive.summary(records);
  const covered = workoutArchive.coverage((await loadArchive({ store })).rows, records);
  console.log(source);
  console.log(`Galop arşivi: ${total.meetings} toplantı · ${total.horses} at · ${total.workouts} idman · ${total.firstDate || '-'} – ${total.lastDate || '-'}`);
  console.log(`Sonuçlu koşular: ${covered.races} · en az bir atında galop ${covered.racesWithAny} · atların yarısında galop ${covered.racesWithHalf} · ${covered.days} yarış günü`);
  console.log(`Atlar: ${covered.runnersWithWorkout}/${covered.runners}`);
}

if (require.main === module) main().catch((error) => { console.error('[workout-status]', error?.message || error); process.exitCode = 1; });

module.exports = { loadWorkoutRecords };
