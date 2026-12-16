// Yerli ağırlık denetimi: mevcut ağırlıklar vs "somut performans %75 / ikincil %25" önerisi.
// Arşivdeki her koşuyu sonuç alanları silinmiş halde puanlar; top-1, top-3 ve Brier karşılaştırır.
//
//   node scripts/domestic-weight-audit.js [--json]
//
// Girdi: tmp/archive-before-import.json (yoksa data/archive-domestic.json.gz).
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { analyzeRace, BASE_WEIGHTS, BASE_WEIGHT_POINTS } = require('../scoring');

// v271 (2026-12-14) 70/30 ana omurga — v292 gürültü temizliğinin karşılaştırma tabanı.
const BASELINE_POINTS = {
  rating: 16, classHistory: 7, groupFit: 3, form: 10, s20Fit: 4, timeFit: 10, distanceFit: 6,
  trackFit: 4, weightFit: 6, drawFit: 4, market: 10, jockeyFit: 4, jockeyPairFit: 3, pedigree: 5,
  dosageDistanceFit: 2, rivalFit: 1, venueFit: 1, weatherFit: 0.5, restFit: 0.5, tackFit: 1,
  speed: 0.5, workoutFit: 1, marketMovementFit: 0.5
};
const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');
const { normalizeArchiveRows } = require('../lib/archive-normalization');
const { partitionBacktestRows } = require('../lib/archive-quality');

const POST_RACE_HORSE_FIELDS = ['time', 'margin', 'marginLengths', 'finishPosition', 'speed', 'basicSpeed', 'speedRating'];

// "Somut performans": bültende ve arşivde gerçekten ölçülen performans sinyalleri.
const CONCRETE = ['rating', 'form', 'timeFit', 'workoutFit', 'speed', 'jockeyFit', 'jockeyPairFit', 'classHistory'];
// "İkincil / teorik": tek başına favoriyi elememesi gereken destek katmanı.
const SECONDARY = ['groupFit', 's20Fit', 'distanceFit', 'trackFit', 'weightFit', 'drawFit', 'pedigree', 'dosageDistanceFit', 'rivalFit', 'venueFit', 'weatherFit', 'restFit', 'tackFit', 'marketMovementFit'];
const MARKET = ['market'];

// Yayınlanan dosya numaralandırması onarılmış ve tam (v253); tmp anlık görüntüsü numaralandırma
// şüpheli satırları taşıdığı için kalite kapısı onları eler. Büyük örnek için dosya tercih edilir.
function loadRows() {
  const gz = path.join(__dirname, '..', 'data', 'archive-domestic.json.gz');
  if (fs.existsSync(gz)) {
    const parsed = JSON.parse(zlib.gunzipSync(fs.readFileSync(gz)));
    if (Array.isArray(parsed?.rows) && parsed.rows.length >= 1000) return parsed.rows;
  }
  const tmp = path.join(__dirname, '..', 'tmp', 'archive-before-import.json');
  return JSON.parse(fs.readFileSync(tmp, 'utf8'));
}

function maskRow(row) {
  const program = row.program || {};
  const runners = (Array.isArray(program.runners) ? program.runners : []).map((horse) => {
    const masked = { ...horse };
    for (const field of POST_RACE_HORSE_FIELDS) delete masked[field];
    return masked;
  });
  return { ...row, program: { ...program, runners }, results: undefined };
}

function winnerNumber(row) {
  const finishers = Array.isArray(row.results?.runners) ? row.results.runners : [];
  const winner = finishers.find((horse) => Number(horse.finishPosition) === 1);
  const number = Number(winner?.horseNumber ?? winner?.no);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function horseKey(horse) {
  return Number(horse.number ?? horse.horseNumber ?? horse.no);
}

// Ağırlık noktalarını istenen kütle oranına göre ölçekler; toplam korunur.
function rebalance(points, concreteShare) {
  const total = Object.values(points).reduce((sum, value) => sum + value, 0);
  const marketMass = MARKET.reduce((sum, key) => sum + (points[key] || 0), 0);
  const rest = total - marketMass;
  const concreteMass = CONCRETE.reduce((sum, key) => sum + (points[key] || 0), 0);
  const secondaryMass = SECONDARY.reduce((sum, key) => sum + (points[key] || 0), 0);
  const concreteScale = concreteMass > 0 ? (rest * concreteShare) / concreteMass : 0;
  const secondaryScale = secondaryMass > 0 ? (rest * (1 - concreteShare)) / secondaryMass : 0;
  const next = {};
  for (const [key, value] of Object.entries(points)) {
    if (CONCRETE.includes(key)) next[key] = value * concreteScale;
    else if (SECONDARY.includes(key)) next[key] = value * secondaryScale;
    else next[key] = value;
  }
  return next;
}

function normalize(points) {
  const total = Object.values(points).reduce((sum, value) => sum + value, 0);
  return Object.fromEntries(Object.entries(points).map(([key, value]) => [key, value / total]));
}

function evaluate(races, weights) {
  let top1 = 0;
  let top3 = 0;
  let brier = 0;
  let evaluated = 0;
  const hits = new Map();
  for (const { scoringRace, winner } of races) {
    const scored = analyzeRace(scoringRace, { modelWeights: weights });
    if (!scored.length) continue;
    const rank = scored.findIndex((horse) => horseKey(horse) === winner) + 1;
    if (rank === 1) top1 += 1;
    if (rank >= 1 && rank <= 3) top3 += 1;
    hits.set(scoringRace, rank >= 1 && rank <= 3);
    const total = scored.reduce((sum, horse) => sum + (Number(horse.modelShare) || 0), 0) || 1;
    for (const horse of scored) {
      const probability = (Number(horse.modelShare) || 0) / total;
      brier += (probability - (horseKey(horse) === winner ? 1 : 0)) ** 2;
    }
    evaluated += 1;
  }
  return {
    evaluated,
    top1: evaluated ? (top1 / evaluated) * 100 : 0,
    top3: evaluated ? (top3 / evaluated) * 100 : 0,
    brier: evaluated ? brier / evaluated : null,
    hits
  };
}

// Eşleştirilmiş kesin binom (iki yönlü): yalnız A'nın bildiği / yalnız B'nin bildiği koşular.
function paired(a, b) {
  let both = 0;
  let onlyA = 0;
  let onlyB = 0;
  for (const [key, hitA] of a.hits) {
    const hitB = b.hits.get(key);
    if (hitA && hitB) both += 1;
    else if (hitA) onlyA += 1;
    else if (hitB) onlyB += 1;
  }
  const n = onlyA + onlyB;
  let p = 1;
  if (n > 0) {
    let tail = 0;
    for (let k = 0; k <= Math.min(onlyA, onlyB); k += 1) {
      const logChoose = (() => {
        let value = 0;
        for (let i = 1; i <= k; i += 1) value += Math.log((n - k + i) / i);
        return value;
      })();
      tail += Math.exp(logChoose - n * Math.log(2));
    }
    p = Math.min(1, 2 * tail);
  }
  return { both, onlyA, onlyB, p };
}

function main() {
  const json = process.argv.includes('--json');
  const rows = normalizeArchiveRows(loadRows());
  const { eligible: complete } = partitionBacktestRows(rows);
  const indexes = createArchiveIndexes(complete);
  const races = [];
  for (const row of complete) {
    const winner = winnerNumber(row);
    if (!winner) continue;
    const scoringRace = buildScoringRace(maskRow(row), indexes, { skipResultFields: true });
    if (!scoringRace?.horses?.length) continue;
    if (!scoringRace.horses.some((horse) => horseKey(horse) === winner)) continue;
    races.push({ scoringRace, winner });
  }

  const NOISE = ['pedigree', 'dosageDistanceFit', 'groupFit', 'restFit', 'weatherFit', 'venueFit', 'rivalFit', 'tackFit', 'marketMovementFit'];
  const current = normalize({ ...BASELINE_POINTS });
  const live = normalize({ ...BASE_WEIGHT_POINTS });
  const proposed = normalize(rebalance({ ...BASELINE_POINTS }, 0.75));
  const half = normalize(rebalance({ ...BASELINE_POINTS }, 0.65));
  const noiseOff = normalize(Object.fromEntries(Object.entries(BASELINE_POINTS).map(([key, value]) => [key, NOISE.includes(key) ? 0 : value])));
  const noiseOff65 = normalize(rebalance(Object.fromEntries(Object.entries(BASELINE_POINTS).map(([key, value]) => [key, NOISE.includes(key) ? 0 : value])), 0.65));
  const report = {
    archive: { races: races.length },
    current: evaluate(races, current),
    live: evaluate(races, live),
    proposed75: evaluate(races, proposed),
    proposed65: evaluate(races, half),
    noiseOff: evaluate(races, noiseOff),
    noiseOff65: evaluate(races, noiseOff65),
    weights: { current, live, proposed75: proposed, noiseOff }
  };
  if (json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  const line = (name, result) => `${name.padEnd(14)} top-1 %${result.top1.toFixed(2)} · top-3 %${result.top3.toFixed(2)} · Brier ${result.brier.toFixed(4)}`;
  console.log(`Arşiv: ${report.archive.races} koşu`);
  console.log(line('v271 taban', report.current));
  console.log(line('canlı (v292)', report.live));
  console.log(line('somut %65', report.proposed65));
  console.log(line('somut %75', report.proposed75));
  console.log(line('gürültü kapalı', report.noiseOff));
  console.log(line('gürültü+somut65', report.noiseOff65));
  for (const [name, result] of [['canlı (v292)', report.live], ['somut %65', report.proposed65], ['somut %75', report.proposed75], ['gürültü kapalı', report.noiseOff], ['gürültü+somut65', report.noiseOff65]]) {
    const p = paired(report.current, result);
    const delta = result.top3 - report.current.top3;
    console.log(`${name.padEnd(14)} top-3 farkı ${delta >= 0 ? '+' : ''}${delta.toFixed(2)} · yalnız mevcut ${p.onlyA} / yalnız öneri ${p.onlyB} · p=${p.p.toFixed(3)}`);
  }
  console.log(`Piyasa payı: v271 %${(current.market * 100).toFixed(1)} · canlı %${(live.market * 100).toFixed(1)} · somut75 %${(proposed.market * 100).toFixed(1)} · gürültü kapalı %${(noiseOff.market * 100).toFixed(1)}`);
}

main();
