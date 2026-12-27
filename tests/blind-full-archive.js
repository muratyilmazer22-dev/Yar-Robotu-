// Tam arşiv kör testinin ortak denetimi (yerli ve yabancı dosyaları ayrı süreçte, paralel koşar).
const test = require('node:test');
const assert = require('node:assert/strict');
const gate = require('../scripts/blind-gate');

module.exports = function fullArchive(scope, floors) {
  test(`tam arşiv kör test (${scope}): sıralama, tek ve 300 TL kupon v349'un üstünde`, async () => {
    const report = gate.compare(await gate.runParallel({ scope }), gate.baselineOf(scope));
    assert.ok(report.races >= floors.races);
    // İki taban birden: v349'dan iyi olmalı ve bugünkü isabetin altına inmemeli.
    assert.ok(report.top1[1] >= Math.max(report.top1[0], floors.top1), `ilk-1 %${report.top1}`);
    assert.ok(report.top3[1] >= Math.max(report.top3[0] + floors.top3Gain, floors.top3), `ilk-3 %${report.top3}`);
    const { old, now, pools } = report.budgets[300];
    assert.ok(pools >= floors.pools);
    assert.ok(old.singles <= 6, 'v349 neredeyse hiç tek atmıyordu');
    assert.ok(now.singles >= floors.singles && now.singleRate >= floors.rate, `tek ${now.singleHits}/${now.singles}`);
    for (const key of ['hit6', 'hit5', 'hit4']) assert.ok(now[key] > old[key], `${key} ${old[key]} → ${now[key]}`);
    const total = (index) => gate.BUDGETS.reduce((sum, budget) => sum + report.budgets[budget][index].hit6, 0);
    assert.ok(total('now') > total('old'), `6/6 toplamı ${total('old')} → ${total('now')}`);
  });
};
