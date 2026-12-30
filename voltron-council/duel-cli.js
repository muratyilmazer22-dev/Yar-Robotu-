#!/usr/bin/env node
// DÜELLO + DAMITMA → data/voltron-duel.json, ai-strategist/gemini-copy.js
//   node voltron-council/duel-cli.js      ağa çıkmaz; fixtures/blind/gemini-answers.jsonl'deki cevapları okur (ask-gemini.js toplar).
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const xray = require('./cli');
const dataset = require('./dataset');
const exam = require('./duel-exam');
const store = require('./ask-gemini');
const walk = require('../backtest-validator/walk-forward');
const { fit, sampleOf } = require('../backtest-validator/train');
const engine = require('../ai-strategist/engine');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'data', 'voltron-duel.json');
const COPY = path.join(ROOT, 'ai-strategist', 'gemini-copy.js');
const SOURCES = ['voltron-council/duel.js', 'voltron-council/duel-exam.js'];
const MODEL = 'gemini-3.8-flash';
function fingerprint() {
  const hash = crypto.createHash('sha256').update(xray.fingerprint());
  for (const file of SOURCES) hash.update(fs.readFileSync(path.join(ROOT, file)));
  return hash.update(fs.existsSync(store.FILE) ? fs.readFileSync(store.FILE) : '').digest('hex').slice(0, 16);
}
const voteOf = (answer) => ({ triple: answer.triple, hidden: answer.hidden?.number ?? null });
const pct = (part, whole) => (whole ? Math.round((1000 * part) / whole) / 10 : null);

// Kopya Gemini'ye ne kadar benziyor? Üçlüdeki ortak at payı; yalnız kopyanın o hafta öncesinden öğrenerek çözdüğü ayaklar.
function likeness(votes, copies, others) {
  const keys = Object.keys(copies).filter((key) => votes[key]);
  const shared = (pick) => { let same = 0; let all = 0; for (const key of keys) { const own = pick(key); all += votes[key].triple.length; same += votes[key].triple.filter((number) => own.includes(number)).length; } return pct(same, all); };
  return { legs: keys.length, copy: shared((key) => copies[key].triple), ...Object.fromEntries(Object.entries(others).map(([id, pick]) => [id, shared(pick)])) };
}
// Gemini hangi işareti ne sıklıkla gerekçe yapıyor: taşıyan at, gerekçe yapılan at.
function citations(rows) {
  const signals = {};
  for (const { packet, answer } of rows) for (const row of [...answer.top3, ...(answer.hidden ? [answer.hidden] : [])]) for (const { id } of packet.horses.find((horse) => horse.number === row.number).signals) { const entry = signals[id] ||= [0, 0]; entry[0] += 1; entry[1] += Number(row.evidence.includes(id)); }
  return signals;
}

async function main() {
  const { pools, items, solved, evidenceBefore, evidence, signals } = await xray.prepare();
  const known = store.load();
  const rows = items.flatMap((item) => { const row = known.get(engine.idOf(MODEL, item.packet)); return row ? [{ ...item, answer: row.answer }] : []; });
  const votes = Object.fromEntries(rows.map((row) => [row.key, voteOf(row.answer)]));
  const lessons = rows.map((row) => ({ key: row.key, date: row.date, packet: row.packet, winners: row.answer.triple }));
  const days = lessons.map((row) => row.date).sort();
  const enough = days.length && Date.parse(days.at(-1)) - Date.parse(days[0]) > walk.LEARN_DAYS * 86_400_000;
  const copies = enough ? (await walk.run(lessons)).answers : {};
  const learned = lessons.length >= 200 ? fit(lessons.map((row) => sampleOf(row.packet, row.winners, row.date)).filter(Boolean)) : null;
  const packets = Object.fromEntries(rows.map((row) => [row.key, row.packet]));
  const byMarket = (key) => [...packets[key].horses].sort((a, b) => (b.agf ?? -1) - (a.agf ?? -1)).slice(0, 3).map((horse) => horse.number);
  const same = likeness(votes, copies, { brain: (key) => solved.answers[key]?.triple || [], market: byMarket });
  const input = { pools, budgets: dataset.BUDGETS, folds: solved.folds, evidenceBefore, answers: solved.answers, signals, votes };
  const main_ = exam.run(input);
  // Kopyanın kör sınavı yalnız onun çözebildiği haftalarda yapılır.
  const copyExam = same.legs ? exam.run({ ...input, copies, votes: Object.fromEntries(Object.entries(votes).filter(([key]) => copies[key])) }) : { status: 'not_measured', pools: 0 };
  const result = {
    fingerprint: fingerprint(), measuredAt: new Date().toISOString(), model: MODEL, answered: rows.length,
    wanted: new Set(pools.filter((pool) => pool.date >= solved.from).flatMap((pool) => pool.legs.map((leg) => `${leg.date}|${leg.city}|${leg.no}`))).size,
    ...main_, evidence, copy: { likeness: same, status: copyExam.status, pools: copyExam.pools, from: copyExam.from, to: copyExam.to, arms: copyExam.arms || null }
  };
  fs.writeFileSync(FILE, `${JSON.stringify(result)}\n`);
  const copy = learned && { version: `gemini-kopya-${learned.to}`, model: MODEL, ...learned, likeness: same, citations: citations(rows) };
  fs.writeFileSync(COPY, `// OTOMATİK ÜRETİLİR: node voltron-council/duel-cli.js. Gemini cevaplarından damıtılan yerel kopya; elle değiştirilmez.\n// null: henüz yeterli cevap yok, kopya oy kullanmaz.\n(function (root, value) { if (typeof module === 'object' && module.exports) module.exports = value; else root.AiGeminiCopy = value; })(typeof globalThis === 'undefined' ? this : globalThis, ${JSON.stringify(copy)});\n`);
  report(result);
}

function report(result) {
  console.log(`Gemini cevabı ${result.answered}/${result.wanted} · kopya benzerliği ${JSON.stringify(result.copy.likeness)}`);
  if (result.status !== 'measured') { console.log('Düello ölçülmedi.'); return; }
  const lines = (arms) => { for (const arm of Object.values(arms)) { console.log(`  ${arm.label}`); for (const row of arm.budgets) console.log(`    ${row.budget} TL [0..6] ${row.hits.join('·')} · ayak ${row.legHits} · yükselen ${row.up}, gerileyen ${row.down} (5+'dan ${row.broken}) · 6/6 p=${row.p6.p}, 5/6+ p=${row.p5.p}`); } };
  console.log(`DÜELLO ${result.from} – ${result.to} · ${result.pools} altılı · KURAL A bozulan ${result.nested} · 300 TL yönlendirme ${JSON.stringify(result.routes)} · tek ayak ${JSON.stringify(result.singles)}`);
  lines(result.arms);
  for (const zone of result.map) console.log(`  ${zone.owner.padEnd(8)} ${zone.trait} ${zone.name}: ${zone.legs} ayak · Astra ${zone.astra} · Voltron ${zone.voltron} · +${zone.gained} −${zone.given} z ${zone.z}`);
  console.log(`KAPI: ${result.gate.label}`);
  for (const check of result.gate.checks) console.log(`  ${check.pass ? '✓' : '✗'} ${check.label}${check.detail ? ` (${check.detail})` : ''}`);
  if (result.copy.status === 'measured') { console.log(`KOPYA ${result.copy.from} – ${result.copy.to} · ${result.copy.pools} altılı`); lines(result.copy.arms); }
}

module.exports = { FILE, MODEL, fingerprint, likeness, citations, main };
if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1; });
