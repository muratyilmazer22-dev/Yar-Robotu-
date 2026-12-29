// KÖR TEST VERİSİ (yalnız Node). Canlı puanlama zincirinin aynısı scripts/blind-gate.js üzerinden ÇAĞRILIR,
// kopyalanmaz ve değiştirilmez.
//
// İki ayrı çıktı vardır ve hiç birleşmezler:
//   cards → yarıştan önce bilinenler: program, puan sırası, AGF, Dedektif v2 kaydı
//   truth → koşu anahtarı → kazanan at numaraları (yalnız karne bunu açar)
// Bir günün kartı, yalnız o günden önceki koşuları görür.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

const root = path.join(__dirname, '..');
const RECENT = path.join(__dirname, 'data', 'recent-domestic.json.gz');
const gunzip = (file) => JSON.parse(zlib.gunzipSync(fs.readFileSync(file)));
const keyOf = (row) => `${row.race_date}|${row.city}|${row.race_no}`;
// Yarıştan sonra belli olan alanlar. Ganyan (odds) kapanış oranıdır, o da gizlenir.
const POST_RACE = Object.freeze(['time', 'margin', 'marginLengths', 'finishPosition', 'speed', 'basicSpeed', 'speedRating', 'odds', 'result', 'winner', 'payout', 'ganyan']);

// Sabit fikstür (1 Eylül - 25 Aralık 2026) + ondan sonra indirilen resmî günler.
function loadRows({ recent = fs.existsSync(RECENT) ? gunzip(RECENT) : null } = {}) {
  const base = gunzip(path.join(root, 'fixtures/blind/domestic-rows.json.gz'));
  const last = base.rows.reduce((day, row) => (row.race_date > day ? row.race_date : day), '');
  const extra = (recent?.rows || []).filter((row) => row.race_date > last);
  return { rows: [...base.rows, ...extra], payouts: { ...base.payouts, ...(recent?.payouts || {}) }, apprentices: recent?.apprentices };
}

const SCORED = ['number', 'name', 'score', 'agf', 'weight', 'form', 'last6', 'startStall', 'daysSinceLastRace', 'handicapPoints', 's20', 'age', 'bestTime', 'tack', 'jockey', 'owner', 'trainer', 'sire', 'damSire', 'timePace', 'scratched'];
const scoredOf = (races) => Object.fromEntries(races.map((race) => [race.key, race.ranked.map((horse) => ({
  ...Object.fromEntries(SCORED.filter((field) => horse[field] !== undefined).map((field) => [field, horse[field]])), features: { form: horse.features?.form ?? null, workoutFit: horse.features?.workoutFit ?? null }
}))]));
function scoreShard([part, parts]) {
  const gate = require('../scripts/blind-gate');
  const data = loadRows();
  const { pools, races } = gate.domesticPools(data, '', (date) => (Number(date.slice(-2)) + Number(date.slice(5, 7))) % parts === part);
  const scored = scoredOf(races);
  const windows = pools.map((pool) => {
    const coupon = gate.couponOf(pool, 300);
    return {
      key: pool.key, date: pool.date, legs: pool.legs.map((leg) => [leg.race.date, leg.race.city, leg.race.no]),
      coupon300: coupon ? coupon.picks.map((pick) => pick.ranked.slice(0, pick.count).flatMap((unit) => (unit.members || [unit]).map((horse) => Number(horse.number)))) : null
    };
  });
  return { scored, windows };
}

async function scoreAll() {
  const parts = Math.max(1, Math.min(4, os.availableParallelism()));
  const shards = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { blindShard: [part, parts] } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  return { scored: Object.assign({}, ...shards.map((shard) => shard.scored)), windows: shards.flatMap((shard) => shard.windows).sort((a, b) => (a.key < b.key ? -1 : 1)) };
}

const mask = (horse) => Object.fromEntries(Object.entries(horse).filter(([field]) => !POST_RACE.includes(field)));

// Günler sırayla işlenir: kart kurulur, sinyaller yazılır, sonuç ANCAK ondan sonra geçmişe eklenir.
function observeAll(rows, scored) {
  const history = require('../detective-v2/history');
  const detective = require('../detective-v2/sensors');
  const memory = history.create();
  const cards = {};
  const days = Map.groupBy([...rows].sort((a, b) => a.race_date.localeCompare(b.race_date)), (row) => row.race_date);
  for (const [date, dayRows] of days) {
    for (const [city, cityRows] of Map.groupBy(dayRows, (row) => row.city)) {
      const known = cityRows.filter((row) => scored[keyOf(row)]);
      const races = known.map((row) => ({
        no: Number(row.race_no), surface: row.program.surface, distance: row.program.distance, trackCondition: row.program.trackCondition, raceType: row.program.raceType,
        horses: scored[keyOf(row)].map(mask)
      }));
      const order = Object.fromEntries(races.map((race) => [race.no, race.horses.map((horse) => Number(horse.number))]));
      const records = new Map(detective.observe({ card: { date, city, at: `${date}T05:00:00.000Z`, races }, history: memory, order }).map((record) => [record.n, record]));
      for (const race of races) {
        const record = records.get(race.no);
        if (record) cards[`${date}|${city}|${race.no}`] = { date, city, race, record, starts: Object.fromEntries(race.horses.map((horse) => [horse.number, history.startsOf(memory, horse.name).slice(-4)])) };
      }
    }
    dayRows.forEach((row) => history.addRow(memory, row));
  }
  return cards;
}

function truthOf(rows) {
  return Object.fromEntries(rows.map((row) => [keyOf(row), row.results.runners.filter((runner) => Number(runner.finishPosition) === 1).map((runner) => Number(runner.horseNumber))]));
}

async function build() {
  const { rows } = loadRows();
  const { scored, windows } = await scoreAll();
  return { cards: observeAll(rows, scored), windows, truth: truthOf(rows), rows };
}

module.exports = { RECENT, POST_RACE, loadRows, scoredOf, scoreAll, observeAll, truthOf, build, mask, keyOf };

if (!isMainThread && workerData?.blindShard) parentPort.postMessage(scoreShard(workerData.blindShard));
