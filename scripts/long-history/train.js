#!/usr/bin/env node
// Uzun geçmiş katmanını yeniden kurar (lib/long-history.js) ve iki dosyayı yazar:
//   lib/long-history-data.js                    canlı veri + model: bütün arşiv
//   fixtures/blind/long-history-exam.json.gz    kör testin verisi: yalnız sınavdan (EXAM_FROM) önceki günler
//
//   node scripts/long-history/download.js <klasör>          (bir kez; sonra yalnız yeni günler)
//   npm run history:train -- --raw=<klasör>                 (Python 3 + lightgbm==4.7.0 scipy; PYTHON=... ile yol verilir)
//
// Dereceler ve ağaçlar en geç üç ayda bir yenilenmelidir: ölçüm bu aralıkla yapıldı.
// Sonra sırayla: npm run blind:gate · npm run blind:summary · kilit onayı · sürüm artışı.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const gate = require('../blind-gate');
const history = require('../../lib/long-history');
const { shiftDate } = require('../../lib/race-dates');
const { nameKey } = require('../../lib/race-knowledge');
const { loadEntries, walk } = require('./data');

const root = path.join(__dirname, '..', '..');
const LIVE = path.join(root, 'lib', 'long-history-data.js');
const EXAM = path.join(root, 'fixtures', 'blind', 'long-history-exam.json.gz');
// Bu süreden uzun ara vermiş atın geçmişi yazılmaz (2025'ten beri koşuların on binde 4'ü).
const ACTIVE_DAYS = 540;

const source = (data) => `// ÜRETİLMİŞ DOSYA — elle değiştirilmez. Üreten: npm run history:train (scripts/long-history/train.js).
// Beş yıllık resmî yerli arşivden at geçmişi, isim oranları, dereceler ve model. Okuyan: lib/long-history.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceLongHistoryData = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  return ${JSON.stringify(data)};
});
`;

const sexesAfter = (entries, day) => [...new Map(entries.filter((entry) => entry.date >= day).flatMap((entry) => entry.horses.filter((horse) => horse.sex).map((horse) => [nameKey(horse.name), horse.sex])))]
  .sort(([a], [b]) => (a < b ? -1 : 1)).map((row) => row.join('\t')).join('\n');

async function main() {
  const raw = process.argv.find((value) => value.startsWith('--raw='))?.slice(6);
  if (!raw || !fs.existsSync(raw)) throw new Error('Ham TJK klasörü gerekli: npm run history:train -- --raw=<klasör>');
  const work = process.argv.find((value) => value.startsWith('--work='))?.slice(7) || fs.mkdtempSync(path.join(os.tmpdir(), 'long-history-'));
  const entries = await loadEntries(raw, gate.domesticData().rows);
  const last = entries.at(-1).date;
  const cuts = [gate.EXAM_FROM, shiftDate(last, 1)].map((day) => ({ day, to: shiftDate(day, -1), since: shiftDate(day, -ACTIVE_DAYS) }));

  const numbers = new Map();
  const meta = { columns: history.COLUMNS, ratings: history.RATINGS, cuts: cuts.map((cut) => cut.day), dates: [], races: [], sizes: [], finish: [], won: [] };
  const chunks = [];
  const keys = [];
  const taken = walk(entries, cuts, (entry, built) => {
    meta.dates.push(entry.date);
    meta.races.push(entry.key);
    meta.sizes.push(entry.horses.length);
    for (const horse of entry.horses) {
      meta.finish.push(horse.finish || 99);
      meta.won.push(Number(entry.winners.includes(horse.number)));
    }
    chunks.push(Buffer.from(Float64Array.from(built.rows.flat()).buffer));
    keys.push(Buffer.from(Int32Array.from(built.keys.flat().map((key) => {
      if (!key) return -1;
      if (!numbers.has(key)) numbers.set(key, numbers.size);
      return numbers.get(key);
    })).buffer));
  });
  meta.keys = [...numbers.keys()];
  fs.writeFileSync(path.join(work, 'rows.f64'), Buffer.concat(chunks));
  fs.writeFileSync(path.join(work, 'keys.i32'), Buffer.concat(keys));
  fs.writeFileSync(path.join(work, 'meta.json'), JSON.stringify(meta));
  console.log(`${entries.length} koşu · ${meta.sizes.length} eğitim koşusu · ${entries[0].date} – ${last}`);
  execFileSync(process.env.PYTHON || 'python3', [path.join(__dirname, 'train.py'), work], { stdio: 'inherit' });
  const trained = JSON.parse(fs.readFileSync(path.join(work, 'out.json'), 'utf8'));
  const [exam, live] = taken.map(({ day, to, tables }) => {
    const { model, ratings } = trained[day];
    // Artık koşmayan atın derecesi de yazılmaz.
    const active = new Set(tables.horses.split('\n').map((line) => `horse:${line.slice(0, line.indexOf('\t'))}`));
    for (const key of Object.keys(ratings)) if (key.startsWith('horse:') && !active.has(key)) delete ratings[key];
    // Kör test kartları arşivden gelir ve cinsiyeti yazmaz; canlı bülten yazar. Sonradan koşan atların cinsiyeti bu yüzden sınav dosyasına eklenir.
    if (day === gate.EXAM_FROM) tables.signals.sexes = sexesAfter(entries, day);
    return { id: `h1-${to}`, from: entries[0].date, to, ...tables, ratings: history.ratingTable(ratings), model };
  });
  fs.writeFileSync(LIVE, source(live));
  fs.writeFileSync(EXAM, zlib.gzipSync(JSON.stringify(exam), { level: 9 }));
  if (!process.argv.some((value) => value.startsWith('--work='))) fs.rmSync(work, { recursive: true, force: true });
  for (const file of [LIVE, EXAM]) console.log(path.relative(root, file), `${Math.round(fs.statSync(file).size / 1024)} KB`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
