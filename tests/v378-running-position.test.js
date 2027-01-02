// v378 — koşu içi konum (yalnız yerli): resmî sonuç PDF'indeki Son 800. Yalnız geçmiş koşular, aynı gün okunmaz, uydurma yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const running = require('../lib/running-position');
const history = require('../lib/long-history');
const sequence = require('../lib/form-sequence');
const data = require('../lib/long-history-data');
const { readLast800, last800Of } = require('../lib/tjk-pdf');
const { importArchive, buildMeeting, csvUrl, pdfUrl } = require('../import-tjk-history');
const { mergeArchiveRecord, partitionRecordsForUpsert } = require('../lib/archive-enrichment');
const { compactArchiveRow } = require('../lib/serverless/race-history');
const { validateArchiveRow } = require('../lib/archive-validation');
const gate = require('../scripts/blind-gate');
const { fakeSupabase } = require('./helpers/fake-supabase');

const column = (name) => running.COLUMNS.indexOf(name);
const DAY = 20500;
// Dört atlı 1400 m kum koşusu; kazanan 1:25.00 ile bitirir. last800: [kazananın son 800'ü, öndekinin 800 girişinden kazananın bitişine].
function card(day, { names = ['A', 'B', 'C', 'D'], winner = null, last800 = null, shares = [0.4, 0.3, 0.2, 0.1], jockeys = [], stalls = [1, 2, 3, 4], venue = 'IZMIR', no = 1 } = {}) {
  return {
    day, venue, surface: 'K', race: { no, distance: 1400, raceType: 'Handikap 15', ageGroup: '4 ve Yukarı İngilizler', ...(last800 ? { last800 } : {}) }, shares, stalls,
    horses: names.map((name) => ({ name })), names: names.map((name, index) => ({ horse: name, jockey: jockeys[index] || '', trainer: '', sire: '' })),
    times: names.map((_, index) => (index === winner ? 85 : 86)), positions: winner === null ? [] : names.map((_, index) => (index === winner ? 1 : index < winner ? index + 2 : index + 1)),
    finishes: winner === null ? [] : names.map((_, index) => (index === winner ? 0.5 : -0.1)), edges: winner === null ? null : names.map((_, index) => Number(index === winner) - shares[index])
  };
}
const learn = (cards, state = running.emptyState()) => { for (const item of cards) running.observeDay(state, item.day, [item]); return state; };
const read = (state, item, name) => running.rowsOf(state, item).map((row) => row[column(name)]);
const [LED, BEHIND] = [[50], [50, 51.6]];
const near = (left, right, limit, text) => left.forEach((value, index) => assert.ok(Math.abs(value - right[index]) <= limit, `${text} ${index}: ${value} ≠ ${right[index]}`));

test('Son 800 metni: tek değer, ters yazılmış çift, başta sıfır; bitişik ya da boş süre okunmaz', () => {
  const text = (body) => `1. Koşu 14.30 Maiden GANYAN(1) :2,00 TL${body} 2. Koşu 15.00 Handikap Son 800 :0.50.07-0.50.22`;
  const first = (body) => last800Of(text(body))[1];
  assert.deepEqual(first('Son 800 :0.50.10'), [50.1]);
  assert.deepEqual(first('Son 800 :0.54.90-0.54.11'), [54.11, 54.9], 'eski yıllarda sıra ters yazılıyor');
  assert.deepEqual(first('Son 800 :0.59.84- 01.00.16'), [59.84, 60.16]);
  for (const broken of ['Son 800 :0.57.841.00.16', 'Son 800 :0.00.00', 'Son 800 :0.54.24-0.53.42-0.53.18', 'Son 800 :1.08.60-14.08.76', 'Son 800 :', '']) assert.equal(first(broken), undefined, broken);
  assert.deepEqual(last800Of(text(''))[2], [50.07, 50.22]);
});

test('PDF okuyucu: sıkıştırılmış sayfa yazı tipinin harf tablosuyla çözülür; PDF olmayan yanıt boş kalır', () => {
  const words = '1. Koşu 14.30 Son 800 :0.48.12-0.48.85 2. Koşu 15.00 Son 800 :0.47.65';
  const letters = [...new Set(words)];
  const hex = (number) => number.toString(16).padStart(4, '0');
  const cmap = `beginbfchar\n${letters.map((letter, index) => `<${hex(index + 1)}> <${hex(letter.charCodeAt(0))}>`).join('\n')}\nendbfchar`;
  const shown = [...words].map((letter) => hex(letters.indexOf(letter) + 1)).join('');
  const page = zlib.deflateSync(Buffer.from(`BT /F4 10 Tf <${shown}> Tj ET`));
  const pdf = Buffer.concat([
    Buffer.from(`%PDF-1.4\n4 0 obj\n<< /Type /Font /ToUnicode 5 0 R >>\nendobj\n5 0 obj\n<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream\nendobj\n6 0 obj\n<< /Filter /FlateDecode /Length ${page.length} >>\nstream\n`, 'latin1'),
    page, Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1')
  ]);
  assert.deepEqual(readLast800(pdf), { 1: [48.12, 48.85], 2: [47.65] });
  assert.deepEqual(readLast800(new Uint8Array(pdf).buffer), { 1: [48.12, 48.85], 2: [47.65] }, 'fetch ArrayBuffer verir');
  for (const other of ['<html>Son 800 :0.48.12</html>', '']) assert.deepEqual(readLast800(Buffer.from(other)), {});
});

test('önde kazanan atın konum puanı artar, rakiplerininki azalır; geriden kazananınki azalır', () => {
  const front = read(learn([card(DAY, { winner: 0, last800: LED })]), card(DAY + 9), 'run:front');
  const back = read(learn([card(DAY, { winner: 0, last800: BEHIND })]), card(DAY + 9), 'run:front');
  assert.ok(front[0] > 0.3 && front.slice(1).every((value) => value < 0), `${front}`);
  assert.ok(back[0] < 0 && back.slice(1).every((value) => value > 0), `${back}`);
  assert.ok(read(learn([card(DAY, { winner: 0, last800: BEHIND })]), card(DAY + 9), 'run:win')[0] > 0, 'galibiyet puanı konumdan bağımsızdır');
  const close = learn([card(DAY, { winner: 0, last800: [50, 50.5] })]);
  assert.ok(read(close, card(DAY + 9), 'run:near4')[0] < 0 && read(close, card(DAY + 9), 'run:near6')[0] > 0, '0,5 sn: 0,4 eşiğinde geride, 0,6 eşiğinde önde');
  const rider = read(learn([card(DAY, { winner: 0, last800: LED, jockeys: ['J'] })]), card(DAY + 9, { names: ['X', 'Y', 'Z', 'W'], jockeys: ['', 'J'] }), 'run:front');
  assert.ok(rider[1] > 0 && rider[0] < 0, 'jokey konumu başka ata taşır');
});

test('Son 800 yazmayan ya da uç değerli koşu konum üretmez; hiçbir sütun boş kalmaz', () => {
  const blank = running.rowsOf(running.emptyState(), card(DAY + 9));
  assert.ok(blank.flat().every(Number.isFinite));
  for (const last800 of [null, [], [20], [50, 58], [84]]) {
    const state = learn([card(DAY, { winner: 0, last800 })]);
    assert.equal(state.horses.get('A').ratings, null, `${last800}`);
    assert.equal(state.means.size, 0);
    const rows = running.rowsOf(state, card(DAY + 9));
    rows.forEach((row, index) => near(row.slice(0, -1), blank[index].slice(0, -1), 1e-12, `${last800}`));
    assert.ok(rows[0].at(-1) > 0, 'hipodrom geçmişi yalnız sonuçtan gelir');
  }
});

test('kartın kendi Son 800\'ü ve aynı günün sonucu satıra girmez; koşuların sırası sonucu değiştirmez', () => {
  const past = [card(DAY, { winner: 0, last800: LED }), card(DAY + 9, { winner: 3, last800: BEHIND })];
  const plain = running.rowsOf(learn(past), card(DAY + 20));
  assert.deepEqual(running.rowsOf(learn(past), card(DAY + 20, { winner: 1, last800: LED })), plain);
  const today = [card(DAY + 20, { winner: 1, last800: LED, jockeys: ['J'] }), card(DAY + 20, { names: ['P', 'R', 'S', 'T'], winner: 2, no: 2, last800: BEHIND, jockeys: ['', 'J'] }), card(DAY + 20, { names: ['K', 'L', 'M', 'N'], winner: 0, venue: 'ADANA', last800: [50, 50.3] })];
  const after = (list) => { const state = learn(past); running.observeDay(state, DAY + 20, list); return running.rowsOf(state, card(DAY + 40, { names: ['A', 'P', 'K', 'D'], jockeys: ['J'] })).flat(); };
  assert.deepEqual(after([...today].reverse()), after(today));
});

test('stil ağırlıkları yalnız eğitimde, yeterli kazananla çözülür', () => {
  const state = running.emptyState();
  const names = Array.from({ length: 40 }, (_, index) => `AT${index}`);
  // Çift numaralılar hep önde, tek numaralılar hep geriden kazanır.
  for (let index = 0; index < 799; index += 1) { const first = (index * 7) % 40; running.observeDay(state, DAY + index, [card(DAY + index, { names: [0, 11, 22, 33].map((step) => names[(first + step) % 40]), winner: 0, last800: first % 2 ? BEHIND : LED })]); }
  running.anchor(state);
  assert.equal(state.style.weights, null, '799 kazanan yetmez');
  running.observeDay(state, DAY + 799, [card(DAY + 799, { names: names.slice(0, 4), winner: 0, last800: LED })]);
  running.anchor(state);
  const style = read(state, card(DAY + 801, { names: ['AT2', 'AT3', 'AT4', 'AT5'] }), 'run:style');
  assert.ok(style[0] > 0.1 && style[2] > 0.1 && style[1] < -0.1 && style[3] < -0.1, `${style}`);
});

test('yayınlanan tablo geri açılınca aynı satırı verir; sonra gelen koşular da aynı eklenir', () => {
  const state = learn(Array.from({ length: 40 }, (_, index) => card(DAY + index * 3, { winner: index % 4, last800: index % 3 ? [50, 50 + (index % 5) / 4] : LED, jockeys: ['J', 'K', '', 'J'], stalls: [4, 2, NaN, 1], venue: index % 2 ? 'IZMIR' : 'ADANA' })));
  state.style.weights = Array.from({ length: 21 }, (_, index) => index / 50);
  const lazy = (text, parse) => { const map = new Map(text.split('\n').filter(Boolean).map((line) => line.split('\t'))); return { get: (key) => (map.has(String(key)) ? parse(map.get(String(key))) : undefined) }; };
  const layered = (base) => { const added = new Map(); return { get: (key) => added.get(key) ?? base.get(key), set: (key, value) => { added.set(key, value); } }; };
  const origin = DAY + 120;
  const back = running.overlay(running.restore(JSON.parse(JSON.stringify(running.publish(state, origin, () => true))), origin, lazy), layered);
  // Tablo binde bire yuvarlanır; 800 hızının seviyesi (≈ −277) büyük olduğu için payı da büyüktür.
  const same = (day) => near(...[state, back].map((item) => running.rowsOf(item, card(day, { jockeys: ['K', 'J'] })).flat()), 1e-2, `gün ${day}`);
  same(DAY + 125);
  for (const item of [state, back]) running.observeDay(item, DAY + 126, [card(DAY + 126, { winner: 3, last800: [50, 50.3], jockeys: ['J'] })]);
  same(DAY + 140);
});

const RESULT = `1. Kosu :   14.00;Maiden /DHÖW; 2 Yaşlı İngilizler; 1400m; Kum;;;;Rekor Derece :1.24.07
At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Derece;Ganyan;Fark
1;NAZLI;2y d  d;A;B;57;J2;S;T;1;%60(1);48;1.26.50;3,10;2 Boy
2;KARTAL;2y d  e;A;B;57;J3;S;T;2;%40(2);40;1.27.00;4,10;1 Boy`;
const PROGRAM = `1. Kosu :   14.00;Maiden /DHÖW; 2 Yaşlı İngilizler; 1400m; Kum;;;;Rekor Derece :1.24.07
At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20;En İyi D.
1;KARTAL;2y d  e;A;B;57;J3;S;T;2;%40(2);40;456;21;15;1.27.30
2;NAZLI;2y d  d;A;B;57;J2;S;T;1;%60(1);48;234;14;16;1.26.90`;

test('günlük görev Son 800\'ü sonuç PDF\'inden arşive yazar; PDF okunamazsa koşu onsuz yazılır ve sonra tamamlanır', async () => {
  assert.match(pdfUrl('2027-01-01', 'İzmir'), /2027\/2027-01-01\/PDF\/GunlukYarisSonuclari\/01\.01\.2027-%C4%B0zmir-GunlukYarisSonuclari-TR\.pdf$/);
  const meeting = (last800) => buildMeeting({ resultCsv: RESULT, programCsv: PROGRAM, last800, date: '2026-12-06', city: 'Adana' });
  const [[timed], [plain]] = [meeting({ 1: [50.07, 50.22] }), meeting(undefined)];
  assert.deepEqual(timed.results.last800, [50.07, 50.22]);
  assert.equal('last800' in plain.results, false);
  assert.equal(partitionRecordsForUpsert([timed], [plain]).updates.length, 1, 'sonradan gelen süre yazılır');
  assert.equal(partitionRecordsForUpsert([plain], [timed]).skipped.length, 1);
  assert.deepEqual(mergeArchiveRecord(plain, timed).results.last800, [50.07, 50.22], 'yazılmış süre silinmez');
  const cloud = fakeSupabase();
  const fetchText = async (url) => (url === csvUrl('GunlukYarisSonuclari', '2026-12-06', 'Adana') ? RESULT : url === csvUrl('GunlukYarisProgrami', '2026-12-06', 'Adana') ? PROGRAM : null);
  const summary = await importArchive({ startDate: '2026-12-06', endDate: '2026-12-06', store: cloud.store, fetchText, fetchBytes: async () => { throw new Error('HTTP 500'); }, cities: ['Adana'] });
  assert.equal(summary.fetchedCompleteRaces, 1);
  assert.equal(summary.failedMeetings, 0);
  assert.match(summary.warningSamples.join(' '), /Son 800 okunamadı \(HTTP 500\)/);
});

test('küçültülmüş satır ve arşiv denetimi Son 800\'ü taşır; sütunlar sunucudan gelen satırla da aynıdır', () => {
  const rows = gate.domesticData().rows.filter((row) => row.race_date >= '2026-10-01' && row.race_date <= '2026-10-10');
  assert.ok(rows.filter((row) => row.results.last800).length > rows.length * 0.85);
  const sent = rows.map((row) => validateArchiveRow(JSON.parse(JSON.stringify(compactArchiveRow(row)))).sanitized);
  sent.forEach((row, index) => assert.deepEqual(row.results.last800, rows[index].results.last800));
  assert.equal(compactArchiveRow({ program: {}, results: { runners: [] } }).results.last800, undefined);
  assert.deepEqual(history.entryOf(sent[0]).race.last800, rows[0].results.last800 || null);
});

test('canlı model bu sütunları kullanır ve yayından sonraki Son 800 olasılığa girer', () => {
  assert.deepEqual(history.COLUMNS.slice(-running.COLUMNS.length), running.COLUMNS);
  assert.equal(data.model.net.center.length, history.COLUMNS.length + sequence.EXTRAS.length);
  const first = history.COLUMNS.length - running.COLUMNS.length;
  assert.ok(data.model.trees.filter((tree) => tree.some((node) => node.length === 4 && node[0] >= first)).length > 200);
  const exam = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'blind', 'long-history-exam.json.gz'))));
  const rows = gate.domesticData().rows.filter((row) => row.race_date > exam.to && row.race_date <= '2026-10-20');
  const bare = rows.map((row) => ({ ...row, results: { runners: row.results.runners } }));
  const shown = (list) => { const state = history.open(exam, list).at('2026-10-20'); return rows.filter((row) => row.race_date === '2026-10-20').map((row) => { const { race, horses } = history.entryOf(row); return history.predict({ ...race, last800: undefined, date: row.race_date }, horses, state)?.probabilities || []; }).flat(); };
  const [full, without] = [shown(rows), shown(bare)];
  assert.ok(full.length > 50 && full.some((value, index) => Math.abs(value - without[index]) > 1e-4));
});
