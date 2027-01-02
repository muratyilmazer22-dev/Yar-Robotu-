// v370 — zincir puanı, taze kulvar ve anahtar koşu (yalnız yerli): yalnız geçmiş sonuçlar, aynı gün okunmaz, uydurma yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const chain = require('../lib/chain-rating');
const history = require('../lib/long-history');
const sequence = require('../lib/form-sequence');
const data = require('../lib/long-history-data');
const { entryOf } = require('../scripts/long-history/data');
const { loadBacktestRows } = require('../lib/archive-file');
const { normalizeArchiveRows } = require('../lib/archive-normalization');

const column = (name) => chain.COLUMNS.indexOf(name);
const FIELD = ['A', 'B', 'C', 'D', 'E'];
const level = [90, 90.5, 91, 91.5, 92];
// Beş atlı 1400 m kum koşusu; süreler saniye, yazılmayan süre NaN. edges: kazanan − AGF payı.
function card(day, times, { horses = FIELD, no = 1, venue = 'IZMIR', distance = 1400, weights = [], stalls, positions, edges = null, finishes, jockeys = [] } = {}) {
  return {
    day, venue, surface: 'K', race: { no, distance }, breed: 'A',
    horses: horses.map((name, index) => ({ name, weight: weights[index] ?? 57 })), names: horses.map((name, index) => ({ horse: name, jockey: jockeys[index] || '' })),
    stalls: stalls || horses.map((_, index) => index + 1), times, positions: positions || horses.map((_, index) => index + 1),
    finishes: finishes || horses.map(() => NaN), edges, strength: horses.map(() => 0)
  };
}
const learned = (...cards) => { const state = chain.emptyState(); for (const [day, list] of Map.groupBy(cards, (item) => item.day)) chain.observeDay(state, day, list); return state; };
const read = (state, item, name, starts = () => []) => chain.rowsOf(state, item, starts).map((row) => row[column(name)]);
const near = (first, second, limit, text = '') => first.forEach((value, index) => assert.ok(Math.abs(value - second[index]) < limit, `${text} ${index}: ${value} ≠ ${second[index]}`));

test('zincir: rakibin sonradan koştuğu iyi derece, eski koşudaki atın gücünü de yükseltir', () => {
  const first = [card(1, level), card(1, [90, 90.5, 91, 91.5, 92], { horses: ['P', 'R', 'S', 'T', 'U'], no: 2 })];
  const rest = ['V', 'W', 'X', 'Y'];
  const later = (time) => card(30, [time, 91, 91.5, 92, 92.5], { horses: ['B', ...rest] });
  const plain = card(25, level, { horses: [...rest, 'Z'] });
  const shown = (time) => read(learned(...first, plain, later(time)), card(60, [], { horses: ['A', 'P', 'V'] }), 'chain:strength');
  const [good, bad] = [shown(87), shown(91)];
  assert.ok(good[0] - good[1] > bad[0] - bad[1] + 0.05, `A, B iyi koşunca ${good[0] - good[1]}, kötü koşunca ${bad[0] - bad[1]}`);
});

test('tek kötü koşu gücü silmez: zirve yerinde kalır, güç iyi sürprizden az oynar', () => {
  const base = [card(1, level), card(20, level), card(40, level)];
  const shown = (time) => learned(...base, card(60, [90, 90.5, time, 91.5, 92]));
  const [before, good, poor] = [learned(...base), shown(91 * Math.exp(-0.04)), shown(91 * Math.exp(0.04))].map((state) => read(state, card(80, []), 'chain:strength')[2]);
  assert.ok(good > before && poor < before && before - poor < (good - before) * 0.75, `iyi +${good - before}, kötü −${before - poor}`);
  const peak = (state) => read(state, card(80, []), 'chain:peak');
  assert.ok(Math.abs(peak(shown(91 * Math.exp(0.04)))[2] - peak(learned(...base))[2]) < 0.6);
  const [last, mean] = ['chain:last', 'chain:peak'].map((name) => read(shown(91 * Math.exp(0.04)), card(80, []), name)[2]);
  assert.ok(last < mean - 2, 'son koşu ayrı sütunda kötü görünür');
});

test('uydurma yok: derecesiz koşu rakam üretmez, bilinmeyen at saha ortalamasıdır, adı ve kulvarı yazmayan at hata vermez', () => {
  const blank = learned(card(1, [NaN, NaN, NaN, NaN, NaN]), card(2, [90, 91, NaN, NaN, NaN]));
  assert.ok(chain.rowsOf(blank, card(9, []), () => []).every((row) => row.slice(0, 3).every((value) => Math.abs(value) < 1e-9) && row.slice(4, 14).every((value) => value === 0)));
  const unknown = card(5, [], { horses: ['', 'Y', ''], stalls: [NaN, NaN, NaN] });
  const rows = chain.rowsOf(learned(card(1, level)), unknown, () => []);
  assert.ok(rows.flat().every(Number.isFinite));
  assert.ok(rows.every((row) => Math.abs(row[0]) < 1e-9));
  const nameless = learned(card(1, level, { horses: ['', '', 'C', 'D', 'E'] }));
  assert.ok(chain.rowsOf(nameless, card(9, [], { horses: ['', 'C', 'X'] }), () => []).flat().every(Number.isFinite));
  assert.ok(Math.abs(read(nameless, card(9, [], { horses: ['', 'X', 'Z'] }), 'chain:strength')[0]) < 1e-9, 'adsız at başka adsız atın derecesini almaz');
  const strange = card(9, [], { distance: null });
  assert.ok(chain.rowsOf(learned(card(1, level)), strange, () => []).flat().every(Number.isFinite), 'mesafesi okunamayan kart');
});

test('günün kendi sonucu o günün satırına girmez; aynı günün koşuları hangi sırayla gelirse gelsin sonuç aynıdır', () => {
  const edges = [0.6, -0.1, -0.2, -0.2, -0.1];
  const past = [card(1, level, { edges }), card(10, [92, 91, 90, 90.5, 91.5], { edges, positions: [5, 3, 1, 2, 4] })];
  const today = [card(20, [99, 80, 99, 80, 99]), card(20, level, { horses: ['F', 'G', 'H', 'I', 'M'], no: 2, edges }), card(20, [88, 89, 90, 91, 92], { horses: ['P', 'R', 'S', 'T', 'U'], venue: 'ADANA', edges })];
  assert.deepEqual(chain.rowsOf(learned(...past), today[0], () => []), chain.rowsOf(learned(...past), card(20, []), () => []));
  const after = (list) => { const state = learned(...past); chain.observeDay(state, 20, list); return chain.rowsOf(state, card(40, [], { horses: ['A', 'G', 'P'] }), () => []); };
  assert.deepEqual(after([...today].reverse()), after(today));
});

test('kulvar: iç kulvar kazanıyorsa iç artı; geçen koşusunda kötü kulvara düşmüş at bugün artı alır', () => {
  const state = chain.emptyState();
  const edges = [0.6, -0.1, -0.2, -0.2, -0.1];
  const fast = [90, 90.5, 91, 91.5, 92];
  for (let day = 1; day <= 30; day += 1) chain.observeDay(state, day, [card(day, fast, { horses: FIELD.map((name) => `${name}${day % 6}`), edges, finishes: [0.4, 0.1, 0, -0.1, -0.4] })]);
  for (const name of ['draw:month', 'draw:week', 'draw:year', 'draw:win']) { const found = read(state, card(31, []), name); assert.ok(found[0] > 0.02 && found[4] < 0, `${name}: ${found}`); }
  assert.ok(read(state, card(31, [], { venue: 'BURSA' }), 'draw:month').every((value) => value === 0), 'hiç ölçülmemiş hipodrom 0');
  chain.observeDay(state, 31, [card(31, fast, { edges })]);
  const swapped = read(state, card(40, [], { stalls: [5, 4, 3, 2, 1] }), 'draw:change');
  assert.ok(swapped[4] > swapped[0] + 0.1, `geçen koşuda en dıştan, bugün en içten: ${swapped}`);
});

test('anahtar koşu: rakipler sonradan kazandıysa artı; aynı günün sonucu ve eski sonuç sayılmaz', () => {
  const state = learned(card(10, level), card(10, level, { horses: ['P', 'R', 'S', 'T', 'U'], no: 2 }));
  const today = card(30, [], { horses: ['A', 'P'] });
  const start = (day, won) => [{ day, won, share: 0.2, finish: won ? 0.5 : -0.5, market: 1 }];
  const keys = (starts) => read(state, today, 'key:win', (name) => starts[name] || []);
  const good = keys({ B: start(20, 1), R: start(20, 0) });
  assert.ok(good[0] > 0.05 && good[1] < 0);
  assert.deepEqual(keys({ B: start(30, 1), R: start(30, 0) }), [0, 0], 'bugünün sonucu okunmaz');
  assert.deepEqual(keys({ B: start(10, 1), R: start(5, 1) }), [0, 0], 'ortak koşudan önceki sonuç okunmaz');
  const beaten = read(state, card(30, [], { horses: ['C', 'T'] }), 'key:win', (name) => (name === 'B' || name === 'U' ? start(20, 1) : []));
  assert.ok(beaten[0] > beaten[1], 'bizi geçen rakibin sonrası daha ağırdır');
  assert.deepEqual(read(state, card(10 + chain.KEY_DAYS + 1, [], { horses: ['A', 'P'] }), 'key:win', () => start(20, 1)), [0, 0], 'eski koşu anahtar sayılmaz');
});

const season = () => {
  const edges = [0.5, -0.1, -0.1, -0.2, -0.1];
  return Array.from({ length: 40 }, (_, index) => {
    const order = FIELD.concat('F', 'G', 'H').map((name, at) => [name, (at * 7 + index * 5) % 8]).sort((a, b) => a[1] - b[1]).slice(0, 5).map(([name]) => name);
    return card(1 + index * 3, order.map((name, at) => 90 + 'ABCDEFGH'.indexOf(name) * 0.4 + ((index * 13 + at * 5) % 7) * 0.15), { horses: order, edges, jockeys: order.map((_, at) => `J${(at + index) % 4}`), positions: [1, 2, 3, 4, 5] });
  });
};

test('çapa: önceden çözülüp özetlenen geçmiş, hepsini baştan çözmeye yakın güç verir; eski koşu günlük çözümde kalmaz', () => {
  const direct = learned(...season());
  const split = chain.emptyState();
  for (const item of season()) { if (item.day === 91) chain.anchor(split, 91); chain.observeDay(split, item.day, [item]); }
  assert.equal(split.recent.length, 10);
  const today = card(130, [], { jockeys: ['J0', 'J1', 'J2', 'J3', 'J0'] });
  near(read(split, today, 'chain:strength'), read(direct, today, 'chain:strength'), 0.25, 'güç');
  near(read(split, today, 'chain:last'), read(direct, today, 'chain:last'), 0.3, 'son');
});

test('yayınlanan tablo geri açılınca aynı satırı verir; sonra gelen koşular da aynı eklenir', () => {
  const state = learned(...season());
  chain.anchor(state, 130);
  const lazy = (text, parse) => { const map = new Map(text.split('\n').filter(Boolean).map((line) => line.split('\t'))); return { get: (key) => (map.has(String(key)) ? parse(map.get(String(key))) : undefined) }; };
  const layered = (base) => { const added = new Map(); return { get: (key) => added.get(key) ?? base.get(key), set: (key, value) => { added.set(key, value); }, has: (key) => added.has(key) || base.get(key) !== undefined }; };
  const back = chain.overlay(chain.restore(JSON.parse(JSON.stringify(chain.publish(state, 130, () => true))), 130, lazy), layered);
  const same = (day) => near(chain.rowsOf(state, card(day, []), () => []).flat(), chain.rowsOf(back, card(day, []), () => []).flat(), 0.02, `gün ${day}`);
  same(140);
  for (const item of [state, back]) chain.observeDay(item, 141, [card(141, [91, 90, 92, 90.4, 93], { edges: [-0.3, 0.6, -0.1, -0.1, -0.1], positions: [3, 1, 4, 2, 5] })]);
  same(150);
});

test('canlı model bu sütunları kullanır ve bülten biçimi (yaş grubu yazmaz) arşivle aynı puanı verir', () => {
  const first = history.COLUMNS.indexOf(chain.COLUMNS[0]);
  assert.deepEqual(history.COLUMNS.slice(first, first + chain.COLUMNS.length), chain.COLUMNS);
  assert.equal(data.model.net.center.length, history.COLUMNS.length + sequence.EXTRAS.length);
  assert.ok(data.model.trees.filter((tree) => tree.some((node) => node.length === 4 && node[0] >= first && node[0] < first + chain.COLUMNS.length)).length > 200);
  const rows = normalizeArchiveRows(loadBacktestRows({ scope: 'domestic' }));
  const last = rows.reduce((day, row) => (row.race_date > day ? row.race_date : day), '');
  const state = history.open(data, []).at('2027-01-03');
  const entries = rows.filter((row) => row.race_date === last).map(entryOf);
  assert.ok(entries.length >= 5);
  for (const { race, horses } of entries) {
    const { ageGroup, ...printed } = race;
    const full = history.predict({ ...race, date: '2027-01-03' }, horses, state);
    assert.deepEqual(history.predict({ ...printed, date: '2027-01-03' }, horses, state), full);
    assert.notDeepEqual(history.predict({ ...race, date: '2027-01-03' }, horses, { ...state, chain: chain.emptyState() }), full);
  }
});
