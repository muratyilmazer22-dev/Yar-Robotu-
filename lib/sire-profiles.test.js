const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ANCESTOR_WEIGHTS,
  NEUTRAL_COEFFICIENT,
  normalizeName,
  createIndex,
  scoreForAncestor,
  scoreForHorse,
  collectUnknownAncestors
} = require('./sire-profiles');

const database = {
  schemaVersion: 1,
  profiles: {
    'VICTORY GALLOP': {
      surfaces: { cim: 0.8, kum: 0.6, sentetik: 0.5 },
      distances: { kisa: 0.7, orta: 0.6, uzun: 0.4 }
    },
    MENDIP: {
      surfaces: { cim: 0.4, kum: 0.9, sentetik: 0.7 },
      distances: { kisa: 0.5, orta: 0.7, uzun: 0.8 }
    }
  }
};

test('normalizes Turkish names, punctuation, and repeated whitespace consistently', () => {
  assert.equal(normalizeName('  Vıctory—Gallop  '), 'VICTORY GALLOP');
  assert.equal(normalizeName('MENDİP'), 'MENDIP');
});

test('scores a known profile from its surface and distance coefficients', () => {
  const index = createIndex(database);
  assert.equal(scoreForAncestor(index, 'victory gallop', 'Çim', 1200), Math.sqrt(0.8 * 0.7));
  assert.equal(scoreForAncestor(index, 'VICTORY GALLOP', 'Kum (Normal)', 1400), Math.sqrt(0.6 * 0.6));
  assert.equal(scoreForAncestor(index, 'MENDIP', 'Sentetik', 1900), Math.sqrt(0.7 * 0.8));
});

test('uses a neutral coefficient for unlisted ancestors and only scores when a profile is known', () => {
  const index = createIndex(database);
  assert.equal(scoreForAncestor(index, 'UNLISTED SIRE', 'Kum', 1400), NEUTRAL_COEFFICIENT);
  assert.equal(scoreForHorse(index, { sire: 'UNLISTED SIRE', damSire: 'ALSO UNKNOWN' }, { surface: 'Kum', distance: 1400 }), null);
  assert.equal(scoreForHorse(index, { sire: 'VICTORY GALLOP', damSire: 'ALSO UNKNOWN' }, { surface: 'Kum', distance: 1400 }), 56.5);
  assert.equal(ANCESTOR_WEIGHTS.sire + ANCESTOR_WEIGHTS.damSire, 1);
});

test('ignores empty profile objects instead of turning placeholders into evidence', () => {
  const index = createIndex({ profiles: { 'UNVERIFIED PLACEHOLDER': {} } });
  assert.equal(index.size, 0);
  assert.equal(scoreForHorse(index, { sire: 'UNVERIFIED PLACEHOLDER' }, { surface: 'Kum', distance: 1400 }), null);
});

test('does not produce a static score without valid surface and distance context', () => {
  const index = createIndex(database);
  assert.equal(scoreForHorse(index, { sire: 'MENDIP' }, { surface: 'Unknown', distance: 1400 }), null);
  assert.equal(scoreForHorse(index, { sire: 'MENDIP' }, { surface: 'Kum', distance: null }), null);
});

test('collects each unknown normalized ancestor once and records its roles', () => {
  const index = createIndex(database);
  const unknown = collectUnknownAncestors(index, [
    { horses: [
      { name: 'HORSE ONE', sire: 'YOUNG PRINCE', damSire: 'OLD KING' },
      { name: 'HORSE TWO', sire: 'VICTORY GALLOP', damSire: 'Young-Prince' }
    ] }
  ]);

  assert.deepEqual(unknown, [
    { normalizedName: 'OLD KING', displayName: 'OLD KING', roles: ['damSire'] },
    { normalizedName: 'YOUNG PRINCE', displayName: 'YOUNG PRINCE', roles: ['sire', 'damSire'] }
  ]);
});
