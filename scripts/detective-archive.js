#!/usr/bin/env node
// Dedektif Robot'un geçmiş yerli arşiv raporu: data/detective-archive.json (ekranda gösterilir)
//
//   npm run detective:archive      ölçer ve dosyayı yazar
//
// Canlıdaki modülün aynısı çalışır. Günler sırayla işlenir: sinyal yalnız önceki günlerin sonucunu görür.
// Sistem sırası ve 300/1200 TL kuponu, kazananı gizleyen kör testten (scripts/blind-gate.js) gelir.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

const root = path.join(__dirname, '..');
const bot = require('../lib/intelligence/detective-bot');
const FILE = path.join(root, 'data', 'detective-archive.json');
const read = (name) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'fixtures', 'blind', name))));
const fingerprint = () => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'lib/intelligence/detective-bot.js'))).digest('hex').slice(0, 16);
const keyOf = (row) => `${row.race_date}|${row.city}|${row.race_no}`;

// Koşu başına sistem sırası, kupon ve sayfadaki jokey yazımı ("E.AKPINAR AP").
function engineOf([part, parts]) {
  const gate = require('./blind-gate');
  const { pools, races } = gate.domesticPools(read('domestic-rows.json.gz'), '', (date) => Number(date.slice(-2)) % parts === part);
  const engine = Object.fromEntries(races.map((race) => [race.key, {
    order: race.ranked.map((horse) => Number(horse.number)), coupons: {}, jockeys: Object.fromEntries(race.race.horses.map((horse) => [Number(horse.number), horse.jockey]))
  }]));
  for (const pool of pools) for (const budget of bot.BUDGETS) {
    gate.couponOf(pool, budget)?.picks.forEach((pick, index) => {
      const { race } = pool.legs[index];
      const numbers = pick.ranked.slice(0, pick.count).flatMap((unit) => (unit.members || [unit]).map((horse) => Number(horse.number)));
      const { coupons } = engine[`${race.date}|${race.city}|${race.no}`];
      coupons[budget] = [...(coupons[budget] || []), ...numbers];
    });
  }
  return engine;
}

async function engines() {
  const parts = Math.max(1, Math.min(4, os.availableParallelism()));
  const shards = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { detective: [part, parts] } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  return Object.assign({}, ...shards);
}

function recordsOf(rows, engine) {
  const history = bot.createHistory();
  const cards = Map.groupBy([...rows].sort((a, b) => a.race_date.localeCompare(b.race_date)), (row) => row.race_date);
  const records = [];
  for (const [date, dayRows] of cards) {
    for (const [city, cityRows] of Map.groupBy(dayRows, (row) => row.city)) {
      const known = cityRows.filter((row) => engine[keyOf(row)]);
      const of = (field) => Object.fromEntries(known.map((row) => [row.race_no, engine[keyOf(row)][field]]));
      // Sonuç alanları (derece, fark, ganyan) karta konmaz.
      const races = known.map((row) => ({
        no: row.race_no, surface: row.program.surface, distance: row.program.distance,
        horses: row.program.runners.map(({ time: _time, margin: _margin, marginLengths: _lengths, odds: _odds, ...horse }) => ({ ...horse, jockey: engine[keyOf(row)].jockeys[Number(horse.horseNumber)] || horse.jockey }))
      }));
      records.push(...bot.observe({ card: { date, city, at: `${date}T05:00:00.000Z`, races }, history, order: of('order'), coupons: of('coupons') }));
    }
    dayRows.forEach((row) => bot.addRow(history, row));
  }
  return records;
}

async function measure() {
  const { rows } = read('domestic-rows.json.gz');
  const records = recordsOf(rows, await engines());
  const winners = bot.winnersIndex(rows);
  const days = [...new Set(records.map((record) => record.d))].sort();
  const middle = days[Math.floor(days.length / 2)];
  const halves = [records.filter((record) => record.d < middle), records.filter((record) => record.d >= middle)].map((part) => new Map(bot.evaluate(part, winners).signals.map((row) => [row.id, row])));
  const { venues, ...report } = bot.evaluate(records, winners);
  return {
    measuredAt: new Date().toISOString().slice(0, 10), code: fingerprint(), from: days[0], to: days.at(-1), middle, ...report,
    signals: report.signals.map(({ needs: _needs, ...row }) => ({ ...row, halves: halves.map((half) => { const { horses, wins, expected, z } = half.get(row.id); return { horses, wins, expected, z }; }) })),
    venuePairs: venues.length, venues: venues.slice(0, 10)
  };
}

module.exports = { FILE, fingerprint, recordsOf, measure };

if (!isMainThread && workerData?.detective) parentPort.postMessage(engineOf(workerData.detective));
else if (require.main === module) {
  measure().then((summary) => {
    fs.writeFileSync(FILE, `${JSON.stringify(summary, null, 1)}\n`);
    console.log(`${summary.settled}/${summary.races} koşu · ${summary.from} – ${summary.to}`);
    for (const row of summary.signals) console.log(`${row.label.padEnd(42)} ${String(row.races).padStart(5)} koşu ${String(row.horses).padStart(5)} at ${String(row.wins).padStart(4)} kazanan · beklenen ${row.expected} · z ${row.z} · yarılar ${row.halves.map((half) => `${half.wins}/${half.expected} (${half.z})`).join(' | ')} · ek ilk-3 ${row.extraTop} · 300 TL ${row.extra[300]} · 1200 TL ${row.extra[1200]}`);
    console.log(JSON.stringify(summary.missed));
    for (const row of summary.venues) console.log(`${row.city} · ${row.label}: ${row.horses} at ${row.wins} kazanan, beklenen ${row.expected}, z ${row.z}${row.proven ? ' KANITLI' : ''}`);
  }).catch((error) => { console.error(error); process.exitCode = 1; });
}
