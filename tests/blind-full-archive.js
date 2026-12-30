// Tam arşiv kör testinin ortak denetimi (yerli ve yabancı dosyaları ayrı süreçte, paralel koşar). Kazanan kupon kurulana kadar gizlidir;
// ağaçlar ileri yürüyen eğitimle (her ay yalnız önceki günlerden), kıyas v363.0'ın aynı kartlardaki kendi sonucuyladır.
const test = require('node:test');
const assert = require('node:assert/strict');
const gate = require('../scripts/blind-gate');

module.exports = function fullArchive(scope, floors) {
  test(`tam arşiv kör test (${scope}): sıralama ve kupon v363.0'ın altına inmez`, async () => {
    const report = gate.compare(await gate.runParallel({ scope }), gate.baselineOf(scope));
    assert.ok(report.races >= floors.races, `koşu ${report.races}`);
    // İki taban birden: v363.0'dan iyi olmalı ve bugünkü isabetin altına inmemeli.
    assert.ok(report.top1[1] >= Math.max(report.top1[0], floors.top1), `ilk-1 %${report.top1}`);
    assert.ok(report.top3[1] >= Math.max(report.top3[0], floors.top3), `ilk-3 %${report.top3}`);
    for (const budget of [150, 300, 600, 1200]) {
      const { old, now, pools } = report.budgets[budget];
      assert.ok(pools >= floors.pools);
      for (const key of ['hit6', 'hit5', 'hit4']) assert.ok(now[key] >= old[key], `${budget} TL ${key} ${old[key]} → ${now[key]}`);
    }
    // 150 TL'ye kadar her kuponda tam iki tek vardır.
    for (const budget of [100, 150]) assert.ok(report.budgets[budget].now.singles >= report.budgets[budget].pools * 1.9, `${budget} TL tek ${report.budgets[budget].now.singles}`);
    assert.ok(report.budgets[150].now.singleRate >= floors.rate, `tek %${report.budgets[150].now.singleRate}`);
  });
};
