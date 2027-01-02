#!/usr/bin/env node
// Yabancı koşuların resmî TJK dosyaları (program + sonuç CSV) → verilen klasör. Yabancı uzun geçmiş katmanının ham verisi.
//
//   node scripts/foreign-history/download.js <klasör> [--from=2021-08-25] [--to=YYYY-MM-DD]
//
// Yalnız okur ve klasöre yazar: depoya, Supabase'e dokunmaz. Kaldığı yerden sürer. TJK "çok istek" derse durur.
// Vekil arkasında: node --use-env-proxy scripts/foreign-history/download.js ...
const fs = require('node:fs');
const path = require('node:path');
const { csvUrl } = require('../../import-tjk-history');
const { shiftDate } = require('../../lib/race-dates');
const VENUES = require('../../lib/foreign-venues.json');

const PARALLEL = 8;
const FIRST_DAY = '2021-08-25';
const arg = (name, fallback) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3) || fallback;

async function download(url, budget) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { Accept: 'text/csv,*/*' }, signal: AbortSignal.timeout(20000) });
      if (response.status === 404) return null;
      if (response.ok) return await response.text();
      if ((response.status === 429 || response.status === 403) && (budget.refused += 1) > 20) throw Object.assign(new Error(`TJK ${response.status}`), { stop: true });
      throw new Error(`TJK ${response.status}`);
    } catch (error) {
      if (error.stop || attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    }
  }
}

async function main() {
  const folder = process.argv[2];
  if (!folder || folder.startsWith('--')) throw new Error('Kullanım: node scripts/foreign-history/download.js <klasör> [--from=] [--to=]');
  fs.mkdirSync(folder, { recursive: true });
  const to = arg('to', new Date(Date.now() - 86400000).toISOString().slice(0, 10));
  const doneFile = path.join(folder, 'bakilan.json');
  const done = new Set(fs.existsSync(doneFile) ? JSON.parse(fs.readFileSync(doneFile, 'utf8')) : []);
  const jobs = [];
  for (let date = arg('from', FIRST_DAY); date <= to; date = shiftDate(date, 1)) for (const venue of VENUES) {
    const name = `${date}_${venue}`;
    if (!done.has(name) && !fs.existsSync(path.join(folder, `${name}_R.csv`))) jobs.push([name, date, venue]);
  }
  const budget = { refused: 0 };
  let [meetings, failed] = [0, 0];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const [name, date, venue] = job;
      try {
        const program = await download(csvUrl('GunlukYarisProgrami', date, venue), budget);
        const result = program && await download(csvUrl('GunlukYarisSonuclari', date, venue), budget);
        if (program && !result) continue;
        if (result) {
          fs.writeFileSync(path.join(folder, `${name}_P.csv`), program);
          fs.writeFileSync(path.join(folder, `${name}_R.csv`), result);
          meetings += 1;
        }
        done.add(name);
      } catch (error) {
        failed += 1;
        if (error.stop) jobs.length = 0;
      }
    }
  }));
  fs.writeFileSync(doneFile, JSON.stringify([...done]));
  console.log(`${meetings} toplantı yazıldı · okunamayan ${failed}`);
  if (failed) process.exitCode = 1;
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
