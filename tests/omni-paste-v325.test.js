'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const omni = require('../lib/omni-paste-parser');

const HISTORY = [
  'Detaylı At Karşılaştırma',
  'CALL ME FREE',
  'Tarih\tHipodrom\tK.No\tMesafe\tPist\tS\tDerece\tKilo\tJokey\tGny\tGrup\tCins\tP\tKalan Koşu S.',
  '01.11.2026\tİzmir\t3\t1900\tKum\t4\t2.01.15\t57\tA.YILDIZ\t3.20\tH16\tİngiliz\t87\t2',
  '01.10.2026\tİzmir\t5\t1600\tKum\t1\t1.38.10\t56\tA.YILDIZ\t2.10\tH15\tİngiliz\t85\t3',
  '20.12.2026\tİzmir\t7\t1900\tKum\t2\t2.00.00\t55\tA.YILDIZ\t2.00\tH15\tİngiliz\t90\t1'
].join('\n');
const PROGRAM = [
  'Günlük Yarış Programı',
  '1. Koşu 14.00 Handikap 15 1900m Kum',
  'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF',
  '1\tCALL ME FREE\t4\t(USA)\t55\tA.YILDIZ\tS\tT\t2\t72\t765\t20\t15\t2.01.15\t3.20\t%18',
  '2\tRAKİP\t5\t(GB)\t60\tB.JOCKEY\tS\tT\t5\t70\t543\t30\t14\t2.02.00\t4.10\t%12'
].join('\n');
const WORKOUT = [
  'İdman Bilgileri',
  'At No\tAt Adı\t2200m\t2000m\t1600m\t1200m\t1000m\t800m\t600m\t400m\t200m\tİdman Tarihi\tPist\tİdman Türü\tHipodrom',
  '1\tCALL ME FREE\t2.20.00\t2.05.00\t1.38.00\t1.12.00\t1.00.00\t0.48.00\t0.36.50\t0.23.50\t0.11.00\t18.12.2026\tKum\tGalop\tİzmir'
].join('\n');
const STATS = [
  'At Karşılaştırma',
  'At No\tAt Adı\tKoşu Sayısı\t1\'incilik\t2\'incilik\t3\'üncülük\t4\'üncülük\t5\'incilik\tKazanç',
  '1\tCALL ME FREE\t12\t3\t2\t1\t1\t0\t1.250.000',
  '2\tRAKİP\t10\t1\t1\t2\t0\t1\t300.000'
].join('\n');

test('OMNI dört bloğu sıra bağımsız tanır', () => {
  const orders = [
    [PROGRAM, HISTORY, WORKOUT, STATS],
    [STATS, WORKOUT, HISTORY, PROGRAM],
    [HISTORY, PROGRAM, STATS, WORKOUT]
  ];
  for (const parts of orders) {
    const result = omni.analyze(parts.join('\n'));
    assert.equal(result.ok, true);
    assert.deepEqual(result.blocks, { program: true, history: true, workouts: true, stats: true });
    assert.equal(result.counts.program, 1);
    assert.equal(result.counts.history, 3);
    assert.equal(result.counts.workouts, 1);
    assert.equal(result.counts.stats, 2);
    assert.match(result.programText, /CALL ME FREE/);
    assert.doesNotMatch(result.programText, /Detaylı At Karşılaştırma|İdman Bilgileri|At Karşılaştırma/);
  }
});

test('OMNI bugünkü tarihli geçmiş satırını analizden çıkarır', () => {
  const result = omni.analyze([PROGRAM, HISTORY].join('\n'));
  const races = [{ horses: [{ name: 'CALL ME FREE' }] }];
  const summary = omni.attachToRaces(races, result, { raceDate: '2026-12-20' });
  assert.equal(summary.history, 1);
  assert.equal(races[0].horses[0].previousRaces.length, 2);
  assert.ok(races[0].horses[0].previousRaces.every((row) => row.date < '2026-12-20'));
});

test('OMNI geçmiş, idman ve istatistiği atla eşleştirir', () => {
  const result = omni.analyze([PROGRAM, HISTORY, WORKOUT, STATS].join('\n'));
  const races = [{ horses: [{ name: 'CALL ME FREE' }, { name: 'EŞLEŞMEYEN' }] }];
  const summary = omni.attachToRaces(races, result, { raceDate: '2026-12-20' });
  assert.deepEqual(summary, { history: 1, workouts: 1, stats: 1 });
  assert.equal(races[0].horses[0].omniWorkout.times[600], 36.5);
  assert.equal(races[0].horses[0].careerStats.wins, 3);
  assert.equal(races[0].horses[1].previousRaces, undefined);
});

test('OMNI yalnız bülten varsa ipucu üretir, eksik veride uydurmaz', () => {
  const result = omni.analyze(PROGRAM);
  assert.equal(result.ok, true);
  assert.deepEqual(result.blocks, { program: true, history: false, workouts: false, stats: false });
  assert.equal(result.hint, true);
  assert.equal(result.counts.history, 0);
  assert.equal(omni.analyze('').ok, false);
});

test('OMNI aynı metni memoize eder ve deterministiktir', () => {
  const text = [PROGRAM, HISTORY, WORKOUT, STATS].join('\n');
  const first = omni.analyze(text);
  const second = omni.analyze(text);
  assert.equal(first, second);
  assert.equal(JSON.stringify(first), JSON.stringify(omni.analyze(text)));
});
