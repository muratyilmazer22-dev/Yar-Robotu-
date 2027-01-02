// Ham yabancı TJK dosyaları (<gün>_<hipodrom>_P.csv program, _R.csv sonuç) → uzun geçmiş katmanının koşuları.
// Program canlı uygulamanın okuyucusundan (parser.js) geçer: eğitim ile uygulama aynı bülteni görür. Ham CSV son sütunu
// (KGS) adsız bırakır; canlıda adını ayrıştırıcı robot yazar, burada aynı ad elle yazılır (tests/v371-foreign-csv-columns.test.js).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const parser = require('../../parser');
const optimizer = require('../../lib/coupon-optimizer');
const foreignRace = require('../../lib/intelligence/foreignRaceAnalyzer');
const history = require('../../lib/foreign-history');

const MIN_MASS = 50;
const KEPT = ['name', 'sire', 'age', 'weight', 'handicapPoints', 'programStartNumber', 'daysSinceLastRace', 'form', 'tack', 'jockey', 'trainer', 'agf'];
const nameKey = (value) => String(value || '').replace(/\([^)]*\)/g, '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]/g, '');

// Sonuç dosyası derece yazmaz: bitiş sırası satır sırasıdır, kazanan "GANYAN(n)" satırındadır. → Map(koşu → { names, winners })
function readResults(csv) {
  const races = new Map();
  let current = null;
  let table = false;
  for (const line of String(csv || '').replace(/^\ufeff/, '').split(/\r?\n/)) {
    const header = /^\s*(\d{1,2})\.\s*Ko[sş]u\b/.exec(line);
    if (header) { races.set(Number(header[1]), current = { names: [], winners: [] }); table = false; continue; }
    if (!current) continue;
    if (line.startsWith('At No;')) { table = true; continue; }
    const cells = line.split(';');
    if (table && /^\d{1,2}$/.test(cells[0]) && !/Koşmaz/.test(`${cells[1]} ${cells[12] || ''}`)) current.names.push(cells[1]);
    for (const [, number] of line.matchAll(/(?:^|[,.\]]\s*)GANYAN\((\d{1,2})\)/g)) current.winners.push(Number(number));
  }
  return races;
}

// Sonuç dosyası takıyı ada ekler ("ADI KG DB"); programdaki ad satırın başındadır.
function orderOf(names, horses) {
  const keys = horses.map((horse) => [horse.number, nameKey(horse.name)]).sort((a, b) => b[1].length - a[1].length);
  const order = [];
  for (const written of names) {
    const key = nameKey(written);
    const found = keys.find(([number, name]) => name && key === name && !order.includes(number)) || keys.find(([number, name]) => name && key.startsWith(name) && !order.includes(number));
    if (found) order.push(found[0]);
  }
  return order;
}

// Bir kart → [{ key, date, race, horses, order, winners }]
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
    const { names = [], winners = [] } = results.get(Number(race.no)) || {};
    const order = orderOf(names, horses);
    return {
      key: `${date}|${race.city}|${race.no}`, date, horses, order, winners: winners.length ? winners : order.slice(0, 1),
      race: { no: race.no, date, city: race.city, country: race.country, raceType: race.raceType, type: race.type, title: race.title, distance: race.distance, surface: race.surface, poolDifficulties: pools.get(Number(race.no)) || null }
    };
  });
}

function readFolder(folder, names) {
  const read = (name, kind) => fs.readFileSync(path.join(folder, `${name}_${kind}.csv`), 'utf8');
  return names.flatMap((name) => readCard(name.slice(0, 10), read(name, 'P'), read(name, 'R')));
}

// Bütün kartlar, gün sırasıyla. Okuma işlemci sayısı kadar parçaya bölünür; sonuç aynıdır.
async function loadEntries(folder) {
  const names = [...new Set(fs.readdirSync(folder).filter((file) => file.endsWith('_P.csv')).map((file) => file.slice(0, -6)))]
    .filter((name) => fs.existsSync(path.join(folder, `${name}_R.csv`))).sort();
  const parts = Math.max(1, Math.min(4, os.availableParallelism()));
  const lists = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { folder, names: names.filter((_name, index) => index % parts === part) } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  return lists.flat().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.race.city < b.race.city ? -1 : a.race.city > b.race.city ? 1 : a.race.no - b.race.no));
}

const quarterOf = (date) => `${date.slice(0, 4)}-${Math.ceil(Number(date.slice(5, 7)) / 3)}`;

// Eğitim yürüyüşü. Sayaçlar çeyrek başında yenilenir: canlıdaki veri de üç ay bayatlar. visit(entry, rows) yalnız kazananı
// ve AGF'si belli koşularda çağrılır. cuts'taki her gün için o günden önceki sayaçların kopyası döner.
function walk(entries, cuts, visit) {
  const state = history.emptyState();
  const taken = new Map();
  let waiting = [];
  const settle = () => { for (const entry of waiting) history.observe(state, entry.race, entry.horses, entry.order, entry.winners); waiting = []; };
  let quarter = '';
  for (const entry of entries) {
    for (const day of cuts) if (!taken.has(day) && entry.date >= day) { settle(); taken.set(day, history.pack(state)); }
    if (quarterOf(entry.date) !== quarter) { settle(); quarter = quarterOf(entry.date); }
    if (entry.horses.length < 2) continue;
    if (entry.winners.length === 1 && entry.order.length > 1 && entry.horses.some((horse) => horse.number === entry.winners[0])) {
      const rows = history.rowsOf(state, entry.race, entry.horses);
      if (rows) visit?.(entry, rows);
    }
    if (entry.order.length > 1) waiting.push(entry);
  }
  settle();
  for (const day of cuts) if (!taken.has(day)) taken.set(day, history.pack(state));
  return taken;
}

if (!isMainThread && workerData?.names) parentPort.postMessage(readFolder(workerData.folder, workerData.names));

module.exports = { readResults, orderOf, readCard, loadEntries, walk };
