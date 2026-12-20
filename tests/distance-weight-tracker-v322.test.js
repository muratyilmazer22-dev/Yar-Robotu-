// v322.0 — MESAFE VE KİLO TAKİP MİKRO-ROBOTU testleri.
// Modül saf ve deterministiktir; hiçbir ağ/DOM/saat/Math.random kullanılmaz.
// Kapsam: mesafe uzama/kısalma + kilo artma/azalma kombinasyonları, arşivsiz at,
// eksik alan, ölçüm toleransı, gelecek/aynı gün start dışlama ve kablolama.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const tracker = require('../lib/distance-weight-tracker.js');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const start = (date, distance, weight, extra = {}) => ({ date, distance, weight, place: 1, ...extra });

test('v322.0 mesafe uzadı + kilo arttı → yük binmesi (dezavantaj)', () => {
  const record = tracker.evaluate({
    current: { distance: 1600, weight: 57.5, date: '2026-12-20' },
    starts: [start('2026-11-01', 1400, 55)]
  });
  assert.equal(record.status, 'ok');
  assert.equal(record.weightDelta, 2.5);
  assert.equal(record.distanceDelta, 200);
  assert.equal(record.weightLabel, '+2.5 kg');
  assert.equal(record.distanceLabel, '+200 m uzadı');
  assert.equal(record.effect.key, 'load');
  assert.equal(record.effect.tone, 'warn');
  assert.match(record.badge, /Kilo \+2\.5 kg/);
  assert.match(record.badge, /Mesafe \+200 m uzadı/);
  assert.match(record.badge, /Yük binmesi \(dezavantaj\)/);
});

test('v322.0 mesafe kısaldı + kilo düştü → rahatlama (avantaj)', () => {
  const record = tracker.evaluate({
    current: { distance: 1200, weight: 53, date: '2026-12-20' },
    starts: [start('2026-11-01', 1400, 56)]
  });
  assert.equal(record.weightDelta, -3);
  assert.equal(record.distanceDelta, -200);
  assert.equal(record.weightLabel, '-3.0 kg');
  assert.equal(record.distanceLabel, '-200 m kısaldı');
  assert.equal(record.effect.key, 'relief');
  assert.equal(record.effect.tone, 'good');
});

test('v322.0 mesafe uzadı + kilo düştü → dengeli (zıt yön)', () => {
  const record = tracker.evaluate({
    current: { distance: 1800, weight: 54, date: '2026-12-20' },
    starts: [start('2026-11-01', 1600, 55.5)]
  });
  assert.equal(record.weightDelta, -1.5);
  assert.equal(record.distanceDelta, 200);
  assert.equal(record.effect.key, 'mixed');
  assert.equal(record.effect.tone, '');
  assert.match(record.effect.label, /Mesafe uzadı, kilo düştü/);
});

test('v322.0 mesafe kısaldı + kilo arttı → dengeli (zıt yön)', () => {
  const record = tracker.evaluate({
    current: { distance: 1400, weight: 57, date: '2026-12-20' },
    starts: [start('2026-11-01', 1600, 55)]
  });
  assert.equal(record.weightDelta, 2);
  assert.equal(record.distanceDelta, -200);
  assert.equal(record.effect.key, 'mixed');
  assert.match(record.effect.label, /Mesafe kısaldı, kilo arttı/);
});

test('v322.0 arşiv kaydı yok → "Arşiv Verisi Yok / İlk Koşu", hata yok', () => {
  for (const input of [
    {},
    { current: { distance: 1600, weight: 57 } },
    { current: { distance: 1600, weight: 57 }, starts: [] },
    { current: { distance: 1600, weight: 57 }, starts: null }
  ]) {
    const record = tracker.evaluate(input);
    assert.equal(record.status, 'no-archive');
    assert.equal(record.hasHistory, false);
    assert.equal(record.badge, tracker.NO_ARCHIVE_LABEL);
    assert.equal(record.weightDelta, null);
    assert.equal(record.distanceDelta, null);
  }
});

test('v322.0 eksik alan uydurulmaz: kilo/mesafe alanı yoksa kıyas null kalır', () => {
  const noFields = tracker.evaluate({
    current: { distance: 1600, weight: 57, date: '2026-12-20' },
    starts: [start('2026-11-01', null, null)]
  });
  assert.equal(noFields.status, 'no-comparison');
  assert.equal(noFields.weightDelta, null);
  assert.equal(noFields.distanceDelta, null);
  assert.match(noFields.badge, /Kıyas yok/);
  // En yeni startta kilo yoksa bir önceki geçerli kilo kullanılır; mesafe kendi kaydından okunur.
  const partial = tracker.evaluate({
    current: { distance: 1600, weight: 57, date: '2026-12-20' },
    starts: [start('2026-11-01', 1500, null), start('2026-10-01', null, 55)]
  });
  assert.equal(partial.status, 'ok');
  assert.equal(partial.weightDelta, 2);
  assert.equal(partial.distanceDelta, 100);
  assert.equal(partial.baseline.weightDate, '2026-10-01');
  assert.equal(partial.baseline.distanceDate, '2026-11-01');
});

test('v322.0 ölçüm toleransı: 0,2 kg ve 20 m "değişmedi" sayılır', () => {
  const record = tracker.evaluate({
    current: { distance: 1580, weight: 55.2, date: '2026-12-20' },
    starts: [start('2026-11-01', 1600, 55)]
  });
  assert.equal(record.weightDelta, 0);
  assert.equal(record.distanceDelta, 0);
  assert.equal(record.effect.key, 'same');
  assert.equal(record.badge, 'Kilo ve mesafe değişmedi');
});

test('v322.0 aynı gün / gelecek tarihli start kıyasa girmez (sızıntı yok)', () => {
  const record = tracker.evaluate({
    current: { distance: 1600, weight: 57, date: '2026-12-20' },
    starts: [start('2026-12-20', 1200, 50), start('2026-12-25', 1200, 50)]
  });
  assert.equal(record.status, 'no-archive');
  assert.equal(record.badge, tracker.NO_ARCHIVE_LABEL);
});

test('v322.0 determinizm ve girdi mutasyonsuzluğu', () => {
  const starts = [start('2026-11-01', 1400, 55), start('2026-10-01', 1200, 54)];
  const snapshot = JSON.parse(JSON.stringify(starts));
  const first = tracker.evaluate({ current: { distance: 1600, weight: 57 }, starts });
  const second = tracker.evaluate({ current: { distance: 1600, weight: 57 }, starts });
  assert.deepEqual(first, second);
  assert.deepEqual(starts, snapshot);
  assert.equal(tracker.VERSION, 'distance-weight-1.0.0');
  const source = read('lib/distance-weight-tracker.js');
  const code = source.replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(code, /Math\.random/);
  assert.doesNotMatch(code, /Date\.now|new Date\(/);
  assert.doesNotMatch(code, /fetch\(|XMLHttpRequest|localStorage|document\./);
});

test('v322.0 kablolama: skorlama yolu salt-okur çağırır, rozet basılır, sürüm hizalı', () => {
  const script = read('script.js');
  assert.match(script, /RaceDistanceWeight\?\.evaluate/);
  assert.match(script, /RaceErrorBoundary\?\.guard\("distanceWeight"/);
  assert.match(script, /function distanceWeightBadge\(horse\)/);
  assert.match(script, /data-distance-weight=/);
  assert.match(script, /\$\{distanceWeightBadge\(horse\)\}/);
  const html = read('index.html');
  const moduleAt = html.indexOf('<script src="/lib/distance-weight-tracker.js">');
  const scriptAt = html.indexOf('<script src="/script.js"');
  assert.ok(moduleAt > -1 && scriptAt > -1 && moduleAt < scriptAt, 'modül script.js\'ten önce yüklenmeli');
  assert.match(html, /Sürüm v325\.1\.1/);
  const sw = read('service-worker.js');
  assert.match(sw, /const CACHE_NAME = "race-analysis-shell-v325\.1\.1"/);
  assert.ok(sw.includes('./lib/distance-weight-tracker.js'), 'modül ön önbellekte olmalı');
  assert.match(script, /const APP_VERSION = "v325\.1\.1"/);
});
