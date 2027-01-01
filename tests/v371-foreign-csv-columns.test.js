// v371 — Yabancı resmî CSV: TJK son sütunu (KGS) adsız bırakır. Ayrıştırıcı robot bu yüzden sağlam satırları kaymış
// sanıp "Son 6"yı siliyor, eküri notuna yapışık bahis menüsünü de saymıyordu (tek altılılı kartta ikinci bir altılı doğuyordu).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const parser = require('../parser.js');
const robot = require('../lib/bulletin-normalizer.js');
const optimizer = require('../lib/coupon-optimizer.js');
const { session } = require('./app-harness.js');

const root = path.join(__dirname, '..');
const archive = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'fixtures/blind/foreign-cards.json.gz'))));
// Kör testin kartında "KGS" başlığı elle eklidir; TJK'nın dosyasında yoktur.
const official = (card) => card.program.replace(/(;Son 6 Yarış);KGS[ \t]*$/gm, '$1');
const run = (text) => robot.normalize(text, { parse: parser.parseRacesDetailed });
const races = (text) => parser.parseRacesDetailed(text).races;
const planOf = (text, pools = text) => optimizer.getPoolPlan(races(text), pools).map((pool) => [pool.start, pool.ordinal]);
const markers = (text) => (text.match(/6'LI GANYAN Bu koşudan başlar/g) || []).length;

test('resmî yabancı CSV, kör testin okuduğuyla aynı okunur: Son 6, HP ve KGS kaybolmaz', () => {
  const cards = archive.filter((card, index) => index % 45 === 0);
  assert.ok(cards.length >= 10);
  for (const card of cards) {
    const text = official(card);
    assert.notEqual(text, card.program, 'deneme kartında KGS başlığı silinmiş olmalı');
    const result = run(text);
    assert.deepEqual(races(result.text), races(card.program), `${card.date} ${card.venue}`);
    assert.deepEqual([result.report.shifts, result.report.blanked], [0, 0]);
    assert.ok(result.report.named > 0);
    assert.match(robot.summary(result.report), /adsız son sütun KGS olarak adlandırıldı/);
    assert.deepEqual(planOf(result.text, result.pools), planOf(card.program));
  }
  assert.ok(cards.some((card) => races(run(official(card)).text).some((race) => race.horses.some((horse) => horse.form))));
});

test('tek altılılı kartta eküri notuna yapışık menü de sayılır; olmayan altılı kurulmaz', () => {
  const glued = archive.filter((card) => markers(card.program) === 1 && /eküridir\.\s*GANYAN;[^\n]*\s*$/.test(card.program.trim()));
  assert.ok(glued.length, 'arşivde örnek kart olmalı');
  for (const card of glued.slice(0, 3)) {
    const result = run(official(card));
    assert.ok(result.report.changed);
    assert.equal(planOf(card.program).length, 1);
    assert.deepEqual(planOf(result.text, result.pools), planOf(card.program), `${card.date} ${card.venue}`);
    // Kartın başka bir yeri bozuksa robot metni yeniden yazar; altılının yeri yine menülerden okunur.
    const broken = run(`${official(card)}\nCanlı İzle`);
    assert.notEqual(broken.pools, broken.text);
    assert.deepEqual(planOf(broken.text, broken.pools), planOf(card.program));
  }
});

test('uygulama: resmî yabancı CSV, KGS başlığı yazılı kartla aynı sırayı, olasılığı ve kuponu verir', async () => {
  const card = archive.find((item) => markers(item.program) === 1 && /eküridir\.\s*GANYAN;[^\n]*\s*$/.test(item.program.trim()));
  const analyze = async (text) => {
    const page = session(new Map());
    await page.boot();
    await page.analyze(text);
    page.evaluate('renderKurguCoupons()');
    const view = page.json(`({
      order: lastParsedRaces.map((race) => scoreRace(race, { snapshot: analysisSnapshot }).map((horse) => [horse.number, horse.form, horse.winProbability])),
      coupons: Object.entries(lastCoupons).map(([key, coupon]) => [key, coupon.error || coupon.picks.map((pick) => pick.ranked.slice(0, pick.count).map((horse) => horse.number))])
    })`);
    page.close();
    return view;
  };
  const view = await analyze(official(card));
  assert.deepEqual(view, await analyze(card.program));
  assert.equal(view.coupons.length, 1);
  assert.ok(view.order.flat().some(([, form, probability]) => form && probability > 0));
});

test('başlığa yalnız satırlar kanıtlıyorsa ad yazılır', () => {
  const text = official(archive[0]);
  const named = (value) => run(value).report.named;
  assert.ok(named(text) > 0);
  assert.equal(named(archive[0].program), 0, 'adı yazılı sütuna dokunulmaz');
  const row = /^(\d{1,2};(?:[^;\n]*;){12})[^;\n]*$/gm;
  assert.equal(named(text.replace(row, (line, head) => head.slice(0, -1))), 0, '14. hücresi olmayan tabloya sütun eklenmez');
  assert.equal(named(text.replace(row, '$1ABC')), 0, 'sayı olmayan sütun KGS sayılmaz');
  // Excel'den yapıştırılan aynı kart: sekmeli, başlığın sonunda boş hücre.
  const excel = text.replace(/;/g, '\t').replace(/(Son 6 Yarış)$/gm, '$1\t');
  assert.deepEqual(races(run(excel).text).map((race) => race.horses.map((horse) => [horse.horseNumber, horse.form, horse.daysSinceLastRace])),
    races(archive[0].program).map((race) => race.horses.map((horse) => [horse.horseNumber, horse.form, horse.daysSinceLastRace])));
});
