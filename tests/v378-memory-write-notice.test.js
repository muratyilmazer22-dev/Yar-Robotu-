// Yavaş kayıt uyarısı (v378.0). Kullanıcı bildirimi: "Tarayıcı hafızası yavaş yazıyor…" uyarısı, kayıt birkaç
// saniyede bittiği hâlde ekranda kalıyordu. Ölçüm gerçek Chromium'daydı: 45 MB hafıza 1,4 sn'de yazılıyor;
// uyarıyı analizin ekranı 8 saniye kilitlemesi çıkarıyordu.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const script = fs.readFileSync(path.join(__dirname, '../script.js'), 'utf8');
const SLOW = script.match(/const MEMORY_WRITE_SLOW_TEXT = "([^"]+)"/)[1];

function bench() {
  let now = 0;
  const timers = new Map();
  const log = { textContent: '', type: '' };
  const transaction = { aborted: false, abort() { this.aborted = true; this.onabort?.(); } };
  const request = { result: null };
  transaction.objectStore = () => ({ get: () => request, put: () => {} });
  const window = {
    setInterval: (run, every) => { timers.set(timers.size + 1, { run, every }); return timers.size; },
    clearInterval: (id) => timers.delete(id),
    RaceErrorBoundary: { report() {}, reported: () => () => false }
  };
  const source = [
    ...script.match(/const MEMORY_WRITE_\w+ = [^\n]+\n/g),
    script.match(/function writeLocalState\([\s\S]*?\n}\n/)[0]
  ].join('\n');
  const write = new Function('window', 'performance', '$', 'showMessage', 'stateDb', 'deps', `
    let state = deps.state, lastLocalWriteToken = null, lastPersistedRevision = 0; const localStateRevision = 1;
    const memoryBroadcastChannel = null, memoryTabId = 'a';
    const isArchiveOutcome = () => false, compactStateForStorage = (x) => x, normalizeState = (x) => x, mergeAccountMemory = (x) => x, refreshMemoryViews = () => {};
    ${source}
    return writeLocalState;`)(window, { now: () => now }, () => log, (target, text, type) => { target.textContent = text; target.type = type; },
    { transaction: () => transaction }, { state: { outcomes: [] } });
  return {
    log, transaction, request, timers, write,
    // Ekran `blocked` ms kilitli kalır, sonra bekleyen zamanlayıcı bir kez çalışır.
    pass(blocked) { now += blocked; for (const { run } of [...timers.values()]) run(); },
    finish() { request.onsuccess(); transaction.oncomplete(); }
  };
}

test('analiz ekranı 9 saniye kilitlerse yavaş yazma uyarısı çıkmaz', async () => {
  const b = bench();
  const saved = b.write({ refreshViews: false });
  b.pass(9000);
  assert.equal(b.log.textContent, '');
  b.finish();
  assert.equal(await saved, true);
  assert.equal(b.log.textContent, '');
  assert.equal(b.timers.size, 0);
});

test('gerçekten yavaş yazma uyarır, kayıt bitince uyarı kalkar', async () => {
  const b = bench();
  const saved = b.write({ refreshViews: false });
  for (let second = 0; second < 7; second += 1) b.pass(1000);
  assert.equal(b.log.textContent, '');
  b.pass(1000);
  assert.equal(b.log.textContent, SLOW);
  b.finish();
  assert.equal(await saved, true);
  assert.equal(b.log.textContent, 'Kayıt tamamlandı; sayfayı kapatabilirsiniz.');
  assert.equal(b.log.type, 'success');
});

test('uyarının yerine başka mesaj yazıldıysa ona dokunulmaz', async () => {
  const b = bench();
  const saved = b.write({ refreshViews: false });
  for (let second = 0; second < 8; second += 1) b.pass(1000);
  b.log.textContent = 'Sonuç kaydedildi.';
  b.finish();
  await saved;
  assert.equal(b.log.textContent, 'Sonuç kaydedildi.');
});

test('telefon on dakika uyursa süren kayıt iptal edilmez; üç dakika gerçekten açık kalan kayıt iptal edilir ve söylenir', async () => {
  const asleep = bench();
  const kept = asleep.write({ refreshViews: false });
  asleep.pass(600000);
  assert.equal(asleep.transaction.aborted, false);
  asleep.finish();
  assert.equal(await kept, true);

  const stuck = bench();
  const lost = stuck.write({ refreshViews: false });
  for (let second = 0; second < 180; second += 1) stuck.pass(1000);
  assert.equal(stuck.transaction.aborted, true);
  assert.equal(await lost, false);
  assert.match(stuck.log.textContent, /yazılamadı/);
});
