'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');

test('v325.1.1 sürüm damgası, rozet ve ön önbellek hizalı', () => {
  assert.match(script, /const APP_VERSION = "v325\.1\.1"/);
  assert.match(html, /Sürüm v325\.1\.1/);
  assert.match(sw, /race-analysis-shell-v325\.1\.1/);
});

test('v325.1.1 index ve service worker OMNI ile R22-R26 dosyalarını yükler', () => {
  assert.match(html, /\/lib\/omni-paste-parser\.js/);
  for (const file of ['pace-style-bot', 'apprentice-weight-bot', 'market-liquidity-bot', 'gallop-quality-bot', 'pedigree-track-bot']) {
    assert.match(sw, new RegExp(`\\./lib/autonomous-mesh/${file}\\.js`));
  }
  assert.match(sw, /\.\/lib\/omni-paste-parser\.js/);
});

test('v325.1.1 tek kutu rozetleri ve ipucu arayüzde var', () => {
  assert.match(html, /id="omniPasteBadges"/);
  assert.match(html, /id="omniPasteHint"/);
  assert.match(script, /updateOmniPasteBadges/);
  assert.match(script, /Detaylı At Karşılaştırma/);
});
