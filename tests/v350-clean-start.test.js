// v350 — TEMİZ BAŞLANGIÇ: bülten kutusu her açılışta boştur; analiz ve öğrenme arşivi durur,
// aynı oturumdaki biriktirme bozulmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');

const PROGRAM = `İstanbul 15.11.2026 Pazar\n${read('fixtures/istanbul-2026-11-15-r1-r6.txt')}`;

test('sayfa yenilenince kutu boş, kayıtlı analiz ve arşiv yerinde', async (t) => {
  const storage = new Map();
  const first = session(storage);
  t.after(first.close);
  await first.boot();
  await first.analyze(PROGRAM);
  first.evaluate('saveBulletinDraft("program")');
  // Taslak gecikmeli yazılır ve işlev söz döndürmez: yeni oturum ancak kayıt diske inince açılır.
  for (let turn = 0; turn < 400 && !(storage.get('race-analysis-v1') || '').includes('draft-program'); turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.match(storage.get('race-analysis-v1') || '', /draft-program/, 'taslak diske yazılır');
  const before = first.snapshot();
  const bulletins = first.json('state.bulletins.length');
  assert.equal(before.predictions, 6);
  assert.equal(first.byId('hamBultenInput').value, PROGRAM, 'aynı oturumda metin kutuda kalır');

  const second = session(storage);
  t.after(second.close);
  // Tarayıcının form belleği eski metni geri yazmış olsa bile kutu temizlenir.
  second.byId('hamBultenInput').value = 'ESKİ OTURUM METNİ';
  await second.boot();
  assert.equal(second.byId('hamBultenInput').value, '');
  const after = second.snapshot();
  assert.equal(after.predictions, 6, 'tahmin arşivi silinmez');
  assert.equal(after.ledger, before.ledger, 'robot karar defteri silinmez');
  assert.ok(second.json('state.bulletins.length') >= bulletins, 'bülten arşivi silinmez');
  assert.match(second.byId('kosuSonucAlani').innerHTML, /EFE KAPTAN/, 'son analiz ekranda durur');
  assert.equal(second.byId('hamBultenInput').value, '', 'geri yükleme kutuya metin yazmaz');
});

test('yenilenen sayfada yabancı kart yabancı kalır: 1,00 TL ve yabancı olasılığı', async (t) => {
  const zlib = require('node:zlib');
  const path = require('node:path');
  const cards = JSON.parse(zlib.gunzipSync(require('node:fs').readFileSync(path.join(__dirname, '../fixtures/blind/foreign-cards.json.gz'))));
  const card = cards.find((item) => item.date === '2026-12-10' && item.venue.startsWith('Charles Town'));
  const storage = new Map();
  const first = session(storage);
  t.after(first.close);
  await first.boot();
  await first.analyze(card.program);
  const rule = /Net koşu: lider #2 GOLDEN BOSS MAN \(USA\) %\d+ \(AGF %68\)/;
  assert.match(first.byId('kosuSonucAlani').innerHTML, rule);
  const second = session(storage);
  t.after(second.close);
  await second.boot();
  assert.equal(second.byId('hamBultenInput').value, '');
  assert.match(second.byId('kosuSonucAlani').innerHTML, rule);
  assert.equal(second.evaluate('bulletinIsForeign'), true);
  const scores = 'lastParsedRaces.map((race) => scoreRace(race, { snapshot: analysisSnapshot }).map((horse) => [horse.number, horse.score]))';
  assert.deepEqual(second.json(scores), first.json(scores), 'yenileme puanı değiştirmez');
  assert.equal(Number(second.byId('birimInput').value), 1);
});

test('aynı oturumda ikinci tablo üstüne eklenir; "Bülteni temizle" kadar korunur', () => {
  const smart = require('../lib/smart-paste.js');
  const parser = require('../parser.js');
  const workout = 'İdman Bilgileri\n1. Koşu\nAt No\tAt Adı\t1000m\t800m\tİdman Jokeyi\tİdman Tarihi\tPist\n1\tEFE KAPTAN\t1.04.20\t0.50.10\tA.JOKEY\t10.11.2026\tKum';
  const merged = smart.accumulate(PROGRAM, workout, parser.parseBulletinMetadata);
  assert.ok(!merged.conflict);
  assert.match(merged.text, /İdman Bilgileri/);
  assert.equal(parser.parseRacesDetailed(merged.text.split('İdman Bilgileri')[0]).races.length, 6);
});
