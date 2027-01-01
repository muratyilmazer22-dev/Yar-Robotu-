#!/usr/bin/env node
// Parçalı kupon kapısı: canlı tek kupon ile lib/split-coupon.js, aynı kör altılılarda ve aynı bütçeyle yan yana.
// Kartlar, olasılıklar ve tek kupon scripts/blind-gate.js'ten gelir; kazanan, iki kupon da kurulduktan sonra okunur.
// Yalnız ölçer, dosya yazmaz. Uzun dönem ölçümü docs/PARCALI-KUPON-OLCUMU.md içindedir.
//
// Kullanım: npm run split:gate [-- --scope=foreign|domestic] [--budgets=100,180] [--json]
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const gate = require('./blind-gate');
const splitCoupon = require('../lib/split-coupon');

const BUDGETS = [100, 150, 180, 300, 600, 1200];
const PARTS = 4;
const numbersOf = (unit) => [unit, ...(unit.members || [])].map((horse) => Number(horse.number ?? horse.horseNumber));

function poolsOf(scope, part, parts) {
  const data = scope === 'foreign'
    ? gate.foreignPools(gate.foreignCards().filter((card, index) => card.date >= gate.EXAM_FROM && index % parts === part), 1)
    : gate.domesticPools(gate.domesticData(), gate.EXAM_FROM, (date) => Number(date.slice(-2)) % parts === part);
  return data.pools;
}

// Satır: [tek kuponun bildiği ayak, tutarı, parçalıda en iyi kuponun bildiği ayak, tutarı].
function measure(pools, budgets = BUDGETS) {
  const rows = [];
  for (const pool of pools) {
    const built = budgets.map((budget) => {
      const single = gate.couponOf(pool, budget);
      return single && { single, split: splitCoupon.of({ ...single.plan, picks: single.picks, economy: single.economy }, budget, { foreign: pool.foreign }) };
    });
    const winners = pool.winners();
    if (winners.some((list) => !list?.length)) continue;
    const hits = (legs) => legs.filter((units, index) => units.some((unit) => numbersOf(unit).some((number) => winners[index].includes(number)))).length;
    rows.push({
      payout: pool.payout() || null,
      budgets: built.map((item) => {
        if (!item) return null;
        const single = hits(item.single.picks.map((pick) => pick.ranked.slice(0, pick.count)));
        if (!item.split) return [single, item.single.plan.total, single, item.single.plan.total];
        return [single, item.single.plan.total, Math.max(...item.split.tickets.map((ticket) => hits(ticket.legs.map((leg) => leg.units)))), item.split.total];
      })
    });
  }
  return rows;
}

function summarize(rows, budgets = BUDGETS) {
  return budgets.map((budget, index) => {
    const own = rows.filter((row) => row.budgets[index]);
    const count = (column, least) => own.filter((row) => row.budgets[index][column] >= least).length;
    const paid = own.filter((row) => row.payout > 0);
    const back = (column) => paid.reduce((sum, row) => sum + (row.budgets[index][column] === 6 ? row.payout : 0), 0) / (paid.reduce((sum, row) => sum + row.budgets[index][column + 1], 0) || 1);
    return { budget, pools: own.length, six: [count(0, 6), count(2, 6)], five: [count(0, 5), count(2, 5)], four: [count(0, 4), count(2, 4)], spend: [1, 3].map((column) => own.reduce((sum, row) => sum + row.budgets[index][column], 0) / (own.length || 1)), back: [back(0), back(2)] };
  });
}

async function runParallel(scope, budgets = BUDGETS) {
  const parts = await Promise.all(Array.from({ length: PARTS }, (_, part) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { splitGate: { scope, part, budgets } } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  return summarize(parts.flat(), budgets);
}

async function main() {
  const option = (name) => process.argv.find((item) => item.startsWith(`--${name}=`))?.split('=')[1];
  const budgets = option('budgets')?.split(',').map(Number).filter((value) => value > 0) || BUDGETS;
  const scopes = ['domestic', 'foreign'].filter((scope) => !option('scope') || option('scope') === scope);
  const report = {};
  for (const scope of scopes) report[scope] = await runParallel(scope, budgets);
  if (process.argv.includes('--json')) { console.log(JSON.stringify(report, null, 2)); return; }
  const pair = ([before, after], text = String) => `${text(before)} → ${text(after)}`;
  for (const scope of scopes) {
    console.log(`\n${scope === 'foreign' ? 'YABANCI' : 'YERLİ'} · ${gate.EXAM_FROM} sonrası · ${report[scope][0]?.pools ?? 0} altılı · tek kupon → parçalı kupon`);
    for (const row of report[scope]) console.log(`  ${String(row.budget).padStart(4)} TL  6/6 ${pair(row.six)} · 5/6+ ${pair(row.five)} · 4/6+ ${pair(row.four)} · harcama ${pair(row.spend, (value) => `${Math.round(value)} TL`)} · dönen ${pair(row.back, (value) => `%${Math.round(value * 100)}`)}`);
  }
}

if (!isMainThread && workerData?.splitGate) {
  const { scope, part, budgets } = workerData.splitGate;
  parentPort.postMessage(measure(poolsOf(scope, part, PARTS), budgets));
} else if (require.main === module) {
  main().catch((error) => { console.error(error); process.exitCode = 1; });
}

module.exports = { BUDGETS, poolsOf, measure, summarize, runParallel };
