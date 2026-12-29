#!/usr/bin/env node
// KÖR ARŞİV TESTİ
//   node backtest-validator/cli.js                         ücretsiz: mevcut sistem, Yerel Beyin, kıyas kolları, otopsi
//   node backtest-validator/cli.js --run --max-usd=20 [--pools=80] [--parallel=4]
//        ayrıca bulut modelini çalıştırır (API anahtarı ister, PARA HARCAR). Yarıda kalırsa aynı komut kaldığı yerden sürer.
// Çıktı: data/detective-v2-report.json, data/ai-blind-summary.json, ai-strategist/local-weights.js.
// Anahtar yoksa bulut "ölçülmedi" kalır.
//
// Sınava ilk 30 günden sonraki BÜTÜN altılılar girer, sonuca göre seçilmez. Yalnız 3/6 günleri seçilseydi mevcut
// sistem olduğundan kötü, AI olduğundan iyi görünürdü; 3/6 ve 4/6 kalanlar bu yüzden alt küme olarak ayrıca verilir.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('./dataset');
const { blindPacket } = require('./blind');
const { REFERENCES, score, keyOf } = require('./scorecard');
const { decide } = require('./gatekeeper');
const walk = require('./walk-forward');
const { fit, sampleOf } = require('./train');
const autopsy = require('../detective-v2/autopsy');
const v1 = require('../lib/intelligence/detective-bot');
const packets = require('../ai-strategist/packet');
const engine = require('../ai-strategist/engine');
const { PROMPT_VERSION, SYSTEM } = require('../ai-strategist/doctrine');

const ROOT = path.join(__dirname, '..');
const REPORT = path.join(ROOT, 'data', 'detective-v2-report.json');
const WEIGHTS = path.join(ROOT, 'ai-strategist', 'local-weights.js');
const SUMMARY = path.join(ROOT, 'data', 'ai-blind-summary.json');
// Bu dosyalardan biri değişirse raporlar yeniden üretilir (tests/v360-lab.test.js denetler).
const SOURCES = ['detective-v2/history.js', 'detective-v2/sensors.js', 'detective-v2/autopsy.js', 'ai-strategist/packet.js', 'ai-strategist/doctrine.js', 'ai-strategist/local-brain.js', 'backtest-validator/dataset.js', 'backtest-validator/train.js', 'backtest-validator/walk-forward.js', 'backtest-validator/scorecard.js', 'backtest-validator/gatekeeper.js', 'backtest-validator/data/recent-domestic.json.gz', 'lib/intelligence/detective-bot.js', 'scoring.js'];
const fingerprint = () => { const hash = crypto.createHash('sha256'); for (const file of SOURCES) hash.update(file).update(fs.readFileSync(path.join(ROOT, file))); return hash.digest('hex').slice(0, 16); };
const arg = (name, fallback) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const hashOf = (packet) => crypto.createHash('sha256').update(JSON.stringify(packet)).digest('hex').slice(0, 16);

// Test penceresi ve modelin göreceği hafıza: hafıza yalnız pencereden ÖNCEKİ günlerden sayılır.
function plan(data, poolCount) {
  const windows = data.windows.slice(-poolCount);
  const from = windows.reduce((day, window) => (window.date < day ? window.date : day), windows[0].date);
  const past = Object.values(data.cards).filter((card) => card.date < from).map((card) => card.record);
  const memory = packets.memoryFrom(autopsy.report(past, v1.winnersIndex(data.rows.filter((row) => row.race_date < from))));
  const keys = [...new Set(windows.flatMap((window) => window.legs.map(keyOf)))].filter((key) => data.cards[key]);
  return { windows, from, keys, packets: Object.fromEntries(keys.map((key) => [key, blindPacket(data.cards[key], memory)])) };
}

// Geçmiş cevaplar paketin parmak iziyle saklanır: paket ya da doktrin değişirse yeniden sorulur.
async function runAi(test, settings, { maxUsd, parallel, file }) {
  const known = new Map(fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)).map((row) => [row.id, row]) : []);
  const queue = [...test.keys].reverse().filter((key) => !known.has(hashOf(test.packets[key])));
  const failed = {};
  let usd = 0;
  let stop = null;
  await Promise.all(Array.from({ length: parallel }, async () => {
    while (queue.length && !stop) {
      const key = queue.shift();
      const result = await engine.askLeg(test.packets[key], { settings, timeoutMs: 600_000 });
      if (result.spent.usd === null) stop = 'bu modelin fiyatı bilinmiyor, harcama sınırlanamaz';
      usd += result.spent.usd || 0;
      if (result.ok) { const row = { id: hashOf(test.packets[key]), triple: result.answer.triple, hidden: result.answer.hidden?.number ?? null, model: result.model, answer: result.answer }; known.set(row.id, row); fs.appendFileSync(file, `${JSON.stringify(row)}\n`); }
      else { failed[key] = result.reason; if (['auth_error', 'no_api_key'].includes(result.reason)) stop = result.reason; }
      if (usd >= maxUsd) stop = `harcama sınırı (${maxUsd} $)`;
      process.stderr.write(`\r${known.size} cevap · ${Object.keys(failed).length} cevapsız · ${usd.toFixed(2)} $ `);
    }
  }));
  process.stderr.write('\n');
  if (stop) console.log(`Durduruldu: ${stop}`);
  return { answers: Object.fromEntries(test.keys.flatMap((key) => { const row = known.get(hashOf(test.packets[key])); return row ? [[key, row]] : []; })), failed, usd };
}

// Yerel Beynin göreceği paketler; hafıza bölümü kullanılmadığı için boştur.
const itemsOf = (data) => Object.entries(data.cards).map(([key, card]) => ({ key, date: card.date, packet: blindPacket(card, null), winners: data.truth[key] || [] })).filter((item) => item.packet.horses.length > 1);

function compare(data, windows, candidate) {
  const base = { windows, cards: data.cards, truth: data.truth, ...(candidate ? { keep: (key) => Boolean(candidate.answers[key]) } : {}) };
  const arms = Object.fromEntries(Object.entries(REFERENCES).map(([id, arm]) => [id, { label: arm.label, ...score({ ...base, pick: arm.pick }) }]));
  arms.ai = candidate ? { label: candidate.label, ...score({ ...base, pick: (card, key) => candidate.answers[key].triple }) } : null;
  return arms;
}
// Mevcut sistemin (A-B-C) 3/6 ve 4/6 kaldığı altılılar.
const lostOf = (data, windows) => windows.filter((window) => { const { hits } = score({ windows: [window], cards: data.cards, truth: data.truth, pick: REFERENCES.system.pick }).pools; return hits[3] || hits[4]; });
function hiddenRate(data, candidate, keys) {
  let lost = 0;
  let named = 0;
  for (const key of keys) {
    const winners = data.cards[key].record.h.filter((row) => (data.truth[key] || []).includes(row[0]) && row[4] !== null);
    const rank = Math.min(...winners.map((row) => row[4]));
    if (!(rank >= 4 && rank <= 6)) continue;
    lost += 1;
    if (data.truth[key].includes(candidate.answers[key].hidden)) named += 1;
  }
  return { lost, named, rate: lost ? Math.round((1000 * named) / lost) / 10 : null };
}

function print(title, arms) {
  console.log(`\n${title}`);
  for (const [id, arm] of Object.entries(arms)) if (arm) console.log(`  ${arm.label.padEnd(38)} 6/6 ${arm.pools.six}/${arm.pools.pools} · 5/6+ ${arm.pools.five} · 4/6+ ${arm.pools.four} · ayak ${arm.legHits}/${arm.legs} (%${arm.legRate}) · 4-6 yakalama ${arm.midCaught}/${arm.midLost} (%${arm.captureRate})${id === 'system' ? '' : ` · kazandığı ${arm.gained}, kaybettiği ${arm.given}, p=${arm.p}`}`);
}

async function main() {
  const data = await build();
  const items = itemsOf(data);
  const exam = { label: 'Yerel Strateji Beyni (X-C-V)', ...await walk.run(items) };
  const windows = data.windows.filter((window) => window.date >= exam.from);
  const lost = lostOf(data, windows);
  const local = { test: { from: exam.from, to: windows.at(-1).date, pools: windows.length, legs: Object.keys(exam.answers).length }, folds: exam.folds, all: compare(data, windows, exam), lostDays: compare(data, lost, exam), hidden: hiddenRate(data, exam, Object.keys(exam.answers)) };
  // Beyin, yalnız AGF'ye bakmaktan iyi mi? (karara girmez, açıkça gösterilir)
  const { gained, given, p } = score({ windows, cards: data.cards, truth: data.truth, keep: (key) => Boolean(exam.answers[key]), pick: (card, key) => exam.answers[key].triple, baseline: REFERENCES.agf.pick });
  local.versusAgf = { gained, given, p };
  const missing = Object.keys(data.cards).filter((key) => data.cards[key].date >= exam.from && !exam.answers[key]).length;
  local.gate = decide({ ...local.all, failed: missing });

  // Canlı gölge ekranın katsayıları: bütün arşiv. Sınav bunlarla DEĞİL, yukarıdaki haftalık katsayılarla yapılır.
  const learned = fit(items.map((item) => sampleOf(item.packet, item.winners, item.date)).filter(Boolean));
  fs.writeFileSync(WEIGHTS, `// OTOMATİK ÜRETİLİR: node backtest-validator/cli.js. Elle değiştirilmez.\n(function (root, value) { if (typeof module === 'object' && module.exports) module.exports = value; else root.AiLocalWeights = value; })(typeof globalThis === 'undefined' ? this : globalThis, ${JSON.stringify({ version: `arsiv-${learned.to}`, ...learned })});\n`);

  const settings = engine.config();
  let cloud = { status: 'not_measured', reason: settings.apiKey ? 'not_run' : 'no_api_key', gate: decide() };
  if (process.argv.includes('--run')) {
    const maxUsd = Number(arg('max-usd', NaN));
    if (!(maxUsd > 0)) throw new Error('--run için --max-usd=<dolar> zorunludur.');
    if (!settings.apiKey) throw new Error('API anahtarı yok. Bulut modeli ölçülemez; uydurma sonuç yazılmaz.');
    const test = plan(data, Math.max(1, Number(arg('pools', 80))));
    const name = `${settings.model}-${settings.effort}-${PROMPT_VERSION}`.replace(/[^\w.-]/g, '_');
    const ai = await runAi(test, settings, { maxUsd, parallel: Math.max(1, Math.min(8, Number(arg('parallel', 4)))), file: path.join(__dirname, 'data', `answers-${name}.jsonl`) });
    if (Object.keys(ai.answers).length) {
      const candidate = { label: `Bulut modeli (${settings.model})`, answers: ai.answers };
      const all = compare(data, test.windows, candidate);
      const failed = test.keys.length - Object.keys(ai.answers).length;
      cloud = { status: 'measured', model: settings.model, effort: settings.effort, prompt: PROMPT_VERSION, usd: ai.usd, failed, test: { from: test.from, to: test.windows.at(-1).date, pools: test.windows.length, legs: test.keys.length }, all, lostDays: compare(data, lostOf(data, test.windows), candidate), gate: decide({ ...all, failed }) };
    } else console.log('Hiç cevap alınamadı:', ai.failed);
  }

  const full = autopsy.report(Object.values(data.cards).map((card) => card.record), v1.winnersIndex(data.rows), data.windows);
  const stamp = { fingerprint: fingerprint(), measuredAt: new Date().toISOString() };
  fs.writeFileSync(REPORT, `${JSON.stringify({ ...stamp, ...full, pools: { ...full.pools, lines: full.pools.lines.slice(-24).reverse() } })}\n`);
  fs.writeFileSync(SUMMARY, `${JSON.stringify({ ...stamp, local, cloud }, null, 1)}\n`);
  console.log(`Sınav: ${local.test.from} – ${local.test.to} · ${local.test.pools} altılı, ${local.test.legs} ayak, ${exam.folds.length} hafta · cevapsız ${missing}`);
  print('BÜTÜN SINAV', local.all);
  print('BUNLARDAN 3/6 ve 4/6 KALANLAR', local.lostDays);
  console.log(`\nGizli aday (tek at) 4-6 kazananı bildi: ${local.hidden.named}/${local.hidden.lost} (%${local.hidden.rate}) · KAPI: ${local.gate.label}`);
  for (const check of local.gate.checks) console.log(`  ${check.pass ? '✓' : '✗'} ${check.label}`);
  console.log(`Yalnız AGF'ye karşı: kazandığı ${gained}, kaybettiği ${given}, p=${p}`);
  if (cloud.status === 'measured') { print('BULUT MODELİ', cloud.all); console.log(`  KAPI: ${cloud.gate.label}`); } else console.log('Bulut modeli: ölçülmedi');
}

module.exports = { SOURCES, fingerprint, itemsOf, plan, runAi, compare, hiddenRate };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
