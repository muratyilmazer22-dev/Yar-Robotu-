// Resmî yabancı TJK dosyaları (program + sonuç CSV) → koşular. Eğitim (scripts/foreign-history) ve günlük görev
// (lib/foreign-form-store.js) aynı okuyucuyu kullanır. Program canlı uygulamanın okuyucusundan (parser.js) geçer. Ham CSV son
// sütunu (KGS) adsız bırakır; canlıda adını ayrıştırıcı robot yazar, burada aynı ad elle yazılır (tests/v371-foreign-csv-columns.test.js).
// Yalnız sunucu ve betikler (Node).
const parser = require('../parser');
const optimizer = require('./coupon-optimizer');
const foreignRace = require('./intelligence/foreignRaceAnalyzer');
const history = require('./foreign-history');

const MIN_MASS = 50;
const KEPT = ['name', 'sire', 'age', 'weight', 'handicapPoints', 'programStartNumber', 'daysSinceLastRace', 'form', 'tack', 'jockey', 'trainer', 'agf'];
const nameKey = (value) => String(value || '').replace(/\([^)]*\)/g, '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]/g, '');

// Sonuç dosyası derece yazmaz: bitiş sırası satır sırasıdır, kazanan "GANYAN(n)" satırındadır. → Map(koşu → { names, odds, winners })
function readResults(csv) {
  const races = new Map();
  let current = null;
  let table = false;
  for (const line of String(csv || '').replace(/^\ufeff/, '').split(/\r?\n/)) {
    const header = /^\s*(\d{1,2})\.\s*Ko[sş]u\b/.exec(line);
    if (header) { races.set(Number(header[1]), current = { names: [], odds: [], winners: [] }); table = false; continue; }
    if (!current) continue;
    if (line.startsWith('At No;')) { table = true; continue; }
    const cells = line.split(';');
    if (table && /^\d{1,2}$/.test(cells[0]) && !/Koşmaz/.test(`${cells[1]} ${cells[12] || ''}`)) { current.names.push(cells[1]); current.odds.push(Number(String(cells[13] || '').trim().replace(',', '.')) || 0); }
    for (const [, number] of line.matchAll(/(?:^|[,.\]]\s*)GANYAN\((\d{1,2})\)/g)) current.winners.push(Number(number));
  }
  return races;
}

// Sonuç dosyası takıyı ada ekler ("ADI KG DB"); programdaki ad satırın başındadır.
function orderOf(names, horses) {
  return placesOf(names, horses).map(([number]) => number);
}
// → [[at numarası, sonuç satırı]]
function placesOf(names, horses) {
  const keys = horses.map((horse) => [horse.number, nameKey(horse.name)]).sort((a, b) => b[1].length - a[1].length);
  const order = [];
  const taken = new Set();
  names.forEach((written, line) => {
    const key = nameKey(written);
    const found = keys.find(([number, name]) => name && key === name && !taken.has(number)) || keys.find(([number, name]) => name && key.startsWith(name) && !taken.has(number));
    if (found) { taken.add(found[0]); order.push([found[0], line]); }
  });
  return order;
}

// Bir kart → [{ key, date, race, horses, order, winners, odds }] · GANYAN satırı basılmamış koşu sonuçlanmış sayılmaz (sıra boş kalır).
function readCard(date, csv, result) {
  const program = csv.replace(/(;Son 6 Yarış)[ \t]*(\r?)$/gm, '$1;KGS$2');
  const races = parser.parseRacesDetailed(program).races;
  const results = readResults(result);
  const plan = optimizer.getPoolPlan([...races].sort((a, b) => a.no - b.no), program);
  const pools = history.difficultiesOf(races, plan);
  return races.map((race) => {
    const running = race.horses.filter((horse) => horse.scratched !== true);
    const massOf = (ordinal) => running.reduce((sum, horse) => sum + (foreignRace.agfForPool(horse, ordinal) || 0), 0);
    const ordinal = massOf(1) > MIN_MASS ? 1 : 2;
    const horses = running.map((horse) => ({ number: Number(horse.number ?? horse.horseNumber ?? horse.no), ...Object.fromEntries(KEPT.map((field) => [field, horse[field]])), agf: foreignRace.agfForPool(horse, ordinal), agfPool: ordinal }));
    const { names = [], odds = [], winners = [] } = results.get(Number(race.no)) || {};
    const places = placesOf(names, horses);
    const order = places.map(([number]) => number);
    return {
      key: `${date}|${race.city}|${race.no}`, date, horses, order: winners.length ? order : [], winners, odds: Object.fromEntries(places.map(([number, line]) => [number, odds[line]])),
      race: { no: race.no, date, city: race.city, country: race.country, raceType: race.raceType, type: race.type, title: race.title, distance: race.distance, surface: race.surface, poolDifficulties: pools.get(Number(race.no)) || null }
    };
  });
}

module.exports = { readResults, orderOf, readCard };
