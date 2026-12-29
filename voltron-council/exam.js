// RÖNTGEN + KÖR YARIŞ (yalnız Node, saf hesap). Konsey her haftayı YALNIZ önceki günlerden öğrendiği bölge haritası,
// işaret kanıtı ve beyin katsayısıyla çözer. Canlı kupon ile konsey kuponu aynı altılılarda, aynı tutarla yarışır.
const council = require('./council');
const { decide } = require('./gatekeeper');
const { mcnemarExact } = require('../scripts/coupon-gate');

const MIN_MASS = 50;
const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
const keyOf = (leg) => `${leg.date}|${leg.city}|${leg.no}`;
const covers = (units, won) => units.some((numbers) => numbers.some((number) => won.includes(number)));

// Kuponun ayakları: isabet ve AGF'nin beklediği isabet.
function legRows(pool, budget) {
  const { counts, units } = pool.coupons[budget];
  return pool.legs.map((leg, index) => {
    const mass = units[index].reduce((sum, unit) => sum + unit[1], 0);
    const inside = units[index].slice(0, counts[index]);
    return {
      key: keyOf(leg), date: leg.date, city: leg.city, no: leg.no, surface: leg.surface, type: leg.type, order: index + 1, count: counts[index], field: units[index].length,
      hit: covers(inside.map((unit) => unit[0]), leg.won), expected: mass >= MIN_MASS ? inside.reduce((sum, unit) => sum + unit[1], 0) / mass : null,
      // Kazananın kupon sırasındaki yeri (1 = ilk yazılan).
      place: units[index].findIndex(([numbers]) => numbers.some((number) => leg.won.includes(number))) + 1
    };
  });
}
const known = (rows) => rows.filter((row) => row.expected !== null);

// ---------------------------------------------------------------- röntgen
// 5/6 kalan kuponlarda yatan tek ayak. `share`: yatanlar içindeki payı, `base`: bütün ayaklar içindeki payı.
function lastLeg(pools, budget) {
  const all = [];
  const dead = [];
  for (const pool of pools) {
    const rows = legRows(pool, budget);
    all.push(...rows);
    if (rows.filter((row) => row.hit).length === 5) dead.push(rows.find((row) => !row.hit));
  }
  const traits = Object.entries(council.TRAITS).map(([key, label]) => {
    const groups = new Map();
    for (const row of all) { const group = groups.get(row[key]) || { name: row[key], legs: 0, dead: 0 }; group.legs += 1; groups.set(row[key], group); }
    for (const row of dead) groups.get(row[key]).dead += 1;
    return { key, label, groups: [...groups.values()].filter((group) => group.name).map((group) => {
      const base = group.legs / all.length;
      const deviation = Math.sqrt(dead.length * base * (1 - base));
      return { ...group, share: round((100 * group.dead) / dead.length), base: round(100 * base), z: deviation ? round((group.dead - dead.length * base) / deviation, 2) : null };
    }).sort((a, b) => b.dead - a.dead) };
  });
  const count = (test) => dead.filter(test).length;
  return {
    pools: pools.length, five: dead.length, traits,
    single: count((row) => row.count === 1), next: count((row) => row.place === row.count + 1), second: count((row) => row.place === row.count + 2), later: count((row) => row.place > row.count + 2 || row.place === 0)
  };
}

const xray = (pools, budget) => ({ map: council.zoneMap(known(pools.flatMap((pool) => legRows(pool, budget)))), last: lastLeg(pools, budget) });

// ---------------------------------------------------------------- yarış
// arms: konsey ve kıyas kolları. Yalnız `council` karara girer.
const ARMS = Object.freeze({
  council: { label: 'Voltron Konseyi', options: {} },
  noDetective: { label: 'Dedektif onayı aranmasa', options: { detective: false } },
  everywhere: { label: 'Bütün ayaklarda (bölge aranmasa)', options: { zones: false } },
  hunter: { label: "Zayıf ayakta X-C-V: 4-6'nın gizli adayı zorla", hunter: true }
});

// Beynin gizli adayı, zayıf bölgede ve tek olmayan ayakta kuponun en zayıf atının yerine kanıt aranmadan yazılır.
function hunt(leg, map, hidden) {
  const { grade } = council.gradeOf(leg, map);
  if (grade !== 'weak' || leg.count < 2 || !leg.win || !hidden) return null;
  const into = leg.units.slice(leg.count).find(([numbers]) => numbers.includes(hidden));
  if (!into) return null;
  const chance = ([numbers]) => numbers.reduce((sum, number) => sum + (leg.win[number] || 0), 0);
  return { out: leg.units.slice(0, leg.count).reduce((low, unit) => (chance(unit) <= chance(low) ? unit : low))[0], into: into[0] };
}

// folds: [{ from, to }] · evidenceBefore(gün) → { plus, risk } · answers: ayak → { win, hidden } · signals: ayak → { at: [id…] }
function race({ pools, budgets, folds, evidenceBefore, answers, signals }) {
  const exam = pools.filter((pool) => pool.date >= folds[0].from);
  const evidence = new Map(folds.map((fold) => [fold.from, evidenceBefore(fold.from)]));
  const arms = Object.fromEntries(Object.entries(ARMS).map(([id, arm]) => [id, { label: arm.label, swaps: 0, budgets: [] }]));
  const picked = new Map();
  const moves = [];
  const reasons = {};
  for (const budget of budgets) {
    const maps = new Map(folds.map((fold) => [fold.from, council.zoneMap(known(pools.filter((pool) => pool.date < fold.from).flatMap((pool) => legRows(pool, budget))))]));
    const sheet = () => ({ hits: [0, 0, 0, 0, 0, 0, 0], legHits: 0 });
    const system = sheet();
    const scores = Object.fromEntries(Object.keys(ARMS).map((id) => [id, { ...sheet(), up: 0, down: 0, broken: 0, win6: 0, lose6: 0, win5: 0, lose5: 0 }]));
    for (const pool of exam) {
      const fold = folds.findLast((item) => item.from <= pool.date);
      const map = maps.get(fold.from);
      const rows = legRows(pool, budget);
      const base = rows.filter((row) => row.hit).length;
      system.hits[base] += 1;
      system.legHits += base;
      const legs = rows.map((row, index) => ({ ...row, units: pool.coupons[budget].units[index], win: answers[row.key]?.win ?? null, signals: signals[row.key] || {} }));
      for (const [id, arm] of Object.entries(ARMS)) {
        let hits = 0;
        const chosen = legs.map((leg, index) => {
          const verdict = arm.hunter ? { swap: hunt(leg, map, answers[leg.key]?.hidden) } : council.judge(leg, { map, evidence: evidence.get(fold.from) }, arm.options);
          const units = council.applySwap(leg, verdict.swap);
          const hit = covers(units, pool.legs[index].won);
          hits += Number(hit);
          if (id === 'council' && budget === 300) reasons[verdict.reason] = (reasons[verdict.reason] || 0) + 1;
          if (verdict.swap) {
            arms[id].swaps += 1;
            if (id === 'council' && budget === 300) moves.push({ date: leg.date, city: leg.city, no: leg.no, type: leg.type, surface: leg.surface, order: leg.order, ...verdict.swap, result: hit === leg.hit ? 'same' : hit ? 'gained' : 'lost', from: base });
          }
          return units;
        });
        const score = scores[id];
        score.hits[hits] += 1;
        score.legHits += hits;
        if (hits > base) score.up += 1;
        if (hits < base) score.down += 1;
        if (base >= 5 && hits < 5) score.broken += 1;
        for (const count of [6, 5]) { if (hits >= count && base < count) score[`win${count}`] += 1; if (hits < count && base >= count) score[`lose${count}`] += 1; }
        if (id === 'council') { const key = pool.key; picked.set(key, [...(picked.get(key) || []), chosen.map((units) => new Set(units.flat()))]); }
      }
    }
    for (const [id, { up, down, broken, win6, lose6, win5, lose5, ...score }] of Object.entries(scores)) {
      const pair = (wins, losses) => ({ wins, losses, p: round(mcnemarExact(wins, losses), 4) });
      arms[id].budgets.push({ budget, pools: exam.length, system, council: score, up, down, broken, p6: pair(win6, lose6), p5: pair(win5, lose5) });
    }
  }
  const nested = [...picked.values()].filter((tiers) => tiers.some((legs, tier) => tier && legs.some((set, index) => [...tiers[tier - 1][index]].some((number) => !set.has(number))))).length;
  return { from: folds[0].from, to: exam.at(-1).date, pools: exam.length, arms, moves, reasons, nested, gate: decide({ budgets: arms.council.budgets, nested }) };
}

// Beyin 5/6 kuponun yatan ayağını kapatabilir miydi? Aynı hamle tutan ayakta neyi bozardı?
// hamle: kupondaki en zayıf at → dışarıda en çok kazanan at (kanıt ve bölge aranmadan).
function rescue(pools, budget, answers) {
  const groups = {};
  const totals = { five: 0, saved: 0, broken: 0, single: 0 };
  for (const pool of pools) {
    const rows = legRows(pool, budget);
    if (rows.filter((row) => row.hit).length !== 5) continue;
    totals.five += 1;
    rows.forEach((row, index) => {
      const win = answers[row.key]?.win;
      const units = pool.coupons[budget].units[index];
      if (!win || row.count >= units.length) return;
      if (row.count === 1) { if (!row.hit) totals.single += 1; return; }
      const chance = ([numbers]) => numbers.reduce((sum, number) => sum + (win[number] || 0), 0);
      const out = units.slice(0, row.count).reduce((low, unit) => (chance(unit) <= chance(low) ? unit : low));
      const into = units.slice(row.count).reduce((top, unit) => (chance(unit) > chance(top) ? unit : top));
      const group = groups[row.type] ||= { name: row.type, dead: 0, saved: 0, hit: 0, broken: 0 };
      const won = pool.legs[index].won;
      if (!row.hit) { group.dead += 1; if (covers([into[0]], won)) { group.saved += 1; totals.saved += 1; } } else { group.hit += 1; if (covers([out[0]], won) && !covers([into[0]], won)) { group.broken += 1; totals.broken += 1; } }
    });
  }
  return { ...totals, types: Object.values(groups).sort((a, b) => b.dead - a.dead) };
}

module.exports = { ARMS, keyOf, legRows, lastLeg, xray, race, rescue };
