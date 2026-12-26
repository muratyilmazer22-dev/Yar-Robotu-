const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const scoring = require('../scoring');
const edge = require('./race-edge-protection');
const pipeline = require('./pipeline');

const root = path.join(__dirname, '..');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/edge-2026-12-15-mixed.json'), 'utf8'));

function horse(overrides = {}) {
  return {
    number: 1,
    name: 'AT',
    age: 3,
    hp: 40,
    agf: 20,
    odds: 6,
    form: '21',
    bestTime: '1.24.00',
    s20: 14,
    daysSinceLastRace: 20,
    weight: 56,
    features: { market: 50, form: 60, weightFit: 55, s20Fit: 50, rating: 50, timeFit: 50 },
    score: 50,
    modelShare: 0.1,
    marketAgreement: 80,
    ...overrides
  };
}

function ranked(list) {
  return list.map((entry, index) => ({ ...entry, modelShare: entry.modelShare ?? 1 / list.length, score: entry.score ?? 50, modelRank: index + 1 }));
}

test('a foreign venue switches to the Gny/AGF/weight/form scoring mode', () => {
  const race = { no: 1, countryCode: 'US', type: 'Allowance', distance: 1200 };
  assert.equal(edge.isForeignRace(race), true);
  assert.equal(edge.isForeignRace({ countryCode: 'TR' }), false);
  assert.equal(edge.isForeignRace({ country: 'Türkiye' }), false);
  assert.equal(edge.isForeignScoringMode(race, ranked([horse(), horse({ number: 2 })])), true);
});

test('a domestic race whose runners carry no HP, best time or workout also switches', () => {
  const race = { no: 2, countryCode: 'TR', type: 'Maiden' };
  const thin = [1, 2, 3, 4].map((number) => horse({ number, hp: null, bestTime: '', workoutTime: '', timePace: null, features: { market: 50, form: 40 } }));
  assert.equal(edge.isForeignScoringMode(race, ranked(thin)), true);
  const data = [1, 2, 3, 4].map((number) => horse({ number, hp: 40 }));
  assert.equal(edge.isForeignScoringMode(race, ranked(data)), false);
});

test('foreign weights zero HP, time and workout and move the mass to market, form, weight and s20', () => {
  const weights = edge.foreignWeights(scoring.BASE_WEIGHTS);
  for (const key of edge.FOREIGN_REMOVED_WEIGHTS) assert.equal(weights[key], 0, `${key} sıfır olmalı`);
  const total = Object.values(weights).reduce((sum, value) => sum + value, 0);
  const sourceTotal = Object.values(scoring.BASE_WEIGHTS).reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(total - sourceTotal) < 1e-9, 'ağırlık kütlesi korunmalı');
  assert.ok(weights.market > scoring.BASE_WEIGHTS.market, 'piyasa ağırlığı artmalı');
});

test('the two lowest Gny horses are pulled into the top two and the leg cannot be a single', () => {
  const race = { no: 1, countryCode: 'US', type: 'Allowance', distance: 1200 };
  const list = ranked([
    horse({ number: 1, name: 'MODEL ONE', hp: null, bestTime: '', agf: 5, odds: 30, form: '111', features: { market: 20, form: 90, weightFit: 55, s20Fit: 50 }, score: 70, modelShare: 0.4 }),
    horse({ number: 2, name: 'MODEL TWO', hp: null, bestTime: '', agf: 6, odds: 25, form: '222', features: { market: 25, form: 85, weightFit: 55, s20Fit: 50 }, score: 68, modelShare: 0.3 }),
    horse({ number: 3, name: 'MARKET TWO', hp: null, bestTime: '', agf: 30, odds: 3.2, form: '534', features: { market: 80, form: 40, weightFit: 55, s20Fit: 50 }, score: 50, modelShare: 0.15 }),
    horse({ number: 4, name: 'MARKET ONE', hp: null, bestTime: '', agf: 40, odds: 2.2, form: '644', features: { market: 95, form: 30, weightFit: 55, s20Fit: 50 }, score: 45, modelShare: 0.15 })
  ]);
  const result = edge.protectRanking(race, list, {});
  assert.deepEqual(result.slice(0, 2).map((entry) => entry.number).sort(), [3, 4], 'en düşük Gny iki at ilk iki sırada');
  assert.equal(result.edgeProtection.foreignMode, true);
  const leg = edge.protectLeg(race, { race, ranked: result });
  assert.equal(leg.noSingle, true, 'yabancı modda ayak tek ata inmemeli');
  assert.equal(leg.foreignScoringMode, true);
  const picks = edge.applyToPicks([leg], [{ ranked: result }]);
  assert.equal(picks[0].noSingle, true);
});

test('an eküri pair sums its AGF, gains a bounded bonus and enters the coupon protection pool', () => {
  const race = { no: 8, countryCode: 'TR', type: 'Handikap 14', distance: 1300 };
  const list = ranked([
    horse({ number: 1, name: 'LEADER', agf: 20, score: 75, modelShare: 0.25 }),
    horse({ number: 2, name: 'SECOND', agf: 14, score: 68, modelShare: 0.2 }),
    horse({ number: 6, name: 'SEVDA MEVSİMİ', agf: 6, score: 58, modelShare: 0.1, couplingGroup: 'A8' }),
    horse({ number: 8, name: 'ASIL OĞUL', agf: 9, score: 60, modelShare: 0.1, couplingGroup: 'A8' })
  ]);
  const result = edge.protectRanking(race, list, {});
  const first = result.find((entry) => entry.number === 6);
  const second = result.find((entry) => entry.number === 8);
  assert.equal(first.edgeProtection.combinedAgf, 15);
  assert.equal(first.edgeProtection.ekuriBonus, 1.5);
  assert.ok(first.score > 58 && second.score > 60, 'her iki üye bonus almalı');
  assert.equal(first.mustInclude, true, 'birleşik AGF ≥ 15 eküri kupon koruma havuzuna girmeli');
  assert.equal(second.mustInclude, true);
  assert.equal(result.edgeProtection.ekuriMustInclude, 2);
});

test('a coupled pair below the combined threshold is not forced into the coupon', () => {
  const race = { no: 1, countryCode: 'TR', type: 'Handikap' };
  const list = ranked([
    horse({ number: 1, name: 'LEADER', agf: 20, score: 75 }),
    horse({ number: 2, name: 'A', agf: 4, score: 55, couplingGroup: 'X' }),
    horse({ number: 3, name: 'B', agf: 5, score: 54, couplingGroup: 'X' })
  ]);
  const result = edge.protectRanking(race, list, {});
  assert.equal(result.find((entry) => entry.number === 2).mustInclude, undefined);
  assert.equal(result.edgeProtection.ekuriBonus, 0);
});

test('two or more wins in the last six add a bounded habit bonus and keep the horse off a single', () => {
  const race = { no: 6, countryCode: 'TR', type: 'Handikap' };
  const list = ranked([
    horse({ number: 1, name: 'RIVAL', agf: 15, odds: 5, score: 62, form: '234' }),
    horse({ number: 5, name: 'SCHNELLER', agf: 12, odds: 6, score: 58, form: '611614' })
  ]);
  const result = edge.protectRanking(race, list, {});
  const target = result.find((entry) => entry.number === 5);
  assert.equal(target.edgeProtection.winHabitWins, 3);
  assert.equal(target.edgeProtection.winHabitBonus, 3.5);
  assert.ok(target.score > 58);
  const leg = edge.protectLeg(race, { race, ranked: result });
  assert.equal(leg.noSingle, true);
  assert.equal(leg.winHabitProtected.number, 5);
});

test('one win is not a habit bonus', () => {
  const race = { no: 1, countryCode: 'TR', type: 'Handikap' };
  const list = ranked([horse({ number: 1, name: 'A', form: '2314' })]);
  const result = edge.protectRanking(race, list, {});
  assert.equal(result[0].edgeProtection.winHabitWins, 1);
  assert.equal(result[0].edgeProtection.winHabitBonus, undefined);
  assert.deepEqual(result[0].edgeProtection.applied, []);
});

test('a 1-2 start favourite above 35% AGF may never be the single and asks for three picks', () => {
  const race = { no: 3, countryCode: 'TR', type: 'Handikap', distance: 1400 };
  const list = ranked([
    horse({ number: 6, name: 'HÜKÜMDAR ATLI', agf: 46, form: '1', score: 75 }),
    horse({ number: 1, name: 'KARARLI', agf: 14, form: '342315', score: 60 }),
    horse({ number: 7, name: 'ZÜMRÜTCAN', agf: 8, form: '505185', score: 56 }),
    horse({ number: 2, name: 'SEFA', agf: 9, form: '435262', score: 54 })
  ]);
  const leg = edge.protectLeg(race, { race, ranked: list });
  assert.equal(leg.noSingle, true);
  assert.equal(leg.minPicks, 3);
  assert.equal(leg.heavyFavouriteBrake.number, 6);
  const picks = edge.applyToPicks([leg], [{ ranked: list }]);
  assert.equal(picks[0].minPicks, 3);
});

test('an experienced favourite or a small AGF favourite keeps the leg single-eligible', () => {
  const race = { no: 1, countryCode: 'TR', type: 'Handikap' };
  const experienced = ranked([horse({ number: 1, name: 'A', agf: 46, form: '123456' })]);
  assert.equal(edge.protectLeg(race, { race, ranked: experienced }).heavyFavouriteBrake, undefined);
  const smallAgf = ranked([horse({ number: 1, name: 'B', agf: 20, form: '1' })]);
  assert.equal(edge.protectLeg(race, { race, ranked: smallAgf }).heavyFavouriteBrake, undefined);
});

test('a maiden two-year-old with a long break or no starts loses the rest penalty and gains pedigree weight', () => {
  const race = { no: 2, countryCode: 'TR', type: 'Maiden', distance: 1400 };
  const list = ranked([
    horse({ number: 1, name: 'READY', age: 3, score: 60, form: '21', features: { market: 50, form: 60, pedigree: 40, restFit: 65 } }),
    horse({
      number: 10,
      name: 'SILENT DEEP',
      age: 2,
      hp: null,
      bestTime: '',
      form: '',
      daysSinceLastRace: 181,
      s20: 10,
      score: 40,
      features: { market: 40, form: null, pedigree: 78, restFit: 35 }
    })
  ]);
  const result = edge.protectRanking(race, list, {});
  const target = result.find((entry) => entry.number === 10);
  // v292: restFit ağırlığı 0 olduğu için "dinlenme cezasını sil" kolu kaldırıldı; ceza zaten
  // hazır atta yok. Korunan etki sınırlı pedigri bonusu.
  assert.equal(target.edgeProtection.applied.includes('maidenRestRelief'), false);
  assert.ok(target.edgeProtection.pedigreeBonus > 0.5, 'güçlü pedigri bonus almalı');
  assert.ok(target.score > 40);
});

test('a healthy maiden with an average pedigree is left alone', () => {
  const race = { no: 1, countryCode: 'TR', type: 'Maiden' };
  const list = ranked([horse({ number: 1, name: 'OK', age: 3, form: '21', daysSinceLastRace: 20, features: { pedigree: 45, restFit: 55 } })]);
  const result = edge.protectRanking(race, list, {});
  assert.deepEqual(result[0].edgeProtection.applied, []);
});

test('enabled:false returns the exact input array (byte-identical fallback)', () => {
  const race = { no: 1, countryCode: 'US', type: 'Maiden' };
  const list = ranked([horse({ number: 1 }), horse({ number: 2 })]);
  const result = edge.protectRanking(race, list, { enabled: false });
  assert.equal(result, list);
  assert.equal(edge.protectLeg(race, { race, ranked: list }, { enabled: false }).noSingle, undefined);
});

test('the edge layer is deterministic and never mutates its input', () => {
  const race = { no: 8, countryCode: 'TR', type: 'Handikap 14' };
  const list = ranked([
    horse({ number: 1, name: 'A', agf: 20, score: 75 }),
    horse({ number: 6, name: 'B', agf: 6, score: 58, couplingGroup: 'A8' }),
    horse({ number: 8, name: 'C', agf: 9, score: 60, couplingGroup: 'A8' })
  ]);
  const snapshot = JSON.stringify(list);
  const first = edge.protectRanking(race, list, {});
  const second = edge.protectRanking(race, list, {});
  assert.equal(JSON.stringify(list), snapshot, 'girdi değişmemeli');
  assert.deepEqual(first.map((entry) => [entry.number, entry.score]), second.map((entry) => [entry.number, entry.score]));
});

test('simulation: the named horses enter the coupon on the Adana, Zia Park and Chile cards', () => {
  for (const card of fixture.cards) {
    const foreign = String(card.countryCode).toUpperCase() !== 'TR';
    const before = pipeline.runAnalysisPipeline(null, {
      races: card.races, budget: card.budget, unit: card.unit, historicalSignals: {},
      foreignContext: foreign, maidenProtection: true, raceEdgeProtection: false
    });
    const after = pipeline.runAnalysisPipeline(null, {
      races: card.races, budget: card.budget, unit: card.unit, historicalSignals: {},
      foreignContext: foreign, maidenProtection: true, raceEdgeProtection: true
    });
    assert.equal(before.ok, true, before.error);
    assert.equal(after.ok, true, after.error);
    assert.ok(Math.abs(after.plan.columns * card.unit - after.plan.total) < 0.011, `${card.key}: kolon × birim = tutar`);
    assert.ok(after.plan.total <= card.budget + 1e-9, `${card.key}: bütçe içinde`);
    const prices = new Set([1, 1.25, 1.75]);
    assert.ok(prices.has(card.unit));
  }
  const zia = fixture.cards.find((card) => card.key === 'zia-park-2026-12-14');
  const run = pipeline.runAnalysisPipeline(null, {
    races: zia.races, budget: zia.budget, unit: zia.unit, historicalSignals: {},
    foreignContext: true, maidenProtection: true, raceEdgeProtection: true
  });
  const leg = run.legs.find((entry) => entry.race.no === 1);
  const pick = run.picks[run.legs.indexOf(leg)];
  const unit = pick.ranked.find((entry) => entry.members?.some((member) => member.number === 9));
  assert.ok(unit, 'WAREISTHELUTE birleşik eküri birimi bulunmalı');
  assert.ok(pick.ranked.indexOf(unit) < pick.count, 'WAREISTHELUTE kuponda olmalı');
});

test('the live wiring loads the module before script.js and guards every call', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
  const worker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  const flags = fs.readFileSync(path.join(root, 'lib/feature-flags.js'), 'utf8');
  const pipelineSource = fs.readFileSync(path.join(root, 'lib/pipeline.js'), 'utf8');
  assert.match(html, /<script src="\/lib\/race-edge-protection\.js"><\/script>/);
  assert.ok(html.indexOf('/lib/race-edge-protection.js') < html.indexOf('/script.js'), 'modül script.js\'ten önce yüklenmeli');
  assert.match(worker, /\.\/lib\/race-edge-protection\.js/);
  assert.match(flags, /raceEdgeProtection:\s*true/);
  const chain = fs.readFileSync(path.join(root, 'lib/live-chain.js'), 'utf8');
  assert.match(chain, /edge\?\.protectRanking/);
  assert.match(chain, /edge\?\.protectLeg/);
  assert.match(chain, /edge\?\.applyToPicks/);
  assert.match(script, /guard: \(name, run, fallback\) => window\.RaceErrorBoundary\.guard\(name, run, fallback\)/);
  assert.match(script, /function edgeProtectionBadge\(horse\)/);
  assert.match(script, /function edgeProtectionMarkup\(ranked\)/);
  assert.match(pipelineSource, /edge\.protectRanking/);
  assert.match(pipelineSource, /edge\.protectLeg/);
  assert.match(pipelineSource, /edge\.applyToPicks/);
});

test('the coupon planner honours pick.minPicks without touching the model order', () => {
  const protection = require('./coupon-protection');
  const base = [1, 2, 3, 4, 5, 6].map((no) => ({
    no,
    ranked: [1, 2, 3, 4, 5].map((number) => ({ number, name: `H${number}`, score: 100 - number, modelShare: 0.2, agf: 20 - number })),
    singleEligible: false
  }));
  const braked = base.map((pick, index) => index === 0 ? { ...pick, noSingle: true, minPicks: 3 } : pick);
  const plan = protection.planCoupon(braked, 600, 1.25, 'auto', {});
  assert.equal(plan.ok, true, plan.error);
  assert.ok(plan.plan.counts[0] >= 3, `ilk ayak ${plan.plan.counts[0]} seçim (en az 3 olmalı)`);
  assert.ok(plan.plan.counts[0] <= 5);
});

test('all edge bonuses share the single 8-point cap', () => {
  const race = { no: 1, countryCode: 'TR', type: 'Handikap', distance: 1200, surface: 'Kum', horses: [] };
  const target = horse({ number: 1, form: '111', pedigreeSignals: { points: 6, labels: ['Nick'] } });
  const out = edge.protectRanking(race, ranked([target]), {});
  assert.equal(out[0].edgeProtection.bonus, edge.MAX_BONUS);
  assert.ok(out[0].score <= 58, 'score may rise by no more than the edge cap');
});
