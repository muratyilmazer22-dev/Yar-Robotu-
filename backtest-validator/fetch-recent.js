#!/usr/bin/env node
// Fikstürden sonraki yerli günlerin resmî TJK dosyaları → data/recent-domestic.json.gz
//   node backtest-validator/fetch-recent.js [--from=2026-12-26] [--to=YYYY-MM-DD]
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { loadDomesticMeetings } = require('../scripts/domestic-meetings');
const { todayInTurkey } = require('../lib/race-dates');
const { RECENT } = require('./dataset');

const arg = (name, fallback) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3) || fallback;

(async () => {
  const { data, failed, waiting } = await loadDomesticMeetings({ from: arg('from', '2026-12-26'), to: arg('to', todayInTurkey(new Date())) });
  // Okunamayan gün varken yazılmaz: eksik gün sessizce kaybolurdu.
  if (failed.length) throw new Error(`Okunamayan toplantı: ${failed.join(' · ')}`);
  fs.mkdirSync(path.dirname(RECENT), { recursive: true });
  fs.writeFileSync(RECENT, zlib.gzipSync(JSON.stringify(data), { level: 9 }));
  console.log(`${data.rows.length} koşu · ${[...new Set(data.rows.map((row) => `${row.race_date} ${row.city}`))].join(' · ')}`);
  if (waiting.length) console.log(`Alınmadı (sonucu yok ya da eksik): ${waiting.join(' · ')}`);
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
