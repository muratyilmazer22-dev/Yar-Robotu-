const test = require('node:test');
const assert = require('node:assert/strict');
const { verify, productionFiles } = require('./system-lock');

// The whole production surface is locked, not only the scoring core. Any change to a shipped
// file must carry a recorded approval (who, when, why) or this test fails; the auto-deploy
// workflow merges only when the suite is green, so an unapproved change cannot reach production.
test('the production surface is locked and every change carries an approval record', () => {
  const result = verify();
  const problems = [];
  if (result.added.length) problems.push(`yeni dosya onaysız: ${result.added.join(', ')}`);
  if (result.missing.length) problems.push(`kaybolan dosya: ${result.missing.join(', ')}`);
  if (result.unapproved.length) problems.push(`onaysız değişiklik: ${result.unapproved.join(', ')}`);
  assert.equal(
    problems.length,
    0,
    `${problems.join(' | ')}. Kilit kullanıcı onayı olmadan açılmaz: değişiklik bilinçliyse `
      + '`node scripts/lock-system.js --approve "<gerekçe>" --by "<onaylayan>"` çalıştırın ve '
      + 'lib/system-lock.json farkını inceleyin.'
  );
});

test('the lock covers every production file and keeps an auditable approval trail', () => {
  const result = verify();
  assert.ok(result.files.length >= 40, `beklenen üretim dosyası sayısı, bulunan ${result.files.length}`);
  assert.ok(result.files.includes('script.js'));
  assert.ok(result.files.includes('parser.js'));
  assert.ok(result.files.includes('api/gateway.js'));
  assert.ok(!result.files.some((file) => file.endsWith('.test.js')), 'test dosyaları kilitlenmez');
  for (const entry of result.lock.approvals || []) {
    assert.ok(entry.file, 'onay kaydı dosya adı taşımalı');
    assert.match(entry.sha256, /^[0-9a-f]{64}$/, 'onay kaydı sha256 taşımalı');
    assert.ok(String(entry.approvedBy || '').trim(), 'onay kaydı onaylayanı taşımalı');
    assert.ok(String(entry.date || '').trim(), 'onay kaydı tarih taşımalı');
    assert.ok(String(entry.reason || '').trim(), 'onay kaydı gerekçe taşımalı');
  }
});

test('an unapproved edit is detected before it can ship', () => {
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');
  const target = path.join(root, 'class-history.js');
  const original = fs.readFileSync(target);
  try {
    fs.writeFileSync(target, `${original}\n// kilit testi\n`);
    const result = verify(root);
    assert.equal(result.ok, false, 'değişiklik yakalanmalı');
    assert.ok(result.unapproved.includes('class-history.js'));
  } finally {
    fs.writeFileSync(target, original);
  }
  assert.equal(verify(root).ok, true, 'geri alınınca kilit yeniden yeşil olmalı');
});

test('every locked file exists', () => {
  const result = verify();
  for (const file of productionFiles()) {
    assert.ok(result.lock.files[file], `${file} kilitte kayıtlı olmalı`);
  }
});
