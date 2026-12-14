const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

test('the scoring and coupon core is frozen (a change needs the manifest updated deliberately)', () => {
  const manifest = require('./frozen-manifest.json');
  const files = Object.entries(manifest.files || {});
  assert.ok(files.length >= 6, 'the manifest must cover the scoring and coupon core');
  assert.ok(manifest.files['lib/jockey-pair.js'], 'the jockey-pair scoring feature must stay frozen');
  assert.ok(manifest.files['lib/coupon-protection.js'], 'the coupon protection layer must stay frozen');
  // v261: 3 modullu deterministik motor ve sema modulu de cekirdektedir.
  for (const file of ['lib/chaos-legs.js', 'lib/column-allocation.js', 'lib/engine/normalize.js', 'lib/engine/scoring-robot.js', 'lib/engine/coupon-budget-robot.js', 'lib/engine/index.js', 'lib/state-schema.js']) {
    assert.ok(manifest.files[file], `${file} cekirdek dondurmada olmali`);
  }

  for (const [file, expected] of files) {
    const absolute = path.join(__dirname, '..', file);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
    assert.equal(actual, expected, `${file} degisti: cekirdek dosyalar kullanici onayi olmadan degistirilmez. Onayli degisiklikte lib/frozen-manifest.json da guncellenir.`);
  }
});

test('AI_RULES.md kalici kurallar dosyasi silinemez ve 3 kurali tasir', () => {
  const file = path.join(__dirname, '..', 'AI_RULES.md');
  assert.ok(fs.existsSync(file), 'AI_RULES.md kok dizinde olmali');
  const rules = fs.readFileSync(file, 'utf8');
  for (const rule of ['KURAL 1', 'KURAL 2', 'KURAL 3']) {
    assert.match(rules, new RegExp(rule), `${rule} AI_RULES.md icinde yazili olmali`);
  }
  assert.match(rules, /lib\/engine\//, 'KURAL 1 lib/engine/ klasorunu adiyla korumali');
});
