// Yabancı form adayı yalnız ölçülür: canlıya bağlı değildir, tek kararını değiştirmez, sonuca bakmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const gate = require('../scripts/blind-gate');
const { parseResults, programText, loadForeignCards } = require('../scripts/foreign-cards');

const root = path.join(__dirname, '..');
const fixture = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'fixtures/blind/foreign-cards.json.gz'))));
const NAME = gate.FOREIGN_FORM.name;

test('formül ve başlangıç günü sabit; canlı kod adayı tanımıyor', () => {
  assert.deepEqual({ ...gate.FOREIGN_FORM }, { name: 'foreign-form', rate: 0.017, from: '2026-12-28' });
  const live = ['script.js', 'index.html', 'service-worker.js', 'scoring.js', ...fs.readdirSync(path.join(root, 'lib'), { recursive: true }).filter((file) => file.endsWith('.js')).map((file) => `lib/${file}`)];
  for (const file of live) assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /foreign-form|FOREIGN_FORM|blind-gate'\)/, file);
});

test('aday kuponu değiştirir ama tek ayakları ve canlı kuponu değiştirmez; kazananı okumaz', () => {
  const cards = fixture.filter((_, index) => index % 90 === 0);
  const pools = gate.foreignPools(cards, 1).pools;
  const blank = gate.foreignPools(cards.map((card) => ({ ...card, winners: {}, payouts: {} })), 1).pools;
  const numbers = (coupon) => coupon.picks.map((pick) => pick.ranked.slice(0, pick.count).map((unit) => Number(unit.number)));
  let changed = 0;
  let singles = 0;
  pools.forEach((pool, position) => {
    const before = numbers(gate.couponOf(pool, 300));
    const after = numbers(gate.couponOf(pool, 300, NAME));
    before.forEach((leg, index) => {
      assert.equal(after[index].length === 1, leg.length === 1, pool.key);
      if (leg.length === 1) { singles += 1; assert.deepEqual(after[index], leg); }
    });
    assert.deepEqual(numbers(gate.couponOf(pool, 300)), before, 'aday canlı seçimleri yerinde değiştirmez');
    assert.deepEqual(numbers(gate.couponOf(blank[position], 300, NAME)), after);
    if (JSON.stringify(before) !== JSON.stringify(after)) changed += 1;
  });
  assert.ok(pools.length > 5 && singles > 0 && changed > 0, `${pools.length} altılı, ${singles} tek, ${changed} değişen`);
});

test('form sinyali: formu düşük at kazanınca artı, yüksek at kazanınca eksi, form yoksa 0', () => {
  const field = [[1, 40, 80], [2, 40, 40], [3, 20, 60]].map(([number, agf, form]) => ({ number, agf, features: { form } }));
  assert.ok(gate.formSignal(field, [2]) > 0);
  assert.ok(gate.formSignal(field, [1]) < 0);
  assert.equal(gate.formSignal(field.map((horse) => ({ ...horse, features: { form: null } })), [1]), 0);
  assert.equal(gate.formSignal(field, [9]), null);
});

const RESULTS = [
  'Newcastle Birleşik Krallık;(0. Yarış Günü);02/09/2026',
  '1. Kosu 16.15;Handikap; 3 Yaşlı İngilizler; kg; 2040m; TAPETA;;;;Rekor Derece :',
  '1;KAZANAN (GB);4y d a;A;B;54;J;S;T;1;%3(1)  %0(0);60;;3,70;',
  'GANYAN(4) :3,70 TL, İKİLİ(3/4) :18,70 TL',
  '6. Kosu : HANDİKAP 60-80 11.45;Handikap;;;;;;;;Rekor Derece :',
  "[(2)ERUPTION (AUS),(7)ARTOIS (AUS),] eküridir.GANYAN(4) :3,70 TL, GANYAN(5) :3,70 TL, 1. 6'LI GANYAN(3/2/10/2,12/5/4,5) :70.088,25 TL, 1. 5'Lİ GANYAN(2/10/2,12/5/4,5) :1,00 TL",
  '8. Kosu 19.45;Handikap;;;;;;;;Rekor Derece :',
  "GANYAN(7) :12,80 TL, 2. 6'LI GANYAN(6/10/6/7/5/7) :Bilen çıkmamıştır, 187,128.90 TL devretmiştir., 5'Lİ GANYAN(10/6/7/5/7) :12,00 TL"
].join('\r\n');

test('resmî sonuç dosyası: kazanan ganyandan, ikramiye yalnız ödendiyse okunur', () => {
  assert.deepEqual(parseResults(RESULTS), { winners: { 1: [4], 6: [4, 5], 8: [7] }, payouts: { 6: 70088.25 } });
  assert.deepEqual(parseResults(''), { winners: {}, payouts: {} });
  assert.equal(programText('\ufeffAt No;H;Son 6 Yarış\r\n1;60;123456;9\r\n'), 'At No;H;Son 6 Yarış;KGS\n1;60;123456;9\n');
});

test('kart toplama: yarış yok, sonuç bekleniyor ve okunamadı ayrı ayrı bildirilir', async () => {
  const fetchText = async (url) => {
    if (url.includes('Bozuk')) throw new Error('HTTP 503');
    if (url.includes('Yok')) return null;
    if (url.includes('Bekleyen') && url.includes('Sonuclari')) return '';
    return url.includes('Sonuclari') ? RESULTS : 'program';
  };
  const { cards, failed, waiting } = await loadForeignCards({ from: '2026-12-28', to: '2026-12-28', venues: ['Tampa Bay Downs ABD', 'Yok', 'Bekleyen', 'Bozuk'], fetchText });
  assert.deepEqual(cards.map((card) => [card.date, card.venue, card.winners[8]]), [['2026-12-28', 'Tampa Bay Downs ABD', [7]]]);
  assert.deepEqual([failed.length, waiting], [1, ['2026-12-28 Bekleyen']]);
});
