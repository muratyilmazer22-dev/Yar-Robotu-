// v377 — gidişat ağı (yalnız yerli): atın son koşularını sırayla okur, dışarıdan startı (DS) bilir. Yalnız geçmiş okunur, uydurma yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const sequence = require('../lib/form-sequence');
const history = require('../lib/long-history');
const data = require('../lib/long-history-data');
const parser = require('../parser');
const { session } = require('./app-harness.js');

const DAY = 20500;
const input = (name) => sequence.INPUTS.indexOf(name);
const extra = (name) => sequence.EXTRAS.indexOf(name);
const start = (day, more = {}) => ({ day, share: 0.25, market: Math.log(0.25 * 8), won: 0, finish: 0.1, speed: 1.5, surface: 'K', venue: 'IZMIR', distance: 1400, jockey: 'USTA', ...more });
const card = { day: DAY, surface: 'K', venue: 'IZMIR', race: { distance: 1600 }, names: [{ horse: 'A', jockey: 'USTA' }, { horse: 'B', jockey: 'ACEMI' }, { horse: '', jockey: '' }] };

test('son koşular yeniden eskiye, yalnız bugünden öncekiler; hiç koşmamış ata geçmiş uydurulmaz', () => {
  const starts = { A: [start(DAY - 60, { won: 1, venue: 'BURSA' }), start(DAY - 20, { jockey: 'BASKA' }), start(DAY, { won: 1 }), start(DAY + 7, { won: 1 })], B: [] };
  const record = () => ({ strength: 2, figures: [[5, DAY - 60], [3, DAY - 20], [99, DAY]] });
  const [known, blank, nameless] = sequence.sequencesOf(card, (name) => starts[name], record);
  assert.equal(known.length, 2, 'aynı gün ve sonrası okunmaz');
  assert.deepEqual([blank, nameless], [[], []]);
  const [last, first] = known;
  assert.ok(known.every((row) => row.length === sequence.INPUTS.length && row.every(Number.isFinite)));
  assert.ok(last[input('age')] < first[input('age')]);
  assert.deepEqual([last[input('won')], first[input('won')]], [0, 1]);
  assert.deepEqual([last[input('sameVenue')], first[input('sameVenue')]], [1, 0]);
  assert.deepEqual([last[input('sameJockey')], first[input('sameJockey')]], [0, 1]);
  assert.equal(last[input('distanceChange')], 0.5);
  assert.deepEqual([last[input('figure')], first[input('figure')]], [0.5, 1.5], 'rakam kendi gününden, alanın gücüne göre');
  assert.equal(last[input('figureMissing')], 0);
});

test('bilinmeyen değer uydurulmaz: derece, rakam ve AGF yoksa koşu eksik işaretlenir, sayı yine sonludur', () => {
  const [[row]] = sequence.sequencesOf(card, (name) => (name === 'A' ? [start(DAY - 9, { share: 0, market: NaN, finish: NaN, speed: NaN })] : []), () => ({ strength: 0, figures: [] }));
  assert.ok(row.every(Number.isFinite));
  assert.deepEqual(['market', 'finish', 'fieldSize', 'figure', 'figureMissing'].map((name) => row[input(name)]), [0, 0, 0, 0, 1]);
});

test('dışarıdan start: en dıştaki DS, makineden çıkan en dış ve içerideki DS ayrı ayrı okunur', () => {
  const horses = (codes) => codes.map((tack) => ({ tack }));
  const read = (codes, strengths = [0, 0, 0, 0]) => sequence.extrasOf({ horses: horses(codes), stalls: [1, 2, 3, 4] }, strengths, [0.4, 0.3, 0.2, 0.1]);
  const outside = read([[], [], [], ['KG', 'DS']]);
  assert.ok(outside[3][extra('outsideStart')] > 0 && outside[3][extra('outerStall')] === 0);
  const gate = read([[], [], [], ['KG']]);
  assert.ok(gate[3][extra('outerStall')] > 0 && gate[3][extra('outsideStart')] === 0);
  assert.ok(read([[], ['DS'], [], []])[1][extra('insideStart')] > 0);
  assert.ok(outside.every((row) => row.slice(extra('strongest')).every((value) => value === 0)), 'gücü bilinmeyen koşuda güç sütunu 0 kalır');
  const strong = read([[], [], [], []], [0.1, 0.2, 2, -1]);
  assert.ok(strong[2][extra('strongest')] > 0 && strong[2][extra('strongestNotFavourite')] > 0 && strong[2][extra('strongestGap')] > 1 && strong[3][extra('strongTop3')] < 0);
  for (let column = 0; column < sequence.EXTRAS.length; column += 1) assert.ok(Math.abs(strong.reduce((sum, row) => sum + row[column], 0)) < 1e-12, 'koşu ortalamasından fark');
  // Kulvarı yazmayan kartta kimse "en dış" sayılmaz.
  assert.ok(sequence.extrasOf({ horses: horses([[], []]), stalls: [NaN, NaN] }, [NaN, NaN], [0.6, 0.4]).flat().every((value) => value === 0));
});

test('yayınlanan ağ: katmanlar eksiksiz, sütunları modelin sütunlarıdır; atların yazılış sırası sonucu değiştirmez', () => {
  const exam = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'blind', 'long-history-exam.json.gz'))));
  for (const { model } of [data, exam]) {
    assert.equal(model.net.center.length, history.COLUMNS.length + sequence.EXTRAS.length);
    assert.equal(model.net.seeds.length, 6);
    assert.deepEqual(model.weights, { trees: 0.5, net: 0.66, pool: 0.46, lastWin: 0.07, doubt: 0.11 });
    for (const seed of model.net.seeds) assert.deepEqual(Object.keys(seed).sort(), [...sequence.LAYERS].sort());
  }
  const { net } = data.model;
  const rows = [0, 1, 2, 3].map((horse) => net.center.map((value, column) => value + net.spread[column] * Math.sin(horse * 7 + column)));
  const past = rows.map((_, horse) => Array.from({ length: horse }, (__, index) => sequence.INPUTS.map((___, column) => Math.cos(horse + index * 3 + column))));
  const scores = sequence.scoresOf(net, rows, past);
  assert.ok(scores.every(Number.isFinite) && new Set(scores).size === 4);
  const turned = sequence.scoresOf(net, [...rows].reverse(), [...past].reverse()).reverse();
  scores.forEach((score, index) => assert.ok(Math.abs(score - turned[index]) < 1e-9));
});

const HEADER = 'N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF\tİdm';
const page = (stall) => `03/01/2027 Pazar - Yarış Programı\nİzmir\n1. Koşu 14.30Handikap 15 /H2(1-60) , 4 ve Yukarı İngilizler, 1400 Kum , E.İ.D. : 1.25.14\n${HEADER}\n`
  + [30, 20, 15, 12, 10, 8, 5].map((share, index) => `${index + 1}\tYENİ AT ${'ABCDEFG'[index]}\t4y d e\tBABA (USA)- ANNE / DEDE\t58\tJ.BİNİCİ${index}\tSAHİP ${index}\tA.HOCA${index}\t${index ? index : stall}\t50\t1234\t21\t17\t1.27.14\t3,50\t%${share}(${index + 1})\t`).join('\n');

test('uygulama: bültendeki "7DS" modele ulaşır ve olasılığı değiştirir', async (t) => {
  const shown = async (stall) => {
    const app = session(new Map());
    t.after(app.close);
    await app.boot();
    await app.analyze(page(stall));
    return app.json('lastAnalysis.flatMap((race) => race.horses).sort((a, b) => a.number - b.number).map((horse) => horse.winProbability)');
  };
  const [outside, gate] = [await shown('7DS'), await shown('7')];
  assert.equal(outside.length, 7);
  assert.ok(Math.abs(outside[0] - gate[0]) > 1e-4, `DS ${outside[0]}, makine ${gate[0]}`);
});

test('resmî CSV programındaki "8 - DS" aynı işarete çevrilir', () => {
  const csv = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'izmir-2026-12-27-tjk-program.csv'), 'utf8');
  const horses = parser.parseRacesDetailed(csv).races.flatMap((race) => race.horses);
  const written = (csv.match(/;\d+ - DS;/g) || []).length;
  assert.ok(written > 0);
  assert.equal(horses.filter((horse) => horse.tack.includes('DS')).length, written);
});
