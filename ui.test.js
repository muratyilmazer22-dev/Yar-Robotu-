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
