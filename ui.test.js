const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('index.html keeps element IDs unique and retains the coupon result controls', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);

  assert.deepEqual([...new Set(duplicates)], []);
  assert.match(html, /id="manualCouponForm"/);
  assert.match(html, /id="ogrenmeLogAlani"/);
  assert.equal((html.match(/<option value="(?:first|second|third|fourth|fifth|sixth)"/g) || []).length, 6);
  assert.match(html, /<option value="suggested">/);
});

test('analysis UI renders progressively and keeps reasoning details lazy', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');

  assert.match(script, /async function renderAnalysis/);
  assert.match(script, /insertAdjacentHTML\("beforeend", buildRaceMarkup/);
  assert.match(script, /data-reasoning-body/);
  assert.match(script, /loadReasoningDetails/);
  assert.match(html, /content-visibility:auto/);
});
