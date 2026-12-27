// v352.3 — Üç düzeltme: yabancı küçük bütçe kuponu, PAS GEÇ uyarısının ölçütü, etkisiz pist kuralı.
const test = require('node:test');
const assert = require('node:assert/strict');
const ladder = require('../lib/coupon-ladder');
const kasa = require('../lib/v345-kasa-guard');
const foreignEngine = require('../lib/foreign-engine');
const { BASE_WEIGHTS } = require('../scoring');

// 17 Kasım 2026 Zia Park altılısının saha büyüklükleri: 3 atlı ayaklar "HEPSİ" kuralına girer.
const FIELDS = [3, 6, 4, 8, 3, 7];

function foreignPicks(fields = FIELDS) {
  return fields.map((size, leg) => ({
    no: leg + 1,
    raceType: 'ŞARTLI',
    distance: 1200,
    surface: 'Kum',
    noSingle: true,
    minPicks: Math.min(size, 4),
    ranked: Array.from({ length: size }, (_, index) => ({
      number: index + 1, name: `AT${leg + 1}-${index + 1}`, score: 80 - index * 5, agf: 30 - index * 3 + (index === 0 ? leg : 0), coverage: 80, independentCoverage: 80
    }))
  }));
}

const planFor = (budget, fullFill = true) => ladder.plan(foreignPicks(), budget, 1, { mode: 'form', fullFill, foreign: true });

test('yabancı kartta güvenli tabanı karşılayan her bütçe kupon verir; hiçbir ayak tek atta kalmaz', () => {
  for (const fullFill of [true, false]) {
    for (let budget = 64; budget <= 400; budget += 1) {
      const planned = planFor(budget, fullFill);
      assert.equal(planned.ok, true, `${budget} TL: ${planned.error}`);
      assert.equal(planned.economy, false, `${budget} TL ekonomik sayılmamalı`);
      assert.ok(planned.picks.every((pick) => pick.count >= 2), `${budget} TL: ${planned.picks.map((pick) => pick.count)}`);
      assert.ok(planned.plan.total <= budget);
    }
  }
});

test('KURAL A: düzeltmeden sonra da bütçe artınca yabancı kuponda at düşmez', () => {
  let previous = planFor(10);
  for (let budget = 11; budget <= 1500; budget += 1) {
    const next = planFor(budget);
    assert.equal(next.ok, true, `${budget} TL: ${next.error}`);
    assert.deepEqual(ladder.droppedHorses(previous.picks, next.picks), [], `${budget} TL`);
    previous = next;
  }
});

test('N-1 → HEPSİ kuralı sürer: yeterli bütçede 3 atlı ayakta tek at dışarıda kalmaz', () => {
  const planned = planFor(200);
  assert.deepEqual([planned.picks[0].count, planned.picks[4].count], [3, 3]);
  assert.equal(planned.picks[0].foreignAll, true);
});

const leg = (...agf) => ({ count: 2, noSingle: true, ranked: agf.map((value, index) => ({ number: index + 1, agf: value })) });
const wide = () => leg(25, 25, 25, 25);
const clear = () => leg(45, 30, 15, 10);

test('PAS GEÇ: tek at yasağı ve göreli kaos bayrağı, AGF si net olan ayağı riskli yapmaz', () => {
  assert.equal(kasa.riskKindOf({ ...clear(), chaosLeg: true }), null);
  assert.equal(kasa.riskKindOf(wide()), 'kaos');
  assert.equal(kasa.evaluate([clear(), clear(), clear(), clear(), clear(), clear()]).noBet, false);
  assert.equal(kasa.evaluate([wide(), wide(), wide(), clear(), clear(), clear()]).noBet, false, '3 dağınık ayak yetmez');
  assert.equal(kasa.evaluate([wide(), wide(), wide(), wide(), clear(), clear()]).noBet, true);
  assert.equal(kasa.riskKindOf({ noSingle: true, ranked: [{ number: 1 }, { number: 2 }] }), 'yüksek risk', 'AGF yoksa eski ölçüt');
});

test('PAS GEÇ: iki altılının ayakları toplanmaz; uyarı ilgili altılıyı söyler', () => {
  const three = [wide(), wide(), wide(), clear(), clear(), clear()];
  assert.equal(kasa.evaluatePools([{ ordinal: 1, picks: three }, { ordinal: 2, picks: three }]), null);
  const four = [clear(), wide(), wide(), clear(), wide(), wide()];
  const result = kasa.evaluatePools([{ ordinal: 1, picks: three }, { ordinal: 2, picks: four }, { error: 'kupon yok' }, null]);
  assert.deepEqual(result.pools.map((pool) => [pool.ordinal, pool.chaosLegs.map((entry) => entry.leg)]), [[2, [2, 3, 5, 6]]]);
  assert.match(result.detail, /4\+ dağınık ayak/);
});

test('yabancı pist türü puan vermez; kulvar kuralı aynen çalışır', () => {
  const horse = (startStall) => ({ name: 'X', startStall, agf: 20, odds: 8, handicapPoints: 60, features: { market: 50, form: 50 } });
  const score = (stall, surface, distance = 1200) => foreignEngine.scoreHorse(horse(stall), BASE_WEIGHTS, { surface, distance });
  for (const surface of ['Sentetik', 'Tapeta', 'Off Turf']) assert.equal(score(9, surface).score, score(9, 'Kum').score);
  assert.ok(score(4, 'Kum').reasons.includes('kulvar-balanced'));
  assert.ok(score(12, 'Kum').reasons.includes('kulvar-dis-11+'));
  assert.equal(score(4, 'Kum').score - score(9, 'Kum').score, 1);
  assert.equal(score(12, 'Kum').score - score(9, 'Kum').score, -2);
});
