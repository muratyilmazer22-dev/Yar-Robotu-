const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createIndex,
  normalizeName,
  normalizeNames,
  matchRecord,
  calculateDosage,
  distancePenaltyScore,
  classifyDI,
  classifyCD,
  evaluateHorse,
  collectMissingAncestors
} = require('./pedigree-dosage');

const memoryNotes = [{
  category: 'pedigree',
  sourceUrl: 'https://www.tjk.org/TR/YarisSever/Query/Page/Orijin',
  content: [
    'Sire One | 4 | 3 | 2 | 1 | 0',
    'Stayer Sire | 0 | 1 | 2 | 4 | 4',
    'Classic Type | 2 | 2 | 3 | 3 | 2',
    'Low Points | 0.4 | 0.4 | 0.4 | 0.4 | 0.4'
  ].join('\n')
}];

const fallback = {
  chefDeRace: [{ name: 'Fallback Sire', B: 1, I: 1, C: 2, S: 3, P: 2 }]
};

test('normalizes Turkish names, suffixes, and punctuation for pedigree matching', () => {
  assert.equal(normalizeName(' G2 Vıctory-Gallop [GB/IRE] (USA) '), 'VICTORYGALLOP');
  assert.equal(normalizeName('Classic Type a'), 'CLASSICTYPE');
  assert.deepEqual(normalizeNames('Vıctory Gallop | Classic Type'), ['VICTORYGALLOP', 'CLASSICTYPE']);
});

test('calculates standard dosage index and center of distribution from B/I/C/S/P points', () => {
  const index = createIndex(memoryNotes);
  const record = index.get('SIREONE');
  const dosage = calculateDosage(record);
  assert.equal(dosage.totalPoints, 10);
  assert.equal(dosage.di, 4);
  assert.equal(dosage.cd, 1);
  assert.equal(dosage.dataCoverage, 100);
});

test('returns DI 9.99 for a zero speed/stamina denominator and CD null for zero total points', () => {
  const brilliantOnly = calculateDosage({ points: { B: 2, I: 0, C: 0, S: 0, P: 0 }, present: 1 });
  const empty = calculateDosage({ points: { B: 0, I: 0, C: 0, S: 0, P: 0 }, present: 0 });
  assert.equal(brilliantOnly.di, 9.99);
  assert.equal(brilliantOnly.cd, 2);
  assert.equal(empty.di, 9.99);
  assert.equal(empty.cd, null);
});

test('keeps the full-score band and transitions smoothly into a direction-sensitive Gaussian tail', () => {
  assert.equal(distancePenaltyScore(200), 100);
  assert.ok(distancePenaltyScore(200.01) > 99.99);
  assert.equal(distancePenaltyScore(300), 92.5);
  assert.equal(distancePenaltyScore(400), 85);
  assert.ok(distancePenaltyScore(1000, 1.5) < distancePenaltyScore(1000, 0.75));
  assert.equal(distancePenaltyScore(null), null);
});

test('maps the submitted DI and CD class boundaries without overlapping ranges', () => {
  assert.equal(classifyDI(4).name, 'Saf Sürat');
  assert.equal(classifyDI(2.5).name, 'Sürat – Kısa Orta');
  assert.equal(classifyDI(1.5).name, 'Klasik Miler');
  assert.equal(classifyDI(1).name, 'Klasik – Orta Uzun');
  assert.equal(classifyDI(0.99).name, 'Uzun Mesafe / Stayer');
  assert.equal(classifyCD(1.25).name, 'Saf Sürat');
  assert.equal(classifyCD(0.75).name, 'Sürat – Kısa Orta');
  assert.equal(classifyCD(0.25).name, 'Klasik Miler');
  assert.equal(classifyCD(-0.25).name, 'Klasik – Orta Uzun');
  assert.equal(classifyCD(-0.26).name, 'Uzun Mesafe / Stayer');
});

test('uses memory as the primary source and the chef-de-race dataset as fallback', () => {
  const index = createIndex(memoryNotes, fallback);
  assert.equal(index.get('SIREONE').source, 'Soykütük DNA hafızası');
  assert.equal(index.get('FALLBACKSIRE').source, 'chefDeRace veri tabanı');
  assert.equal(index.get('SIREONE').priority, 0);
});

test('excludes unsourced and lookalike-host pedigree notes from scoring', () => {
  const content = 'Unverified Sire | 1 | 1 | 2 | 3 | 2';
  const index = createIndex([
    { category: 'pedigree', content },
    { category: 'pedigree', sourceUrl: 'https://tjk.org.attacker.example/source', content: 'Lookalike Sire | 1 | 1 | 2 | 3 | 2' }
  ]);
  assert.equal(index.has('UNVERIFIEDSIRE'), false);
  assert.equal(index.has('LOOKALIKESIRE'), false);
});

test('matches exact names only: dosage of another stallion is never borrowed', () => {
  const index = createIndex([{ category: 'pedigree', sourceUrl: 'https://tjk.org/TR/test', content: 'Long Sire | 1 | 1 | 2 | 3 | 2\nLong Sire Alpha | 1 | 2 | 3 | 3 | 2' }]);
  assert.equal(matchRecord(index, 'G2 Long-Sire (USA)').name, 'Long Sire');
  assert.equal(matchRecord(index, 'G2 Long-Sire-Alpha (USA)').name, 'Long Sire Alpha');
  assert.equal(matchRecord(index, 'Sire'), null);
  assert.equal(matchRecord(index, 'Long Sire Beta'), null);
});

test('computes continuous AT İDEALİ and reduces mismatch penalty smoothly', () => {
  const index = createIndex(memoryNotes);
  const horse = evaluateHorse(index, { sire: 'Sire One', age: 4 }, { distance: 1800, date: '2026-06-01', surface: 'Kum' });
  assert.equal(horse.idealDistance, 1500);
  assert.equal(horse.cdClass, 'Sürat – Kısa Orta');
  assert.equal(horse.dataCoverage, 80);
  assert.equal(horse.diClass, 'Saf Sürat');
  assert.equal(horse.classesAgree, false);
  assert.equal(horse.rawDeviation, 300);
  assert.equal(horse.effectiveDeviation, 300);
  assert.equal(horse.rawSuitability, 92.5);
  assert.equal(horse.confidenceAdjustedSuitability, 94.8);
  assert.equal(horse.matched, true);
  assert.equal(horse.pedigreeScore, 94.8);
  assert.deepEqual(horse.points, { B: 4, I: 3, C: 2, S: 1, P: 0 });
  assert.equal(horse.totalPoints, 10);
});

test('applies the broodmare-sire correction only when sire and damsire DI conditions hold', () => {
  const index = createIndex(memoryNotes);
  const adjusted = evaluateHorse(index, { sire: 'Sire One', damSire: 'Stayer Sire' }, { distance: 1800, surface: 'Kum', date: '2026-06-01' });
  const unchanged = evaluateHorse(index, { sire: 'Classic Type', damSire: 'Stayer Sire' }, { distance: 1800, surface: 'Kum', date: '2026-06-01' });
  assert.equal(adjusted.damsireCorrection, 150);
  assert.equal(adjusted.idealDistance, adjusted.rawIdealDistance + 150);
  assert.equal(unchanged.damsireCorrection, 0);
});

test('adds the synthetic/heavy-turf distance adjustment and applies the two-year-old November factor', () => {
  const index = createIndex(memoryNotes);
  const synthetic = evaluateHorse(index, { sire: 'Classic Type' }, { distance: 2000, surface: 'Sentetik', date: '2026-06-01' });
  const heavyTurf = evaluateHorse(index, { sire: 'Classic Type' }, { distance: 2000, surface: 'Çim', trackCondition: 'Ağır', date: '2026-06-01' });
  const juvenile = evaluateHorse(index, { sire: 'Classic Type', age: '2y' }, { distance: 1200, surface: 'Kum', type: 'İngiliz', date: '2026-11-20' });
  assert.equal(synthetic.surfaceDistanceAdjustment, 150);
  assert.equal(heavyTurf.surfaceDistanceAdjustment, 150);
  assert.equal(juvenile.juvenileFactor, 0.2);
  assert.equal(juvenile.distanceSuitability, Math.round((100 - (100 - juvenile.confidenceAdjustedSuitability) * juvenile.confidenceFactor) * 10) / 10);
});

test('does not borrow the current month when the race date is missing', () => {
  const index = createIndex(memoryNotes);
  const result = evaluateHorse(index, { sire: 'Classic Type', age: '2y' }, { distance: 1200, surface: 'Kum', type: 'İngiliz' });

  assert.equal(result.juvenileFactor, 1);
  assert.equal(result.distanceSuitability, result.confidenceAdjustedSuitability);
});

test('marks low-point profiles as tentative and unknown sires as unscored with no invented DI/CD', () => {
  const index = createIndex(memoryNotes);
  const lowPoints = evaluateHorse(index, { sire: 'Low Points' }, { distance: 1800, surface: 'Kum', date: '2026-06-01' });
  const unknown = evaluateHorse(index, { sire: 'Unknown Sire', damSire: 'Unknown BMS' }, { distance: 1800, surface: 'Kum' });
  assert.equal(lowPoints.dosageConfidenceFactor, 0.5);
  assert.equal(lowPoints.lowConfidence, true);
  assert.match(lowPoints.status, /Tahmini - düşük güven/);
  assert.equal(unknown.matched, false);
  assert.equal(unknown.pedigreeScore, null);
  assert.equal(unknown.distanceSuitability, null);
  assert.equal(unknown.classesAgree, null);
  assert.equal(unknown.di, null);
  assert.equal(unknown.cd, null);
  assert.equal(unknown.idealDistance, null);
  assert.equal(unknown.diClass, null);
  assert.equal(unknown.dataCoverage, 20);
  assert.deepEqual(collectMissingAncestors([unknown]), [{ name: 'Unknown BMS', roles: ['kısrak babası'] }, { name: 'Unknown Sire', roles: ['baba'] }]);
});

test('normalizes repeated lowercase pedigree suffixes from Dede examples', () => {
  assert.equal(normalizeName('G3 DIESIS a a'), 'DIESIS');
  assert.equal(normalizeName('G2 TALE OF THE CAT d a'), 'TALEOFTHECAT');
  assert.equal(normalizeName('G3 SINGSPIEL (IRE)'), 'SINGSPIEL');
  assert.equal(normalizeName('G4 PRINCE JOHN [C]'), 'PRINCEJOHN');
  assert.equal(normalizeName('IN THE WINGS [C/S] (GB)'), 'INTHEWINGS');
  assert.equal(normalizeName("SADLER'S WELLS [C/S]"), 'SADLERSWELLS');
  assert.deepEqual(normalizeNames('G2 TALE OF THE CAT d a | G3 DIESIS a a'), ['TALEOFTHECAT', 'DIESIS']);
});

test('normalizes CH/G-prefixes, country suffixes and bracket type tags before chef matching', () => {
  assert.equal(normalizeName('CH DIESIS (IRE) [C/S]'), 'DIESIS');
  assert.equal(normalizeName('G2 SADLER\'S WELLS (GB)'), 'SADLERSWELLS');
  assert.equal(normalizeName('G3 SINGSPIEL [I/C] (IRE)'), 'SINGSPIEL');
  assert.equal(normalizeName('SMART STRIKE (USA)'), 'SMARTSTRIKE');
  const index = createIndex([], { chefDeRace: [
    { name: 'DIESIS', B: 2, I: 2, C: 2, S: 1, P: 0 },
    { name: 'SADLER\'S WELLS', B: 1, I: 2, C: 3, S: 2, P: 0 },
    { name: 'SINGSPIEL', B: 1, I: 3, C: 3, S: 1, P: 0 },
    { name: 'SMART STRIKE', B: 2, I: 3, C: 2, S: 1, P: 0 }
  ] });
  for (const name of ['CH DIESIS (IRE)', 'G2 SADLER\'S WELLS (GB)', 'SINGSPIEL (IRE)', 'SMART STRIKE (USA)']) {
    assert.ok(index.has(normalizeName(name)), `${name} should match a chef record`);
  }
});

test('classifies an S/P-only dosage profile as a 2000-2400 m stayer instead of leaving the ideal distance blank', () => {
  const index = createIndex([], { chefDeRace: [{ name: 'Solid Only', B: 0, I: 0, C: 0, S: 4, P: 0 }] });
  const result = evaluateHorse(index, { sire: 'Solid Only' }, { distance: 1400, surface: 'Kum', date: '2026-06-01' });
  assert.equal(result.matched, true);
  assert.equal(result.staminaOnly, true);
  assert.equal(result.diClass, 'Uzun Mesafe / Stayer');
  assert.equal(result.cdClass, 'Uzun Mesafe / Stayer');
  assert.equal(result.classesAgree, true);
  assert.equal(result.idealDistance, 2200);
  assert.ok(result.distanceSuitability > 0);
});

test('keeps a partially populated dosage record usable instead of dropping it', () => {
  const index = createIndex([], { chefDeRace: [{ name: 'Partial Sire', B: 1, I: null, C: 2, S: 1, P: null }] });
  const result = evaluateHorse(index, { sire: 'Partial Sire' }, { distance: 1800, surface: 'Kum', date: '2026-06-01' });
  assert.equal(result.matched, true);
  assert.equal(result.totalPoints, 4);
  assert.ok(result.idealDistance > 0);
  assert.ok(result.pedigreeScore !== null);
});

test('loads the verified Sadler\'s Wells chef profile from the shipped database', () => {
  const database = require('../aygir_veritabani.json');
  const index = createIndex([], database);
  const result = evaluateHorse(index, { sire: "CH SADLER'S WELLS (IRE)" }, { distance: 2000, surface: 'Çim', date: '2026-06-01' });
  assert.equal(result.matched, true);
  assert.equal(result.sireRecordName, "Sadler's Wells");
  assert.equal(result.totalPoints, 26.95);
  assert.equal(result.componentCoverage, '5/5');
  assert.ok(Math.abs(result.di - 2.18) < 0.15);
  assert.ok(Math.abs(result.cd - 0.59) < 0.05);
  assert.equal(result.diClass, 'Klasik Miler');
  assert.equal(result.cdClass, 'Klasik Miler');
  assert.equal(result.classesAgree, true);
  assert.ok(result.pedigreeScore > 0);
  assert.match(result.source, /chefDeRace/);
});
