const test = require('node:test');
const assert = require('node:assert/strict');
const parser = require('../parser.js');
const omni = require('../lib/omni-paste-parser');
const smart = require('../lib/smart-paste');

const HEADER = 'N\tAt İsmi\tYaş\tSıklet\tJokey\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF';
const race = (no, rows) => [`${no}. Koşu 14.00 Handikap 15 1400m Kum`, HEADER, ...rows].join('\n');
const ROWS = [
  '1\tBİR AT\t4y a e\t59\t5\tA.KURT\t60\t332311\t14\t18\t1.23.80\t2,40\t%25(1)',
  '2\tİKİ AT\t4y a e\t58\tB.KURT\t50\t121212\t20\t17\t1.24.10\t3,40\t%15(2)'
];
const CSV = `İzmir;26.12.2026;Cumartesi
1. Kosu :   14.00;Handikap 15;3 Yaşlı İngilizler;57 kg;1400 m;Kum
At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20;EnİyiDerece
1;BİR AT;4y a e;BABA;ANNE;59\t5;A.KURT;SAHİP;HOCA;3;%25,4(1) %30,1(1);60;Ç3Ç3K1;14;18;1:23.80
2;İKİ AT;4y d d;BABA2;ANNE2;58,5;B.KURT;SAHİP2;HOCA2;4;%20,0(2);55;121212;20;17;1.24.10`;
const comparison = (distance, name, date) => [
  'Detaylı At Karşılaştırma',
  `Adana | ${distance} | Kum | Tüm Yıllar`,
  'At No\tAt Adı\tDerece\tTarih\tKilo\tJokey',
  `1\t${name}\t2.04.11\t${date}\t57\tA.KURT`
].join('\n');
const horses = (text) => parser.parseRacesDetailed(text).races.flatMap((item) => item.horses);

test('sekmeli kopyada ikiye bölünen kilo 59.5 olur ve sütunlar kaymaz', () => {
  const fixed = smart.repairSplitWeights(race(1, ROWS));
  assert.equal(fixed.repaired, 1);
  const [first, second] = horses(fixed.text);
  assert.equal(first.weight, 59.5);
  assert.equal(first.jockey, 'A.KURT');
  assert.equal(first.handicapPoints, 60);
  assert.equal(first.agf, 25);
  assert.equal(second.weight, 58);
});

test('CSV programı: bölünmüş kilo, çift AGF, Ç3Ç3 formu ve 1:23.80 derecesi okunur', () => {
  const [first] = horses(smart.repairSplitWeights(CSV).text);
  assert.equal(first.weight, 59.5);
  assert.equal(first.agf, 30.1);
  assert.equal(first.form, 'Ç3Ç3K1');
  assert.equal(first.bestTime, '1:23.80');
});

test('yapıştırmalar birikir, aynı veri iki kez eklenmez, güncel koşu eskisinin yerine geçer', () => {
  const one = smart.accumulate('', race(1, ROWS));
  const two = smart.accumulate(one.text, race(2, ['1\tÜÇ AT\t3y d d\t55\tC.KURT\t40\t444\t20\t12\t1.25.00\t5,00\t%40(1)']));
  assert.equal(two.action, 'added');
  assert.equal(horses(two.text).length, 3);
  assert.equal(smart.accumulate(two.text, race(1, ROWS)).action, 'duplicate');
  const updated = smart.accumulate(two.text, race(1, ROWS.map((row) => row.replace('2,40', '2,10'))));
  assert.equal(updated.action, 'updated');
  assert.deepEqual(updated.updatedRaces, [1]);
  assert.equal(horses(updated.text).length, 3);
  assert.equal(horses(updated.text).find((horse) => horse.name === 'BİR AT').odds, 2.1);
});

test('başka kartın aynı numaralı koşusu silinmez, uyarı döner', () => {
  const other = race(1, ['1\tBAŞKA AT\t4y a e\t57\tD.KURT\t50\t111\t10\t15\t1.24.00\t3,00\t%30(1)']);
  const merged = smart.accumulate(race(1, ROWS), other);
  assert.equal(merged.conflict.reason, 'race');
  assert.ok(merged.text.includes('BİR AT') && merged.text.includes('BAŞKA AT'));
});

test('birden çok karşılaştırma alt tablosu okunur; kesik satır sayılıp uyarılır', () => {
  const cut = `${comparison(1400, 'İKİ AT', '02.09.2026')}\n2\tKESİK AT\t1.30`;
  const result = omni.analyze([CSV, comparison(1900, 'BİR AT', '12.10.2026'), cut].join('\n'));
  assert.equal(result.counts.history, 2);
  assert.deepEqual(result.historyRows.map((row) => [row.name, row.city, row.distance]),
    [['BİR AT', 'Adana', 1900], ['İKİ AT', 'Adana', 1400]]);
  assert.equal(result.warnings.length, 1);
  assert.equal(horses(result.programText).length, 2);
  assert.ok(!result.programText.includes('KESİK AT') && !result.programText.includes('Tüm Yıllar'));
});

test('ayrı ayrı yapıştırılan iki idman tablosunun ikisi de okunur', () => {
  const work = (name) => `İdman Bilgileri\nAt Adı\tİdman Tarihi\tİdman Jokeyi\t1000m\t800m\t600m\t400m\tPist\n${name}\t20.12.2026\tA.KURT\t1.05.00\t0.52.00\t0.38.00\t0.25.00\tKum`;
  const result = omni.analyze([CSV, work('BİR AT'), race(2, []), work('İKİ AT')].join('\n'));
  assert.equal(result.counts.workouts, 2);
});

test('sonuç tablosu bültenden ayrılır ve öğrenme metnine gider', () => {
  const result = ['26.12.2026', '1. Koşu 14.00 Handikap 15 1400m Kum',
    'S\tAt No\tAt İsmi\tSıklet\tJokey\tDerece\tGny\tFark',
    '1\t2\tİKİ AT\t58\tB.KURT\t1.24.00\t3,40\t',
    '2\t1\tBİR AT\t59.5\tA.KURT\t1.24.50\t2,40\t1 Boy'].join('\n');
  const both = smart.splitResults(`${race(1, ROWS)}\n${result}`);
  assert.equal(both.resultRaces, 1);
  assert.ok(both.resultText.startsWith('26.12.2026') && both.resultText.includes('Fark'));
  assert.ok(!both.programText.includes('Fark'));
  const only = smart.splitResults(result);
  assert.equal(only.programText, '');
  assert.equal(only.resultRaces, 1);
});

test('sonuç tablosu yoksa bülten metni aynen kalır', () => {
  const split = smart.splitResults(CSV);
  assert.equal(split.programText, CSV);
  assert.equal(split.resultText, '');
});

test('son satırın boş sütunları (sondaki sekmeler) biriktirmede korunur', () => {
  const row = '2\tİKİ AT\t4y a e\t58\tB.KURT\t50\t121212\t20\t17\t1.24.10\t\t';
  const merged = smart.accumulate(race(1, [ROWS[0]]), `\n${race(2, [row])}\n\n`);
  assert.ok(merged.text.endsWith(row));
});

test('tam sayfa kopyasında başlık ile tablo arasında menü olsa da koşu bilgisi kırpılmaz', () => {
  const fs = require('node:fs');
  const text = fs.readFileSync(require('node:path').join(__dirname, '..', 'fixtures', 'antalya-2026-12-18-r5.txt'), 'utf8');
  const [first] = parser.parseRacesDetailed(omni.analyze(text).programText).races;
  assert.deepEqual([first.no, first.distance, first.surface, first.raceType, first.currency, first.horses.length],
    [5, 1300, 'Kum', 'Maiden', 'TL', 9]);
});
