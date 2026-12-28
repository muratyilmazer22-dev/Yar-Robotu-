'use strict';
// v358.1 — "KİLİDİ AÇ" onayıyla dondurulmuş dosyalarda kapatılan açıklar. Her test eski davranışta kırmızıdır.
const test = require('node:test');
const assert = require('node:assert/strict');
const scoring = require('../scoring');
const masterGate = require('../lib/master-audit-gate');
const storage = require('../lib/learning-storage');

const field = (extra = () => ({})) => Array.from({ length: 12 }, (_, index) => ({
  number: index + 1, name: `AT ${index + 1}`, agf: 20 - index, form: '3452', weight: 57, hp: 60, startStall: index + 1, ...extra(index + 1)
}));
const byNumber = (ranked, number) => ranked.find((horse) => horse.number === number);

test('scoring: null yazılmış uyum ile hiç yazılmamış uyum aynı dış kulvar cezasını alır', () => {
  const score = (extra) => byNumber(scoring.analyzeRace({ distance: 2100, horses: field(extra) }), 12).features.drawFit;
  assert.equal(score(() => ({ distanceFit: null, trackFit: null })), score(() => ({})));
  assert.ok(score(() => ({ distanceFit: 40, trackFit: 40 })) < score(() => ({})), 'ölçülmüş uyumda tam ceza sürer');
});

test('scoring: hızı bilinmeyen ata 0 hız yazılmaz ve saha ölçeği bozulmaz', () => {
  const ranked = scoring.analyzeRace({ distance: 1400, horses: field((number) => ({ speed: number === 1 ? null : 50 + number })) });
  assert.equal(byNumber(ranked, 1).features.speed, null);
  assert.equal(byNumber(ranked, 2).features.speed, 0, 'ölçülen en yavaş at ölçeğin tabanıdır');
  assert.equal(byNumber(ranked, 12).features.speed, 100);
  const none = scoring.analyzeRace({ distance: 1400, horses: field(() => ({ speed: null })) });
  assert.ok(none.every((horse) => horse.features.speed === null), 'hiç hız yoksa herkese 50 uydurulmaz');
});

test('scoring: ilk koşusundaki atın taban puanı ölçülmeyen ölçütle aşağı çekilmez, start sayısı bilinmeyene verilmez', () => {
  const run = (startStarts) => byNumber(scoring.analyzeRace({ distance: 1400, horses: field((number) => (number === 1 ? { form: '', startStarts, startFallbackScore: null, pedigreeFit: null, jockeyFit: null } : {})) }), 1).debutBaseBonus;
  assert.ok(run(0) > 0, 'AGF lideri ilk start atı bonusunu alır');
  assert.equal(run(null), 0, 'start sayısı bilinmiyorsa "ilk start" denmez');
});

const leg = (units, extra = {}) => ({ no: 1, raceType: 'Maiden', ranked: units, ...extra });
const audit = (picks, counts, options = {}) => masterGate.evaluate({ picks, plan: { counts }, budget: 100, unit: 1.25, ...options });

test('son onay: startStarts null olsa da altı koşusu olan galibiyetsiz Maiden lideri tek bırakılınca bildirilir', () => {
  const units = [{ number: 1, agf: 40, form: 'K0K0K8K0K9K0', startStarts: null }, { number: 2, agf: 20, form: '12' }];
  assert.ok(audit([leg(units)], [1]).failures.some((failure) => failure.code === 'MAIDEN_SINGLE'));
  units[0].startStarts = 2;
  assert.ok(audit([leg(units)], [1]).failures.some((failure) => failure.code === 'MAIDEN_SINGLE'), 'canlıdaki startStarts 0 hanelerini saymaz');
  units[0].form = 'K1K0K8K0K9K0';
  assert.ok(!audit([leg(units)], [1]).failures.some((failure) => failure.code === 'MAIDEN_SINGLE'), 'galibiyeti olan tek kalabilir');
});

test('son onay: yazılmamış KGS 0 gün sayılmaz, uzun ara riski görünür', () => {
  const units = [{ number: 1, agf: 10, form: '1234', daysSinceLastRace: null, kgs: masterGate.KGS_RISK + 10 }, { number: 2, agf: 30, form: '1234' }];
  assert.ok(audit([leg(units, { raceType: 'Handikap' })], [2]).failures.some((failure) => failure.code === 'NARROW_KGS_RISK'));
});

test('son onay: bütün sahalar yazılmışken bütçe uyarısı gerçek nedeni söyler', () => {
  const units = [{ number: 1, agf: 40, form: '12' }, { number: 2, agf: 20, form: '12' }];
  const full = audit([leg(units)], [2]);
  assert.match(full.warnings.join(' '), /Tüm ayaklar tam sahada/);
  assert.equal(full.warnings.length, 1);
  assert.match(audit([leg(units)], [1]).warnings.join(' '), /altında/);
});

test('öğrenme hafızası: işlem kota yüzünden geri alınırsa "kaydedildi" denmez', async () => {
  const fakeDb = (outcome) => ({
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = { transaction() {
          const transaction = { error: null, objectStore: () => ({ put() {
            const put = { result: 'state' };
            queueMicrotask(() => {
              put.onsuccess?.();
              setTimeout(() => {
                if (outcome === 'abort') { transaction.error = new Error('QuotaExceededError'); transaction.onabort?.(); } else transaction.oncomplete?.();
              }, 0);
            });
            return put;
          } }) };
          return transaction;
        } };
        request.onsuccess();
      });
      return request;
    }
  });
  assert.equal(await storage.createIndexedDbAdapter({ indexedDB: fakeDb('complete') }).set('state', {}), true);
  await assert.rejects(storage.createIndexedDbAdapter({ indexedDB: fakeDb('abort') }).set('state', {}), /Quota/);
});
