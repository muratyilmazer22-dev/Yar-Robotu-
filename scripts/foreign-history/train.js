#!/usr/bin/env node
// Yabancı uzun geçmiş katmanını yeniden kurar (lib/foreign-history.js) ve iki dosyayı yazar:
//   lib/foreign-history-data.js                    canlı veri + model: bütün arşiv
//   fixtures/blind/foreign-history-exam.json.gz    kör testin verisi: yalnız sınavdan (EXAM_FROM) önceki günler
//   data/foreign-form.json.gz                      at defteri (lib/foreign-form-store.js); sonrasını günlük görev yazar
//   fixtures/blind/foreign-form-exam.json.gz       sınavdaki atların defteri ve sınav günlerinin sonuçları
//
//   node scripts/foreign-history/download.js <klasör>          (bir kez; sonra yalnız yeni günler)
//   npm run foreign:train -- --raw=<klasör> [--work=<klasör>]   (Python'da lightgbm, scipy, jax ve optax gerekir; PYTHON=... ile seçilir)
//
// İsim sayaçları ve model yayından sonra donuktur, at defterini günlük görev sürdürür; en geç üç ayda bir yenilenir. Sonra: npm run blind:gate, blind:summary, kilitler.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const gate = require('../blind-gate');
const history = require('../../lib/foreign-history');
const form = require('../../lib/foreign-form');
const sequence = require('../../lib/form-sequence');
const { shiftDate } = require('../../lib/race-dates');
const { packedOf, loadEntries, walk } = require('./data');

const root = path.join(__dirname, '..', '..');
const LIVE = path.join(root, 'lib', 'foreign-history-data.js');
const EXAM = path.join(root, 'fixtures', 'blind', 'foreign-history-exam.json.gz');
const BOOK = path.join(root, 'data', 'foreign-form.json.gz');
const EXAM_BOOK = path.join(root, 'fixtures', 'blind', 'foreign-form-exam.json.gz');
// Son günün sonuçları indirme anında eksik olabilir; defter ve sayaçlar ondan önce biter, kalanını günlük görev tamamlar.
const OPEN_DAYS = 2;
// Bu kadar gündür koşmayan atın kaydı canlı deftere yazılmaz.
const ACTIVE_DAYS = 400;
// Seslerin payı; yalnız 2023-01 – 2024-06 seçim döneminden (docs/YABANCI-UZUN-GECMIS-OLCUMU.md).
const WEIGHTS = { market: 1, trees: 0.35, net: 0.6 };

const source = (data) => `// ÜRETİLMİŞ DOSYA — elle değiştirilmez. Üreten: npm run foreign:train (scripts/foreign-history/train.js).
// Beş yıllık resmî yabancı arşivden isim ve start kulvarı sayaçları ile model. Okuyan: lib/foreign-history.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceForeignHistoryData = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  return ${JSON.stringify(data)};
});
`;

// Atın son koşuları → [yazıldı mı, girdiler] × STARTS; yazmayan koşu sıfırdır.
function pastOf(starts) {
  const width = form.INPUTS.length + 1;
  const row = new Float32Array(form.STARTS * width);
  starts.forEach((values, index) => { row[index * width] = 1; row.set(values, index * width + 1); });
  return row;
}
// Canlıda çalışan JavaScript ağı, Python'ın son koşulara verdiği puanı yeniden üretmelidir.
function checkNet(net, scores, samples) {
  let worst = 0;
  scores.forEach((wanted, index) => sequence.scoresOf(net, samples[index].rows, samples[index].sequences).forEach((score, horse) => { worst = Math.max(worst, Math.abs(score - wanted[horse])); }));
  if (!(worst < 0.01)) throw new Error(`Ağın JavaScript puanı Python ile tutmuyor: en büyük fark ${worst}`);
  return worst;
}

async function main() {
  const raw = process.argv.find((value) => value.startsWith('--raw='))?.slice(6);
  if (!raw || !fs.existsSync(raw)) throw new Error('Ham TJK klasörü gerekli: npm run foreign:train -- --raw=<klasör>');
  const work = process.argv.find((value) => value.startsWith('--work='))?.slice(7) || fs.mkdtempSync(path.join(os.tmpdir(), 'foreign-history-'));
  fs.mkdirSync(work, { recursive: true });
  const entries = await loadEntries(raw);
  const last = entries.at(-1).date;
  const cuts = [gate.EXAM_FROM, shiftDate(last, 1 - OPEN_DAYS)];
  const meta = { columns: history.COLUMNS, starts: form.INPUTS, cuts, dates: [], sizes: [], won: [], finish: [] };
  const chunks = [];
  const past = [];
  // Ağ denetiminin okuduğu koşular: her kesimden önceki son haftalar.
  const recent = new Map();
  const taken = walk(entries, cuts, (entry, inputs) => {
    const { rows, sequences } = inputs;
    meta.dates.push(entry.date);
    meta.sizes.push(rows.length);
    for (const { number } of entry.horses) {
      meta.won.push(Number(number === entry.winners[0]));
      meta.finish.push(entry.order.indexOf(number) + 1 || 99);
    }
    chunks.push(Buffer.from(Float64Array.from(rows.flat()).buffer));
    for (const starts of sequences) past.push(Buffer.from(pastOf(starts).buffer));
    if (cuts.some((day) => entry.date < day && entry.date >= shiftDate(day, -30))) recent.set(meta.sizes.length - 1, inputs);
  });
  fs.writeFileSync(path.join(work, 'rows.f64'), Buffer.concat(chunks));
  fs.writeFileSync(path.join(work, 'sequences.f32'), Buffer.concat(past));
  fs.writeFileSync(path.join(work, 'meta.json'), JSON.stringify(meta));
  console.log(`${entries.length} koşu · ${meta.sizes.length} eğitim koşusu · ${entries[0].date} – ${last}`);
  for (const script of ['train.py', 'train_sequence.py']) execFileSync(process.env.PYTHON || 'python3', [path.join(__dirname, script), work], { stdio: 'inherit' });
  const trained = JSON.parse(fs.readFileSync(path.join(work, 'out.json'), 'utf8'));
  const nets = JSON.parse(fs.readFileSync(path.join(work, 'net.json'), 'utf8'));
  const [exam, live] = cuts.map((day) => {
    const to = shiftDate(day, -1);
    const { net, scores } = nets[day];
    const known = meta.dates.filter((date) => date < day).length;
    console.log(`${day} · ağ denetimi, en büyük fark ${checkNet(net, scores, scores.map((_, index) => recent.get(known - scores.length + index))).toFixed(5)}`);
    return { id: `f2-${to}`, from: entries[0].date, to, rates: taken.get(day).rates, model: { ...trained[day], net, weights: WEIGHTS } };
  });
  const since = form.dayOf(shiftDate(live.to, -ACTIVE_DAYS));
  const book = { to: live.to, book: form.packBook([...taken.get(cuts[1]).book].filter(([, record]) => record.starts.at(-1)[form.START.day] >= since)) };
  const examined = entries.filter((entry) => entry.date >= gate.EXAM_FROM);
  const runners = new Set(examined.flatMap((entry) => entry.horses.map((horse) => form.horseKey(horse.name))));
  const days = new Map();
  for (const entry of examined) {
    const packed = entry.order.length > 1 ? packedOf(entry) : null;
    if (packed) days.set(entry.date, [...(days.get(entry.date) || []), packed]);
  }
  const examBook = { to: exam.to, book: form.packBook([...taken.get(gate.EXAM_FROM).book].filter(([name]) => runners.has(name))), days: [...days].map(([date, races]) => ({ date, races })) };
  fs.writeFileSync(LIVE, source(live));
  fs.writeFileSync(EXAM, zlib.gzipSync(JSON.stringify(exam), { level: 9 }));
  fs.writeFileSync(BOOK, zlib.gzipSync(JSON.stringify(book), { level: 9 }));
  fs.writeFileSync(EXAM_BOOK, zlib.gzipSync(JSON.stringify(examBook), { level: 9 }));
  for (const file of [LIVE, EXAM, BOOK, EXAM_BOOK]) console.log(`${path.relative(root, file)} · ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
