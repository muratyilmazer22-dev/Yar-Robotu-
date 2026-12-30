// DÜELLO SINAVI (yalnız Node, saf hesap). Bütün kollar aynı altılıda, her ayağa aynı sayıda at yazar: tutar aynıdır.
// Birleşik beynin haritası her hafta YALNIZ önceki haftaların düellosundan çıkar; geçmişi olmayan hafta Astra oynar.
const duel = require('./duel');
const { legRows, keyOf } = require('./exam');
const { decide } = require('./gatekeeper');
const { mcnemarExact } = require('../scripts/coupon-gate');

const covers = (units, won) => units.some((numbers) => numbers.some((number) => won.includes(number)));
const LABELS = Object.freeze({ astra: 'Astra 6.3 hattı (canlı sistem)', gemini: 'Yalnız Gemini 3.8 Flash', voltron: 'Voltron (Gemini + Yerel Beyin + Dedektif)', copy: 'Voltron, Gemini yerine yerel kopyası', unified: 'Birleşik Süper Beyin' });

// votes / copies: ayak → { triple, hidden }. Yalnız altı ayağı da cevaplanan altılılar sınava girer.
function run({ pools, budgets, folds, evidenceBefore, answers, signals, votes, copies = {} }) {
  const exam = pools.filter((pool) => pool.date >= folds[0].from && pool.legs.every((leg) => votes[keyOf(leg)]));
  if (!exam.length) return { status: 'not_measured', pools: 0, gate: decide() };
  const foldOf = (date) => folds.findLast((fold) => fold.from <= date);
  const evidence = new Map([...new Set(exam.map((pool) => foldOf(pool.date).from))].map((from) => [from, evidenceBefore(from)]));
  const copyReady = exam.every((pool) => pool.legs.every((leg) => copies[keyOf(leg)]));
  const ids = Object.keys(LABELS).filter((id) => id !== 'copy' || copyReady);
  const arms = Object.fromEntries(ids.map((id) => [id, { label: LABELS[id], budgets: [] }]));
  const picked = new Map();
  let map = null;
  let singles = null;
  const routes = {};
  for (const budget of budgets) {
    const sheets = exam.map((pool) => {
      const { from } = foldOf(pool.date);
      const legs = legRows(pool, budget).map((row, index) => {
        const leg = { ...row, units: pool.coupons[budget].units[index], win: answers[row.key]?.win ?? null, signals: signals[row.key] || {}, vote: votes[row.key] };
        const won = pool.legs[index].won;
        const top = (order) => order.slice(0, leg.count).map(([numbers]) => numbers);
        const own = { astra: top(leg.units), gemini: top(leg.units.map((unit, place) => ({ unit, place, vote: duel.votePlace(unit[0], leg.vote) })).sort((a, b) => a.vote - b.vote || a.place - b.place).map((item) => item.unit)) };
        own.voltron = duel.canJudge(leg) ? top(duel.voltronOrder(leg, evidence.get(from))) : own.astra;
        if (copyReady) own.copy = leg.win ? top(duel.voltronOrder({ ...leg, vote: copies[row.key] }, evidence.get(from))) : own.astra;
        return { leg, own, won, hit: Object.fromEntries(Object.entries(own).map(([id, units]) => [id, covers(units, won)])) };
      });
      return { pool, from, legs };
    });
    const rowOf = ({ leg, hit }) => ({ date: leg.date, city: leg.city, surface: leg.surface, type: leg.type, order: leg.order, astra: hit.astra, voltron: hit.voltron });
    const contested = sheets.flatMap((sheet) => sheet.legs.filter(({ leg }) => leg.count > 1 && leg.count < leg.field).map(rowOf));
    const maps = new Map([...evidence.keys()].map((from) => [from, duel.duelMap(contested.filter((row) => row.date < from))]));
    if (budget === 300) { map = duel.duelMap(contested); const single = sheets.flatMap((sheet) => sheet.legs.filter(({ leg }) => leg.count === 1)); singles = { legs: single.length, astra: single.filter(({ hit }) => hit.astra).length, voltron: single.filter(({ hit }) => hit.voltron).length }; }
    const totals = Object.fromEntries(ids.map((id) => [id, { hits: [0, 0, 0, 0, 0, 0, 0], legHits: 0, up: 0, down: 0, broken: 0, win6: 0, lose6: 0, win5: 0, lose5: 0 }]));
    for (const { pool, from, legs } of sheets) {
      const chosen = legs.map((row) => {
        const verdict = duel.unify(row.leg, { zones: maps.get(from), evidence: evidence.get(from) });
        row.hit.unified = covers(verdict.units, row.won);
        if (budget === 300) routes[verdict.reason] = (routes[verdict.reason] || 0) + 1;
        return new Set(verdict.units.flat());
      });
      picked.set(pool.key, [...(picked.get(pool.key) || []), chosen]);
      const base = legs.filter(({ hit }) => hit.astra).length;
      for (const id of ids) {
        const hits = legs.filter(({ hit }) => hit[id]).length;
        const total = totals[id];
        total.hits[hits] += 1; total.legHits += hits; total.up += Number(hits > base); total.down += Number(hits < base); total.broken += Number(base >= 5 && hits < 5);
        for (const count of [6, 5]) { total[`win${count}`] += Number(hits >= count && base < count); total[`lose${count}`] += Number(hits < count && base >= count); }
      }
    }
    const pair = (wins, losses) => ({ wins, losses, p: Math.round(1e4 * mcnemarExact(wins, losses)) / 1e4 });
    for (const id of ids) { const { hits, legHits, up, down, broken, win6, lose6, win5, lose5 } = totals[id]; arms[id].budgets.push({ budget, pools: exam.length, hits, legHits, up, down, broken, p6: pair(win6, lose6), p5: pair(win5, lose5) }); }
  }
  const nested = [...picked.values()].filter((tiers) => tiers.some((legs, tier) => tier && legs.some((set, index) => [...tiers[tier - 1][index]].some((number) => !set.has(number))))).length;
  const gate = decide({ budgets: arms.unified.budgets.map((row, index) => ({ ...row, system: arms.astra.budgets[index], council: row })), nested });
  return { status: 'measured', from: exam[0].date, to: exam.at(-1).date, pools: exam.length, legs: exam.length * 6, arms, map, singles, routes, nested, gate };
}

module.exports = { LABELS, run };
