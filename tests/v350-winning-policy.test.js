// v350 — kör testle seçilen kurallar: tek (banko), piyasa çapası, yabancı kart ve okuma onarımları.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');
globalThis.RaceScoring = require('../scoring');
const parser = require('../parser');
const chain = require('../lib/live-chain');
const ladder = require('../lib/coupon-ladder');
const foreignEngine = require('../lib/foreign-engine');
const foreignRace = require('../lib/intelligence/foreignRaceAnalyzer');
const unitPrice = require('../lib/unit-price');
const activeTrack = require('../lib/active-track');

const horse = (number, agf, extra = {}) => ({ number, name: `AT ${number}`, agf, score: 80 - number, ...extra });
const field = (agfs, extra) => agfs.map((agf, index) => horse(index + 1, agf, index ? {} : extra));
const cards = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'fixtures/blind/foreign-cards.json.gz'))));

test('yerli tek kuralı: sıra lideri AGF lideri ve payı en az %50; tuzak favori ve kaos ayağı hariç', () => {
  const decide = (pick) => chain.decideSingles([{ no: 1, ...pick }])[0];
  assert.equal(decide({ ranked: field([50, 30, 20]) }).noSingle, false);
  assert.equal(decide({ ranked: field([50, 30, 20]) }).bankoLocked, true);
  assert.equal(decide({ ranked: field([49, 31, 20]) }).noSingle, true, 'eşiğin altı');
  assert.equal(decide({ ranked: field([20, 60, 20]) }).noSingle, true, 'piyasa başka atı gösteriyor');
  assert.equal(decide({ ranked: field([60, 20, 20]), chaosLeg: true }).noSingle, true, 'kaos ayağı');
  assert.equal(decide({ ranked: field([60, 20, 20], { overbetRisk: { preventSingle: true } }) }).noSingle, true, 'tuzak favori');
  assert.equal(decide({ ranked: field([null, null, null]) }).noSingle, true, 'AGF yoksa tek yok');
  assert.equal(decide({ ranked: field([60, 20, 20]), noSingle: true, minPicks: 3 }).minPicks, undefined, 'eski yasaklar tekin önüne geçmez');
});

test('yabancı tek kuralı: AGF payı en az %55; Gny şartı aranmaz', () => {
  const run = (agfs, extra) => foreignEngine.applyToPicks(
    [{ race: { no: 1, countryCode: 'US' } }], [{ no: 1, ranked: field(agfs, extra) }], {})[0];
  assert.equal(foreignEngine.DOMINANT_AGF_MIN, 55);
  assert.equal(run([55, 25, 20]).foreignDominant, true);
  assert.equal(run([55, 25, 20]).noSingle, false);
  assert.equal(run([54, 26, 20]).foreignDominant, false);
  assert.equal(run([40, 35, 25], { odds: 1.9 }).foreignDominant, false, 'kısa oran tek başına yetmez');
  assert.equal(run([70, 20, 10], { overbetRisk: { preventSingle: true } }).foreignDominant, false);
});

test('piyasa çapası: ağırlıklar, AGF yoksa etkisiz, boş AGF 0 sayılmaz', () => {
  assert.equal(chain.MARKET_ANCHOR.weight, 0.2);
  assert.equal(chain.MARKET_ANCHOR.foreignWeight, 0.9);
  const entries = (agfs) => agfs.map((agf, index) => ({ horse: horse(index + 1, agf), exact: 60 - index }));
  assert.deepEqual(chain.anchorToMarket(entries([null, null, null])), [60, 59, 58]);
  assert.deepEqual(chain.anchorToMarket(entries([10, 5, 5])), [60, 59, 58], 'yarım yayınlanmış AGF kullanılmaz');
  const mixed = chain.anchorToMarket(entries([70, 30, null]));
  assert.equal(mixed[2], 58, 'AGF\'si boş at kendi puanıyla kalır');
  assert.ok(mixed[0] > 60 && mixed[1] < 59);
  const [low, high] = [0.2, 0.9].map((weight) => chain.anchorToMarket(entries([20, 60, 20]), weight));
  assert.ok(high[1] - high[0] > low[1] - low[0], 'yüksek ağırlık piyasaya yaklaştırır');
  assert.deepEqual(chain.anchorToMarket(entries([20, 60, 20])), low, 'deterministik');
});

test('boş 2. altılı sütunu %0 sayılmaz; dolu sütuna dokunulmaz', () => {
  const race = (second) => ({ no: 1, horses: [{ agf: second[0], agfValues: [70, second[0]] }, { agf: second[1], agfValues: [30, second[1]] }] });
  const empty = race([0, 0]);
  const filled = race([60, 40]);
  foreignRace.settleEmptyPoolAgf([empty, filled]);
  assert.deepEqual(empty.horses.map((item) => item.agf), [70, 30]);
  assert.deepEqual(filled.horses.map((item) => item.agf), [60, 40]);
});

test('resmî CSV: "12 - DS" start hücresi ve SCRATCHED satırı kartı bloke etmez', () => {
  const domestic = ['İzmir;(1. Yarış Günü);04/12/2026', '1. Kosu : 14.00;Maiden; 3 Yaşlı İngilizler; 58 kg; 1400m; Kum;;;;Rekor Derece :',
    'At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20',
    '1;ALFA;3y d a;BABA;ANNE;58;A.JOKEY;SAHİP;ANTRENÖR;12 - DS;%40(1);50;121;20;15',
    '2;BETA;3y d a;BABA;ANNE;57,5;B.JOKEY;SAHİP;ANTRENÖR;3;%60(2);48;332;18;14'].join('\n');
  const parsed = parser.parseRacesDetailed(domestic);
  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(parsed.races[0].horses.map((item) => item.programStartNumber), [12, 3]);
  assert.ok(parsed.races[0].horses[0].tack.includes('DS'));

  // Gerçek kartlar: Santa Anita / Del Mar çekilen atı "SCRATCHED", kilo 0, St 98 ile basar.
  const scratched = cards.filter((card) => /scratched/i.test(card.program));
  assert.ok(scratched.length > 0);
  for (const card of scratched) assert.deepEqual(parser.parseRacesDetailed(card.program).warnings, [], `${card.date} ${card.venue}`);
});

test('628 gerçek yabancı kart: hepsi okunur, hipodromu bulunur ve 1,00 TL fiyatlanır', () => {
  assert.equal(cards.length, 628);
  for (const card of cards) {
    const name = `${card.date} ${card.venue}`;
    const parsed = parser.parseRacesDetailed(card.program);
    assert.deepEqual(parsed.warnings, [], name);
    assert.equal(parsed.races.length, (card.program.match(/^\s*\d+\. Kosu/gm) || []).length, name);
    assert.equal(unitPrice.looksForeignBulletin(card.program), true, name);
    const meta = parser.parseBulletinMetadata(card.program);
    assert.ok(meta.city || activeTrack.resolve(card.program)?.city, `${name}: hipodrom`);
  }
});

test('AED fiyatı yabancı sayılır, yerli kart 1,25 TL kalır', () => {
  assert.equal(unitPrice.looksForeignBulletin('1.)60.000 AED;'), true);
  assert.equal(unitPrice.looksForeignBulletin('İzmir 04/12/2026\n1;SARAY ATI;3y d a;SARP;ANNE;58\n1.)545.000 t'), false);
});

test('KURAL A sürer: tek kuralı açıkken bütçe artınca hiçbir at düşmez', () => {
  const legs = chain.decideSingles([[55, 20, 15, 10], [25, 24, 20, 16, 15], [30, 25, 20, 15, 10], [62, 20, 18], [35, 30, 20, 15], [22, 21, 20, 19, 18]]
    .map((agfs, index) => ({ no: index + 1, ranked: field(agfs).map((item, rank) => ({ ...item, modelShare: agfs[rank] / 100 })), chaosLeg: [1, 5].includes(index) })));
  let previous = null;
  for (const budget of [40, 80, 120, 200, 300, 450, 600, 1200, 2400]) {
    const planned = ladder.plan(legs, budget, 1.25, { mode: 'form', fullFill: true });
    if (!planned.ok || planned.economy) continue;
    assert.ok(planned.plan.total <= budget);
    const chosen = planned.picks.map((pick) => pick.ranked.slice(0, pick.count).map((unit) => unit.number));
    if (previous) chosen.forEach((numbers, leg) => previous[leg].forEach((number) => assert.ok(numbers.includes(number), `${budget} TL ${leg + 1}. ayak #${number}`)));
    previous = chosen;
  }
  assert.ok(previous);
});
