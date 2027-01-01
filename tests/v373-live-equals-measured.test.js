'use strict';
// v373 — CANLI = ÖLÇÜLEN. Sunucunun küçülttüğü arşivde koşunun yaş grubu ve ırkı yoktu; güç puanı genç atları eksik
// öğreniyor, canlı olasılık kör kapının ölçtüğünden her gün biraz daha uzaklaşıyordu (üç ayda altılıların yarısında
// başka kupon). Ayrıca grup koşuları ve CSV'deki adlı koşular sınıfsız ("Açık") okunuyordu.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const parser = require('../parser');
const knowledge = require('../lib/race-knowledge');
const longHistory = require('../lib/long-history');
const { compactArchiveRow } = require('../lib/serverless/race-history');
const validation = require('../lib/archive-validation');

const read = (name) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'fixtures', 'blind', name))));

test('küçültülmüş arşiv, tam arşivle birebir aynı model girdisini üretir', () => {
  const data = read('long-history-exam.json.gz');
  const rows = read('domestic-rows.json.gz').rows.filter((row) => row.race_date > data.to && row.race_date <= '2026-10-24');
  assert.ok(rows.length > 300);
  const sent = rows.map((row) => validation.validateArchiveRow(JSON.parse(JSON.stringify(compactArchiveRow(row)))).sanitized);
  const [full, live] = [longHistory.open(data, rows).at('2026-10-24'), longHistory.open(data, sent).at('2026-10-24')];
  assert.equal(live.added, full.added);
  let compared = 0;
  for (const row of rows.filter((item) => item.race_date === '2026-10-24')) {
    const { race, horses } = longHistory.entryOf(row);
    const card = { ...race, ageGroup: undefined, date: row.race_date };
    const [expected, actual] = [full, live].map((state) => longHistory.predict(card, horses, state));
    assert.deepEqual(actual?.probabilities, expected?.probabilities, `${row.city} ${row.race_no}`);
    compared += expected ? 1 : 0;
  }
  assert.ok(compared >= 20, `karşılaştırılan koşu ${compared}`);
});

test('küçültülmüş satır yaş grubunu taşır; telefondaki eski kopya kullanılmaz', () => {
  const row = compactArchiveRow({ city: 'Ankara', race_date: '2026-10-24', race_no: 1, program: { ageGroup: '2 Yaşlı İngilizler', ownerPrize: '1', runners: [] }, results: { runners: [] } });
  assert.equal(row.program.ageGroup, '2 Yaşlı İngilizler');
  assert.equal(row.program.ownerPrize, undefined);
  const version = fs.readFileSync(path.join(root, 'script.js'), 'utf8').match(/const ARCHIVE_CACHE_VERSION = (\d+);/);
  assert.ok(Number(version[1]) >= 4);
});

const HEADER = 'N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF\tİdm';
const PAGE = (title) => `24/10/2026 Cumartesi\nAnkara\n1. Koşu 14.30${title} , 3 ve Yukarı İngilizler, 58 kg, 1500 Kum , E.İ.D. : 1.31.14\n${HEADER}\n`
  + '1\tBİR AT KG\t3y d e\tA (USA)- B / C\t58\tA.KURŞUN\tX Y\tZ T\t1\t50\t123\t14\t17\t1.29.14\t2,30\t%60(1)\n2\tİKİ AT\t3y d e\tD (USA)- E / F\t58\tM.KAYA\tX Y\tZ T\t2\t50\t123\t14\t17\t1.29.14\t2,30\t%40(2)\n';

test('sayfada grup koşusu sınıfıyla okunur, öbür sınıflar değişmez', () => {
  for (const [title, type, level] of [
    ['G 1', 'GRUP 1', 9], ['G 3/DHT', 'GRUP 3', 9], ['CUMHURBAŞKANLIĞI KOŞUSU G 1', 'GRUP 1', 9], ['KV-7/Dişi', 'KV-7', 7], ['ÖMER KAYA KOŞUSU /KV-6', 'KV-6', 7],
    ['ŞARTLI 5/DHÖW', 'ŞARTLI 5', 6], ['Handikap 16/Dişi /H1(1-80)', 'HANDİKAP 16', 4], ['Maiden', 'MAIDEN', 1]
  ]) {
    const [race] = parser.parseRacesDetailed(PAGE(title)).races;
    assert.equal(race.type, type, title);
    assert.equal(knowledge.classLevel(race.raceType), level, title);
    assert.equal(race.distance, 1500, title);
    assert.equal(race.horses.length, 2, title);
  }
  assert.equal(parser.parseRacesDetailed(PAGE('1500 Kum')).races[0].type, 'AÇIK', 'sınıfı yazmayan koşuya sınıf uydurulmaz');
});

test('resmî CSV: adı olan koşunun sınıfı ve saati okunur, adsız koşu aynı kalır', () => {
  const csv = (head) => `Ankara;(1. Yarış Günü);24/10/2026\n${head}; 3 Yaşlı İngilizler; 58.00kg; 1400m; Çim;;;;Rekor Derece :1.21.74\n`
    + 'At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20;EnİyiDerece\n'
    + '1;BİR AT KG;3y d  e;A (USA);B;58;A.KURŞUN;X Y;Z T;1;%60.00(1);50;K1K2;14;17;1:29.14\n2;İKİ AT;3y d  e;D (USA);E;58;M.KAYA;X Y;Z T;2;%40.00(2);50;K1K2;14;17;1:29.14\n';
  for (const [head, raceType, time] of [
    ['4. Kosu :  ÖMER KAYA KOŞUSU 14.30;KV-6', 'ÖMER KAYA KOŞUSU /KV-6', '14.30'],
    ['7. Kosu :  19 MAYIS KOŞUSU 16.00;G 2', '19 MAYIS KOŞUSU /G 2', '16.00'],
    ['1. Kosu :   13.00;Maiden/Dişi', 'Maiden/Dişi', '13.00']
  ]) {
    const [race] = parser.parseRacesDetailed(csv(head)).races;
    assert.equal(race.raceType, raceType);
    assert.equal(race.time, time);
    assert.equal(race.distance, 1400);
    assert.equal(race.surface, 'Çim');
    assert.equal(race.horses.length, 2);
  }
});
