// Serbest dağıtım (v367, v383, lib/free-single.js): tek kupon, 6/6 ihtimali en yüksek dağılım; 300 TL'den başlayarak KURAL A.
const test = require('node:test');
const assert = require('node:assert/strict');
const value = require('../lib/value-ladder');
const free = require('../lib/free-single');
const summary = require('../lib/strategy-summary');
const flags = require('../lib/feature-flags');
const { droppedHorses } = require('../lib/coupon-ladder');
const gate = require('../scripts/blind-gate');
const { read, session } = require('./app-harness');

const OPTIONS = { mode: 'form', fullFill: true };
const FOREIGN = { ...OPTIONS, foreign: true };
// [kazanma olasılığı, AGF payı]. 1. ve 4. ayak net; 5. ayağın model lideri AGF lideri değil; 3. ve 6. ayak karışık.
const FIELDS = [
  [[0.55, 0.52], [0.25, 0.28], [0.12, 0.12], [0.08, 0.08]],
  [[0.35, 0.33], [0.30, 0.31], [0.20, 0.20], [0.10, 0.10], [0.05, 0.06]],
  [[0.17, 0.16], [0.16, 0.17], [0.15, 0.15], [0.14, 0.14], [0.13, 0.13], [0.13, 0.13], [0.12, 0.12]],
  [[0.60, 0.62], [0.25, 0.23], [0.15, 0.15]],
  [[0.58, 0.30], [0.22, 0.45], [0.12, 0.15], [0.08, 0.10]],
  [[0.18, 0.18], [0.17, 0.17], [0.17, 0.17], [0.16, 0.16], [0.16, 0.16], [0.16, 0.16]]
];
const legsOf = (fields = FIELDS) => fields.map((field, index) => ({
  no: index + 1,
  ranked: field.map(([winProbability, marketProbability], rank) => ({ number: rank + 1, name: `A${index + 1}${rank + 1}`, score: 80 - rank * 3, agf: marketProbability * 100, modelShare: winProbability, winProbability, marketProbability }))
}));
const BUDGETS = [20, 30, 50, 80, 96, 100, 120, 150, 157, 180, 200, 220, 250, 299];

const COVER = FIELDS.map((field) => { let sum = 0; return field.map(([chance]) => (sum += chance)); });
// Bütçeye sığan bütün dağılımların en yüksek 6/6 ihtimali; `least` verilirse her ayakta en az o kadar at.
function bestChance(columns, least = [1, 1, 1, 1, 1, 1]) {
  let best = 0;
  const visit = (leg, used, chance) => {
    if (used > columns) return;
    if (leg === 6) { best = Math.max(best, chance); return; }
    for (let count = least[leg]; count <= COVER[leg].length; count += 1) visit(leg + 1, used * count, chance * COVER[leg][count - 1]);
  };
  visit(0, 1, 1);
  return best;
}

test('300 TL altı: bütçeye sığan bütün dağılımların en iyisi seçilir, tutar bütçeyi aşmaz', () => {
  for (const unit of [1.25, 1]) {
    let previous = 0;
    for (const budget of BUDGETS) {
      const { ok, plan, picks, error } = free.plan(legsOf(), budget, unit, OPTIONS);
      assert.equal(ok, true, error);
      const best = bestChance(Math.floor(budget / unit + 1e-9));
      assert.ok(Math.abs(plan.sixLegProbability - best) < 1e-9, `${budget} TL ${plan.sixLegProbability} / ${best}`);
      assert.ok(plan.total <= budget + 1e-9);
      // Daha çok para hiçbir zaman daha düşük ihtimal vermez; eski kuralın altına da inilmez.
      assert.ok(best >= previous - 1e-12 && best >= value.plan(legsOf(), budget, unit, OPTIONS).plan.sixLegProbability - 1e-12, `${budget} TL`);
      previous = best;
      // Atlar sıranın başından alınır: araya ya da sona atlayan seçim yoktur.
      picks.forEach((pick, index) => assert.deepEqual(pick.ranked.map((unit) => unit.number), legsOf()[index].ranked.map((unit) => unit.number)));
      assert.equal(plan.nextStep, null, 'atların kalacağı söylenemediği için sıradaki at yazılmaz');
    }
  }
});

test('karışık ayağa tek yasağı yok: lideri belirgin, arkası dağınık ayak tek kalabilir ve kupon doğrulanır', () => {
  const fields = FIELDS.map((field, index) => (index === 2 ? [[0.4, 0.38], ...Array.from({ length: 12 }, () => [0.05, 0.05])] : index === 1 ? FIELDS[0] : index === 3 ? [[0.7, 0.68], [0.2, 0.22], [0.1, 0.1]] : field));
  const old = value.build(legsOf(fields), { ...OPTIONS, unit: 1.25 });
  assert.equal(old.flags[2], true, 'eski kuralda bu ayak kaos ayağıdır');
  const { ok, plan, picks, error } = free.plan(legsOf(fields), 100, 1.25, OPTIONS);
  assert.equal(ok, true, error);
  assert.equal(plan.counts[2], 1);
  assert.equal(picks[2].difficulty.label, 'Bütçe teki');
  assert.ok(value.plan(legsOf(fields), 100, 1.25, OPTIONS).plan.counts[2] >= 2 && plan.sixLegProbability > value.plan(legsOf(fields), 100, 1.25, OPTIONS).plan.sixLegProbability);
});

test('300 TL ve üstü, yerli: 300 TL en iyi dağılımdır, duraklar onun üstüne kurulur, bütçe artınca hiçbir at düşmez', () => {
  let previous = null;
  const stops = {};
  for (const budget of [300, 320, 375, 450, 520, 600, 750, 900, 1100, 1200, 1700, 2400, 3600, 4800, 9000]) {
    const { ok, plan, picks, ladder, error } = free.plan(legsOf(), budget, 1.25, OPTIONS);
    assert.equal(ok, true, error);
    assert.ok(ladder.freeSingle && plan.total <= budget + 1e-9, `${budget} TL`);
    if (previous) assert.deepEqual(droppedHorses(previous, picks), [], `${budget} TL: at düştü`);
    // Yazılan "sıradaki at" bir üst bütçede gerçekten eklenir.
    if (plan.nextStep) assert.equal(free.plan(legsOf(), plan.nextStep.cost, 1.25, OPTIONS).plan.counts[plan.nextStep.leg - 1], plan.nextStep.to);
    previous = picks;
    stops[budget] = plan;
  }
  assert.ok(Math.abs(stops[300].sixLegProbability - bestChance(240)) < 1e-9);
  assert.ok(Math.abs(stops[600].sixLegProbability - bestChance(480, stops[300].counts)) < 1e-9);
  assert.ok(Math.abs(stops[1200].sixLegProbability - bestChance(960, stops[600].counts)) < 1e-9);
  // Eski merdiven 20 TL'nin zorunlu teklerinden geldiği için 300 TL'de daha düşük ihtimalde kalıyordu.
  assert.ok(stops[300].sixLegProbability >= value.plan(legsOf(), 300, 1.25, OPTIONS).plan.sixLegProbability - 1e-12);
});

test('yabancıda 300 TL ve üstü, AGF’siz kart, öteki modlar ve güvenli tabanın altı: lib/value-ladder.js ile aynı kupon', () => {
  const plain = legsOf().map((leg) => ({ ...leg, ranked: leg.ranked.map(({ winProbability, marketProbability, ...horse }) => horse) }));
  for (const [legs, budget, options] of [
    [legsOf(), 300, FOREIGN], [legsOf(), 600, FOREIGN], [legsOf(), 1200, FOREIGN], [legsOf(), 15, OPTIONS], [legsOf(), 0, OPTIONS],
    [legsOf(), 150, { mode: 'standard', fullFill: true }], [legsOf(), 150, { mode: 'form', fullFill: false }], [plain, 150, OPTIONS]
  ]) {
    assert.equal(free.build(legs, budget, 1.25, options), null);
    assert.deepEqual(free.plan(legs, budget, 1.25, options), value.plan(legs, budget, 1.25, options), `${budget} TL`);
  }
  assert.ok(free.plan(legsOf(), 299, 1, FOREIGN).ladder.freeSingle, 'yabancıda 300 TL altı serbesttir');
});

test('şişkin favorili ayak tek kalmaz; girdi değişmez; aynı girdi aynı kuponu verir', () => {
  const legs = legsOf();
  legs[3].ranked[0].overbetRisk = { preventSingle: true };
  const before = structuredClone(legs);
  const first = free.plan(legs, 60, 1.25, OPTIONS);
  assert.ok(first.plan.counts[3] >= 2, first.plan.counts.join('-'));
  assert.ok(free.plan(legsOf(), 60, 1.25, OPTIONS).plan.counts[3] === 1);
  assert.deepEqual(legs, before);
  assert.deepEqual(free.plan(legs, 60, 1.25, OPTIONS), first);
  assert.ok([300, 600].every((budget) => free.plan(legs, budget, 1.25, OPTIONS).plan.counts[3] >= 2));
});

test('etiket ve gerekçe yeni kuralı söyler: "zorunlu tek" ve "en net iki ayak" yazılmaz, banko %50 AGF ister', () => {
  const { picks } = free.plan(legsOf(), 100, 1.25, OPTIONS);
  const singles = picks.filter((pick) => pick.count === 1);
  assert.ok(singles.some((pick) => pick.singleKind === 'banko') && singles.some((pick) => pick.singleKind === 'forced'));
  for (const pick of singles) {
    assert.equal(pick.singleKind === 'banko', pick.ranked[0].marketProbability >= 0.5);
    assert.equal(pick.difficulty.label, pick.singleKind === 'banko' ? 'Banko (tek at)' : 'Bütçe teki');
  }
  picks.forEach((pick, index) => {
    const text = free.legReason(summary, pick, index);
    assert.doesNotMatch(text, /Zorunlu|en net iki/);
    if (pick.singleKind === 'forced') assert.match(text, /^Bütçe teki: AGF payı %\d+.* para öteki ayaklarda 6\/6 ihtimalini daha çok artırdığı için bu ayağa tek at yazıldı\. /);
    else assert.equal(text, summary.legReason(pick, index));
  });
});

test('uygulama: 150 ve 200 TL’lik gerçek kartta kupon en iyi dağılımdır; yenileme değiştirmez, bayrak kapanınca v366 döner', async (t) => {
  assert.equal(flags.isEnabled('freeSingle'), true);
  const storage = new Map();
  const app = session(storage);
  t.after(app.close);
  await app.boot();
  const coupons = () => app.json('Object.values(lastCoupons).map((coupon) => ({ free: coupon.freeSingle, total: coupon.total, chance: coupon.sixLegProbability, picks: coupon.picks.map((pick) => pick.ranked.slice(0, pick.count).map((unit) => unit.number)) }))');
  const at = (budget) => {
    app.byId('butceInput').value = String(budget);
    app.evaluate(`saveBulletinDraft("program", { text: "", budget: "${budget}" }); renderKurguCoupons()`);
    return coupons();
  };
  await app.analyze(read('fixtures/izmir-2026-12-27-tjk-program.csv').replace('27/12/2026', '03/01/2027'));
  const [low, middle, high] = [at(150), at(200), at(300)];
  assert.equal(low.length, 2);
  low.forEach((coupon, index) => {
    assert.ok(coupon.free && middle[index].free && high[index].free && high[index].total <= 300 && high[index].chance >= middle[index].chance);
    assert.ok(coupon.total <= 150 && middle[index].total <= 200 && middle[index].chance >= coupon.chance);
  });
  const text = (id) => app.byId(id).innerHTML;
  assert.match(app.evaluate('couponRuleText(Object.values(lastCoupons)[0])'), /300 TL'den başlayarak bütçe artınca yeni at eklenir, seçili hiçbir at çıkmaz\.$/);
  at(450).forEach((coupon, index) => coupon.picks.forEach((leg, at) => assert.ok(high[index].picks[at].every((number) => leg.includes(number)), '450 TL kuponundan at düştü')));
  at(150);
  // Kural cümlesi kapalı bölümde, açılınca çizilir; metni kuran işlev doğrudan okunur.
  const rule = () => app.evaluate('couponRuleText(Object.values(lastCoupons)[0])');
  assert.match(rule(), /300 TL'nin altında para, 6\/6 ihtimali en yüksek dağılıma gider/);
  assert.doesNotMatch(`${rule()}${text('kurguCoupons')}${text('strategySummaryKurgu')}`, /Zorunlu tek|en net iki ayak|hiçbir at çıkmaz|hiçbiri düşmez|REDDEDİLDİ/);
  await app.evaluate('persistStateLocally()');
  const reopened = session(storage);
  t.after(reopened.close);
  await reopened.boot();
  reopened.evaluate('renderKurguCoupons()');
  assert.deepEqual(reopened.json('Object.values(lastCoupons).map((coupon) => coupon.picks.map((pick) => pick.ranked.slice(0, pick.count).map((unit) => unit.number)))'), low.map((coupon) => coupon.picks));
  app.evaluate('window.RaceFeatureFlags = { ...window.RaceFeatureFlags, isEnabled: ((old) => (flag) => flag !== "freeSingle" && old(flag))(window.RaceFeatureFlags.isEnabled) }');
  at(300); // aynı bütçe yeniden çizilmez
  const old = at(150);
  old.forEach((coupon, index) => assert.ok(!coupon.free && coupon.chance <= low[index].chance && coupon.picks.filter((pick) => pick.length === 1).length === 2));
  assert.match(rule(), /^En net iki ayak tek kalır/);
});

test('kör kapı canlı uygulamanın dağıtıcısını kullanır', () => {
  const source = read('scripts/blind-gate.js');
  assert.match(source, /freeSingle\.plan\(live, budget, pool\.unit, options\)/);
  assert.match(read('scripts/coupon-gate.js'), /require\('\.\.\/lib\/free-single'\)/);
  assert.ok(gate.BUDGETS.some((budget) => budget < free.UPPER_BUDGET) && gate.BUDGETS.some((budget) => budget >= free.UPPER_BUDGET));
});
