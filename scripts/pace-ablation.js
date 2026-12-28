#!/usr/bin/env node
/**
 * Tempo katmani kabul kapisi.
 *
 *   node scripts/pace-ablation.js --styles=styles.json
 *   node scripts/pace-ablation.js --proxy=workout
 *
 * styles.json bicimi (gercek veri geldiginde):
 *   { "2026-12-10|İzmir|4|BERRUNAZ": { "style": "closer", "confidence": 0.9 }, ... }
 *   anahtar: <tarih>|<sehir>|<kosiNo>|<at adi>
 *
 * Kapi esikleri: top-3 >= +2 puan, McNemar p < 0,05, son %30 dilimde kazanc korunmali.
 */
const fs = require('node:fs');
const path = require('node:path');
const scoring = require('../scoring.js');
const archive = require('../lib/archive-scoring.js');
const context = require('../lib/race-context.js');
const { loadBacktestRows } = require('../lib/archive-file.js');

const GATE = { minTop3Gain: 2, maxPValue: 0.05, minCell: 30 };

function arg(name, fallback = null) {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const archiveFile = arg('archive');
const stylesFile = arg('styles');
const proxy = arg('proxy');
if (!stylesFile && !proxy) {
  console.error('Kullanim: --styles=<dosya.json> veya --proxy=workout');
  process.exit(2);
}

const rows = loadBacktestRows({ scope: 'domestic', filePath: archiveFile || undefined });
const indexes = archive.createArchiveIndexes(rows);

// --- stil kaynagi
let styles = null;
if (stylesFile) {
  styles = new Map(Object.entries(JSON.parse(fs.readFileSync(stylesFile, 'utf8'))));
} else {
  // proxy: idman 400 m suresi, saha icinde ceyreklere bolunur
  const w = require('../lib/workout.js');
  const cache = new Map();
  styles = {
    get(key) {
      const [date, city] = key.split('|');
      const file = path.join('/tmp/workouts', `${date}_${String(city).replace(/[^\p{L}\p{N}]/gu, '_')}.json`);
      if (!cache.has(file)) {
        try { cache.set(file, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { cache.set(file, []); }
      }
      return cache.get(file);
    },
    isProxy: true
  };
}

function styleFor(date, city, raceNo, name, ranked) {
  if (styles.isProxy) {
    const list = styles.get(`${date}|${city}`);
    const best = new Map();
    for (const row of list) {
      let speed = null;
      for (const dist of [400, 600, 200, 800]) {
        const t = Number(row?.times?.[dist]);
        if (Number.isFinite(t) && t > 0) { speed = dist / t; break; }
      }
      if (!Number.isFinite(speed)) continue;
      const k = String(row?.key || row?.name || '').toLocaleLowerCase('tr-TR');
      if (!best.has(k) || speed > best.get(k)) best.set(k, speed);
    }
    const times = ranked
      .map((h) => ({ h, speed: best.get(String(h.name || '').toLocaleLowerCase('tr-TR')) }))
      .filter((x) => Number.isFinite(x.speed));
    if (times.length < 5) return null;
    times.sort((a, b) => b.speed - a.speed);
    const pos = times.findIndex((x) => x.h.name === name);
    if (pos < 0) return null;
    const q = pos / times.length;
    return { style: q < 0.25 ? 'front' : q > 0.75 ? 'closer' : 'takip', confidence: 1 };
  }
  const entry = styles.get(`${date}|${city}|${raceNo}|${name}`);
  return entry ? { style: entry.style, confidence: Number(entry.confidence ?? 1) } : null;
}

const mcnemar = (b, c) => {
  const n = b + c;
  if (!n) return 1;
  const k = Math.min(b, c);
  let sum = 0;
  let choose = 1;
  for (let i = 0; i <= k; i += 1) {
    if (i > 0) choose = (choose * (n - i + 1)) / i;
    sum += choose * 0.5 ** n;
  }
  return Math.min(1, 2 * sum);
};

const base = { hit1: 0, hit3: 0 };
const pace = { hit1: 0, hit3: 0 };
let races = 0, covered = 0, total = 0, better = 0, worse = 0;
const timeline = [];

for (const row of rows) {
  const date = String(row.race_date || '').slice(0, 10);
  const city = String(row.city || '').trim();
  const raceNo = Number(row.race_no);
  const win = (row.results?.runners || []).find((r) => Number(r.finishPosition) === 1);
  if (!date || !city || !win) continue;
  const winNo = Number(win.horseNumber ?? win.no);

  let built, baseRanked;
  try {
    built = archive.buildScoringRace(row, indexes);
    baseRanked = scoring.analyzeRace(JSON.parse(JSON.stringify(built.scoringRace)));
  } catch { continue; }
  if (!baseRanked || baseRanked.length < 5) continue;

  const withPace = JSON.parse(JSON.stringify(built.scoringRace));
  let attached = 0;
  for (const horse of withPace.horses) {
    const entry = styleFor(date, city, raceNo, horse.name, baseRanked);
    if (!entry) continue;
    horse.runningStyle = entry.style;
    horse.styleConfidence = entry.confidence;
    attached += 1;
  }
  if (!attached) continue;

  let paceRanked;
  try { paceRanked = scoring.analyzeRace(withPace); } catch { continue; }
  if (!paceRanked || paceRanked.length < 5) continue;

  const rankOf = (list) => list.findIndex((h) => Number(h.horseNumber ?? h.no) === winNo) + 1;
  const rb = rankOf(baseRanked), rp = rankOf(paceRanked);
  if (!rb || !rp) continue;

  races += 1; covered += attached; total += baseRanked.length;
  if (rb === 1) base.hit1 += 1;
  if (rb <= 3) base.hit3 += 1;
  if (rp === 1) pace.hit1 += 1;
  if (rp <= 3) pace.hit3 += 1;
  if (rp <= 3 && rb > 3) better += 1;
  if (rb <= 3 && rp > 3) worse += 1;
  timeline.push({ date, base: rb <= 3, pace: rp <= 3 });
}

const pct = (a, n) => (n ? (100 * a) / n : 0);
const baseTop3 = pct(base.hit3, races);
const paceTop3 = pct(pace.hit3, races);
const gain = paceTop3 - baseTop3;
const p = mcnemar(better, worse);

timeline.sort((a, b) => (a.date < b.date ? -1 : 1));
const tail = timeline.slice(Math.floor(timeline.length * 0.7));
const tailGain = pct(tail.filter((x) => x.pace).length, tail.length) - pct(tail.filter((x) => x.base).length, tail.length);

const line = (label, value) => console.log(`  ${label.padEnd(34)} ${value}`);
console.log(`\n=== TEMPO KATMANI KABUL KAPISI · ${races} kosu (${stylesFile ? 'gercek stil' : 'vekil: idman'})`);
line('stil kapsami', `${covered}/${total} at (%${pct(covered, total).toFixed(1)})`);
line('taban top-1 / top-3', `%${pct(base.hit1, races).toFixed(1)} / %${baseTop3.toFixed(1)}`);
line('tempo top-1 / top-3', `%${pct(pace.hit1, races).toFixed(1)} / %${paceTop3.toFixed(1)}`);
line('top-3 kazanci', `${gain >= 0 ? '+' : ''}${gain.toFixed(1)} puan`);
line('McNemar', `+${better} / -${worse}, p=${p.toFixed(3)}`);
line('son %30 dilim kazanci', `${tailGain >= 0 ? '+' : ''}${tailGain.toFixed(1)} puan (n=${tail.length})`);

const checks = [
  ['top-3 >= +2 puan', gain >= GATE.minTop3Gain],
  ['McNemar p < 0,05', p < GATE.maxPValue],
  ['son %30 dilimde korunuyor', tailGain >= GATE.minTop3Gain],
  [`hucre >= ${GATE.minCell} kosu`, races >= GATE.minCell]
];
console.log('\n  kapi:');
for (const [label, ok] of checks) console.log(`    ${ok ? 'PASS' : 'FAIL'}  ${label}`);
const passed = checks.every(([, ok]) => ok);
console.log(`\n  SONUC: ${passed ? 'GECIYOR — agirlik denenebilir' : 'KALIYOR — katman yayina girmez'}`);
process.exit(passed ? 0 : 1);
