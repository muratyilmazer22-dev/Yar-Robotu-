// v356 — Kayıp karnesi: kaybettiren ayağın nedeni, sayım kuralları ve gerçek uygulama akışı.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const card = require('../lib/loss-scorecard');
const { packRow } = require('../lib/memory-fifo');
const { loadBacktestRows } = require('../lib/archive-file');

// Gerçek 2 Aralık İstanbul kartı; sonuç ve AGF arşivin kendi kayıtlarıdır.
const archive = loadBacktestRows({ scope: 'domestic' });
const rows = archive.filter((row) => String(row.race_date).slice(0, 10) === '2026-12-02' && row.city === 'İstanbul').sort((a, b) => a.race_no - b.race_no);
const six = rows.slice(0, 6);
const runnersOf = (row) => row.program.runners.map((horse) => ({ number: Number(horse.horseNumber ?? horse.no), name: horse.name, agf: horse.agf })).sort((a, b) => b.agf - a.agf);
const winnersOf = (row) => row.results.runners.filter((horse) => Number(horse.finishPosition) === 1).map((horse) => Number(horse.horseNumber ?? horse.no));
const pickTop = (row, count) => ({ raceNo: Number(row.race_no), horses: runnersOf(row).slice(0, count).map(({ number, name }) => ({ number, name })) });
const coupon = (legs, extra = {}) => ({
  kurgu_id: 'x', kapsam: 'yerli', tarih: '2026-12-02', hipodrom: 'İstanbul', kosu_araligi: '1-6', sira: 1,
  olusturuldu: '2026-12-02T08:00:00.000Z', legs, ...extra
});
const pack = (list) => list.map((row) => packRow({ ...row, race_date: '2026-12-02' }));
const build = (coupons, archiveRows = pack(rows)) => card.build({ domestic: coupons, raceArchive: archiveRows }).domestic;

test('her yatan ayağın tek bir nedeni var ve toplam tutuyor', () => {
  for (const count of [1, 2, 3, 20]) {
    const report = build([coupon(six.map((row) => pickTop(row, count)))]);
    const hits = six.filter((row) => pickTop(row, count).horses.some((horse) => winnersOf(row).includes(horse.number))).length;
    const { total } = report;
    assert.equal(report.coupons, 1);
    assert.equal(total.legs, 6);
    assert.equal(total.hits, hits, `${count} at`);
    assert.equal(total.single + total.budget + total.unseen + total.data, 6 - hits);
    assert.equal(total.single, count === 1 ? 6 - hits : 0);
    assert.equal(report.hit6, hits === 6 ? 1 : 0);
  }
  assert.equal(build([coupon(six.map((row) => pickTop(row, 20)))]).total.expected, 6, 'bütün atlar yazılınca beklenti 6 ayaktır');
});

test('kazananın AGF sırası “kupona sığmadı” ile “piyasa da görmedi”yi ayırır', () => {
  let budget = 0; let unseen = 0;
  for (const row of six) {
    const field = runnersOf(row);
    const winners = winnersOf(row);
    const place = Math.min(...field.filter((horse) => winners.includes(horse.number)).map((horse) => field.filter((other) => other.agf > horse.agf).length + 1));
    if (place <= 2) continue;
    if (place <= card.MARKET_DEPTH) budget += 1; else unseen += 1;
  }
  const { total } = build([coupon(six.map((row) => ({ ...pickTop(row, 2), horses: pickTop(row, 20).horses.filter((horse) => !winnersOf(row).includes(horse.number)).slice(0, 2) })))]);
  assert.equal(total.hits, 0);
  assert.ok(total.unseen >= unseen && total.budget >= budget);
  assert.equal(total.unseen, unseen);
});

test('AGF yoksa neden uydurulmaz, beklenti hesaplanmaz', () => {
  const blind = rows.map((row) => ({ ...row, program: { ...row.program, runners: row.program.runners.map((horse) => ({ ...horse, agf: null, agfValues: [] })) } }));
  const losing = six.map((row) => ({ raceNo: Number(row.race_no), horses: runnersOf(row).filter((horse) => !winnersOf(row).includes(horse.number)).slice(0, 2) }));
  const { total } = build([coupon(losing)], pack(blind));
  assert.equal(total.data, 6);
  assert.equal(total.measured, 0);
});

test('kısmi sonuç ayakları sayılır, altılı sonucu eksik kalır; sonucu olmayan ayak kayıp sayılmaz', () => {
  const report = build([coupon(six.map((row) => pickTop(row, 1)))], pack(rows.slice(0, 2)));
  assert.equal(report.total.legs, 2);
  assert.equal(report.coupons, 0);
  assert.equal(report.waiting, 1);
});

test('aynı altılının son kurgusu sayılır; yarış gününden sonra kurulan ve hipodromu bilinmeyen sayılmaz', () => {
  const legs = six.map((row) => pickTop(row, 1));
  const wide = six.map((row) => pickTop(row, 20));
  const first = coupon(legs);
  const second = coupon(wide, { olusturuldu: '2026-12-02T09:00:00.000Z', butce: 900 });
  assert.equal(build([second, first]).hit6, 1);
  assert.equal(build([first, second, second]).coupons, 1);
  assert.equal(build([coupon(wide, { olusturuldu: '2026-12-02T21:30:00.000Z' })]).total.legs, 0, 'Türkiye saatiyle ertesi gün');
  assert.equal(build([coupon(wide, { hipodrom: '' })]).total.legs, 0);
  const foreign = card.build({ foreign: [coupon(wide, { kapsam: 'yabanci', olusturuldu: '2026-12-02T21:30:00.000Z' })], raceArchive: pack(rows) }).foreign;
  assert.equal(foreign.coupons, 1, 'Amerika kartı gece yarısını geçer');
});

test('iki altılının ortak ayağı bir koşu sayılır; örnek eşiği koşuya bakar', () => {
  const later = rows.slice(2, 8);
  assert.equal(later.length, 6);
  const { total } = build([coupon(six.map((row) => pickTop(row, 2))), coupon(later.map((row) => pickTop(row, 2)), { kosu_araligi: '3-8', sira: 2 })]);
  assert.equal(total.legs, 12);
  assert.equal(total.races, 8);
  assert.equal(total.enough, false);
});

test('başka koşunun sonucu ayağa bağlanmaz; numarası kaymış at adıyla bulunur', () => {
  const legs = six.map((row) => pickTop(row, 3));
  const wrong = pack(rows.map((row) => ({ ...row, race_no: (Number(row.race_no) % rows.length) + 1 })));
  assert.equal(build([coupon(legs)], wrong).total.legs, 0);
  const shifted = legs.map((leg) => ({ ...leg, horses: leg.horses.map((horse) => ({ ...horse, number: horse.number + 30 })) }));
  assert.equal(build([coupon(shifted)]).total.hits, build([coupon(legs)]).total.hits);
});

test('koşu türü kümeleri', () => {
  const type = (raceType) => card.typeOf({ raceType });
  assert.deepEqual(['Maiden/DHÖW', 'Handikap 15 /H2', 'ŞARTLI 4/Dişi', 'ŞARTLI 19', 'KV-8', 'SATIŞ 3', ''].map(type),
    ['Maiden', 'Handikap', 'Şartlı', 'Şartlı', 'KV / Açık / Grup', 'Satış', 'Diğer']);
});

test('gerçek akış: bülten → kurgu → sonuç → karne; bulut yokken de çalışır, puanı ve kaydı değiştirmez', async (t) => {
  const storage = new Map();
  let app = session(storage);
  t.after(() => app.close());
  await app.boot();
  await app.analyze(read('fixtures/days/2026-12-02-istanbul.csv'));
  // Test bugünün tarihinde koşar; kurgular yarış sabahı kurulmuş sayılır.
  await app.evaluate('state.couponArchiveDomestic = state.couponArchiveDomestic.map((item) => ({ ...item, olusturuldu: "2026-12-02T08:00:00.000Z" })); saveState()');
  const comma = (value) => (value ? String(value).replace('.', ',') : '');
  const text = ['İstanbul 02.12.2026', ...rows.flatMap((row) => {
    const program = new Map(row.program.runners.map((horse) => [Number(horse.horseNumber ?? horse.no), horse]));
    return [`${row.race_no}. Koşu 14.00`, row.program.title, 'S\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenörü\tDerece\tGny\tAGF\tSt\tFark\tHP',
      ...row.results.runners.slice().sort((a, b) => a.finishPosition - b.finishPosition).map((runner) => {
        const number = Number(runner.horseNumber ?? runner.no); const horse = program.get(number) || {};
        return [runner.finishPosition, `${runner.name}(${number})`, '', `${horse.sire || ''} - ${horse.dam || ''}`, comma(horse.weight), horse.jockey || '', '', horse.trainer || '', runner.time || '', comma(runner.odds), horse.agf ? `%${comma(horse.agf)}(1)` : '', horse.startStall || '', runner.margin || '', horse.handicapPoints || ''].join('\t');
      })];
  })].join('\n');
  await app.learn(text);
  const read1 = () => app.json('window.RaceLossScorecard.build({ domestic: state.couponArchiveDomestic, foreign: state.couponArchiveForeign, raceArchive: state.raceArchive }).domestic');
  const report = read1();
  const saved = app.json('state.couponArchiveDomestic');
  assert.ok(report.coupons > 0);
  const stored = new Map(saved.map((item) => [item.kosu_araligi, item.isabet]));
  assert.equal(report.total.hits, [...stored.values()].reduce((sum, value) => sum + value, 0), 'karne, kurgu arşivindeki isabetle aynı');
  assert.equal(report.total.data, 0);
  await app.evaluate('renderLearningCenter()');
  assert.match(app.evaluate('$("lossScorecard").innerHTML'), /data-loss-scope="Yerli"[\s\S]*İstanbul[\s\S]*örnek yetersiz/);
  assert.deepEqual(app.json('state.couponArchiveDomestic'), saved, 'karne kayda yazmaz');
  await app.learn(text);
  assert.deepEqual(read1(), report, 'aynı sonuç ikinci kez girilince sayılar değişmez');
  app.close();
  app = session(storage);
  await app.boot();
  assert.deepEqual(read1(), report, 'yenilemeden sonra aynı');
});

test('puanlama ve kupon zinciri karneyi ve kör test özetini okumaz', () => {
  for (const file of ['scoring.js', 'parser.js', 'lib/live-chain.js', 'lib/value-ladder.js', 'lib/coupon-ladder.js', 'lib/coupon-protection.js', 'lib/foreign-engine.js', 'lib/model-selection.js', 'lib/approved-weights.js']) {
    assert.doesNotMatch(read(file), /loss-scorecard|RaceLossScorecard|coupon-blind-summary/, file);
  }
});
