// v364.1 — BÜTÇE YENİLEMEDEN SONRA KALIR: analiz bitince taslak silinir; bütçe kayıtlı bültenden okunmazsa
// yenilenen sayfa aynı kuponu varsayılan 80 TL ile kuruyordu.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');

const PROGRAM = read('fixtures/izmir-2026-12-27-tjk-program.csv');
const box = (app) => app.byId('butceInput').value;
const coupons = (app) => {
  app.evaluate('renderKurguCoupons()');
  return app.byId('kurguCoupons').innerHTML.match(/\d+ kolon · [\d.]+ TL/g);
};
const drafts = (app) => app.json('state.bulletins.filter((item) => item.id === "draft-program").length');

async function analyzed(t) {
  const storage = new Map();
  const app = session(storage);
  t.after(app.close);
  await app.boot();
  await app.analyze(PROGRAM);
  return { app, storage };
}
async function reload(t, storage, prepare = () => {}) {
  const app = session(storage);
  t.after(app.close);
  prepare(app);
  await app.boot();
  return app;
}
// Bütçe kutusunun sayfadaki "input" işleyicisi: taslağı yazar; kayıt diske inince yenilenir.
async function type(app, budget) {
  app.byId('butceInput').value = budget;
  app.evaluate('saveBulletinDraft("program", { text: "", budget: document.getElementById("butceInput").value })');
  await app.evaluate('persistStateLocally()');
}

test('analizden sonra yenilenen sayfa aynı bütçeyi ve aynı kuponu gösterir', async (t) => {
  const { app, storage } = await analyzed(t);
  assert.equal(drafts(app), 0, 'analiz taslağı siler; bütçe yalnız kayıtlı bültendedir');
  const before = coupons(app);
  assert.equal(before.length, 4, 'iki altılı; her birinde tek kupon ve parçalı kupon (v374, v375)');
  const second = await reload(t, storage);
  assert.equal(box(second), '300');
  assert.deepEqual(coupons(second), before);
  assert.doesNotMatch(second.byId('kurguCoupons').innerHTML, /Bütçe girilmedi/);
  // İkinci yenileme de aynı; kupon arşivine ikinci kayıt düşmez.
  const archived = second.json('state.couponArchiveDomestic.length');
  await second.evaluate('persistStateLocally()');
  const third = await reload(t, storage);
  assert.equal(box(third), '300');
  assert.deepEqual(coupons(third), before);
  assert.equal(third.json('state.couponArchiveDomestic.length'), archived);
});

test('analizden sonra değiştirilen bütçe kayıttakinin önüne geçer; silinen bütçe geri gelmez', async (t) => {
  const { app, storage } = await analyzed(t);
  await type(app, '150');
  const changed = await reload(t, storage);
  assert.equal(box(changed), '150');
  // Sıra: tek kupon, parçalı kupon. Parçalı kartın tutarını sistem seçer, bütçenin en çok %125'i (v375); 300 TL'de en az 225 TL olurdu.
  const totals = coupons(changed).map((line) => Number(line.match(/([\d.]+) TL/)[1]));
  assert.equal(totals.length, 4);
  assert.ok(totals.every((total, index) => total <= (index % 2 ? 188 : 150)), String(totals));
  await type(changed, '');
  assert.equal(box(await reload(t, storage)), '');
});

test('açılışta yazılmış bütçenin üstüne kayıttaki yazılmaz', async (t) => {
  const { storage } = await analyzed(t);
  const second = await reload(t, storage, (app) => { app.byId('butceInput').value = '600'; });
  assert.equal(box(second), '600');
});
