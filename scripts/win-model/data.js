// Eğitim satırları: canlı okuyucudan geçen kartlar, tarih sırasıyla. İsim oranları, at geçmişi ve bilgi tabanı
// yalnız ÖNCEKİ günlerden gelir.
// Kart alanları canlı zincirin (scripts/blind-gate.js) atlarıdır; kazanan yalnız etiket olarak yazılır.
const os = require('node:os');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const engine = require('../../lib/win-probability');
const knowledge = require('../../lib/race-knowledge');

const dynamics = require('../../lib/race-dynamics-engine');

const FIELDS = ['agf', 'form', 'last6', 's20', 'hp', 'handicapPoints', 'weight', 'weightExtra', 'daysSinceLastRace', 'age', 'startStall', 'bestTime', 'jockey', 'trainer', 'owner', 'name', 'tack'];
const slim = ({ key, date, race, ranked, winners }) => ({
  key, date, winners: winners() || [], tempo: knowledge.tempoOf(dynamics.summarizeRace(race, ranked)),
  race: { city: race.city, raceType: String(race.raceType || race.type || ''), distance: race.distance, surface: race.surface },
  horses: ranked.map((horse) => ({ number: Number(horse.number ?? horse.horseNumber ?? horse.no), ...Object.fromEntries(FIELDS.filter((field) => horse[field] !== undefined).map((field) => [field, horse[field]])) }))
});

function shard({ scope, part, parts }) {
  const gate = require('../blind-gate');
  const { races } = scope === 'foreign'
    ? gate.foreignPools(gate.foreignCards().filter((card, index) => index % parts === part), 1, undefined, null)
    : gate.domesticPools(gate.domesticData(), '', (date) => Number(date.slice(-2)) % parts === part, undefined, null, null);
  return races.map(slim);
}

async function loadRaces(scope) {
  const parts = Math.max(1, Math.min(4, os.availableParallelism()));
  const results = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { scope, part, parts } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  return results.flat().sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}

// Favori şişkinliği üssü: P(at) ∝ AGF^üs. Yerlide AGF olduğu gibi kullanılır (üs 1).
function fitExponent(races) {
  const samples = races.map((race) => ({ logs: engine.marketShares(race.horses)?.map(Math.log), won: race.horses.map((horse) => Number(race.winners.includes(horse.number))) })).filter((item) => item.logs && item.won.some(Boolean));
  const slope = (exponent) => samples.reduce((total, { logs, won }) => {
    const powered = logs.map((value) => Math.exp(exponent * value));
    const mass = powered.reduce((sum, value) => sum + value, 0);
    const hits = won.reduce((sum, value) => sum + value, 0);
    return total + logs.reduce((sum, value, index) => sum + value * (won[index] / hits - powered[index] / mass), 0);
  }, 0);
  let [low, high] = [0.2, 3];
  for (let step = 0; step < 40; step += 1) {
    const middle = (low + high) / 2;
    if (slope(middle) > 0) low = middle; else high = middle;
  }
  return Math.round(low * 1e4) / 1e4;
}

// Tarih sırasıyla tek geçiş: her koşunun satırı yalnız ÖNCEKİ günlerden kurulur; gün bitince sonuçları eklenir.
// `weekOf(date)`: 0 = ilk eğitim dönemi, 1.. = sınav haftaları. `exponent`: bilgi tabanının AGF beklentisi.
function buildRows(races, weekOf, exponent = 1) {
  const book = new Map();
  const starts = new Map();
  const facts = knowledge.emptyFacts();
  const weekly = new Map();
  const samples = [];
  let queue = [];
  let day = '';
  const flush = () => {
    for (const { date, race, horses, winners, tempo, shares, calibrated, signals } of queue) {
      for (const horse of horses) {
        const key = knowledge.nameKey(horse.name);
        if (!starts.has(key)) starts.set(key, []);
        starts.get(key).push(knowledge.startOf(race, horse, date));
      }
      if (!winners.length) continue;
      const week = weekOf(date);
      if (!weekly.has(week)) weekly.set(week, { rates: new Map(), facts: knowledge.emptyFacts() });
      const entry = { race, horses, winners, shares: calibrated, signals, tempo };
      engine.observe(book, horses, winners, shares);
      engine.observe(weekly.get(week).rates, horses, winners, shares);
      knowledge.observe(facts, entry);
      knowledge.observe(weekly.get(week).facts, entry);
    }
    queue = [];
  };
  for (const item of races) {
    if (item.date !== day) { flush(); day = item.date; }
    const { race, horses, winners, tempo } = item;
    const shares = engine.marketShares(horses);
    if (!shares) continue;
    const signals = horses.map((horse) => knowledge.signalsOf(race, horse, knowledge.lastStart(starts, horse.name, day), tempo));
    const y = horses.map((horse) => Number(winners.includes(horse.number)));
    if (y.some(Boolean)) {
      const strength = knowledge.favouriteStrength(race, knowledge.trackZones(facts));
      samples.push({ key: item.key, date: day, week: weekOf(day), x: engine.rowsFor(race, horses, book, shares), k: signals.map((row, index) => knowledge.layerRow(row, strength, Math.log(shares[index]))), y });
    }
    queue.push({ ...item, shares, calibrated: engine.calibratedShares(horses, exponent), signals });
  }
  flush();
  return { samples, book, facts, weekly };
}

if (!isMainThread) parentPort.postMessage(shard(workerData));

module.exports = { loadRaces, buildRows, fitExponent };
