'use strict';
// v359.0 — Şef katmanının dört hatası + Muhakeme Ortağı'nın arayüze bağlanması.
// Şef: kuponu, eksik AGF'yi, gerçek 0'ı ve Son 6'nın yönünü doğru okur; puanı ve kuponu değiştirmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT, read, session } = require('./app-harness');
const astra = require('../lib/astra-orchestrator');
const core = require('../lib/local-astra-core');
const api = require('../api/astra-orchestrator');

const fixture = (name) => fs.readFileSync(path.join(ROOT, 'fixtures', name), 'utf8');
const horse = (number, extra = {}) => ({ number, name: `AT ${number}`, score: 80 - number, agf: 40 - number * 5, weight: 57, daysSinceLastRace: 20, last6: '555555', marketRank: number, coverage: 80, features: {}, ...extra });
const field = (size = 6, extra = () => ({})) => Array.from({ length: size }, (_, index) => horse(index + 1, extra(index + 1)));
const build = (races, rankedByRace, coupons = []) => astra.buildInput({ races, rankedByRace, coupons, meta: { unitPrice: 1.25, budget: 300 } });
const race = (no, horses = field(), extra = {}) => ({ no, type: 'Handikap 15', distance: 1400, surface: 'Kum', horses, ...extra });

// ---------------------------------------------------------------- 1) kupon
test('Şef kuponda yazılı atları görür: seçim, tek ayak, eküri ve 2. altılının ayak numarası', () => {
  const races = [1, 2, 3, 4, 5, 6, 7, 8].map((no) => race(no));
  const [a, b, c] = field();
  const pick = (no, count, ranked = field()) => ({ no, count, ranked });
  const coupon = { ordinal: 2, columns: 8, total: 10, picks: [pick(3, 1), pick(4, 2), pick(5, 1, [{ ...a, isCoupled: true, members: [a, b] }, c]), pick(6, 2), pick(7, 2), pick(8, 1)] };
  const input = build(races, races.map(() => field()), [coupon]);
  assert.deepEqual(input.couponDraft[0].picks.map((row) => [row.leg, row.count, row.numbers]), [[3, 1, [1]], [4, 2, [1, 2]], [5, 1, [1, 2]], [6, 2, [1, 2]], [7, 2, [1, 2]], [8, 1, [1]]]);
  const { coverage } = core.buildReport(input);
  assert.deepEqual(coverage.rows.map((row) => [row.leg, row.countNow]), [[3, 1], [4, 2], [5, 1], [6, 2], [7, 2], [8, 1]], 'kuponda olmayan 1. ve 2. koşu için satır yazılmaz');
  assert.equal(coverage.columnsNow, 8);
  const sent = api.promptPayload(input).couponDraft[0].picks;
  assert.deepEqual(sent.map((row) => [row.leg, row.count, row.numbers.length]), [[3, 1, 1], [4, 2, 2], [5, 1, 2], [6, 2, 2], [7, 2, 2], [8, 1, 1]]);
});

test('gerçek kartlarda Şef\'in gördüğü kupon ekrandaki kuponla aynı; puan ve kupon bayt-eşit kalır', async () => {
  for (const name of ['istanbul-2026-11-15-r1-r6.txt', 'izmir-2026-09-12-r1-r6.txt', 'valparaiso-2026-12-23-real.txt', 'penn-national-2026-12-18-tjk-copy.txt']) {
    const app = session(new Map());
    try {
      await app.boot();
      await app.analyze(fixture(name));
      const freeze = () => app.evaluate('JSON.stringify([lastCoupons, lastParsedRaces, lastParsedRaces.map((race) => scoreRace(race, { snapshot: analysisSnapshot }).map((horse) => [horse.number, horse.score, horse.modelShare]))])');
      const before = freeze();
      const seen = app.json(`(() => { const input = astraBuildInput(); window.RaceLocalAstraCore.buildReport(input);
        return { draft: input.couponDraft.map((row) => row.picks.map((pick) => [input.legs.find((leg) => leg.leg === pick.leg).race, pick.count])),
          real: Object.values(lastCoupons).filter((coupon) => coupon.picks).map((coupon) => coupon.picks.map((pick) => [Number(pick.no), pick.count])) }; })()`);
      assert.ok(seen.real.length > 0, name);
      assert.deepEqual(seen.draft, seen.real, name);
      assert.equal(freeze(), before, name);
    } finally { app.close(); }
  }
});

// ---------------------------------------------------------------- 2) eksik AGF
test('AGF hiç yoksa pay null kalır; "%0" dağınık piyasa, kaos ve PAS GEÇ uyarısı uydurulmaz', () => {
  const blank = () => field(6, () => ({ agf: null, marketRank: null, coverage: null }));
  const input = build([1, 2, 3, 4, 5, 6].map((no) => race(no, blank())), [1, 2, 3, 4, 5, 6].map(blank));
  assert.deepEqual([input.legs[0].top2AgfShare, input.legs[0].agfMass], [null, null]);
  const report = core.buildReport(JSON.parse(JSON.stringify(input)));
  assert.doesNotMatch(JSON.stringify(report), /%0\b|Piyasa dağınık|düşük veri kapsamı/);
  assert.match(JSON.stringify(report), /AGF verisi yok; piyasa dağılımı ölçülemedi/);
  assert.deepEqual([report.decision.chaos.chaos.length, report.kasa.noBet], [0, false]);
  // Ölçülmüş dağınık piyasa uyarısı aynen çalışır.
  const spread = () => field(6, () => ({ agf: 16 }));
  assert.match(JSON.stringify(core.buildReport(build([race(1, spread())], [spread()]))), /Piyasa dağınık \(ilk-2 AGF payı %33\.3\)/);
});

// ---------------------------------------------------------------- 3) gerçek 0
test('bültende basılı %0 AGF 0 olarak gider; gelmemiş AGF null kalır', () => {
  const ranked = field(4, (number) => (number >= 3 ? { agf: null } : {}));
  const raw = field(4, (number) => ({ agf: number === 3 ? 0 : number === 4 ? null : 40 - number * 5 }));
  const [leg] = build([race(1, raw)], [ranked]).legs;
  assert.deepEqual(leg.horses.map((row) => row.agf), [35, 30, 0, null]);
  assert.deepEqual([leg.agfMass, leg.top2AgfShare], [65, 100]);
  assert.deepEqual(api.promptPayload({ legs: [leg] }).legs[0].horses.map((row) => row.agf), [35, 30, 0, null]);
});

// ---------------------------------------------------------------- 4) Son 6 yönü
test('Son 6 soldan sağa eski → yeni okunur: tabela kanıtı en sağdaki haneden gelir', () => {
  const evidence = (last6) => {
    const ranked = field(6, (number) => (number === 5 ? { last6, features: { distanceFit: 70, trackFit: 70 } } : {}));
    return JSON.stringify(build([race(1, ranked)], [ranked]).deterministic.sleepers);
  };
  assert.doesNotMatch(evidence('342116'), /tabelada/, 'son yarış 6.');
  assert.match(evidence('698752'), /son yarışta tabelada \(Son 6: 698752\)/);
  assert.doesNotMatch(evidence('111110'), /tabelada/, '0 = 10. ve sonrası');
  assert.match(evidence('S0Ç8Ç7Ç6Ç6Ç2'), /Son 6: S0Ç8Ç7Ç6Ç6Ç2/, 'harfli biçim kısaltılmaz');
  // Yerel uzman kopyası: sınıf atlama riski ve tabela primi aynı yönü okur.
  const trap = (last6) => JSON.stringify(core.buildReport(build([race(1)], [field(6, (number) => (number === 1 ? { last6, features: { classHistory: 30 } } : {}))])).favoriteRisks);
  assert.match(trap('987651'), /sınıf atlama riski/);
  assert.doesNotMatch(trap('156789'), /sınıf atlama riski/);
  assert.match(read('api/astra-orchestrator.js'), /`form` soldan sağa ESKİDEN YENİYE yazılır/);
});

test('önbellek anahtarı seçilen atları ve formu taşır; eski sürümün yanlış raporu geri gelmez', () => {
  const key = (count, last6) => { const ranked = field(6, () => ({ last6 })); return astra.buildCacheKey(build([race(1, ranked)], [ranked], [{ ordinal: 1, columns: 2, total: 2.5, picks: [{ no: 1, count, ranked }] }])); };
  assert.equal(new Set([key(1, '123456'), key(2, '123456'), key(1, '654321')]).size, 3);
});

// ---------------------------------------------------------------- Muhakeme paneli
// Tarayıcı Worker'ının yerine geçen, worker.js dosyasının kendisini çalıştıran düzenek. Cevap zamanlayıcısız
// gelir, çünkü app-harness bütün zamanlayıcıları 5 ms ile sınırlar (2 sn'lik süre dahil).
const WORKER = (mode) => `globalThis.__workers = []; globalThis.Worker = class { constructor(url) { this.url = url; __workers.push(this); ${mode === 'throw' ? "throw new Error('Worker yok');" : ''} }
  terminate() { this.closed = true; } postMessage(data) { const text = JSON.stringify(data); Promise.resolve().then(() => { ${mode === 'ok' ? 'this.onmessage({ data: JSON.parse(__reason(text)) })' : mode === 'error' ? "this.onerror(new Error('çöktü'))" : mode === 'empty' ? 'this.onmessage({ data: null })' : ''} }); } };`;
function reason(text) {
  const self = {};
  const context = vm.createContext(self);
  let answer = '';
  Object.assign(self, { self, postMessage: (data) => { answer = JSON.stringify(data); } });
  self.importScripts = (...files) => files.forEach((file) => vm.runInContext(read(`src/reasoning/${file}`), context));
  vm.runInContext(read('src/reasoning/worker.js'), context);
  self.onmessage({ data: JSON.parse(text) });
  return answer;
}
async function panelOf(mode, name = 'istanbul-2026-11-15-r1-r6.txt') {
  const app = session(new Map());
  app.sandbox.__reason = reason;
  app.evaluate(WORKER(mode));
  await app.boot();
  await app.analyze(fixture(name));
  const panel = app.byId('reasoningPanel');
  const lines = (html) => (html.match(/<details/g) || []).length;
  app.evaluate('scheduleReasoning()');
  const waiting = panel.innerHTML;
  for (let turn = 0; turn < 200 && /loading/.test(panel.innerHTML); turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  const out = { html: panel.innerHTML, coupons: app.evaluate('JSON.stringify(lastCoupons)'), scores: app.evaluate('JSON.stringify(lastAnalysis.map((run) => run.predictions || run.horses || run))'), cards: app.byId('kosuSonucAlani').innerHTML, workers: app.json('__workers.map((worker) => [worker.url, worker.closed === true])'), failures: app.json('window.RaceErrorBoundary.failures().map((row) => row.name)') };
  // Satır sayısı değişmez ve kapalı başlar: not gelince sayfa uzamaz.
  assert.match(waiting, /data-reasoning="loading"/);
  assert.equal(lines(out.html), lines(waiting));
  assert.doesNotMatch(out.html, /<details[^>]* open/);
  app.evaluate('resetBulletinSession()');
  out.afterReset = panel.innerHTML;
  app.close();
  return out;
}

test('Muhakeme paneli: çalışır, hata/boş/zaman aşımında uyarır; kupon her durumda bayt-eşit', async () => {
  const ok = await panelOf('ok');
  assert.match(ok.html, /data-reasoning="ok"/);
  assert.doesNotMatch(ok.cards, /görüntülenemedi/, 'panel, Analiz sekmesindeki koşu kartlarını bozmaz');
  assert.match(ok.html, /Birinci altılı · Çelişki: \d+ HIGH/);
  assert.match(ok.html, /Destek: AGF %59/);
  assert.deepEqual(ok.workers, [['/src/reasoning/worker.js', true]], 'iş bitince Worker kapatılır');
  assert.equal(ok.afterReset, '', 'yeni bültende eski not kalmaz');
  assert.equal(ok.failures.includes('reasoningPartner'), false);
  // Düzenekte zamanlayıcı kısaltılmıştır: cevap vermeyen Worker zaman aşımına düşer.
  for (const [mode, reasonCode] of [['throw', 'engine_error'], ['error', 'engine_error'], ['empty', 'empty_output'], ['silent', 'timeout']]) {
    const out = await panelOf(mode);
    assert.match(out.html, new RegExp(`data-reason="${reasonCode}"`), mode);
    assert.match(out.html, /Analiz ve kupon etkilenmedi/, mode);
    assert.equal(out.coupons, ok.coupons, mode);
    assert.equal(out.scores, ok.scores, mode);
    assert.ok(out.failures.includes('reasoningPartner'), mode);
  }
});

test('Muhakeme paneli ön önbellekte ve kapatılabilir; motor sayfaya yüklenmez', () => {
  const worker = read('service-worker.js');
  for (const file of ['validate', 'snapshot', 'text-tr', 'host', 'rules', 'engine', 'worker']) assert.ok(worker.includes(`"./src/reasoning/${file}.js"`), file);
  assert.match(read('script.js'), /isEnabled\?\.\("reasoningPartner"\) !== false/);
  assert.doesNotMatch(read('index.html'), /src\/reasoning\/(engine|rules|prompt|worker)\.js/);
});
