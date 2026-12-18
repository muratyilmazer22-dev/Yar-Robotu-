// v319 — Sıfır Bozulma / Zero-Regression Anayasa Kilidi.
// Beş kritik sözleşmeyi tek pakette mühürler. Bu dosya kırılırsa yayın durur.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

globalThis.RACE_BOTS_ENABLED = true;

const scoring = require('../scoring');
const pipeline = require('../lib/pipeline');
const protection = require('../lib/coupon-protection');
const unitPrice = require('../lib/unit-price');
const mesh = require('../lib/autonomous-mesh/orchestrator');
const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');

const ROOT = path.join(__dirname, '..');
const FIXTURE = path.join(ROOT, 'fixtures', 'izmir-2026-12-18-r3-sim.json');

function picksForFixture() {
  const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const archive = JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp', 'archive-before-import.json'), 'utf8'));
  const indexes = createArchiveIndexes(archive.filter((row) => String(row.race_date) < fixture.date));
  const openLegs = fixture.races.map((row) => {
    const { scoringRace } = buildScoringRace({ ...row, results: undefined }, indexes);
    const base = scoring.analyzeRace(scoringRace);
    const bot = mesh.apply(scoringRace, base, {});
    return pipeline.buildCouponLeg(scoringRace, bot, { foreignContext: false });
  });
  return protection.legsToPicks(openLegs);
}

test('1) yerli 1.25 TL / yabancı 1.00 TL + TJK alt bilgi gürültüsü', () => {
  const footer = 'Uluslararası At Nakil Rehberi · Beyaz Masa · SOSYAL MEDYA · TJK AT HASTANELERİ';
  const domestic = unitPrice.resolveUnitPrice({ rawText: `İZMİR 12.09.2026 Cumartesi\nİkramiye: 100.000 t\n${footer}` });
  assert.equal(domestic.price, 1.25);
  assert.equal(domestic.foreign, false);
  const foreign = unitPrice.resolveUnitPrice({ rawText: `Cranbourne 18.12.2026\n1 | HORSE ONE (AUS)\nİkramiye: 10.000 $\n${footer}` });
  assert.equal(foreign.price, 1.00);
  assert.equal(foreign.foreign, true);
  assert.ok(!/tjk/i.test(unitPrice.stripFooterNoise(`gövde\n${footer}`)));
});

test('2) mobil arayüz / CSS taşma koruması ve temel UI elemanları', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const marker of ['overflow-x:clip', '100dvh', 'id="buildVersion"', 'id="panel-bulten"', 'id="panel-kurgu"', 'id="hamBultenInput"', 'id="butceInput"', 'id="birimInput"']) {
    assert.ok(html.includes(marker), marker);
  }
});

test('3) (Koşmaz) işaretli at kupondan ayıklanır', () => {
  const scratch = mesh.bots.find((bot) => bot.id === 'scratch-filter');
  const result = scratch.run({ ranked: [{ number: 3, name: 'SİYAH SANCAK (Koşmaz)' }, { number: 1, name: 'ÇILGINDAĞ' }] });
  assert.equal(result.scratchedRemoved, 1);
  assert.deepEqual(result.ranked.map((horse) => horse.number), [1]);
});

test('4) 18.12.2026 İzmir 3. Koşu: riskli ayak 3 seçim, #11 TRANSİSTHOR kuponda', () => {
  const picks = picksForFixture();
  const planned = mesh.plan(picks, 300, 1.25, {});
  assert.equal(planned.ok, true, JSON.stringify(planned.errors || planned.reason));
  assert.ok(planned.plan.counts[2] >= 3, `3. ayak ${planned.plan.counts[2]} seçim`);
  const leg3 = planned.picks[2].ranked.slice(0, planned.plan.counts[2]).map((horse) => Number(horse.number));
  assert.ok(leg3.includes(11), `3. ayak: ${leg3.join(',')}`);
  assert.ok(planned.riskFloor.applied >= 1);
});

test('5) 18 mikro-robot circuit-guardian ile çökmeden yanıt verir', () => {
  assert.equal(mesh.bots.length, 18);
  assert.equal(mesh.health().ok, true);
  const fallback = mesh.kernel.guard('golden-lock', () => { throw new Error('boom'); }, 'guvenli');
  assert.equal(fallback, 'guvenli');
  const malformed = { no: 1, horses: [{ number: 1, name: 'TEST' }] };
  const output = mesh.apply(malformed, [], {});
  assert.ok(Array.isArray(output));
});
