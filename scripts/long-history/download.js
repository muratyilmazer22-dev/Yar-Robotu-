#!/usr/bin/env node
// Eski sezonların resmî yerli TJK dosyaları (program + sonuç CSV, sonuç PDF'indeki Son 800) → verilen klasör. Uzun geçmiş katmanının ham verisi.
//
//   node scripts/long-history/download.js <klasör> [--from=2021-08-25] [--to=YYYY-MM-DD]
//
// Yalnız okur ve klasöre yazar: depoya, Supabase'e dokunmaz. Kaldığı yerden sürer. TJK "çok istek" derse durur.
// Vekil arkasında: node --use-env-proxy scripts/long-history/download.js ...
const fs = require('node:fs');
const path = require('node:path');
const { csvUrl, pdfUrl } = require('../../import-tjk-history');
const { readLast800 } = require('../../lib/tjk-pdf');
const { TURKISH_COURSE_NAMES } = require('../../lib/archive-normalization');
const { shiftDate } = require('../../lib/race-dates');

const PARALLEL = 8;
const FIRST_DAY = '2021-08-25';
const arg = (name, fallback) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3) || fallback;

async function download(url, budget, read = (response) => response.text()) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { Accept: 'text/csv,application/pdf,*/*' }, signal: AbortSignal.timeout(20000) });
      if (response.status === 404) return null;
      if (response.ok) return await read(response);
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
  if (!folder || folder.startsWith('--')) throw new Error('Kullanım: node scripts/long-history/download.js <klasör> [--from=] [--to=]');
  fs.mkdirSync(folder, { recursive: true });
  const to = arg('to', new Date(Date.now() - 86400000).toISOString().slice(0, 10));
  const doneFile = path.join(folder, 'bakilan.json');
  const done = new Set(fs.existsSync(doneFile) ? JSON.parse(fs.readFileSync(doneFile, 'utf8')) : []);
  const jobs = [];
  for (let date = arg('from', FIRST_DAY); date <= to; date = shiftDate(date, 1)) for (const city of TURKISH_COURSE_NAMES) {
    const name = path.join(folder, `${date}_${city}`);
    if (!done.has(`${date}_${city}`) || (fs.existsSync(`${name}_R.csv`) && !fs.existsSync(`${name}_S.json`))) jobs.push([date, city]);
  }
  const budget = { refused: 0 };
  let [meetings, failed] = [0, 0];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const [date, city] = job;
      const name = `${date}_${city}`;
      try {
        const file = (kind) => path.join(folder, `${name}_${kind}`);
        // CSV'leri eski bir indirmeden duran toplantının yalnız PDF'i alınır.
        const held = fs.existsSync(file('R.csv'));
        const program = held || await download(csvUrl('GunlukYarisProgrami', date, city), budget);
        const result = held || (program && await download(csvUrl('GunlukYarisSonuclari', date, city), budget));
        if (program && !result) continue;
        if (result) {
          const pdf = await download(pdfUrl(date, city), budget, (response) => response.arrayBuffer());
          if (pdf) fs.writeFileSync(file('S.json'), JSON.stringify(readLast800(pdf)));
        }
        if (result && !held) {
          fs.writeFileSync(file('P.csv'), program);
          fs.writeFileSync(file('R.csv'), result);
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
