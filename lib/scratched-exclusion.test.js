// v310 — (KOŞMAZ) / SCRATCHED atların kesin elenmesi. Atlar parser'da `isScratched: true`
// olarak işaretlenir; puanlama, analiz listesi ve kupon onları hiç görmez. Eküri kuralı:
// gruptan biri koşmazsa kalan at tek başına yarışır, tümü koşmazsa grup tamamen elenir.
const test = require('node:test');
const assert = require('node:assert/strict');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('./ekuri.js');
const protection = require('./coupon-protection.js');
const pipeline = require('./pipeline.js');
const edge = require('./race-edge-protection.js');
const banko = require('./banko-cap.js');

function scratchCard() {
  const lines = [
    'Bursa (6. Y.G.) Cranbourne Avustralya (YD 8)',
    'Bursa 18.12.2026 Cuma',
    'İkramiye: 545.000 TL',
    '1. Koşu 14.00 Handikap 15, 1200 Kum',
    'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | KGS | Gny | AGF | St',
    '(KOŞMAZ) 1 - MR JAMESON (AUS)',
    '2 | PAIR ALPHA | 4y | 55 | J.RIDER | 60 | 12345 | 20 | 3,20 | %20 | 2',
    '3 | (KOŞMAZ) PAIR BETA | 4y | 55 | J.RIDER | 59 | 12345 | 20 | 4,10 | %15 | 3',
    '4 | SOLO STAR | 4y | 54 | J.RIDER | 58 | 23456 | 22 | 5,00 | %12 | 4',
    '5 | (KOŞMAZ) GROUP X | 4y | 54 | J.RIDER | 58 | 23456 | 22 | 6,00 | %10 | 5',
    '6 | (KOŞMAZ) GROUP Y | 4y | 54 | J.RIDER | 58 | 23456 | 22 | 6,50 | %9 | 6',
    '[(2)PAIR ALPHA,(3)PAIR BETA] eküridir.',
    '[(5)GROUP X,(6)GROUP Y] eküridir.'
  ];
  for (let race = 2; race <= 6; race += 1) {
    lines.push(`${race}. Koşu 1${race}.00 Handikap ${1400 + race * 100} Kum`);
    lines.push('N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | KGS | Gny | AGF | St');
    for (let horse = 1; horse <= 6; horse += 1) {
      lines.push([horse, `R${race} H${horse}`, '4y', 56, 'J.RIDER', 60 - horse, `3${horse}4${horse}5${horse}`, 20 + horse,
        (2 + horse / 2).toFixed(2), `%${8 + horse * 3}`, horse].join(' | '));
    }
  }
  return lines.join('\n');
}

function livePicks(races) {
  const legs = races.map((race) => edge.protectLeg(race, pipeline.buildCouponLeg(
    race,
    ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true }))
  )));
  let picks = protection.legsToPicks(legs);
  picks = edge.applyToPicks(legs, picks);
  return banko.cap(picks);
}

test('scratched horses are flagged by the parser and never scored or coupled', () => {
  const detailed = parser.parseRacesDetailed(scratchCard());
  assert.deepEqual(detailed.blockingWarnings || [], []);
  const race = detailed.races[0];
  const byName = new Map(race.horses.map((horse) => [horse.name, horse]));

  // Dört işaret biçimi: satır başı, isim içi, ayrı sütun ve sonuç eki.
  for (const name of ['MR JAMESON (AUS)', 'PAIR BETA', 'GROUP X', 'GROUP Y']) {
    const horse = byName.get(name);
    assert.ok(horse, `${name} parser çıktısında olmalı`);
    assert.equal(horse.isScratched, true, `${name} isScratched olmalı`);
    assert.equal(horse.scratched, true, `${name} scratched olmalı`);
  }
  assert.equal(byName.get('PAIR ALPHA').isScratched, false);
  assert.equal(byName.get('SOLO STAR').isScratched, false);

  // Puanlama/analiz listesi: koşmaz atlar hiç yok.
  const scored = scoring.analyzeRace(race, { disableDynamicWeights: true });
  const scoredNames = scored.map((horse) => horse.name);
  assert.deepEqual(scoredNames.sort(), ['PAIR ALPHA', 'SOLO STAR']);

  // Eküri kuralı: yarısı koşmaz olan grup tek başına; tamamı koşmaz olan grup tamamen elenir.
  const units = ekuri.selectionUnits(scored);
  const alpha = units.find((unit) => unit.name === 'PAIR ALPHA');
  assert.ok(alpha);
  assert.equal(alpha.isCoupled, false);
  assert.deepEqual(alpha.members.map((member) => member.name), ['PAIR ALPHA']);
  assert.ok(!units.some((unit) => /GROUP X|GROUP Y/.test(unit.name)));

  // Kupon: hiçbir ayakta koşmaz at yok.
  const picks = livePicks(detailed.races);
  const couponNames = picks.flatMap((pick) => pick.ranked.slice(0, pick.count).map((unit) => unit.name));
  for (const name of ['MR JAMESON (AUS)', 'PAIR BETA', 'GROUP X', 'GROUP Y']) {
    assert.ok(!couponNames.includes(name), `${name} kuponda olmamalı`);
  }
  const planned = protection.planCoupon(picks, 1200, 1.25, {});
  assert.equal(planned.ok, true);
  assert.equal(planned.verification.ok, true);
});

test('a scratched horse never survives even when every other row is scratched', () => {
  const text = [
    '1. Koşu 14.00 Maiden, 1200 Kum',
    'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | KGS | Gny | AGF | St',
    '1 | (KOŞMAZ) ONLY ONE | 3y | 55 | J.RIDER | 50 | 1 | 20 | 3,00 | %40 | 1',
    '2 | SCRATCHED SECOND | 3y | 55 | J.RIDER | 49 | 2 | 21 | 4,00 | %30 | 2'
  ].join('\n');
  const detailed = parser.parseRacesDetailed(text);
  const race = detailed.races[0];
  assert.ok(race.horses.every((horse) => horse.isScratched === true));
  const scored = scoring.analyzeRace(race, { disableDynamicWeights: true });
  assert.equal(scored.length, 0);
});
