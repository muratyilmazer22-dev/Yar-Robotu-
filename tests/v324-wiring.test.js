// v324.0 — R19/R20/R21 kablolama ve orkestratör sağlık testi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

globalThis.RACE_BOTS_ENABLED = true;
const mesh = require('../lib/autonomous-mesh/orchestrator');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('v324.0 orkestratör 29 robotu tanır ve sekiz yeni robotu bağlı raporlar', () => {
  assert.equal(mesh.bots.length, 29);
  for (const id of ['class-delta', 'last6-context', 'trackside-micro']) {
    assert.ok(mesh.bots.some((bot) => bot.id === id), id);
  }
  const health = mesh.health();
  assert.equal(health.ok, true);
  assert.equal(health.bots, 29);
  assert.equal(health.wiredCount, 26);
  assert.deepEqual(health.unwired, ['noise-cleaner', 'price-classifier', 'timing']);
});

test('v324.0 orkestratör R19 sinyalini canlı yola taşır', () => {
  const race = { no: 7, type: 'Handikap 15', raceType: 'Handikap 15', distance: 1900, surface: 'Kum' };
  const horse = {
    number: 1, name: 'CALL ME FREE', score: 50, agf: 10, handicapPoints: 72,
    previousRaceType: 'Handikap 16', previousFieldHp: 87, weight: 55.5
  };
  const rival = { number: 2, name: 'RAKİP', score: 48, agf: 20, handicapPoints: 70 };
  const output = mesh.apply(race, [horse, rival], {});
  const labelled = output.find((entry) => Number(entry.number) === 1);
  assert.ok((labelled?.botLabels || []).includes('SERT_GRUPTAN_GELİYOR'), JSON.stringify(labelled?.botLabels));
  assert.ok(Number(labelled?.botDelta) > 0);
});

test('v324.0 sayfa ve service worker yeni modülleri yükler', () => {
  const html = read('index.html');
  const script = read('script.js');
  const sw = read('service-worker.js');
  assert.match(html, /Sürüm v349\.0/);
  assert.ok(html.includes('<script src="/lib/race-type-lock.js"></script>'));
  assert.ok(html.indexOf('/lib/race-type-lock.js') < html.indexOf('/script.js'));
  assert.match(script, /const APP_VERSION = "v349\.0"/);
  assert.match(read('lib/live-chain.js'), /typeLock\?\.annotateLegs\(legs\)/);
  assert.ok(script.includes('raceTypeLockMarkup(race, ranked)'));
  assert.ok(script.includes('meshSignalBadges(horse)'));
  assert.match(sw, /race-analysis-shell-v349\.0/);
  for (const file of [
    './lib/race-type-lock.js',
    './lib/autonomous-mesh/class-delta-bot.js',
    './lib/autonomous-mesh/last6-context-bot.js',
    './lib/autonomous-mesh/trackside-micro-signal-bot.js'
  ]) {
    assert.ok(sw.includes(file), file);
  }
});

test('v324.0 yeni robot dosyaları DOM/ağ/depolama/rastgelelik içermez', () => {
  for (const file of ['class-delta-bot.js', 'last6-context-bot.js', 'trackside-micro-signal-bot.js', 'race-type-lock.js']) {
    const full = file === 'race-type-lock.js'
      ? path.join(__dirname, '..', 'lib', file)
      : path.join(__dirname, '..', 'lib', 'autonomous-mesh', file);
    const source = fs.readFileSync(full, 'utf8');
    assert.doesNotMatch(source, /Math\.random|fetch\(|XMLHttpRequest|localStorage|document\.|Date\.now|new Date\(/, file);
  }
});
