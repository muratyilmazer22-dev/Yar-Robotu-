// Ham yabancı TJK dosyaları (<gün>_<hipodrom>_P.csv program, _R.csv sonuç) → uzun geçmiş katmanının koşuları ve eğitim yürüyüşü.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const history = require('../../lib/foreign-history');
const form = require('../../lib/foreign-form');
const { readCard } = require('../../lib/foreign-results');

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

const packedOf = (entry) => form.packRace(entry.race, entry.horses, entry.order, entry.winners, entry.odds);

// Eğitim yürüyüşü. İsim sayaçları çeyrek başında yenilenir (canlıdaki veri de üç ay bayatlar), at defteri her günün sonunda
// (canlıda günlük görev yazar). visit(entry, inputs) yalnız kazananı ve AGF'si belli koşularda çağrılır. cuts'taki her gün için
// o günden önceki sayaçların ve defterin kopyası döner.
function walk(entries, cuts, visit) {
  const state = history.emptyState();
  const book = form.emptyBook();
  const taken = new Map();
  let [waiting, today] = [[], []];
  const settle = () => { for (const entry of waiting) history.observe(state, entry.race, entry.horses, entry.order, entry.winners); waiting = []; };
  const learn = () => { for (const entry of today) form.learn(book, form.dayOf(entry.date), packedOf(entry)); today = []; };
  let [quarter, date] = ['', ''];
  for (const entry of entries) {
    if (entry.date !== date) { learn(); date = entry.date; }
    for (const day of cuts) if (!taken.has(day) && entry.date >= day) { settle(); taken.set(day, { rates: history.pack(state), book: new Map(book) }); }
    if (quarterOf(entry.date) !== quarter) { settle(); quarter = quarterOf(entry.date); }
    if (entry.horses.length < 2) continue;
    if (entry.winners.length === 1 && entry.order.length > 1 && entry.horses.some((horse) => horse.number === entry.winners[0])) {
      const inputs = history.inputsOf(state, entry.race, entry.horses, entry.horses.map((horse) => book.get(form.horseKey(horse.name))));
      if (inputs) visit?.(entry, inputs);
    }
    if (entry.order.length > 1) { waiting.push(entry); today.push(entry); }
  }
  settle();
  learn();
  for (const day of cuts) if (!taken.has(day)) taken.set(day, { rates: history.pack(state), book: new Map(book) });
  return taken;
}

if (!isMainThread && workerData?.names) parentPort.postMessage(readFolder(workerData.folder, workerData.names));

module.exports = { packedOf, loadEntries, walk };
