// v324.0 — RACE_TYPE_LOCK + AGF_SHIELD + BUDGET_FLOW_LOCK (danışma) regresyon testi.
// Tek (banko) yalnız Grup 1-3 / Açık / KV 6-9 / Şartlı 2-5 ve Maiden istisnasında serbesttir.
const test = require('node:test');
const assert = require('node:assert/strict');
const lock = require('../lib/race-type-lock');
const protection = require('../lib/coupon-protection');

test('RACE_TYPE_LOCK sınıflandırma: izinli ve yasaklı türler', () => {
  assert.equal(lock.classify({ type: 'GRUP 3' }).allowed, true);
  assert.equal(lock.classify({ type: 'KV-7' }).allowed, true);
  assert.equal(lock.classify({ type: 'ŞARTLI 4' }).allowed, true);
  assert.equal(lock.classify({ type: 'AÇIK' }).allowed, true);
  assert.equal(lock.classify({ type: 'HANDİKAP 15' }).allowed, false);
  assert.equal(lock.classify({ type: 'SATIŞ 2' }).allowed, false);
  assert.equal(lock.classify({ type: 'ŞARTLI 19' }).allowed, false);
  assert.equal(lock.classify({ type: 'MAIDEN' }).allowed, false);
  assert.equal(lock.classify({ type: 'BİLİNMEYEN' }).known, false);
  assert.equal(lock.classify({ type: 'BİLİNMEYEN' }).allowed, true);
});

test('RACE_TYPE_LOCK Maiden istisnası: AGF %55+ ve açık ara fark varsa tek serbest', () => {
  const ranked = [
    { number: 1, name: 'FAVORİ', agf: 60, score: 80, bestTime: '1.24.15' },
    { number: 2, name: 'RAKİP', agf: 12, score: 62, bestTime: '1.25.40' }
  ];
  const allowed = lock.lockForRace({ type: 'MAIDEN' }, ranked);
  assert.equal(allowed.singleAllowed, true);
  assert.match(allowed.reason, /Maiden istisnası/);
  const blocked = lock.lockForRace({ type: 'MAIDEN' }, [
    { number: 1, name: 'FAVORİ', agf: 40, score: 70 },
    { number: 2, name: 'RAKİP', agf: 30, score: 68 }
  ]);
  assert.equal(blocked.singleAllowed, false);
  assert.match(blocked.reason, /kesin banko yasağı/);
});

test('RACE_TYPE_LOCK yasaklı ayağın birimlerine preventSingle yazar, girdiyi değiştirmez', () => {
  const leg = {
    race: { type: 'HANDİKAP 15' },
    ranked: [{ number: 1, agf: 40 }, { number: 2, agf: 20 }]
  };
  const before = JSON.stringify(leg);
  const [annotated] = lock.annotateLegs([leg]);
  assert.equal(JSON.stringify(leg), before, 'girdi değişmemeli');
  assert.ok(annotated.ranked.every((unit) => unit.preventSingle === true));
  assert.equal(annotated.raceTypeLock.singleAllowed, false);
  const [allowedLeg] = lock.annotateLegs([{ race: { type: 'KV-7' }, ranked: [{ number: 1, agf: 40 }] }]);
  assert.equal(allowedLeg.ranked[0].preventSingle, undefined);
  assert.equal(allowedLeg.raceTypeLock.singleAllowed, true);
});

test('RACE_TYPE_LOCK çekirdeğe bağlanır: preventSingle noSingle üretir ve tek tabanı 2 yapar', () => {
  const legs = [{
    race: { no: 1, type: 'SATIŞ 2', raceType: 'SATIŞ 2' },
    ranked: [
      { number: 1, name: 'A', agf: 50, score: 70 },
      { number: 2, name: 'B', agf: 20, score: 60 }
    ]
  }];
  const [annotated] = lock.annotateLegs(legs);
  const picks = protection.legsToPicks([annotated]);
  assert.equal(picks[0].noSingle, true);
  assert.equal(picks[0].singleEligible, false);
  assert.ok(protection.singleFloorOf(picks[0], false) >= 2);
});

test('AGF_SHIELD model liderini korur ve AGF %35+ favoriyi 2. sıraya çeker', () => {
  const leg = {
    race: { type: 'KV-7' },
    ranked: [
      { number: 1, name: 'MODEL LİDERİ', agf: 8, score: 70 },
      { number: 2, name: 'İKİNCİ', agf: 12, score: 64 },
      { number: 3, name: 'AGF FAVORİSİ', agf: 42, score: 58 },
      { number: 4, name: 'DÖRDÜNCÜ', agf: 6, score: 50 }
    ]
  };
  const [annotated] = lock.annotateLegs([leg]);
  assert.equal(annotated.ranked[0].number, 1, 'model lideri asla düşmez');
  assert.equal(annotated.ranked[1].number, 3, 'AGF favorisi 2. sıraya alınır');
  assert.equal(annotated.ranked[1].mustInclude, true);
  assert.equal(annotated.agfShield.number, 3);
});

test('AGF_SHIELD AGF %35+ favoriyi raporlar', () => {
  const shield = lock.agfShieldOf([{ number: 4, name: 'FAVORİ', agf: 41 }, { number: 5, name: 'X', agf: 12 }]);
  assert.equal(shield.number, 4);
  assert.equal(shield.agf, 41);
  assert.equal(lock.agfShieldOf([{ number: 1, agf: 20 }]), null);
});

test('rapor koşu türü, ortalama HP ve tek durumunu yazar', () => {
  const report = lock.report({
    race: { type: 'HANDİKAP 15' },
    ranked: [{ number: 1, handicapPoints: 70, agf: 36 }, { number: 2, handicapPoints: 60, agf: 10 }]
  });
  assert.match(report.label, /Handikap 15/);
  assert.match(report.label, /Ort\. HP 65/);
  assert.match(report.label, /Tek \(banko\) yasak/);
  assert.match(report.detail, /AGF %36\.0 favorisi #1/);
});

test('RACE_TYPE_LOCK deterministiktir', () => {
  const leg = { race: { type: 'MAIDEN' }, ranked: [{ number: 1, agf: 40, score: 70 }, { number: 2, agf: 30, score: 68 }] };
  const first = lock.annotateLegs([leg]);
  const second = lock.annotateLegs([leg]);
  assert.deepEqual(first, second);
});
