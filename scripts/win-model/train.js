#!/usr/bin/env node
// Olasılık modelini ve yarış bilgi tabanını yeniden kurar, üç dosyayı yazar:
//   lib/win-model.js                   canlı model: arşivin tamamı
//   lib/race-knowledge-data.js         yarış bilgi tabanı: arşivden sayılmış dinamikler (lib/race-knowledge.js)
//   fixtures/blind/win-walk.json.gz    kör testin haftalık modelleri: her hafta yalnız önceki günler
//
//   npm run model:train                (Python 3 + `pip install lightgbm==4.7.0 scipy`; PYTHON=... ile yol verilir)
//
// Sonra sırayla: npm run blind:gate · npm run blind:summary · kilit onayı · sürüm artışı.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const { shiftDate } = require('../../lib/race-dates');
const { EXAM_FROM } = require('../blind-gate');
const { loadRaces, buildRows, fitExponent } = require('./data');
const knowledge = require('../../lib/race-knowledge');

const root = path.join(__dirname, '..', '..');
const LIVE = path.join(root, 'lib', 'win-model.js');
const FACTS = path.join(root, 'lib', 'race-knowledge-data.js');
const WALK = path.join(root, 'fixtures', 'blind', 'win-walk.json.gz');
const SCOPES = ['domestic', 'foreign'];
const short = (value) => Math.round(value * 1000) / 1000;
const { MIN_STARTS } = require('../../lib/win-probability');

const weekOf = (date) => (date < EXAM_FROM ? 0 : Math.floor((Date.parse(date) - Date.parse(EXAM_FROM)) / (7 * 86400000)) + 1);
const weekStart = (week) => shiftDate(EXAM_FROM, (week - 1) * 7);

function liveSource(model) {
  return `// ÜRETİLMİŞ DOSYA — elle değiştirilmez. Üreten: npm run model:train (scripts/win-model/train.js).
// LightGBM ağaçları, AGF üssü ve jokey/antrenör/sahip oranları. Okuyan: lib/win-probability.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceWinModel = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  return ${JSON.stringify(model)};
});
`;
}

function factsSource(facts) {
  return `// ÜRETİLMİŞ DOSYA — elle değiştirilmez. Üreten: npm run model:train (scripts/win-model/train.js).
// Yarış bilgi tabanı: arşivdeki koşulardan sayım. Alanların anlamı ve okuyan: lib/race-knowledge.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceKnowledgeData = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  return ${JSON.stringify(facts)};
});
`;
}
const rounded = (table) => Object.fromEntries(Object.entries(table).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, row]) => [key, row.map(short)]));

async function main() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'win-model-'));
  const data = {};
  const built = {};
  for (const scope of SCOPES) {
    const races = await loadRaces(scope);
    // Bilgi tabanının AGF beklentisi yalnız ilk eğitim ayından öğrenilir: sınav günleri bu sayıya karışmaz.
    const exponent = scope === 'foreign' ? fitExponent(races.filter((race) => race.date < EXAM_FROM)) : 1;
    built[scope] = { races, exponent, ...buildRows(races, weekOf, exponent) };
    data[scope] = { weeks: weekOf(races.at(-1).date), samples: built[scope].samples.map(({ week, x, k, y }) => ({ week, x, k, y })) };
  }
  fs.writeFileSync(path.join(folder, 'in.json'), JSON.stringify(data));
  execFileSync(process.env.PYTHON || 'python3', [path.join(__dirname, 'train.py'), path.join(folder, 'in.json'), path.join(folder, 'out.json')], { stdio: 'inherit' });
  const trained = JSON.parse(fs.readFileSync(path.join(folder, 'out.json'), 'utf8'));
  const live = {};
  const walk = {};
  const facts = {};
  for (const scope of SCOPES) {
    const { races, book, weekly, exponent } = built[scope];
    const counted = built[scope].facts;
    facts[scope] = { from: races[0].date, to: races.at(-1).date, exponent, races: counted.races, zones: rounded(counted.zones), signals: rounded(counted.signals) };
    const rates = [...book].filter(([, entry]) => entry[0] >= MIN_STARTS).sort(([a], [b]) => (a < b ? -1 : 1));
    live[scope] = {
      from: races[0].date, trainedTo: races.at(-1).date, ...trained[scope].final,
      zones: rounded(knowledge.trackZones(counted)),
      rates: rates.map(([key, [starts, wins, expected]]) => `${key}|${starts}|${wins}|${short(expected)}`).join('\n')
    };
    walk[scope] = {
      weeks: trained[scope].walk.map((model, index) => ({ from: weekStart(index + 1), ...model })),
      rates: trained[scope].walk.map((_, week) => [...(weekly.get(week)?.rates || [])].map(([key, [starts, wins, expected]]) => [key, starts, wins, short(expected)])),
      zones: trained[scope].walk.map((_, week) => rounded(knowledge.trackZones(weekly.get(week)?.facts)))
    };
  }
  fs.writeFileSync(LIVE, liveSource({ id: `t1-${SCOPES.map((scope) => live[scope].trainedTo).sort().at(-1)}`, ...live }));
  fs.writeFileSync(FACTS, factsSource({ id: `k1-${SCOPES.map((scope) => facts[scope].to).sort().at(-1)}`, ...facts }));
  fs.writeFileSync(WALK, zlib.gzipSync(JSON.stringify(walk), { level: 9 }));
  fs.rmSync(folder, { recursive: true, force: true });
  for (const file of [LIVE, FACTS, WALK]) console.log(path.relative(root, file), `${Math.round(fs.statSync(file).size / 1024)} KB`);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
