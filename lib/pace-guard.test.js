const test = require('node:test');
const assert = require('node:assert');
const scoring = require('../scoring.js');

const horse = (number, runningStyle, styleConfidence) => ({ number, runningStyle, styleConfidence });

test('tempo bonusu stil verisi olmadan uygulanmaz', () => {
  const pace = scoring.detectPaceScenario({}, [{ number: 1 }, { number: 2 }, { number: 3 }]);
  assert.equal(pace.scenario, 'balanced');
  assert.deepEqual(pace.bonusHorseNumbers, []);
  assert.equal(pace.coverage, 0);
});

test('tek atin stili bilinse bile senaryo tetiklenmez (kapsam esigi)', () => {
  const field = [horse(1, 'lider'), ...Array.from({ length: 11 }, (_, i) => ({ number: i + 2 }))];
  const pace = scoring.detectPaceScenario({}, field);
  assert.ok(pace.coverage < scoring.MIN_STYLE_COVERAGE);
  assert.equal(pace.scenario, 'balanced');
  assert.deepEqual(pace.bonusHorseNumbers, []);
});

test('kapsam esigi gecilince iki kacak sert tempo uretir ve kapaniscilar bonus alir', () => {
  const field = [
    horse(1, 'lider'), horse(2, 'lider'),
    horse(3, 'takip'), horse(4, 'takip'), horse(5, 'takip'),
    horse(6, 'closer'), horse(7, 'closer'), horse(8, 'closer'), horse(9, 'closer'), horse(10, 'closer')
  ];
  const pace = scoring.detectPaceScenario({}, field);
  assert.equal(pace.coverage, 1);
  assert.equal(pace.scenario, 'high');
  assert.equal(pace.frontCount, 2);
  assert.deepEqual(pace.bonusHorseNumbers.sort((a, b) => a - b), [6, 7, 8, 9, 10]);
});

test('takipci (presser) ne kacak ne kapanisci sayilir', () => {
  const field = [horse(1, 'lider'), ...Array.from({ length: 9 }, (_, i) => horse(i + 2, 'takip'))];
  const pace = scoring.detectPaceScenario({}, field);
  assert.equal(pace.coverage, 1);
  assert.equal(pace.frontCount, 1);
  assert.equal(pace.scenario, 'low');
  assert.deepEqual(pace.bonusHorseNumbers, [1]);
});

test('dusuk guvenli stil goz ardi edilir', () => {
  const field = [
    horse(1, 'lider', 0.2), horse(2, 'lider', 0.2),
    ...Array.from({ length: 8 }, (_, i) => horse(i + 3, 'takip', 1))
  ];
  const pace = scoring.detectPaceScenario({}, field);
  assert.equal(pace.frontCount, 0);
  assert.equal(pace.scenario, 'low');
  assert.deepEqual(pace.bonusHorseNumbers, []);
});

test('acik "dengeli" istegi her zaman balanced doner', () => {
  const field = Array.from({ length: 10 }, (_, i) => horse(i + 1, i < 4 ? 'lider' : 'takip'));
  const pace = scoring.detectPaceScenario({ paceScenario: 'dengeli' }, field);
  assert.equal(pace.scenario, 'balanced');
  assert.deepEqual(pace.bonusHorseNumbers, []);
});

test('esikler sabittir: kapsam 0.6, guven 0.6', () => {
  assert.equal(scoring.MIN_STYLE_COVERAGE, 0.6);
  assert.equal(scoring.MIN_STYLE_CONFIDENCE, 0.6);
});
