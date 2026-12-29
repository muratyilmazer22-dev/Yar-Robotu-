// VOLTRON SINAV VERİSİ (yalnız Node). Canlı puan ve kupon zinciri scripts/blind-gate.js üzerinden ÇAĞRILIR,
// kopyalanmaz. Kupon kazanan okunmadan kurulur; kazananlar ayrı alanda (`won`) taşınır, yalnız karne açar.
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const zlib = require('node:zlib');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { loadRows, scoredOf } = require('../backtest-validator/dataset');

const BUDGETS = Object.freeze([100, 300, 600, 1200]);
const numbersOf = (unit) => (unit.members?.length ? unit.members : [unit]).map((horse) => Number(horse.number));

// Bir altılı → { key, date, unit, legs: [{ date, city, no, surface, type, won }], coupons: { bütçe: { total, counts, units } } }
// units: ayak → kupon sırasındaki seçimler [[at no…], AGF]; ilk `count` tanesi kupondadır.
function poolRow(gate, pool) {
  const { typeOf } = require('../lib/loss-scorecard');
  const coupons = {};
  for (const budget of BUDGETS) {
    const coupon = gate.couponOf(pool, budget);
    if (!coupon) return null;
    coupons[budget] = { total: coupon.plan.total, counts: coupon.picks.map((pick) => pick.count), units: coupon.picks.map((pick) => pick.ranked.map((unit) => [numbersOf(unit), Number(unit.agf) || 0])) };
  }
  const won = pool.winners();
  if (won.some((list) => !list?.length)) return null;
  return {
    key: pool.key, date: pool.date, unit: pool.unit, coupons,
    legs: pool.legs.map(({ race }, index) => ({ date: race.date, city: race.city, no: Number(race.no), surface: race.surface || null, type: typeOf({ raceType: race.raceType || race.type }), won: won[index] }))
  };
}

function shard([scope, part, parts]) {
  const gate = require('../scripts/blind-gate');
  if (scope === 'foreign') {
    const cards = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'fixtures/blind/foreign-cards.json.gz')))).filter((_, index) => index % parts === part);
    return { pools: gate.foreignPools(cards, 1).pools.map((pool) => poolRow(gate, pool)).filter(Boolean), scored: {} };
  }
  const { pools, races } = gate.domesticPools(loadRows(), '', (date) => (Number(date.slice(-2)) + Number(date.slice(5, 7))) % parts === part);
  return { pools: pools.map((pool) => poolRow(gate, pool)).filter(Boolean), scored: scoredOf(races) };
}

async function build(scope) {
  const parts = Math.max(1, Math.min(4, os.availableParallelism()));
  const shards = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { voltron: [scope, part, parts] } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  return { pools: shards.flatMap((item) => item.pools).sort((a, b) => (a.date + a.key < b.date + b.key ? -1 : 1)), scored: Object.assign({}, ...shards.map((item) => item.scored)) };
}

module.exports = { BUDGETS, build, poolRow };

if (!isMainThread && workerData?.voltron) parentPort.postMessage(shard(workerData.voltron));
