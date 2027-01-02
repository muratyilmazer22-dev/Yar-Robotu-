#!/usr/bin/env node
// Yabancı uzun geçmiş katmanını yeniden kurar (lib/foreign-history.js) ve iki dosyayı yazar:
//   lib/foreign-history-data.js                    canlı veri + model: bütün arşiv
//   fixtures/blind/foreign-history-exam.json.gz    kör testin verisi: yalnız sınavdan (EXAM_FROM) önceki günler
//
//   node scripts/foreign-history/download.js <klasör>          (bir kez; sonra yalnız yeni günler)
//   npm run foreign:train -- --raw=<klasör> [--work=<klasör>]   (Python'da lightgbm ve scipy gerekir; PYTHON=... ile seçilir)
//
// Sayaçlar yayından sonra donuktur; en geç üç ayda bir yenilenir. Sonra: npm run blind:gate, blind:summary, kilitler.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const gate = require('../blind-gate');
const history = require('../../lib/foreign-history');
const { shiftDate } = require('../../lib/race-dates');
const { loadEntries, walk } = require('./data');

const root = path.join(__dirname, '..', '..');
const LIVE = path.join(root, 'lib', 'foreign-history-data.js');
const EXAM = path.join(root, 'fixtures', 'blind', 'foreign-history-exam.json.gz');
// Seslerin payı; yalnız 2023-01 – 2024-06 seçim döneminden (docs/YABANCI-UZUN-GECMIS-OLCUMU.md).
const WEIGHTS = { market: 1, trees: 0.49, line: 0.52 };

const source = (data) => `// ÜRETİLMİŞ DOSYA — elle değiştirilmez. Üreten: npm run foreign:train (scripts/foreign-history/train.js).
// Beş yıllık resmî yabancı arşivden isim ve start kulvarı sayaçları ile model. Okuyan: lib/foreign-history.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceForeignHistoryData = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  return ${JSON.stringify(data)};
});
`;

async function main() {
  const raw = process.argv.find((value) => value.startsWith('--raw='))?.slice(6);
  if (!raw || !fs.existsSync(raw)) throw new Error('Ham TJK klasörü gerekli: npm run foreign:train -- --raw=<klasör>');
  const work = process.argv.find((value) => value.startsWith('--work='))?.slice(7) || fs.mkdtempSync(path.join(os.tmpdir(), 'foreign-history-'));
  fs.mkdirSync(work, { recursive: true });
  const entries = await loadEntries(raw);
  const last = entries.at(-1).date;
  const cuts = [gate.EXAM_FROM, shiftDate(last, 1)];
  const meta = { columns: history.COLUMNS, shared: history.SHARED, cuts, dates: [], sizes: [], won: [], finish: [] };
  const chunks = [];
  const taken = walk(entries, cuts, (entry, rows) => {
    meta.dates.push(entry.date);
    meta.sizes.push(rows.length);
    for (const { number } of entry.horses) {
      meta.won.push(Number(number === entry.winners[0]));
      meta.finish.push(entry.order.indexOf(number) + 1 || 99);
    }
    chunks.push(Buffer.from(Float64Array.from(rows.flat()).buffer));
  });
  fs.writeFileSync(path.join(work, 'rows.f64'), Buffer.concat(chunks));
  fs.writeFileSync(path.join(work, 'meta.json'), JSON.stringify(meta));
  console.log(`${entries.length} koşu · ${meta.sizes.length} eğitim koşusu · ${entries[0].date} – ${last}`);
  execFileSync(process.env.PYTHON || 'python3', [path.join(__dirname, 'train.py'), work], { stdio: 'inherit' });
  const trained = JSON.parse(fs.readFileSync(path.join(work, 'out.json'), 'utf8'));
  const [exam, live] = cuts.map((day) => {
    const to = shiftDate(day, -1);
    return { id: `f1-${to}`, from: entries[0].date, to, rates: taken.get(day), model: { ...trained[day], weights: WEIGHTS } };
  });
  fs.writeFileSync(LIVE, source(live));
  fs.writeFileSync(EXAM, zlib.gzipSync(JSON.stringify(exam), { level: 9 }));
  for (const file of [LIVE, EXAM]) console.log(`${path.relative(root, file)} · ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
