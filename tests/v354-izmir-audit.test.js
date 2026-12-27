// v354.0 — İzmir denetimi: TJK sayfasının tamamı kopyalandığında ortaya çıkan okuma ve öğrenme hataları.
// Veri TJK'nın 27.12.2026 İzmir resmî program ve sonuç dosyalarıdır; burada yalnız sayfa düzenine dizilir.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const parser = require('../parser');
const omni = require('../lib/omni-paste-parser');
const smart = require('../lib/smart-paste');
const activeTrack = require('../lib/active-track');
const records = require('../lib/track-records');
const adapter = require('../lib/result-format-adapter');
const repair = require('../lib/bulletin-header-repair');
const { loadBacktestRows } = require('../lib/archive-file');

function readCard(file) {
  const races = [];
  let columns = null;
  for (const line of read(file).split(/\r?\n/)) {
    const heading = line.match(/^(\d+)\. Kosu\s*:\s*([\d.]+);([^;]*);([^;]*);.*?(\d{3,4})m; (Kum|Çim|Sentetik);.*Rekor Derece :([\d.]+)/);
    if (heading) races.push({ no: Number(heading[1]), time: heading[2], type: heading[3].trim(), group: heading[4].trim(), distance: Number(heading[5]), surface: heading[6], record: heading[7], horses: [] });
    else if (/^At No;/.test(line)) columns = line.split(';');
    else if (/^\d+;/.test(line) && races.length) races.at(-1).horses.push(Object.fromEntries(line.split(';').map((value, index) => [columns[index], value.trim()])));
  }
  return races;
}
const CARD = readCard('fixtures/izmir-2026-12-27-tjk-program.csv');
const RESULTS = readCard('fixtures/izmir-2026-12-27-tjk-sonuc.csv');
const bare = (name) => name.replace(/\s*\(Koşmaz\)/, '').replace(/( (KG|K|DB|SKG|SK|SGKR|GKR|ÖG|YP|BB|KB))+$/, '');
const placeOf = (race, name) => Number(RESULTS.find((item) => item.no === race.no).horses.find((horse) => bare(horse['At İsmi']) === bare(name) && /^\d+$/.test(horse['At No']) && horse.Derece)?.['At No']) || 0;

const MENU = ['Ana Sayfa | English | Site Haritası | Bize Ulaşın', '27/12/2026 Pazar - Yarış Programı', '27/12/2026', 'İzmir (18. Y.G.)', 'Adana (18. Y.G.)', 'Karma', 'Belmont Park ABD (YD 4)'];
const LINKS = ['Koşu Bilgisi', 'At Karşılaştırma', 'Jokey Karşılaştırma', 'Detaylı At Karşılaştırma', 'İdman Bilgileri'];
const HEADER = 'N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF\tİdm';
const heading = (race) => `${race.no}. Koşu ${race.time}${race.type} , ${race.group}, ${race.distance} ${race.surface} , E.İ.D. : ${race.record}`;
const navigation = `${CARD.map((race) => `${race.no}. Koşu ${race.time}`).join('')}Tüm Koşular`;
// `finished`: koşu bitince TJK sayfası bitiriş sırasını at adının yanına yazar.
function page({ finished = [], agf = (value) => value } = {}) {
  return [...MENU, navigation, ...CARD.flatMap((race) => [heading(race), ...LINKS, HEADER, ...race.horses.map((horse) => {
    const place = finished.includes(race.no) ? placeOf(race, horse['At İsmi']) : 0;
    const name = bare(horse['At İsmi']);
    const share = horse.AGF.match(/%([\d.]+)\((\d+)\)/);
    return [horse['At No'], `${name}${place ? ` (${place})` : ''}${/Koşmaz/.test(horse['At İsmi']) ? ' (Koşmaz)' : ''}`, horse.Yaş, `${horse['Orijin(Baba)']}- ${horse['Orijin(Anne)']}`, horse.Kilo, horse['Jokey Adı'], horse['Sahip Adı'], horse['Antrenör Adı'], horse.St, horse.H, horse['Son 6 Yarış'].replace(/\D/g, ''), horse.KGS, horse.s20, horse['EnİyiDerece'].replace(':', '.'), '', share ? `%${agf(Math.round(Number(share[1])))}(${share[2]})` : '', ''].join('\t');
  })])].join('\n');
}
const workoutPage = [...MENU, navigation, ...CARD.flatMap((race) => [heading(race), ...LINKS, 'At İsmi\tIrk\tCins.\tYaş\tHipodrom\tİ. Tarihi\t1400m\t1200m\t1000m\t800m\t600m\t400m\tİ. Türü', ...race.horses.map((horse) => `${bare(horse['At İsmi'])}\t\t\t\tİzmir\t24.12.2026\t\t\t\t0.52.00\t0.39.00\t0.26.00\tGalop`)])].join('\n');
const programOf = (text) => parser.parseRacesDetailed(omni.analyze(text).programText);
const identify = (text) => parser.parseBulletinMetadata(activeTrack.headerText(text));

test('tam sayfa kopyasında her koşunun türü, mesafesi, pisti ve atları resmî programla aynıdır', () => {
  for (const [name, text] of [['bülten', page()], ['idman → bülten', `${workoutPage}\n${page()}`], ['bülten → idman', `${page()}\n${workoutPage}`]]) {
    const parsed = programOf(text);
    assert.deepEqual(parsed.races.map((race) => [race.no, race.distance, race.surface, race.horses.length]), CARD.map((race) => [race.no, race.distance, race.surface, race.horses.length]), name);
    assert.equal(parsed.warnings.length, 0, name);
    for (const race of parsed.races) {
      const official = CARD.find((item) => item.no === race.no);
      assert.ok(race.raceType, `${name} ${race.no}. koşu türü`);
      for (const horse of race.horses) {
        const row = official.horses.find((item) => Number(item['At No']) === horse.horseNumber);
        assert.deepEqual([horse.weight, horse.programStartNumber, horse.handicapPoints, horse.daysSinceLastRace, horse.s20, horse.trainer], [Number.parseFloat(row.Kilo.replace(',', '.')), Number.parseInt(row.St, 10) || null, Number(row.H) || null, Number(row.KGS) || null, row.s20 === '' ? null : Number(row.s20), row['Antrenör Adı']], `${race.no}/${horse.horseNumber}`);
      }
    }
  }
});

test('aynı sayfanın güncel kopyası eskisinin yerine geçer, koşular iki kez sayılmaz', () => {
  const first = smart.accumulate(workoutPage, page(), identify);
  const second = smart.accumulate(first.text, page({ agf: (value) => value + 1 }), identify);
  assert.equal(second.action, 'updated');
  assert.equal(second.conflict, null);
  const parsed = programOf(second.text);
  assert.equal(parsed.races.length, CARD.length);
  assert.equal(parsed.races[0].horses[2].agf, 61, 'son yapıştırılan AGF geçerlidir');
});

test('menüde iki yerli pist varken hipodrom pist rekorlarından bulunur; kanıt yetmezse uydurulmaz', () => {
  assert.equal(activeTrack.resolve(page()).city, 'İzmir');
  assert.equal(records.resolve(heading(CARD[0])), null, 'tek rekor yetmez');
  assert.equal(records.resolve(`${heading(CARD[0])}\n2. Koşu 14.00Handikap , 2000 Sentetik , E.İ.D. : 2.05.14`), null, 'iki pist çelişirse boş kalır');
  const owner = new Map();
  for (const [city, keys] of Object.entries(records.RECORDS)) for (const key of keys.split(' ')) {
    assert.equal(owner.get(key), undefined, `${key} iki pistte`);
    owner.set(key, city);
  }
});

test('karşılaştırma tablosu bültenden önce yapıştırılınca kart eski tarihle okunmaz', () => {
  const comparison = 'At Adı\tTarih\tŞehir\tMsf\tPist\tK.No\tDerece\nGÜRSELHAN\t08.12.2024\tİzmir\t1400\tKum\t3\t1.36.10';
  assert.equal(identify(`${comparison}\n${page()}`).date, '2026-12-27');
});

test('biten koşunun program sayfasında N at numarası, parantez bitiriş sırasıdır', () => {
  const race = parser.parseRaces(omni.analyze(page({ finished: [1] })).programText).map(adapter.applyFinishedProgram)[0];
  assert.equal(race.status, 'finished');
  assert.equal(race.horses.find((horse) => horse.place === 1).horseNumber, 3);
  // Yabancı kartta parantez kulvar numarasıdır; kart bitmiş sayılmaz.
  const gates = { horses: [1, 2, 3].map((number) => ({ bulletinRowNumber: number, parentheticalHorseNumber: 4 - number, programStartNumber: 4 - number })) };
  assert.equal(adapter.applyFinishedProgram(gates), gates);
});

test('hipodromsuz eski kayıt ve ona bağlı tahmin düzelir; başka kartın kuponuna dokunulmaz', () => {
  const state = {
    bulletins: [{ id: 'a', kind: 'program', status: 'saved', text: 'x', city: '', date: '2024-12-08' }],
    predictions: [{ bulletinRecordId: 'a', date: '2024-12-08', city: '' }, { bulletinRecordId: 'b', date: '2024-12-08', city: '' }],
    couponArchiveDomestic: [{ tarih: '2024-12-08', hipodrom: '', legs: [{ horses: [{ name: 'EGE SULTANI' }] }] }, { tarih: '2024-12-08', hipodrom: '', legs: [{ horses: [{ name: 'BAŞKA AT' }] }] }, { tarih: '2075-06-02', hipodrom: '', olusturuldu: '2026-12-27T15:40:12.420Z', legs: [{ horses: [{ name: 'EGE SULTANI' }] }] }]
  };
  const next = repair.apply(state, 'a', { header: { city: 'İzmir', date: '2026-12-27' }, previousDate: '2024-12-08', horseNames: ['Ege Sultanı'] });
  assert.deepEqual(next.predictions.map((item) => [item.date, item.city]), [['2026-12-27', 'İzmir'], ['2024-12-08', '']]);
  assert.deepEqual(next.couponArchiveDomestic.map((item) => [item.tarih, item.hipodrom]), [['2026-12-27', 'İzmir'], ['2024-12-08', ''], ['2026-12-27', 'İzmir']]);
  assert.deepEqual(repair.align(state.predictions, next.bulletins).map((item) => [item.date, item.city]), next.predictions.map((item) => [item.date, item.city]), 'eski kopya birleşince hipodromsuz ikiz geri gelmez');
  assert.equal(repair.pending(next.bulletins).length, 0, 'ikinci kez okunmaz');
});

test('pist rekoru arşivdeki hiçbir yerli kartı yanlış piste bağlamaz', () => {
  const cards = new Map();
  for (const row of loadBacktestRows({ scope: 'domestic' })) {
    if (!row.program?.recordTime) continue;
    const key = `${String(row.race_date).slice(0, 10)}|${row.city}`;
    cards.set(key, [...(cards.get(key) || []), `${row.race_no}. Koşu 14.00 , ${row.program.distance} ${row.program.surface} , E.İ.D. : ${row.program.recordTime}`]);
  }
  const answers = [...cards].map(([key, lines]) => [key.split('|')[1], records.resolve(lines.join('\n'))?.city ?? null]);
  assert.ok(answers.length > 200);
  assert.deepEqual(answers.filter(([city, found]) => found && found !== city), []);
  assert.ok(answers.filter(([, found]) => found).length > answers.length * 0.95);
});

test('uçtan uca: İzmir kartı 1,25 TL ile analiz edilir, kısmi sonuç sonra tam sonuç öğrenilir', async (t) => {
  const storage = new Map();
  let app = session(storage);
  t.after(() => app.close());
  await app.boot();
  await app.analyze(page());
  assert.equal(app.byId('birimInput').value, '1.25');
  assert.deepEqual(app.json('state.couponArchiveDomestic.map((item) => `${item.tarih} ${item.hipodrom}`)'), ['2026-12-27 İzmir', '2026-12-27 İzmir']);
  const cards = app.json('state.predictions.map((item) => [Number(item.no), item.city, item.date])');
  assert.deepEqual(cards, CARD.map((race) => [race.no, 'İzmir', '2026-12-27']));
  const winners = CARD.map((race) => [race.no, Number(race.horses.find((horse) => placeOf(race, horse['At İsmi']) === 1)['At No'])]);

  await app.learn(page({ finished: [1, 2, 3] }));
  assert.deepEqual(app.snapshot().outcomes.map((item) => [item.no, item.winner]).sort((a, b) => a[0] - b[0]), winners.slice(0, 3), 'kısmi sonuç');
  await app.learn(page({ finished: CARD.map((race) => race.no) }));
  const learned = app.snapshot();
  assert.deepEqual(learned.outcomes.map((item) => [item.no, item.winner]).sort((a, b) => a[0] - b[0]), winners, 'tam sonuç');
  assert.equal(learned.processed, CARD.length, 'her koşu bir kez öğrenilir');

  app.close();
  app = session(storage);
  await app.boot();
  assert.equal(app.snapshot().processed, CARD.length, 'yenilemede ikinci kez öğrenilmez');
});
