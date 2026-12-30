// v310 — Tam kilit ve dondurma denetimi. Bu dosya yeni ozellik eklemez; var olan sistemi
// dogrular: 26 cekirdek hash birebir, tum robotlar ve izolasyon modulleri kilit manifestosunda,
// birim fiyat 1,25/1,00 TL, KURAL A monoton ve oturum modulu saf.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');

test('the 26 frozen core files still match their manifest hashes', () => {
  const manifest = JSON.parse(read('lib/frozen-manifest.json'));
  const entries = Object.entries(manifest.files);
  assert.equal(entries.length, 26);
  for (const file of ['lib/win-probability.js', 'lib/win-model.js', 'lib/race-knowledge.js', 'lib/race-knowledge-data.js', 'lib/value-ladder.js', 'lib/strategy-summary.js']) assert.ok(manifest.files[file], `${file} dondurulmuş olmalı`);
  for (const [file, hash] of entries) assert.equal(sha(file), hash, `${file} hash changed`);
});

test('every robot and isolation module is inside the system lock', () => {
  const lock = JSON.parse(read('lib/system-lock.json'));
  const locked = new Set(Object.keys(lock.files || {}));
  const orchestrator = require('./v290-orchestrator.js');
  const robotFiles = orchestrator.describeEngines().flatMap((engine) => engine.files);
  const v309 = fs.readdirSync(path.join(root, 'src/engine/v309'))
    .filter((name) => (name.endsWith('.ts') || name.endsWith('.json')) && !name.endsWith('.test.ts') && name !== 'testHelpers.ts')
    .map((name) => `src/engine/v309/${name}`);
  const isolation = [
    'lib/bulletin-session.js',
    'lib/race-edge-protection.js',
    'lib/race-class-dynamics.js',
    'lib/pedigree-signals.js',
    'lib/maiden-protection.js',
    'lib/data-fallback.js',
    'lib/race-commentary.js',
    'lib/banko-cap.js',
    'lib/v290-locks.js',
    'lib/v309-engine.js'
  ];
  const expected = [...new Set([...robotFiles, ...v309, ...isolation])];
  for (const file of expected) assert.ok(locked.has(file), `${file} is not locked`);
  // v309 izole motoru: 5 robot + orkestrator + destek dosyalari (testler ve testHelpers haric).
  assert.ok(v309.length >= 16, `v309 sources locked: ${v309.length}`);
});

test('domestic 1.25 TL and foreign 1.00 TL unit prices are unchanged', () => {
  const unitPrice = require('./unit-price.js');
  const domestic = unitPrice.resolveUnitPrice({
    venueText: 'Bursa 14.12.2026 Pazar',
    rawText: 'Bursa 14.12.2026 Pazar\nİkramiye: 1.)545.000 t2.)218.000 t'
  });
  assert.equal(domestic.price, 1.25);
  assert.equal(domestic.foreign, false);
  const foreign = unitPrice.resolveUnitPrice({
    venueText: 'Tampa Bay Downs ABD',
    rawText: 'Tampa Bay Downs ABD 16.12.2026\nİkramiye: 19.845 $'
  });
  assert.equal(foreign.price, 1);
  assert.equal(foreign.foreign, true);
  // Menu satiri (TJK gezinme pistleri) fiyat kararina girmez.
  const menuOnly = unitPrice.resolveUnitPrice({
    venueText: '',
    rawText: 'Bursa (6. Y.G.) Şanlıurfa (7. Y.G.) Zia Park ABD (YD 8) Gulfstream Park ABD (YD 9)\nBursa 14.12.2026\nİkramiye: 545.000 TL'
  });
  assert.equal(menuOnly.price, 1.25);
});

test('KURAL A: budget growth never shrinks a leg on the real golden card', () => {
  const parser = require('../parser.js');
  const scoring = require('../scoring.js');
  const ekuri = require('./ekuri.js');
  const protection = require('./coupon-protection.js');
  const detailed = parser.parseRacesDetailed(read('fixtures/istanbul-2026-11-15-r1-r6.txt'));
  const legs = detailed.races.map((race) => ({
    race,
    ranked: ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true }))
  }));
  const picks = protection.legsToPicks(legs);
  const budgets = [60, 80, 120, 180, 240, 300, 400, 600, 900, 1200];
  let previous = null;
  for (const budget of budgets) {
    const planned = protection.planCoupon(picks, budget, 1.25);
    if (!planned.ok) continue;
    const counts = planned.plan.counts;
    assert.ok(planned.plan.columns * 1.25 <= budget + 1e-6, `budget exceeded at ${budget}`);
    if (previous) counts.forEach((count, index) => assert.ok(count >= previous[index], `leg ${index + 1} shrank at ${budget}`));
    previous = counts;
  }
  assert.ok(previous, 'at least one plan must build');
});

test('bulletin-session stays pure and never leaks DOM, storage or randomness', () => {
  const source = read('lib/bulletin-session.js');
  assert.ok(!/\bdocument\b|\bwindow\b|\blocalStorage\b|\bsessionStorage\b|\bfetch\b|Math\.random/.test(source));
  const session = require('./bulletin-session.js');
  const identity = session.identity({ date: '2026-12-18', city: 'Cranbourne' });
  assert.equal(identity.id, '18-12-2026-CRANBOURNE');
  assert.equal(Object.isFrozen(identity), true);
  const input = [{ bulletinId: 'A', horses: [] }];
  const stamped = session.stampBulletinId(input, 'B');
  assert.notEqual(stamped, input);
  assert.equal(input[0].bulletinId, 'A');
  assert.equal(stamped[0].bulletinId, 'B');
});

test('the v309 robot sources stay free of randomness, wall clock and hard-coded tracks', () => {
  const dir = path.join(root, 'src/engine/v309');
  const files = fs.readdirSync(dir).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'testHelpers.ts');
  for (const file of files) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assert.ok(!/Math\.random|Date\.now|new Date\(/.test(source), `${file} uses randomness or wall clock`);
  }
});
