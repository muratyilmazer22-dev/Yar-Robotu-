// v368 — kendi handikap puanımız ve kulvar (yalnız yerli): yalnız geçmiş dereceler, kötü koşuya düşük güven, uydurma yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const power = require('../lib/own-handicap');
const history = require('../lib/long-history');
const sequence = require('../lib/form-sequence');
const data = require('../lib/long-history-data');
const { entryOf } = require('../scripts/long-history/data');
const { loadBacktestRows } = require('../lib/archive-file');
const { normalizeArchiveRows } = require('../lib/archive-normalization');

const column = (name) => power.COLUMNS.indexOf(name);
const FIELD = ['A', 'B', 'C', 'D', 'E'];
// Beş atlı 1400 m kum koşusu; süreler saniye, yazılmayan süre NaN.
function card(day, times, { horses = FIELD, no = 1, venue = 'IZMIR', ageGroup = '4 ve Yukarı Araplar', jockeys = [], weights = [] } = {}) {
  return {
    day, venue, surface: 'K', race: { no, distance: 1400, raceType: 'Handikap 15', ageGroup },
    horses: horses.map((name, index) => ({ name, age: 4, weight: weights[index] ?? 57 })),
    names: horses.map((name, index) => ({ horse: name, jockey: jockeys[index] || '', sire: '' })),
    stalls: horses.map((_, index) => index + 1), times, finishes: horses.map(() => NaN), edges: null, shares: null
  };
}
const learned = (...cards) => { const state = power.emptyState(); for (const item of cards) power.observeDay(state, item.day, [item]); return state; };
const strengths = (state, item) => power.rowsOf(state, item).map((row) => row[column('power1:strength')]);
const level = [90, 90.5, 91, 91.5, 92];

test('hızlı at yüksek puan alır; puan bir koşuya değil bütün geçmişe bakar', () => {
  const state = learned(card(1, level), card(20, level), card(40, level));
  const found = strengths(state, card(60, []));
  found.forEach((value, index) => assert.ok(!index || value < found[index - 1], found.join(' ')));
  assert.ok(Math.abs(found.reduce((sum, value) => sum + value, 0)) < 1e-9, 'saha ortalaması 0');
});

test('kötü koşuya düşük güven: aynı büyüklükte kötü sürpriz puanı iyi sürprizden az oynatır', () => {
  const base = [card(1, level), card(20, level), card(40, level)];
  const shown = (time) => strengths(learned(...base, card(60, [90, 90.5, time, 91.5, 92])), card(80, []))[2];
  const before = strengths(learned(...base), card(80, []))[2];
  const [gain, loss] = [shown(91 * Math.exp(-0.03)) - before, before - shown(91 * Math.exp(0.03))];
  assert.ok(gain > 0 && loss > 0 && loss < gain * 0.75, `iyi koşu +${gain}, kötü koşu -${loss}`);
});

test('uydurma yok: derecesi yazılmayan koşu puan üretmez, bilinmeyen atların farkı 0, ırk bilinmiyorsa boş kalır', () => {
  const blank = learned(card(1, [NaN, NaN, NaN, NaN, NaN]));
  assert.equal(blank.engines[0].horses.size, 0);
  const partial = learned(card(1, [90, 90.5, 91, NaN, NaN]));
  assert.deepEqual([...partial.engines[0].horses.keys()], ['A', 'B', 'C'], 'derecesi olmayan at puansız kalır');
  const unknown = card(5, [], { horses: ['X', 'Y', 'Z'], ageGroup: '' });
  assert.ok(power.rowsOf(power.emptyState(), unknown).flat().every(Number.isFinite));
  assert.deepEqual(strengths(power.emptyState(), unknown), [0, 0, 0]);
  assert.equal(power.breedOf(power.emptyState(), unknown.race, unknown.names), '');
  assert.equal(power.breedOf(partial, { ageGroup: '' }, unknown.names.concat({ horse: 'A' })), 'A', 'programda yazmayan ırk bilinen attan okunur');
});

test('ağır kilo puanı düşürür', () => {
  const state = learned(card(1, level), card(20, level));
  const [light, heavy] = [57, 61].map((weight) => strengths(state, card(40, [], { weights: [weight, 57, 57, 57, 57] }))[0]);
  assert.ok(light - heavy > 0.5 && light - heavy < 1, `${light - heavy}`);
});

test('aynı günün koşuları hangi sırayla gelirse gelsin sonuç aynıdır; günün kendi sonucu o günün puanına girmez', () => {
  const jockeys = ['J', 'J', 'K', 'K', 'L'];
  const today = [card(20, level, { jockeys }), card(20, [91, 90, 90.2, 92, 93], { horses: ['F', 'G', 'H', 'I', 'M'], no: 2, jockeys }), card(20, [88, 89, 90, 91, 92], { horses: ['P', 'R', 'S', 'T', 'U'], venue: 'ADANA', jockeys })];
  const after = (list) => { const state = learned(card(1, level)); power.observeDay(state, 20, list); return power.publish(state, 20, () => true); };
  assert.deepEqual(after([...today].reverse()), after(today));
  const state = learned(card(1, level));
  assert.deepEqual(power.rowsOf(state, card(20, [99, 80, 99, 80, 99])), power.rowsOf(state, card(20, [])));
});

test('yayınlanan tablo geri açılınca aynı puanı verir', () => {
  const state = learned(card(1, level, { jockeys: ['J', 'K', 'L', 'M', 'N'] }), card(20, level), card(40, [92, 90.5, 91, 91.5, 90]));
  const lazy = (text, parse) => { const map = new Map(text.split('\n').filter(Boolean).map((line) => line.split('\t'))); return { get: (key) => (map.has(key) ? parse(map.get(key)) : undefined) }; };
  const back = power.restore(JSON.parse(JSON.stringify(power.publish(state, 40, () => true))), 40, lazy);
  const [first, second] = [state, back].map((item) => power.rowsOf(item, card(60, [], { jockeys: ['J', 'K', 'L', 'M', 'N'] })).flat());
  first.forEach((value, index) => assert.ok(Math.abs(value - second[index]) < 1e-3, `${power.COLUMNS[index % power.COLUMNS.length]}: ${value} ≠ ${second[index]}`));
});

test('kulvar: kazanan dilim artı, hiç ölçülmemiş hipodrom 0', () => {
  const state = power.emptyState();
  const run = (day) => ({ ...card(day, level), finishes: [0.4, 0, 0, 0, -0.4], edges: [0.6, -0.1, -0.2, -0.2, -0.1], shares: [0.4, 0.1, 0.2, 0.2, 0.1] });
  for (let day = 1; day <= 30; day += 1) power.observeDay(state, day, [run(day)]);
  const draw = (item) => power.rowsOf(state, item).map((row) => [row[column('stall:finish')], row[column('stall:win')]]);
  const [inner, , , , outer] = draw(card(40, []));
  assert.ok(inner[0] > 0.05 && inner[1] > 0.05 && outer[0] < -0.05);
  assert.ok(draw(card(40, [], { venue: 'BURSA' })).flat().every((value) => value === 0));
});

test('canlı model bu sütunları kullanır ve bülten biçimi (yaş grubu yazmaz) arşivle aynı puanı verir', () => {
  const first = history.COLUMNS.indexOf(power.COLUMNS[0]);
  assert.deepEqual(history.COLUMNS.slice(first, first + power.COLUMNS.length), power.COLUMNS);
  assert.equal(data.model.net.center.length, history.COLUMNS.length + sequence.EXTRAS.length);
  assert.ok(data.model.trees.filter((tree) => tree.some((node) => node.length === 4 && node[0] >= first && node[0] < first + power.COLUMNS.length)).length > 100);
  const rows = normalizeArchiveRows(loadBacktestRows({ scope: 'domestic' }));
  const last = rows.reduce((day, row) => (row.race_date > day ? row.race_date : day), '');
  const state = history.open(data, []).at('2027-01-03');
  const entries = rows.filter((row) => row.race_date === last).map(entryOf);
  assert.ok(entries.length >= 5);
  for (const { race, horses } of entries) {
    const { ageGroup, ...printed } = race;
    assert.match(ageGroup, /arap|ngiliz/i);
    assert.deepEqual(history.predict({ ...printed, date: '2027-01-03' }, horses, state), history.predict({ ...race, date: '2027-01-03' }, horses, state));
    const empty = { ...state, power: power.emptyState() };
    assert.notDeepEqual(history.predict({ ...race, date: '2027-01-03' }, horses, empty), history.predict({ ...race, date: '2027-01-03' }, horses, state));
  }
});
