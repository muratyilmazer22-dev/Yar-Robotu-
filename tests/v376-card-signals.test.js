// v376 — kart işaretleri (yalnız yerli): cinsiyet, ahır, ara, yer. Yalnız geçmiş sonuçlar, aynı gün okunmaz, uydurma yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const signals = require('../lib/card-signals');
const history = require('../lib/long-history');
const data = require('../lib/long-history-data');
const parser = require('../parser');
const { entryOf } = require('../scripts/long-history/data');
const { loadBacktestRows } = require('../lib/archive-file');
const { normalizeArchiveRows } = require('../lib/archive-normalization');
const { parseTjkCsv } = require('../lib/tjk-csv');
const { compactArchiveRow } = require('../lib/serverless/race-history');
const { session } = require('./app-harness.js');

const column = (name) => signals.COLUMNS.indexOf(name);
const DAY = 20500;
// Dört atlı 1400 m kum koşusu: A ve C erkek, B ve D dişi.
function card(day, { names = ['A', 'B', 'C', 'D'], sexes = ['e', 'd', 'a', 'k'], shares = [0.4, 0.3, 0.2, 0.1], winner = null, owners = [], trainers = [], tacks = [], odds = [], jockeys = [], venue = 'IZMIR', no = 1 } = {}) {
  return {
    day, venue, surface: 'K', breed: 'I', race: { no, distance: 1400, raceType: 'Handikap 15' }, shares,
    horses: names.map((name, index) => ({ name, age: sexes[index] ? `4y d ${sexes[index]}` : 4, tack: tacks[index] || [], odds: odds[index] ?? null })),
    names: names.map((name, index) => ({ horse: name, owner: owners[index] || '', trainer: trainers[index] || '', sire: '', jockey: jockeys[index] || '' })),
    positions: winner === null ? [] : names.map((_, index) => (index === winner ? 1 : index < winner ? index + 2 : index + 1)),
    finishes: winner === null ? [] : names.map((_, index) => (index === winner ? 0.5 : -0.1)), edges: winner === null ? null : names.map((_, index) => Number(index === winner) - shares[index])
  };
}
const learn = (cards) => { const state = signals.emptyState(); for (const item of cards) signals.observeDay(state, item.day, [item]); return state; };
const read = (state, item, name, starts = () => [], mass = () => 0) => signals.rowsOf(state, item, starts, mass).map((row) => row[column(name)]);

test('cinsiyet bültenin yaş sütunundan okunur: d ve k dişi, e, a, g ve i erkek; yazmıyorsa boş kalır', () => {
  assert.deepEqual(['3y d d', '4y k k', '3y d e', '4y a a', '5y k g', '6y d i', 4, '', null].map((age) => signals.sexOf({ age })), ['F', 'F', 'M', 'M', 'M', 'M', '', '', '']);
  const text = ['N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF\tİdm', '1\tMONIQUE DB SKG SK \t3y d d\tAGRESIVO (USA)- MARAKAY / LUXOR\t60\tM.S.ÇELİK\tCELAL DOĞAN\tAt Sahibi \t7\t45\t419613\t15\t19\t1.30.95\t3,00\t%28(1)\t',
    '2\tGOLD STONE DB SKG SK \t3y d e\tMER DE GLACE (JPN)- DEMİRBURCU / ROCKMASTER (IRE)\t54\tR.YILDIZ AP \tADEM AKTAŞ\tA.DEMİRKIRAN\t8\t32\t452\t14\t17\t\t4,25\t%18(3)\t'].join('\n');
  const horses = parser.parseRaces(`1. Koşu 14.30Handikap 15 /H2(1-60) , 3 Yaşlı İngilizler, 1400 Sentetik\n${text}`).flatMap((race) => race.horses);
  assert.deepEqual(horses.map(signals.sexOf), ['F', 'M'], 'gerçek okuyucunun çıktısından');
});

test('dişiler beklenenden az kazanıyorsa karma koşuda eksi alır; tek cinsli koşuda sütun 0 kalır', () => {
  const state = learn(Array.from({ length: 60 }, (_, index) => card(DAY + index, { names: ['A', 'B', 'C', 'D'].map((name) => name + index), winner: index % 2 ? 0 : 2 })));
  for (const name of ['card:sexMonth:win', 'card:sexRest:win', 'card:sexRace:win', 'card:sexTrack:win', 'card:sexShare:finish']) {
    const found = read(state, card(DAY + 61), name);
    assert.ok(found[1] < 0 && found[3] < 0 && found[0] > 0 && found[2] > 0, `${name}: ${found}`);
  }
  const same = card(DAY + 61, { sexes: ['d', 'd', 'k', 'k'] });
  for (const name of ['card:female', 'card:sexRace:win', 'card:sexTrack:win']) assert.ok(read(state, same, name).every((value) => value === 0), name);
});

test('cinsiyeti yazmayan kartta uydurma yok: bilinen attan okunur, hiç bilinmeyen saha ortalamasıdır ve sayaç büyümez', () => {
  const state = learn([card(DAY, { winner: 0 })]);
  assert.deepEqual(read(state, card(DAY + 5, { sexes: [] }), 'card:female'), read(state, card(DAY + 5), 'card:female'), 'arşivde yazmayan cinsiyet atın kaydından');
  const strange = card(DAY + 5, { names: ['X', 'Y', 'Z', 'W'], sexes: [] });
  assert.ok(signals.rowsOf(state, strange, () => [], () => 0).flat().every(Number.isFinite));
  assert.ok(read(state, strange, 'card:female').every((value) => value === 0));
  const size = [...state.tables.keys()].filter((key) => key.startsWith('sex')).map((key) => state.tables.get(key)[1]).reduce((sum, value) => sum + value, 0);
  signals.observeDay(state, DAY + 5, [{ ...strange, ...(({ positions, finishes, edges }) => ({ positions, finishes, edges }))(card(DAY + 5, { winner: 1 })) }]);
  assert.equal([...state.tables.keys()].filter((key) => key.startsWith('sex')).map((key) => state.tables.get(key)[1]).reduce((sum, value) => sum + value, 0), size);
});

test('aynı sahibin ikinci atı: payı düşük olan ikinci, yüksek olan birinci; sahibi yazmayan atlar bir ahır sayılmaz', () => {
  const state = signals.emptyState();
  const item = card(DAY, { owners: ['S', '', 'S', ''], trainers: ['T', 'T', '', ''] });
  const [second, first, trainer] = ['card:ownerSecond', 'card:ownerFirst', 'card:trainerSecond'].map((name) => read(state, item, name));
  assert.ok(second[2] > 0 && second[0] < 0 && second[1] === second[3]);
  assert.ok(first[0] > 0 && first[2] < 0);
  assert.ok(trainer[1] > 0 && trainer[0] < 0);
});

test('ara: 75 gün sonra dönen atın ikinci koşusu işaretlenir; son galibiyet, geç para ve takı atın kendi kaydından', () => {
  const back = [card(DAY, { winner: 0, odds: [2, 3, 5, 9] }), card(DAY + 100, { winner: 1, odds: [1.5, 4, 6, 12] })];
  const state = learn(back);
  const today = card(DAY + 120, { names: ['A', 'N', 'C', 'M'] });
  const run = read(state, today, 'card:secondRun');
  assert.ok(run[0] > 0 && run[2] > 0 && run[1] < 0, `dönüşten sonraki ikinci koşu: ${run}`);
  assert.ok(read(state, card(DAY + 120), 'card:lastWin')[1] > read(state, card(DAY + 120), 'card:lastWin')[0], 'B daha yeni kazandı');
  const late = read(state, card(DAY + 120), 'card:lateMoney');
  const drift = [1.5, 4, 6, 12].map((odds, index) => -Math.log(odds) - Math.log([0.4, 0.3, 0.2, 0.1][index]));
  const middle = drift.reduce((sum, value) => sum + value, 0) / 4;
  late.forEach((value, index) => assert.ok(Math.abs(value - (drift[index] - middle)) < 1e-9));
  const starts = (name) => (name === 'A' ? [{ day: DAY + 100, tack: ['DB'], market: 1, won: 0, share: 0.4, finish: 0, venue: 'IZMIR' }] : []);
  const dressed = card(DAY + 120, { tacks: [['SKG'], ['SKG'], [], []] });
  assert.ok(read(state, dressed, 'card:firstHood', starts)[0] > 0 && read(state, dressed, 'card:firstHood', starts)[1] < 0, 'geçmişi bilinmeyen atın takısı "ilk kez" sayılmaz');
  assert.ok(read(state, dressed, 'card:tongueOff', starts)[0] > 0);
});

test('günün kendi sonucu o günün satırına girmez; aynı günün koşuları hangi sırayla gelirse gelsin sonuç aynıdır', () => {
  const past = [card(DAY, { winner: 0 }), card(DAY + 9, { winner: 3 })];
  const today = [card(DAY + 20, { winner: 1 }), card(DAY + 20, { names: ['P', 'R', 'S', 'T'], winner: 2, no: 2 }), card(DAY + 20, { names: ['K', 'L', 'M', 'N'], winner: 0, venue: 'ADANA' })];
  const rows = (state, item) => signals.rowsOf(state, item, () => [], () => 0);
  const plain = rows(learn(past), card(DAY + 20));
  assert.deepEqual(rows(learn(past), today[0]), plain);
  const after = (list) => { const state = learn(past); signals.observeDay(state, DAY + 20, list); return rows(state, card(DAY + 40, { names: ['A', 'P', 'K', 'D'] })); };
  after([...today].reverse()).flat().forEach((value, index) => assert.ok(Math.abs(value - after(today).flat()[index]) < 1e-12));
  const seen = learn([...past, today[0]]);
  assert.ok(rows(seen, card(DAY + 20)).flat().every(Number.isFinite), 'aynı gün yeniden okunan kart hata vermez');
});

test('yayınlanan tablo geri açılınca aynı satırı verir; sonra gelen koşular da aynı eklenir', () => {
  const state = learn(Array.from({ length: 30 }, (_, index) => card(DAY + index * 3, { winner: index % 4, owners: ['S', 'S', '', ''], trainers: ['T', 'U', 'T', ''], odds: [2, 3, 5, 9] })));
  const lazy = (text, parse) => { const map = new Map(text.split('\n').filter(Boolean).map((line) => line.split('\t'))); return { get: (key) => (map.has(String(key)) ? parse(map.get(String(key))) : undefined) }; };
  const layered = (base) => { const added = new Map(); return { get: (key) => added.get(key) ?? base.get(key), set: (key, value) => { added.set(key, value); } }; };
  const origin = DAY + 90;
  const back = signals.overlay(signals.restore(JSON.parse(JSON.stringify(signals.publish(state, origin, () => true))), origin, lazy), layered);
  const same = (day) => { const [first, second] = [state, back].map((item) => signals.rowsOf(item, card(day, { owners: ['S', 'S'] }), () => [], () => 0).flat()); first.forEach((value, index) => assert.ok(Math.abs(value - second[index]) < 2e-3, `gün ${day}, sütun ${signals.COLUMNS[index % signals.COLUMNS.length]}: ${value} ≠ ${second[index]}`)); };
  same(DAY + 95);
  for (const item of [state, back]) signals.observeDay(item, DAY + 96, [card(DAY + 96, { winner: 3 })]);
  same(DAY + 110);
});

test('canlı model bu sütunları kullanır; bültende yazan cinsiyet olasılığı gerçekten etkiler', () => {
  const first = history.COLUMNS.indexOf(signals.COLUMNS[0]);
  assert.deepEqual(history.COLUMNS.slice(first, first + signals.COLUMNS.length), signals.COLUMNS);
  assert.equal(data.model.linear.length, history.COLUMNS.length);
  assert.equal(data.model.linear[history.COLUMNS.indexOf('month')], 0, 'ay koşunun sabitidir, doğrusal modele girmez');
  assert.ok(data.model.trees.filter((tree) => tree.some((node) => node.length === 4 && node[0] >= first && node[0] < first + signals.COLUMNS.length)).length > 200);
  const rows = normalizeArchiveRows(loadBacktestRows({ scope: 'domestic' }));
  const last = rows.reduce((day, row) => (row.race_date > day ? row.race_date : day), '');
  const state = history.open(data, []).at('2027-01-03');
  const { race, horses } = rows.filter((row) => row.race_date === last).map(entryOf).find((entry) => entry.horses.length >= 7);
  const shown = (code) => history.predict({ ...race, date: '2027-01-03' }, horses.map((horse, index) => ({ ...horse, name: `BILINMEYEN ${index}`, age: index ? '4y d a' : `4y d ${code}` })), state).probabilities[0];
  assert.ok(shown('d') < shown('a'), `dişi ${shown('d')}, erkek ${shown('a')}`);
});

test('uygulama: yapıştırılan bültendeki cinsiyet modele ulaşır', async (t) => {
  const page = (code) => `03/01/2027 Pazar - Yarış Programı\nİzmir\n1. Koşu 14.30Handikap 15 /H2(1-60) , 4 ve Yukarı İngilizler, 1400 Kum , E.İ.D. : 1.25.14\n`
    + 'N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF\tİdm\n'
    + [30, 20, 15, 12, 10, 8, 5].map((share, index) => `${index + 1}\tYENİ AT ${'ABCDEFG'[index]}\t4y d ${index ? 'e' : code}\tBABA (USA)- ANNE / DEDE\t58\tJ.BİNİCİ${index}\tSAHİP ${index}\tA.HOCA${index}\t${index + 1}\t50\t1234\t21\t17\t1.27.14\t3,50\t%${share}(${index + 1})\t`).join('\n');
  const shown = async (code) => {
    const app = session(new Map());
    t.after(app.close);
    await app.boot();
    await app.analyze(page(code));
    return app.json('lastAnalysis.flatMap((race) => race.horses).sort((a, b) => a.number - b.number).map((horse) => horse.winProbability)');
  };
  const [female, male] = [await shown('d'), await shown('e')];
  assert.equal(female.length, 7);
  assert.ok(female[0] > 0 && female[0] < male[0] - 0.005, `dişi ${female[0]}, erkek ${male[0]}`);
});

test('resmî CSV okuyucusu cinsiyeti arşive yazar, küçültülmüş satır taşır; yazmıyorsa boş kalır', () => {
  const csv = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'izmir-2026-12-27-tjk-sonuc.csv'), 'utf8');
  const runnersOf = (text) => parseTjkCsv(text, { city: 'İzmir', raceDate: '2026-12-27' }).flatMap((race) => race.program.runners);
  const runners = runnersOf(csv);
  assert.ok(runners.length > 50 && runners.some((horse) => horse.sex === 'F') && runners.some((horse) => horse.sex === 'M') && runners.every((horse) => horse.sex));
  assert.ok(runnersOf(csv.replace(/;(\d+y)[^;]*;/g, ';$1;')).every((horse) => horse.sex === '' && horse.age > 0));
  const [sent] = compactArchiveRow({ program: { runners: [runners[0]] } }).program.runners;
  assert.equal(signals.sexOf(sent), runners[0].sex);
});
