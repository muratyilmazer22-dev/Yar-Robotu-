// v369 — "Ganyanda değerli at" listesi (yalnız yerli): kural, eküri, eksik veri ve ekran. Puanı, sırayı ve kuponu değiştirmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness');
const value = require('../lib/ganyan-value');
const strategy = require('../lib/strategy-summary');
const flags = require('../lib/feature-flags');

const horse = (number, chance, market, extra = {}) => ({ number, name: `AT ${number}`, winProbability: chance, marketProbability: market, ...extra });
const race = (horses, extra = {}) => ({ no: 1, time: '14:00', measured: true, horses, ...extra });
const numbers = (list) => list.rows.map((row) => `${row.no}:${row.number}`);

test('kural: olasılık AGF payının en az 1,25 katı ve en az %8; koşu sırası korunur, girdi değişmez', () => {
  assert.deepEqual([value.RATIO, value.FLOOR], [1.25, 0.08]);
  const input = [
    race([horse(1, 0.5, 0.41), horse(2, 0.25, 0.2), horse(3, 0.0799, 0.02), horse(4, 0.08, 0.05), horse(5, 0.2, 0.16, { scratched: true })], { no: 3 }),
    race([horse(7, 0.6, 0.48), horse(8, 0.4, 0.52)], { no: 4 })
  ];
  const before = JSON.stringify(input);
  const list = value.listOf(input);
  assert.deepEqual(numbers(list), ['3:2', '3:4', '4:7']);
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual([list.races, list.pending, list.unmeasured], [2, [], []]);
  assert.match(value.markup(list), /data-ganyan-value="3"[\s\S]*3 at · 2 koşu/);
});

test('eküri tek bahistir: iki ortak da kurala uysa tek satır yazılır, ortağı söylenir', () => {
  const list = value.listOf([race([horse(1, 0.3, 0.2, { couplingGroup: 'E-1' }), horse(5, 0.2, 0.1, { couplingGroup: 'e1' }), horse(2, 0.2, 0.15), horse(3, 0.3, 0.55)])]);
  assert.deepEqual(list.rows.map((row) => [row.number, row.partners]), [[1, [5]], [2, []]]);
  assert.match(value.markup(list), /Eküri #5: aynı bahis/);
});

test('eksik veri: AGF yoksa ya da koşuyu uzun geçmiş modeli puanlamadıysa liste uydurulmaz, söylenir', () => {
  const pending = value.listOf([race([{ number: 1, name: 'A' }, { number: 2, name: 'B' }])]);
  assert.deepEqual([pending.rows, pending.pending], [[], [1]]);
  assert.match(value.markup(pending), /liste kurulmadı[\s\S]*1\. koşu: AGF yayınlanmadı/);
  const old = value.listOf([race([horse(1, 0.6, 0.3), horse(2, 0.4, 0.7)], { measured: false }), race([horse(1, 0.5, 0.5), horse(2, 0.5, 0.5)], { no: 2 })]);
  assert.deepEqual([old.rows, old.unmeasured], [[], [1]]);
  assert.match(value.markup(old), /kurala uyan at yok[\s\S]*1\. koşu: uzun geçmiş modeli puanlamadı/);
  assert.equal(value.markup(value.listOf([])), '');
  assert.equal(value.markup(value.listOf(null)), '');
});

test('ekrandaki ölçüm sayıları ölçüm belgesindekilerdir; at adı HTML olarak çalışmaz', () => {
  const html = value.markup(value.listOf([race([horse(1, 0.6, 0.3, { name: '<img src=x>' }), horse(2, 0.4, 0.7)])]));
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /18\.200 atın %21 kadarı kazandı; her birine 1 TL ganyan, ortalama 1,13 TL döndü/);
  assert.match(html, /<strong>AGF kesinleşince bakın<\/strong>/);
  assert.match(html, /Kazanç garantisi yoktur/);
  const doc = read('docs/GANYAN-DEGERLI-AT-OLCUMU.md');
  const { bets, wonRate, back, longestLoss } = value.EVIDENCE;
  for (const text of [bets.toLocaleString('tr-TR'), `%${(wonRate * 100).toFixed(1).replace('.', ',')}`, `%${(back * 100).toFixed(1).replace('.', ',')}`, `${longestLoss} bahis`]) assert.ok(doc.includes(text), text);
});

test('uygulama: gerçek yerli kartta liste ekrandaki olasılıktan kurulur; kupon ve sıra bayraktan etkilenmez, yenileme aynı listeyi verir', async (t) => {
  assert.equal(flags.isEnabled('ganyanValue'), true);
  const program = read('fixtures/izmir-2026-12-27-tjk-program.csv');
  const storage = new Map();
  const app = session(storage);
  t.after(app.close);
  await app.boot();
  const shown = () => app.byId('ganyanValueList').innerHTML;
  const decision = () => app.json('({ order: lastAnalysis.map((race) => race.horses.map((horse) => [horse.number, horse.score, horse.modelShare])), coupons: Object.values(lastCoupons).map((coupon) => [coupon.total, coupon.picks.map((pick) => pick.ranked.slice(0, pick.count).map((unit) => unit.number))]) })');
  const setFlag = (name, on) => { app.evaluate(`window.RaceFeatureFlags.setFlag("${name}", ${on}); renderGanyanValue()`); return shown(); };
  await app.analyze(program.replace('27/12/2026', '03/01/2027'));
  const html = shown();
  const cards = app.json('lastParsedRaces.map((race) => ({ no: race.no, horses: scoreRace(race, { snapshot: analysisSnapshot }).map((horse) => ({ number: horse.number, name: horse.name, chance: horse.winProbability, market: horse.marketProbability, group: horse.couplingGroup })) }))');
  // Eküri tek bahistir: gruptan yalnız olasılığı en yüksek değerli at yazılır, ortakları yanında söylenir.
  const expected = cards.flatMap((card) => {
    const fits = card.horses.filter((item) => item.chance >= 0.08 && item.chance >= 1.25 * item.market);
    return fits.filter((item) => !item.group || fits.every((other) => other.group !== item.group || other.chance <= item.chance))
      .map((item) => ({ ...item, no: card.no, partners: item.group ? card.horses.filter((other) => other !== item && other.group === item.group).map((other) => `#${other.number}`).join(', ') : '' }));
  });
  assert.ok(expected.length > 0);
  const rows = [...html.matchAll(/<tr><th scope="row">(\d+)\. koşu.*?<td>#(\d+) ([^<]+)(?:<small>Eküri ([^<]+): aynı bahis<\/small>)?<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td>/g)].map((match) => match.slice(1, 7).map((value) => value || '').join('|'));
  assert.deepEqual(rows.sort(), expected.map((item) => [item.no, item.number, item.name, item.partners, strategy.percent(item.chance), strategy.percent(item.market)].join('|')).sort());
  const before = decision();
  assert.equal(setFlag('ganyanValue', false), '');
  app.evaluate('scoreCache = new WeakMap(); couponViewRenderedSignature = ""; renderKurguCoupons()');
  assert.deepEqual(decision(), before);
  assert.equal(setFlag('ganyanValue', true), html);
  // Uzun geçmiş katmanı kapalıyken ekrandaki olasılık v364'ündür: kural onunla ölçülmedi.
  assert.match(setFlag('longHistory', false), /liste kurulmadı[\s\S]*uzun geçmiş modeli puanlamadı/);
  setFlag('longHistory', true);
  await app.evaluate('persistStateLocally()');
  const reopened = session(storage);
  t.after(reopened.close);
  await reopened.boot();
  reopened.evaluate('renderKurguCoupons()');
  assert.equal(reopened.byId('ganyanValueList').innerHTML, html);
});

test('uygulama: eğitim dönemindeki kartta ve yabancı kartta liste yoktur', async (t) => {
  const app = session(new Map());
  t.after(app.close);
  await app.boot();
  await app.analyze(read('fixtures/izmir-2026-12-27-tjk-program.csv'));
  assert.match(app.byId('ganyanValueList').innerHTML, /liste kurulmadı[\s\S]*uzun geçmiş modeli puanlamadı/);
  await app.analyze(read('fixtures/penn-national-2026-12-18-tjk-copy.txt'));
  assert.equal(app.evaluate('bulletinIsForeign'), true);
  assert.ok(app.evaluate('lastAnalysis.length') > 0);
  assert.equal(app.byId('ganyanValueList').innerHTML, '');
});

test('yayın dosyaları: modül, bayrak, önbellek ve tasarım yeri bağlı; çekirdek dosyalar modülü bilmez', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('/lib/strategy-summary.js') < html.indexOf('/lib/ganyan-value.js') && html.indexOf('/lib/ganyan-value.js') < html.indexOf('/script.js" defer'));
  assert.match(html, /id="ganyanValueList"/);
  assert.match(read('service-worker.js'), /"\.\/lib\/ganyan-value\.js"/);
  for (const file of Object.keys(JSON.parse(read('CORE_LOCK.json')).files)) assert.doesNotMatch(read(file), /ganyan-value|RaceGanyanValue/, file);
  assert.doesNotMatch(read('lib/live-chain.js') + read('lib/free-single.js') + read('lib/long-history.js'), /ganyan-value|RaceGanyanValue/);
});
