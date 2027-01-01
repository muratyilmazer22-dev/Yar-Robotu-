// v356 — Ekrandaki kupon kör testi: sayılar gerçek ölçümden, ölçüm bugünkü kuraldan olmalı.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const summaryScript = require('../scripts/coupon-blind-summary');
const { read, session } = require('./app-harness.js');

const stored = JSON.parse(fs.readFileSync(summaryScript.FILE, 'utf8'));

test('özet, bugünkü kural ve veriyle ölçülmüş', () => {
  assert.equal(stored.fingerprint, summaryScript.fingerprint(), 'kural değişmiş: npm run blind:summary');
  for (const file of ['scoring.js', 'parser.js', 'lib/live-chain.js', 'lib/value-ladder.js', 'lib/coupon-ladder.js', 'lib/foreign-engine.js', 'lib/approved-weights.js', 'lib/autonomous-mesh/orchestrator.js', 'lib/autonomous-mesh/maiden-bot.js']) {
    assert.ok(summaryScript.MEASURED_CODE.includes(file), file);
  }
});

test('özetin sayıları kendi içinde tutarlı', () => {
  for (const scope of ['domestic', 'foreign']) {
    const { budgets, races, from, to } = stored[scope];
    assert.deepEqual(budgets.map((row) => row.budget), [100, 150, 300, 600, 1200]);
    assert.ok(races > 1000 && from < to);
    budgets.forEach((row, index) => {
      assert.ok(row.hit6 <= row.hit5 && row.hit5 <= row.hit4 && row.hit4 <= row.pools);
      assert.ok(row.singleHits <= row.singles && row.paidPools <= row.pools);
      assert.ok(row.spent <= row.paidPools * row.budget, 'harcama bütçeyi aşmaz');
      if (index) assert.ok(row.hit6 >= budgets[index - 1].hit6, 'KURAL A: bütçe artınca 6/6 azalmaz');
    });
  }
});

test('compact: ikramiyesi bilinmeyen altılı geri dönüşe girmez', () => {
  const cell = { a: [6, 1, 1, 100, 250], b: [5, 0, 0, 100, 0], c: [6, 0, 0, 0, 0] };
  const out = summaryScript.compact({ races: { x: 1 }, proof: { banko: [2, 1] }, budgets: { 100: cell, 150: cell, 300: cell, 600: cell, 1200: cell } }, ['2026-09-01', '2026-12-26']);
  assert.deepEqual(out.budgets[0], { budget: 100, pools: 3, hit6: 2, hit5: 3, hit4: 3, singles: 1, singleHits: 1, paidPools: 2, spent: 200, returned: 250, largest: 250, returnRate: 125 });
});

test('ekran özetin sayılarını basar; dosya yüklenemezse söyler ve yeniden dener', async (t) => {
  const app = session(new Map());
  t.after(() => app.close());
  await app.boot();
  await app.evaluate('loadCouponBlindSummary()');
  assert.match(app.evaluate('$("couponBlindSummary").innerHTML'), /yüklenemedi/);
  app.sandbox.SUMMARY = stored;
  await app.evaluate('fetch = async () => ({ ok: true, json: async () => SUMMARY }); loadCouponBlindSummary()');
  const html = app.evaluate('$("couponBlindSummary").innerHTML');
  for (const label of ['Yerli', 'Yabancı', '300 TL', '6/6']) assert.ok(html.includes(label), label);
  const row = stored.domestic.budgets[1];
  const amount = (value) => value.toLocaleString('tr-TR');
  for (const cell of stored.foreign.budgets.slice(1, 3)) assert.ok(html.includes(`${cell.budget} TL'de ${amount(cell.singles)} ayağın ${amount(cell.singleHits)} tanesinde`), `${cell.budget} TL tek isabeti`);
  assert.ok(html.includes(`<td>${row.hit6}<br>`));
  assert.match(html, /Hiçbir bütçe kâr etmiyor/);
});

test('%100 yalnız tek bir ikramiyeyle geçildiyse ekran bunu söyler ve kârlı demez', async (t) => {
  const app = session(new Map());
  t.after(() => app.close());
  await app.boot();
  const shown = (row) => { app.sandbox.SUMMARY = { ...stored, domestic: { ...stored.domestic, budgets: stored.domestic.budgets.map((item) => (item.budget === 300 ? { ...item, ...row } : { ...item, returned: 0, largest: 0, returnRate: 0 })) } }; return app.evaluate('couponBlindSummaryMarkup(SUMMARY)'); };
  const lucky = shown({ spent: 100000, returned: 104000, largest: 40000, returnRate: 104 });
  assert.match(lucky, /Yerli 300 TL'nin dönüşü tek bir 40\.000 TL'lik ikramiyeden geliyor; o çıkınca 100 TL'nin dönüşü 64 TL\..*Hiçbir bütçe kâr etmiyor/);
  const spread = shown({ spent: 100000, returned: 150000, largest: 20000, returnRate: 150 });
  assert.doesNotMatch(spread, /Hiçbir bütçe kâr etmiyor|tek bir/);
});

test('özet dosyası çevrimdışı önbellekte ve ekranda yeri var', () => {
  assert.match(read('service-worker.js'), /"\.\/data\/coupon-blind-summary\.json"/);
  assert.match(read('index.html'), /id="couponBlindSummary"/);
  assert.match(read('index.html'), /id="lossScorecard"/);
});
