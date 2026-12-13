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
  assert.ok(manifest.files['lib/coupon-protection.js'], 'the V-B coupon protection layer must stay frozen');

  for (const [file, expected] of files) {
    const absolute = path.join(__dirname, '..', file);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
    assert.equal(actual, expected, `${file} degisti: cekirdek dosyalar kullanici onayi olmadan degistirilmez. Onayli degisiklikte lib/frozen-manifest.json da guncellenir.`);
  }
});
