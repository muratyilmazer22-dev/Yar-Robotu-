#!/usr/bin/env node
// Uzun geçmiş katmanını yeniden kurar (lib/long-history.js) ve dört dosyayı yazar:
//   lib/long-history-data.js                    canlı veri + model: bütün arşiv
//   fixtures/blind/long-history-exam.json.gz    kör testin verisi: yalnız sınavdan (EXAM_FROM) önceki günler
//   fixtures/blind/last800.json.gz              kör test kartlarının Son 800'ü (sonuç PDF'inden; kapalı devre okur)
//   fixtures/blind/pool-starts.json.gz          aynı kartların programında yazan altılı başlangıçları
//
//   node scripts/long-history/download.js <klasör>          (bir kez; sonra yalnız yeni günler)
//   npm run history:train -- --raw=<klasör>                 (Python 3 + lightgbm==4.7.0 scipy jax optax; PYTHON=... ile yol verilir)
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
const sequence = require('../../lib/form-sequence');
const { shiftDate } = require('../../lib/race-dates');
const { nameKey } = require('../../lib/race-knowledge');
const { loadEntries, walk, last800For, poolStartsFor } = require('./data');

const root = path.join(__dirname, '..', '..');
const LIVE = path.join(root, 'lib', 'long-history-data.js');
const EXAM = path.join(root, 'fixtures', 'blind', 'long-history-exam.json.gz');
const LAST800 = path.join(root, 'fixtures', 'blind', 'last800.json.gz');
const POOLS = path.join(root, 'fixtures', 'blind', 'pool-starts.json.gz');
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

// Olasılıkta seslerin payı; yalnız 2022-07 – 2024-06 seçim döneminden (docs/KAZANAN-FARKI-OLCUMU.md). pool: altılının öteki
// ayakları, lastWin: son galibiyet farkı, doubt: az tanınan at (lib/overlooked-horse.js).
const WEIGHTS = { trees: 0.5, net: 0.66, pool: 0.46, lastWin: 0.07, doubt: 0.11 };
// Derece (sn); okunamıyorsa 0. Yalnız ağın eğitimdeki yardımcı hedefi okur.
const secondsOf = (time) => { const parts = /^(\d+)[.:](\d+)[.:](\d+)$/.exec(time || ''); return parts ? Number(parts[1]) * 60 + Number(parts[2]) + Number(parts[3]) / 100 : 0; };

// Ağın bir atı: STARTS satır × (1: koşu var mı, sonra INPUTS).
function pastOf(starts) {
  const wide = sequence.INPUTS.length + 1;
  const out = new Float32Array(sequence.STARTS * wide);
  starts.forEach((start, index) => { out[index * wide] = 1; out.set(start, index * wide + 1); });
  return out;
}

// Yayınlanan (yuvarlanmış) ağ, Python'un puanını JavaScript ile yeniden vermelidir.
function checkNet(net, scores, samples) {
  let worst = 0;
  scores.forEach((wanted, index) => {
    const { rows, sequences } = samples[index];
    sequence.scoresOf(net, rows, sequences).forEach((score, horse) => { worst = Math.max(worst, Math.abs(score - wanted[horse])); });
  });
  if (!(worst < 0.01)) throw new Error(`Ağın JavaScript puanı Python ile tutmuyor: en büyük fark ${worst}`);
  return worst;
}

const sexesAfter = (entries, day) => [...new Map(entries.filter((entry) => entry.date >= day).flatMap((entry) => entry.horses.filter((horse) => horse.sex).map((horse) => [nameKey(horse.name), horse.sex])))]
  .sort(([a], [b]) => (a < b ? -1 : 1)).map((row) => row.join('\t')).join('\n');

async function main() {
  const raw = process.argv.find((value) => value.startsWith('--raw='))?.slice(6);
  if (!raw || !fs.existsSync(raw)) throw new Error('Ham TJK klasörü gerekli: npm run history:train -- --raw=<klasör>');
  const work = process.argv.find((value) => value.startsWith('--work='))?.slice(7) || fs.mkdtempSync(path.join(os.tmpdir(), 'long-history-'));
  const cards = gate.domesticData().rows;
  const entries = await loadEntries(raw, cards);
  const last = entries.at(-1).date;
  const cuts = [gate.EXAM_FROM, shiftDate(last, 1)].map((day) => ({ day, to: shiftDate(day, -1), since: shiftDate(day, -ACTIVE_DAYS) }));

  const numbers = new Map();
  const meta = { columns: history.COLUMNS, ratings: history.RATINGS, cuts: cuts.map((cut) => cut.day), dates: [], races: [], sizes: [], finish: [], won: [], times: [], starts: sequence.INPUTS };
  const chunks = [];
  const keys = [];
  const extras = [];
  const past = [];
  // Ağ denetiminin okuduğu koşular: her kesimden önceki son haftalar.
  const recent = new Map();
  const taken = walk(entries, cuts, (entry, built) => {
    meta.dates.push(entry.date);
    meta.races.push(entry.key);
    meta.sizes.push(entry.horses.length);
    for (const horse of entry.horses) {
      meta.finish.push(horse.finish || 99);
      meta.won.push(Number(entry.winners.includes(horse.number)));
      meta.times.push(secondsOf(horse.time));
    }
    extras.push(Buffer.from(Float64Array.from(built.extras.flat()).buffer));
    for (const starts of built.sequences) past.push(Buffer.from(pastOf(starts).buffer));
    if (cuts.some(({ day }) => entry.date < day && entry.date >= shiftDate(day, -30))) recent.set(meta.sizes.length - 1, built);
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
  fs.writeFileSync(path.join(work, 'extras.f64'), Buffer.concat(extras));
  fs.writeFileSync(path.join(work, 'sequences.f32'), Buffer.concat(past));
  fs.writeFileSync(path.join(work, 'meta.json'), JSON.stringify(meta));
  console.log(`${entries.length} koşu · ${meta.sizes.length} eğitim koşusu · ${entries[0].date} – ${last}`);
  for (const script of ['train.py', 'train_net.py']) execFileSync(process.env.PYTHON || 'python3', [path.join(__dirname, script), work], { stdio: 'inherit' });
  const trained = JSON.parse(fs.readFileSync(path.join(work, 'out.json'), 'utf8'));
  const nets = JSON.parse(fs.readFileSync(path.join(work, 'net.json'), 'utf8'));
  // Dereceler eğitimde ay ay kurulur; denetim satırları onları aynı biçimde okumalıdır.
  const rated = [...history.RATINGS.map((name) => `rating:${name}`), 'rating:total'].map((name) => history.COLUMNS.indexOf(name));
  const ratings = new Float64Array(new Uint8Array(fs.readFileSync(path.join(work, 'ratings.f64'))).buffer);
  const offsets = [0];
  for (const size of meta.sizes) offsets.push(offsets.at(-1) + size);
  const sampleOf = (index) => {
    const { rows, extras: added, sequences } = recent.get(index);
    return { sequences, rows: rows.map((row, horse) => { const copy = [...row, ...added[horse]]; rated.forEach((column, at) => { copy[column] = ratings[(offsets[index] + horse) * rated.length + at]; }); return copy; }) };
  };
  const [exam, live] = taken.map(({ day, to, tables }) => {
    const { ratings: table } = trained[day];
    const { net, scores } = nets[day];
    const known = meta.dates.filter((date) => date < day).length;
    console.log(`${day} · ağ denetimi, en büyük fark ${checkNet(net, scores, scores.map((_, index) => sampleOf(known - scores.length + index))).toFixed(5)}`);
    const model = { ...trained[day].model, weights: WEIGHTS, net };
    // Artık koşmayan atın derecesi de yazılmaz.
    const active = new Set(tables.horses.split('\n').map((line) => `horse:${line.slice(0, line.indexOf('\t'))}`));
    for (const key of Object.keys(table)) if (key.startsWith('horse:') && !active.has(key)) delete table[key];
    // Kör test kartları arşivden gelir ve cinsiyeti yazmaz; canlı bülten yazar. Sonradan koşan atların cinsiyeti bu yüzden sınav dosyasına eklenir.
    if (day === gate.EXAM_FROM) tables.signals.sexes = sexesAfter(entries, day);
    return { id: `h1-${to}`, from: entries[0].date, to, ...tables, ratings: history.ratingTable(table), model };
  });
  fs.writeFileSync(LIVE, source(live));
  fs.writeFileSync(EXAM, zlib.gzipSync(JSON.stringify(exam), { level: 9 }));
  fs.writeFileSync(LAST800, zlib.gzipSync(JSON.stringify(last800For(raw, cards)), { level: 9 }));
  fs.writeFileSync(POOLS, zlib.gzipSync(JSON.stringify(poolStartsFor(raw, cards)), { level: 9 }));
  if (!process.argv.some((value) => value.startsWith('--work='))) fs.rmSync(work, { recursive: true, force: true });
  for (const file of [LIVE, EXAM, LAST800, POOLS]) console.log(path.relative(root, file), `${Math.round(fs.statSync(file).size / 1024)} KB`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
