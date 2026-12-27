// v355.0 — değer merdiveni: aynı parayla daha çok kapsam. Sıra AGF'nin, tek kararı robotun; bütçe artınca at düşmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = require('../lib/coupon-ladder');
const value = require('../lib/value-ladder');
const chain = require('../lib/live-chain');
const foreignEngine = require('../lib/foreign-engine');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const OPTIONS = { mode: 'form', fullFill: true };
// Dizinin sırası robotun sırasıdır; sayılar AGF'dir. 1. ve 4. ayakta lider AGF'nin yarısından çoğunu taşır.
const FIELDS = [[55, 20, 15, 10], [16, 24, 25, 20, 15], [30, 10, 20, 15, 25], [62, 18, 20], [15, 30, 20, 35], [18, 21, 20, 19, 22]];
const legsOf = (fields = FIELDS) => chain.decideSingles(fields.map((agfs, index) => ({
  no: index + 1,
  ranked: agfs.map((agf, rank) => ({ number: rank + 1, name: `A${index + 1}${rank + 1}`, agf, score: 80 - rank * 3, modelShare: 0.4 - rank * 0.05 }))
})));
const chosen = (planned) => planned.picks.map((pick) => pick.ranked.slice(0, pick.count).map((unit) => unit.number));

test('tek yazılan ayakta robotun lideri durur, öteki ayaklar AGF sırasıyla genişler', () => {
  const planned = value.plan(legsOf(), 300, 1.25, OPTIONS);
  assert.equal(planned.ok, true, planned.error);
  assert.equal(planned.ladder.valueOrder, true);
  const picks = chosen(planned);
  assert.deepEqual([picks[0], picks[3]], [[1], [1]]);
  [1, 2, 4, 5].forEach((leg) => {
    const agfs = FIELDS[leg];
    const market = agfs.map((agf, index) => index + 1).sort((a, b) => agfs[b - 1] - agfs[a - 1]);
    assert.ok(picks[leg].length >= 2, `${leg + 1}. ayak`);
    assert.deepEqual(picks[leg], market.slice(0, picks[leg].length));
  });
});

test('KURAL A: 10–20.000 TL arasında hiçbir at düşmez, bütçe aşılmaz; tek ayak en son açılır', () => {
  for (const foreign of [false, true]) {
    let previous = null;
    for (let budget = 10; budget <= 20000; budget = Math.ceil(budget * 1.15)) {
      const legs = foreign ? foreignEngine.applyToPicks([], legsOf(), {}) : legsOf();
      const planned = value.plan(legs, budget, foreign ? 1 : 1.25, { ...OPTIONS, foreign });
      assert.equal(planned.ok, true, `${budget} TL: ${planned.error}`);
      assert.ok(planned.plan.total <= budget + 1e-9);
      if (previous) assert.deepEqual(base.droppedHorses(previous, planned.picks), [], `${budget} TL`);
      const { counts } = planned.plan;
      if (counts[0] > 1 || counts[3] > 1) [1, 2, 4, 5].forEach((leg) => assert.equal(counts[leg], FIELDS[leg].length));
      previous = planned.picks;
    }
    assert.deepEqual(previous.map((pick) => pick.count), FIELDS.map((field) => field.length));
  }
});

test('düşük bütçe ekonomik kupon verir; tabana yetince tek at yasağı uygulanır', () => {
  const floor = value.plan(legsOf(), 0, 1.25, OPTIONS).safeMinimumCost;
  assert.equal(floor, 20);
  assert.equal(value.plan(legsOf(), floor - 1, 1.25, OPTIONS).economy, true);
  assert.deepEqual(value.plan(legsOf(), floor, 1.25, OPTIONS).plan.counts, [1, 2, 2, 1, 2, 2]);
});

test('yabancı kartta en fazla 6 atlı ayakta tek at dışarıda kalmaz', () => {
  for (const budget of [40, 80, 150, 300, 600]) {
    const planned = value.plan(foreignEngine.applyToPicks([], legsOf(), {}), budget, 1, { ...OPTIONS, foreign: true });
    planned.picks.forEach((pick) => assert.ok(pick.count < 2 || pick.count !== pick.ranked.length - 1, `${budget} TL ${pick.no}. ayak ${pick.count}`));
  }
});

test('AGF okunamazsa, anahtar kapalıysa veya Sürpriz/Standart modunda eski merdiven aynen çalışır', () => {
  const shape = (planned) => JSON.stringify([planned.plan.counts, chosen(planned)]);
  const missing = legsOf([...FIELDS.slice(0, 5), [null, null, null, null]]);
  assert.equal(shape(value.plan(missing, 300, 1.25, OPTIONS)), shape(base.plan(missing, 300, 1.25, OPTIONS)));
  for (const options of [{ ...OPTIONS, fullFill: false }, { ...OPTIONS, mode: 'standard' }, { ...OPTIONS, mode: 'form+surprise' }]) {
    assert.equal(shape(value.plan(legsOf(), 300, 1.25, options)), shape(base.plan(legsOf(), 300, 1.25, options)));
  }
});

test('girdi değişmez, aynı girdi aynı kuponu verir ve modül saftır', () => {
  const legs = legsOf();
  const before = JSON.stringify(legs);
  const run = () => JSON.stringify(value.plan(legs, 300, 1.25, OPTIONS).plan);
  assert.equal(run(), run());
  assert.equal(JSON.stringify(legs), before);
  assert.doesNotMatch(read('lib/value-ladder.js').replace(/^\s*\/\/.*$/gm, ''), /\bdocument\b|\bwindow\b|\blocalStorage\b|\bfetch\b|Math\.random|Date\.now|[Ww]inner/);
});

test('ekran, çevrimdışı paket ve kör kapı aynı merdiveni kullanır', () => {
  assert.match(read('index.html'), /coupon-ladder\.js"><\/script>\s*<script src="\/lib\/value-ladder\.js"/);
  assert.match(read('service-worker.js'), /"\.\/lib\/value-ladder\.js"/);
  // Canlı kupon iki yerde kurulur; üçüncü çağrı yalnız Dedektif Robot'un gölge kıyasıdır.
  const app = read('script.js');
  const [shadow] = app.match(/function detectiveCoupons\(\) \{[\s\S]*?\n\}\n/);
  const calls = (text) => (text.match(/RaceValueLadder\.plan\(/g) || []).length;
  assert.deepEqual([calls(app) - calls(shadow), calls(shadow)], [2, 1]);
  for (const gate of ['scripts/blind-gate.js', 'scripts/coupon-gate.js']) assert.match(read(gate), /require\('\.\.\/lib\/value-ladder'\)/);
});
