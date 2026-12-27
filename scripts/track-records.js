#!/usr/bin/env node
// lib/track-records.js içindeki pist rekoru tablosunu yerleşik resmî arşivden yeniler.
// Kullanım: npm run track:records  (npm run archive:export sonrasında çalıştırılır)
const fs = require('node:fs');
const path = require('node:path');
const { loadBacktestRows } = require('../lib/archive-file');

function collect(rows) {
  const byCity = {};
  for (const { city, program } of rows) {
    if (!city || !program?.distance || !program.surface || !program.recordTime) continue;
    (byCity[city] ||= new Set()).add(`${program.distance}|${program.surface}|${program.recordTime}`);
  }
  return Object.fromEntries(Object.keys(byCity).sort((a, b) => a.localeCompare(b, 'tr')).map((city) => [city, [...byCity[city]].sort()]));
}

if (require.main === module) {
  const file = path.join(__dirname, '..', 'lib', 'track-records.js');
  const records = collect(loadBacktestRows({ scope: 'domestic' }));
  const body = Object.entries(records).map(([city, keys]) => `    ${JSON.stringify(city)}: ${JSON.stringify(keys.join(' '))}`).join(',\n');
  const source = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, source.replace(/const RECORDS = \{[\s\S]*?\n  \};/, () => `const RECORDS = {\n${body}\n  };`));
  console.log(`Pist rekorları: ${Object.entries(records).map(([city, keys]) => `${city} ${keys.length}`).join(' · ')}`);
}

module.exports = { collect };
