'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const omni = require('../lib/omni-paste-parser');
const parser = require('../parser');

const HEADER = 'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF';
const RACE_TYPES = ['HANDİKAP 15', 'ŞARTLI 5', 'MAIDEN', 'SATIŞ 1', 'KV-7', 'ŞARTLI 2', 'HANDİKAP 14', 'AÇIK'];

function programLine(raceNo) {
  return [
    `${raceNo}. Koşu ${14 + raceNo}.00 ${RACE_TYPES[raceNo - 1]} 1600m Kum`,
    HEADER,
    `1\tAT ${raceNo} BİR\t4\t(USA)\t55\tA.YILDIZ\tS\tT\t2\t72\t765\t20\t15\t2.01.15\t3.20\t%18`,
    `2\tAT ${raceNo} İKİ\t4\t(USA)\t55\tB.YILDIZ\tS\tT\t3\t70\t765\t20\t15\t2.01.15\t3.20\t%12`,
    `3\tAT ${raceNo} ÜÇ\t4\t(USA)\t55\tC.YILDIZ\tS\tT\t4\t68\t765\t20\t15\t2.01.15\t3.20\t%8`
  ].join('\n');
}

const bulletin = ['Günlük Yarış Programı', ...Array.from({ length: 8 }, (_, index) => programLine(index + 1))].join('\n');
const history = [
  'Detaylı At Karşılaştırma',
  'AT 3 BİR',
  'Tarih\tŞehir\tK.No\tMesafe\tPist\tS\tDerece\tKilo\tJokey\tGny\tGrup\tCins\tP\tKalan Koşu S.',
  '01.11.2026\tİzmir\t3\t1900\tKum\t4\t2.01.15\t57\tA.YILDIZ\t3.20\tŞARTLI 5\tİngiliz\t87\t2',
  '01.10.2026\tİzmir\t3\t1900\tKum\t2\t2.00.15\t56\tA.YILDIZ\t2.90\tHandikap 15\tİngiliz\t85\t1',
  'İdman Bilgileri',
  'At No\tAt Adı\t1600m\t1200m\t1000m\t800m\t600m\t400m\t200m\tİdman Tarihi\tPist\tİdman Türü\tHipodrom',
  '1\tAT 1 BİR\t1.38.00\t1.12.00\t1.00.00\t0.48.00\t0.36.50\t0.23.50\t0.11.00\t18.12.2026\tKum\tGalop\tİzmir',
  'At Karşılaştırma',
  "At No\tAt Adı\tKoşu Sayısı\t1'incilik\t2'incilik\t3'üncülük\t4'üncülük\t5'incilik\tKazanç",
  '1\tAT 1 BİR\t12\t3\t2\t1\t1\t0\t1.250.000'
].join('\n');
const combined = `${bulletin}\n${history}`;

test('v325.1.1 yardımcı bloklar bülten metninden tamamen çıkarılır', () => {
  const result = omni.analyze(combined);
  assert.equal(result.ok, true);
  assert.equal(result.blocks.program, true);
  assert.equal(result.blocks.history, true);
  assert.equal(result.blocks.workouts, true);
  assert.equal(result.blocks.stats, true);
  assert.doesNotMatch(result.programText, /Detaylı At Karşılaştırma|İdman Bilgileri|At Karşılaştırma/);
  assert.doesNotMatch(result.programText, /Tarih\t|01\.11\.2026|01\.10\.2026|Kalan Koşu S\./);
  assert.doesNotMatch(result.programText, /ŞARTLI 5\tİngiliz|Handikap 15\tİngiliz/);
  const clean = omni.cleanBulletinText(combined);
  assert.doesNotMatch(clean, /Detaylı At Karşılaştırma|İdman Bilgileri|At Karşılaştırma/);
  assert.doesNotMatch(clean, /Tarih\t|01\.11\.2026|01\.10\.2026|Kalan Koşu S\./);
  assert.match(clean, /8\. Koşu/);
});

test('v325.1.1 çekirdek parser yalnız saf bülteni görür: 8 koşu, N sütunu uyarısı yok', () => {
  const result = omni.analyze(combined);
  const parsed = parser.parseRacesDetailed(result.programText, { alreadySplit: true });
  assert.equal(parsed.races.length, 8);
  assert.match(result.programText, /1\. Koşu/);
  const messages = [...(parsed.warnings || []), ...(parsed.notes || [])].join(' ');
  assert.doesNotMatch(messages, /at numarası sütunu \(N\) okunamadı/);
  assert.doesNotMatch(messages, /okunamayan at satırı/i);
  assert.doesNotMatch(messages, /Koşu başlıkları okunamadı/);
  for (const race of parsed.races) assert.equal(race.horses.length, 3);
});
