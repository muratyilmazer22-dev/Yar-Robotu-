// Ham TJK dosyaları + depodaki kör test satırları → tarih sırasıyla biten koşular. Yalnız program alanları modele girer;
// derece ve bitiş sırası o koşunun kendi satırına değil, ondan sonraki günlerin geçmişine yazılır.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { readHistory } = require('../domestic-meetings');
const { normalizeArchiveRows } = require('../../lib/archive-normalization');
const { pageTime } = require('../../lib/form-parser');
const history = require('../../lib/long-history');
const { sexOf } = require('../../lib/card-signals');
const { nameKey } = require('../../lib/race-knowledge');
const parser = require('../../parser');
const optimizer = require('../../lib/coupon-optimizer');

const FIELDS = ['name', 'agf', 'form', 'last6', 's20', 'handicapPoints', 'weight', 'weightExtra', 'daysSinceLastRace', 'age', 'startStall', 'jockey', 'trainer', 'owner', 'tack', 'sire', 'odds'];

// Arşiv satırı → { date, key, race, horses, winners }; at alanları kapalı devrenin (long-history `entryOf`) aynısıdır.
function entryOf(row) {
  const { race, horses, winners } = history.entryOf(row);
  return {
    date: row.race_date, key: `${row.race_date}|${row.city}|${row.race_no}`, winners,
    race: { no: Number(row.race_no), city: row.city, raceType: String(race.raceType || ''), ageGroup: String(race.ageGroup || ''), distance: race.distance, surface: race.surface, ...(race.last800 ? { last800: race.last800 } : {}) },
    horses: horses.map((horse) => ({
      number: horse.number, time: horse.time, finish: horse.finish, gap: horse.gap, bestTime: pageTime(horse.bestTime),
      ...Object.fromEntries(FIELDS.filter((field) => horse[field] !== undefined).map((field) => [field, horse[field]]))
    }))
  };
}

// Toplantının Son 800'ü (koşu no → süreler); download.js sonuç PDF'inden yazar.
function last800Of(folder, date, city) {
  const file = path.join(folder, `${date}_${city}_S.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

// Depodaki kör test kartlarının Son 800'ü (fixtures/blind/last800.json.gz): { 'gün|hipodrom': { koşu: süreler } }.
function last800For(folder, rows) {
  const meetings = [...new Set(rows.map((row) => `${row.race_date}|${row.city}`))].sort();
  return Object.fromEntries(meetings.map((key) => [key, last800Of(folder, ...key.split('|'))]).filter(([, times]) => Object.keys(times).length));
}
// Aynı kartların altılı başlangıçları (fixtures/blind/pool-starts.json.gz): canlıdaki okuyucuyla, yarış öncesi programdan.
function poolStartsFor(folder, rows) {
  const meetings = [...new Set(rows.map((row) => `${row.race_date}|${row.city}`))].sort();
  return Object.fromEntries(meetings.map((key) => {
    const text = fs.readFileSync(path.join(folder, `${key.replace('|', '_')}_P.csv`), 'utf8');
    return [key, optimizer.getPoolPlan(parser.parseRacesDetailed(text).races.sort((a, b) => a.no - b.no), text).map(({ start }) => start)];
  }));
}
const withLast800 = (rows, times) => rows.map((row) => { const found = times[`${row.race_date}|${row.city}`]?.[row.race_no]; return found ? { ...row, results: { ...row.results, last800: found } } : row; });

// Arşiv satırı cinsiyeti saklamaz; resmî program yazar ("3y d d"). Atın adı → 'F' | 'M'.
function readFolder(folder, names) {
  const entries = [];
  const sexes = {};
  for (const name of names) {
    const [date, city] = name.split('_');
    const read = (kind) => fs.readFileSync(path.join(folder, `${name}_${kind}.csv`), 'utf8');
    if (!fs.existsSync(path.join(folder, `${name}_R.csv`))) continue;
    const programCsv = read('P');
    for (const race of parser.parseRacesDetailed(programCsv).races) for (const horse of race.horses) { const sex = sexOf(horse); if (sex) sexes[nameKey(horse.name)] = sex; }
    entries.push(...normalizeArchiveRows(readHistory({ programCsv, resultCsv: read('R'), last800: last800Of(folder, date, city), date, city })).map(entryOf));
  }
  return { entries, sexes };
}

async function loadEntries(folder, rows) {
  const names = fs.readdirSync(folder).filter((file) => file.endsWith('_P.csv')).map((file) => file.slice(0, -6));
  const parts = Math.max(1, Math.min(4, os.availableParallelism()));
  const old = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { historyFolder: folder, names: names.filter((_name, index) => index % parts === part) } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  const known = withLast800(normalizeArchiveRows(rows), last800For(folder, rows)).map(entryOf);
  const covered = new Set(known.map((entry) => entry.key));
  const sexes = Object.assign({}, ...old.map((part) => part.sexes));
  const entries = [...old.flatMap((part) => part.entries).filter((entry) => !covered.has(entry.key)), ...known];
  for (const entry of entries) for (const horse of entry.horses) { const sex = sexes[nameKey(horse.name)]; if (sex) horse.sex = sex; }
  return entries
    .sort((a, b) => a.date.localeCompare(b.date) || a.race.city.localeCompare(b.race.city, 'tr') || a.race.no - b.race.no);
}

// Eğitim satırı olabilen koşu: tek kazananı ve yazılı pisti olan. Berabere biten ya da pisti yazmayan koşu yalnız geçmiştir.
const trainable = ({ winners, race }) => winners.length === 1 && Boolean(race.surface && race.distance);

const quarterOf = (date) => `${date.slice(0, 5)}${['01', '04', '07', '10'][Math.floor((Number(date.slice(5, 7)) - 1) / 3)]}-01`;

// Tarih sırasıyla tek geçiş. Her koşunun satırı yalnız ÖNCEKİ günlerden kurulur. `cuts`: durumun fotoğrafı çekilecek
// günler; fotoğraf o günden önceki sonuçları içerir. Zincirin tam çözümü canlıdaki gibi üç ayda bir, çeyrek başında yapılır.
function walk(entries, cuts, onRace) {
  const state = history.emptyState();
  const times = new Map();
  const taken = [];
  const waiting = [...cuts].sort((a, b) => a.day.localeCompare(b.day));
  const days = Map.groupBy(entries, (entry) => entry.date);
  const close = (cut) => { history.anchor(state, cut.day); taken.push({ ...cut, tables: history.publish(state, cut) }); };
  let quarter = quarterOf(entries[0].date);
  for (const [date, list] of days) {
    if (quarterOf(date) !== quarter) { quarter = quarterOf(date); history.anchor(state, quarter); }
    while (waiting.length && waiting[0].day <= date) close(waiting.shift());
    for (const entry of list) {
      const built = trainable(entry) ? history.rowsOf(state, entry.race, entry.horses, date) : null;
      if (built) onRace(entry, built);
    }
    const touched = new Set();
    history.observeDay(state, date, list, (key, seconds) => {
      if (!times.has(key)) times.set(key, []);
      times.get(key).push(seconds);
      touched.add(key);
    });
    for (const key of touched) if (times.get(key).length >= history.PAR_RACES) state.par.set(key, Math.round(history.median(times.get(key).slice(-history.PAR_WINDOW)) * 100) / 100);
  }
  while (waiting.length) close(waiting.shift());
  return taken;
}

if (!isMainThread && workerData?.historyFolder) parentPort.postMessage(readFolder(workerData.historyFolder, workerData.names));

module.exports = { loadEntries, entryOf, walk, last800For, poolStartsFor };
