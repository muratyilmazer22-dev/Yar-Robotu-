// Olasılık merdiveni (v364): 150 TL'ye kadar iki zorunlu tek, üstünde bütçe kısıtlı log-olasılık; bütçe artınca at düşmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = require('../lib/coupon-ladder');
const value = require('../lib/value-ladder');
const guard = require('../lib/v345-kasa-guard');
const win = require('../lib/win-probability');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const OPTIONS = { mode: 'form', fullFill: true };
// [kazanma olasılığı, AGF payı]. 1. ve 4. ayak net; 5. ayağın model lideri AGF lideri değil; 3. ve 6. ayak kaos.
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
const chosen = (planned) => planned.picks.map((pick) => pick.ranked.slice(0, pick.count).map((unit) => unit.number));

test('150 TL ve altı: en net iki ayak zorunlu tek; model ile AGF 1. sırada birleşen ayak öncelikli, kaos ayağı tek olmaz', () => {
  for (const unit of [1.25, 1]) {
    for (const budget of [40, 75, 100, 150]) {
      const planned = value.plan(legsOf(), budget, unit, OPTIONS);
      assert.equal(planned.ok, true, planned.error);
      assert.ok(planned.plan.total <= budget);
      // 5. ayağın lideri %58 ile 1. ayaktan yüksek, ama AGF onu 2. görüyor: tek 1. ve 4. ayakta kalır.
      assert.deepEqual(planned.plan.counts.map((count, index) => (count === 1 ? index + 1 : null)).filter(Boolean), [1, 4], `${budget} TL`);
    }
  }
  const [first, , , fourth] = value.plan(legsOf(), 150, 1.25, OPTIONS).picks;
  assert.deepEqual([first.singleKind, fourth.singleKind], ['banko', 'banko']);
});

test('AGF payı %50 altındaki zorunlu tek "banko" diye sunulmaz', () => {
  const fields = structuredClone(FIELDS);
  fields[0][0][1] = 0.44;
  const [first] = value.plan(legsOf(fields), 100, 1.25, OPTIONS).picks;
  assert.deepEqual([first.count, first.singleKind, first.difficulty.label], [1, 'forced', 'Zorunlu tek (bütçe)']);
});

test('150 TL üstü: seçim, aynı kolon sınırındaki her dağılımdan daha yüksek 6/6 ihtimali verir (kendi önceki basamağını içererek)', () => {
  const before = value.plan(legsOf(), 150, 1.25, OPTIONS).plan;
  const now = value.plan(legsOf(), 300, 1.25, OPTIONS).plan;
  const cover = FIELDS.map((field) => { const list = field.map(([chance]) => chance).sort((a, b) => b - a); let sum = 0; return list.map((chance) => (sum += chance)); });
  let best = 0;
  const walk = (leg, columns, chance) => {
    if (columns * 1.25 > 300) return;
    if (leg === 6) { best = Math.max(best, chance); return; }
    for (let count = before.counts[leg]; count <= cover[leg].length; count += 1) walk(leg + 1, columns * count, chance * cover[leg][count - 1]);
  };
  walk(0, 1, 1);
  assert.ok(Math.abs(now.sixLegProbability - best) < 1e-9, `${now.sixLegProbability} / ${best}`);
  assert.ok(now.sixLegProbability > before.sixLegProbability);
  assert.equal(now.probabilitySource, 'calibrated');
});

test('KURAL A: 10–20.000 TL arasında hiçbir at düşmez ve bütçe aşılmaz', () => {
  for (const unit of [1.25, 1]) {
    let previous = null;
    for (let budget = 10; budget <= 20000; budget = Math.ceil(budget * 1.1)) {
      const planned = value.plan(legsOf(), budget, unit, OPTIONS);
      assert.equal(planned.ok, true, `${budget} TL: ${planned.error}`);
      assert.ok(planned.plan.total <= budget + 1e-9);
      if (previous) assert.deepEqual(base.droppedHorses(previous, planned.picks), [], `${budget} TL`);
      previous = planned.picks;
    }
    assert.deepEqual(previous.map((pick) => pick.count), FIELDS.map((field) => field.length));
  }
});

test('ayak zorluğu Shannon entropisinden okunur', () => {
  const labels = value.plan(legsOf(), 1200, 1.25, OPTIONS).picks.map((pick) => pick.difficulty.label);
  assert.match(labels[2], /Kaotik ayak/);
  assert.match(labels[5], /Kaotik ayak/);
  assert.ok(win.entropy([0.25, 0.25, 0.25, 0.25]) > win.entropy([0.7, 0.1, 0.1, 0.1]));
});

test('olasılık yoksa (AGF yayınlanmadı), anahtar kapalıysa veya Sürpriz/Standart modunda eski merdiven aynen çalışır', () => {
  const shape = (planned) => JSON.stringify([planned.plan.counts, chosen(planned)]);
  const missing = legsOf();
  missing[5].ranked.forEach((horse) => { horse.winProbability = null; });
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

test('kasa koruması bütçenin zorladığı teki güvenli banko saymaz', () => {
  const chaos = { chaosLeg: true, ranked: [{ agf: 25 }, { agf: 25 }, { agf: 25 }, { agf: 25 }] };
  const single = (singleKind) => ({ count: 1, singleEligible: true, bankoLocked: true, singleKind, ranked: [{ agf: 40 }, { agf: 30 }, { agf: 30 }] });
  assert.equal(guard.evaluate([chaos, chaos, chaos, chaos, single('banko')]).noBet, false);
  assert.equal(guard.evaluate([chaos, chaos, chaos, chaos, single('forced')]).noBet, true);
});

test('ekran, çevrimdışı paket ve kör kapı aynı dağıtıcıyı kullanır', () => {
  assert.match(read('index.html'), /coupon-ladder\.js"><\/script>[\s\S]*win-probability\.js"><\/script>[\s\S]*<script src="\/lib\/value-ladder\.js"><\/script>[\s\S]*<script src="\/lib\/free-single\.js"/);
  for (const file of ['value-ladder', 'free-single']) assert.ok(read('service-worker.js').includes(`"./lib/${file}.js"`), file);
  // Ana kupon tek dağıtıcıdan, güvenli taban kartı merdivenden gelir.
  assert.equal((read('script.js').match(/allocator\.plan\(/g) || []).length, 1);
  assert.equal((read('script.js').match(/RaceValueLadder\.plan\(/g) || []).length, 1);
  for (const gate of ['scripts/blind-gate.js', 'scripts/coupon-gate.js']) assert.match(read(gate), /require\('\.\.\/lib\/free-single'\)/);
});
