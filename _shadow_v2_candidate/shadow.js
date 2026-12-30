#!/usr/bin/env node
// GÖLGE v2: canlı kupon (T0) ile sade adayı YENİ yarışlarda yan yana kaydeder ve sonuçlar gelince kıyaslar.
//
//   node _shadow_v2_candidate/shadow.js            yeni bültenleri kaydeder, biten kartları işler, tabloyu basar
//   node _shadow_v2_candidate/shadow.js --rapor    ağa çıkmaz, yalnız tabloyu basar
//
// Canlı dosyaları yalnız çağırır; yalnız bu klasördeki log.jsonl dosyasına, sona ekleyerek yazar.
// Aday: yerli = LightGBM (AGF başlangıç + tablo), yabancı = AGF törpüsü + tablo (koşullu lojistik);
// kupon = Shannon entropisi (tek izni) + bütçe kısıtlı log-olasılık. Ağırlıklar model.json içinde DONUKTUR
// (eğitim 1 Eylül - 29 Aralık 2026). Kurallar ilk sonuçtan önce yazıldı; sonuca bakıp değiştirilmez.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const live = (name) => require(path.join(root, name));
const gate = live('scripts/blind-gate');
const dataset = live('backtest-validator/dataset');
const { readMeeting } = live('scripts/domestic-meetings');
const { parseResults, programText } = live('scripts/foreign-cards');
const { csvUrl, fetchCsv } = live('import-tjk-history');
const { TURKISH_COURSE_NAMES } = live('lib/archive-normalization');
const { shiftDate, todayInTurkey } = live('lib/race-dates');
const { calibrate } = live('lib/probability-calibration');
const { selectionUnits } = live('lib/ekuri');
const foreignRace = live('lib/intelligence/foreignRaceAnalyzer');
const parser = live('parser');

const START = '2026-12-30';          // ilk temiz gün; öncesi kapalı eğitim arşividir
const DECISION_END = '2027-02-28';   // karar bir kez, bu güne kadarki kartlarla verilir
const LOW_ENTROPY = 0.60;            // ayak ancak bu entropinin altındaysa tek yazılabilir
const SINGLE_MIN = { domestic: 0.50, foreign: 0.55 }; // canlıdaki tek eşikleri
const SETTLE_DAYS = 2;               // eksik sonuç bu kadar gün beklenir
const LOG = path.join(__dirname, 'log.jsonl');
const MODEL = path.join(__dirname, 'model.json');
const FIXTURE = path.join(root, 'fixtures/blind/foreign-cards.json.gz');
const FIELDS = ['form3', 'formlast', 'formbest', 'nform', 'formwins', 's20', 'hp', 'weight', 'wextra', 'ldays', 'age', 'stall', 'bt', 'j_res', 't_res', 'o_res', 'j_n'];

// ---------- özellikler ----------
const number = (value) => (/^-?\d*\.?\d+$/.test(String(value ?? '').trim()) ? Number(value) : NaN);
const nameKey = (value) => String(value || '').replace(/\s*\((?:[A-Z]{2,3}|Koşmaz)\)/g, '').trim().toUpperCase();
const jockeyKey = (value) => nameKey(value).replace(/\s+AP$/, '');
const seconds = (value) => { const m = /^(\d+)[.:](\d+)[.:](\d+)$/.exec(String(value || '').trim()); return m ? m[1] * 60 + Number(m[2]) + m[3] / 100 : NaN; };
const mean = (list) => (list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : NaN);

function marketShare(horses) {
  const agf = horses.map((horse) => Math.max(0, Number(horse.agf) || 0));
  const mass = agf.reduce((sum, value) => sum + value, 0);
  const floored = mass < 50 ? agf.map(() => 1) : agf.map((value) => Math.max(0.003, value / mass)); // AGF yoksa eşit pay
  const total = floored.reduce((sum, value) => sum + value, 0);
  return floored.map((value) => value / total);
}

// Jokey / antrenör / sahip: AGF beklentisine göre fazla kazanma, büzülmüş.
class Rates {
  constructor() { this.map = new Map(); }
  add(horses, winners) {
    const share = marketShare(horses);
    horses.forEach((horse, index) => {
      const won = winners.includes(Number(horse.number)) ? 1 : 0;
      for (const key of [`j:${jockeyKey(horse.jockey)}`, `t:${nameKey(horse.trainer)}`, `o:${nameKey(horse.owner)}`]) {
        const row = this.map.get(key) || [0, 0, 0];
        this.map.set(key, [row[0] + 1, row[1] + won, row[2] + share[index]]);
      }
    });
  }
  residual(key) { const [, won, expected] = this.map.get(key) || [0, 0, 0]; return (won - expected) / (expected + 3.3); }
  count(key) { return this.map.get(key)?.[0] || 0; }
}

function rawFeatures(horses, rates) {
  return horses.map((horse) => {
    // Son yarış EN SAĞDA; 0 hanesi 10. ve gerisidir.
    const form = String(horse.form || '').replace(/\D/g, '').split('').map((digit) => Number(digit) || 10);
    const jockey = `j:${jockeyKey(horse.jockey)}`;
    return [
      mean(form.slice(-3)), form.at(-1) ?? NaN, form.length ? Math.min(...form) : NaN, form.length, form.filter((digit) => digit === 1).length,
      number(horse.s20), number(horse.handicapPoints) || NaN, number(horse.weight), horse.weightExtra == null ? 0 : number(horse.weightExtra),
      Math.log1p(number(horse.daysSinceLastRace)), number(/^\d*/.exec(String(horse.age ?? ''))[0]), number(horse.startStall), seconds(horse.bestTime),
      rates.residual(jockey), rates.residual(`t:${nameKey(horse.trainer)}`), rates.residual(`o:${nameKey(horse.owner)}`), Math.log1p(rates.count(jockey))
    ];
  });
}

// Alan içi standart puan; eksik değer sahanın ortalaması sayılır (0 değil).
function standardize(rows) {
  const stats = FIELDS.map((_, column) => {
    const known = rows.map((row) => row[column]).filter(Number.isFinite);
    const center = mean(known);
    const spread = Math.sqrt(mean(known.map((value) => (value - center) ** 2)));
    return [center, spread > 1e-9 ? spread : 1];
  });
  return rows.map((row) => row.map((value, column) => (Number.isFinite(value) ? Math.max(-3, Math.min(3, (value - stats[column][0]) / stats[column][1])) : 0)));
}

const raceType = (race) => String(race.raceType?.label || race.raceType || race.type || '');
const SURFACES = ['Kum', 'Sentetik', 'Çim'];
const raceColumns = (race, size) => [size, Number(race.distance) || 0, SURFACES.indexOf(race.surface), Number(/aiden/.test(raceType(race))), Number(/andikap/.test(raceType(race)))];

// ---------- olasılık ----------
function softmax(values) {
  const top = Math.max(...values);
  const weights = values.map((value) => Math.exp(value - top));
  const total = weights.reduce((sum, value) => sum + value, 0);
  return weights.map((value) => value / total);
}
const walk = (node, row) => { while (Array.isArray(node)) node = row[node[0]] <= node[1] ? node[2] : node[3]; return node; };

// Aday olasılığı. AGF modele YALNIZ bir kez girer.
function probabilities(model, scope, race, horses, rates) {
  const market = marketShare(horses).map(Math.log);
  const columns = standardize(rawFeatures(horses, rates));
  if (scope === 'foreign') {
    const { market: exponent, weights } = model.foreign;
    return softmax(columns.map((row, index) => exponent * market[index] + FIELDS.reduce((sum, field, column) => sum + (weights[field] || 0) * row[column], 0)));
  }
  const extra = raceColumns(race, horses.length);
  return softmax(columns.map((row, index) => {
    const input = [...row, market[index], ...extra];
    return market[index] + model.domestic.trees.reduce((sum, tree) => sum + walk(tree, input), 0);
  }));
}

// ---------- kupon ----------
function entropy(p) {
  return p.length < 2 ? 0 : -p.reduce((sum, value) => sum + (value > 0 ? value * Math.log(value) : 0), 0) / Math.log(p.length);
}

// legs: [{ units: [[no…]…], p: [birim olasılığı…], banned: [no…] }], caps: { bütçe: en çok TL }
// Her bütçede toplam log(ayak olasılığı) en büyüktür; önceki bütçenin atları kalır (KURAL A).
function coupons(legs, caps, unit, scope) {
  const prepared = legs.map(({ units, p, banned = [] }) => {
    const order = p.map((_, index) => index).sort((a, b) => p[b] - p[a] || a - b);
    let total = 0;
    const cover = order.map((index, position) => { total += p[index]; return position === order.length - 1 ? 1 : Math.min(1, total); });
    const single = entropy(p) <= LOW_ENTROPY && p[order[0]] >= SINGLE_MIN[scope] && !units[order[0]].some((no) => banned.includes(no));
    return { units: order.map((index) => units[index]), cover, floor: single || order.length === 1 ? 1 : 2 };
  });
  const result = {};
  let previous = prepared.map(() => 1);
  for (const [budget, cap] of Object.entries(caps)) {
    const limit = Math.floor(cap / unit + 1e-9);
    const low = prepared.map((leg, index) => Math.max(previous[index], leg.floor));
    // Bütçe tabana yetmiyorsa önce lideri en güçlü ayak daralır.
    while (low.reduce((a, b) => a * b, 1) > limit) {
      const open = low.map((_, index) => index).filter((index) => low[index] > previous[index]);
      if (!open.length) break;
      low[open.reduce((a, b) => (prepared[b].cover[0] > prepared[a].cover[0] ? b : a))] -= 1;
    }
    let states = new Map([[1, [0, []]]]);
    prepared.forEach((leg, index) => {
      const next = new Map();
      for (const [product, [value, counts]] of states) {
        for (let k = low[index]; k <= leg.cover.length && product * k <= limit; k += 1) {
          const score = value + Math.log(leg.cover[k - 1]);
          if (!next.has(product * k) || score > next.get(product * k)[0]) next.set(product * k, [score, [...counts, k]]);
        }
      }
      states = next;
    });
    const best = [...states].sort((a, b) => b[1][0] - a[1][0] || a[0] - b[0])[0];
    if (best) previous = best[1][1];
    result[budget] = { tl: previous.reduce((a, b) => a * b, 1) * unit, legs: prepared.map((leg, index) => leg.units.slice(0, previous[index])) };
  }
  return result;
}

// ---------- arşiv ve kayıt ----------
const gunzip = (file) => JSON.parse(zlib.gunzipSync(fs.readFileSync(file)));
const pack = (value) => zlib.gzipSync(JSON.stringify(value), { level: 9 }).toString('base64');
const unpack = (text) => JSON.parse(zlib.gunzipSync(Buffer.from(text, 'base64')));
const readLog = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
const write = (record) => fs.appendFileSync(LOG, `${JSON.stringify(record)}\n`);
const cardKey = (card) => `${card.scope}|${card.date}|${card.venue}`;

// Yerli program CSV'si → kör kapının (lib/tjk-csv.js) satır biçimi. Sonuç alanı BOŞTUR: tahmin yolu sonucu hiç görmez.
const ROW_FIELDS = ['name', 'agf', 'dam', 's20', 'form', 'sire', 'tack', 'owner', 'origin', 'weight', 'damSire', 'trainer', 'scratched', 'weightExtra', 'handicapPoints', 'daysSinceLastRace', 'bestTime'];
function programRows(card) {
  const marked = {};
  const ageGroups = new Map([...card.program.matchAll(/^\s*(\d{1,2})\.\s*Ko[sş]u\b[^;]*;[^;]*;([^;]*);/gim)].map(([, no, group]) => [Number(no), group.trim()]));
  const rows = parser.parseRacesDetailed(card.program).races.map((race) => {
    const no = Number(race.no);
    marked[no] = race.horses.filter((horse) => / AP$/.test(String(horse.jockey).trim())).map((horse) => Number(horse.horseNumber ?? horse.no));
    const runners = race.horses.map((horse) => {
      const number = Number(horse.horseNumber ?? horse.no);
      const kept = Object.fromEntries(ROW_FIELDS.filter((field) => horse[field] !== null && horse[field] !== undefined && horse[field] !== '').map((field) => [field, horse[field]]));
      // Okuyucu "At Sahibi" yazan antrenör hücresini boş bırakır, resmî satır olduğu gibi tutar.
      return { ...kept, trainer: kept.trainer || 'At Sahibi', no: number, horseNumber: number, age: parseInt(horse.age, 10) || null, jockey: String(horse.jockey || '').trim().replace(/ AP$/, ''), startStall: horse.startStall ?? horse.programStartNumber ?? null };
    });
    const program = { title: race.raceType, raceType: race.raceType, raceCategory: race.raceType, ageGroup: ageGroups.get(no) || '', surface: race.surface, distance: race.distance, trackCondition: race.trackCondition || '', country: 'Türkiye', countryCode: 'TR', runners };
    return { city: card.venue, race_date: card.date, race_no: no, program, results: { runners: [] } };
  });
  return { rows, marked };
}

const running = (horses) => horses.filter((horse) => horse.scratched !== true).map((horse) => ({ ...horse, number: Number(horse.horseNumber ?? horse.number ?? horse.no) }));

// Tarih sırasıyla bilinen koşular: donmuş arşiv + bu klasörde sonuçlanan kartlar.
function pastRaces(scope, settled) {
  const list = [];
  if (scope === 'domestic') {
    const rows = [...dataset.loadRows().rows.filter((row) => row.race_date < START), ...settled.flatMap((card) => card.rows || [])];
    rows.forEach((row) => list.push({ date: row.race_date, horses: running(row.program.runners), winners: row.results.runners.filter((horse) => Number(horse.finishPosition) === 1).map((horse) => Number(horse.horseNumber)) }));
  } else {
    // Kör kapıdaki gibi: önce 1. havuzun AGF'si, yoksa 2. havuzunki; ikisi de yoksa koşu sayılmaz.
    for (const card of [...gunzip(FIXTURE), ...settled]) {
      const seen = new Set();
      for (const ordinal of [1, 2]) {
        const races = parser.parseRacesDetailed(card.program).races;
        foreignRace.applyPoolAgf(races, ordinal);
        for (const race of races) {
          const horses = running(race.horses);
          if (seen.has(race.no) || horses.reduce((sum, horse) => sum + (Number(horse.agf) || 0), 0) <= 50) continue;
          seen.add(race.no);
          list.push({ date: card.date, horses, winners: card.winners[race.no] || [] });
        }
      }
    }
  }
  return list.filter((race) => race.winners.length && race.horses.length > 1).sort((a, b) => a.date.localeCompare(b.date));
}

// Kartlar → tahmin kayıtları. `cards` içinde sonuç yoktur.
function predict(cards, settled, model) {
  // Yerli günler tek tek: her gün, yalnız kendinden önceki sonuçları geçmişinde görür.
  const batches = [...Map.groupBy(cards, (card) => (card.scope === 'domestic' ? card.date : 'foreign')).values()];
  const records = [];
  for (const wanted of batches) {
    const { scope, date: day } = wanted[0];
    const known = settled.filter((card) => card.scope === scope);
    const past = pastRaces(scope, known);
    let measured;
    if (scope === 'domestic') {
      const base = dataset.loadRows();
      const fresh = wanted.map((card) => ({ card, ...programRows(card) }));
      const keys = new Set(wanted.map((card) => `${card.date}|${card.venue}`));
      const done = known.filter((card) => card.date < day).flatMap((card) => card.rows || []);
      const apprentices = Object.fromEntries(fresh.map(({ card, marked }) => [`${card.date}|${card.venue}`, marked]));
      measured = gate.domesticPools({ rows: [...base.rows.filter((row) => row.race_date < START), ...done, ...fresh.flatMap(({ rows }) => rows)], payouts: {}, apprentices }, START, (date, city) => keys.has(`${date}|${city}`));
    } else measured = gate.foreignPools(wanted.map((card) => ({ date: card.date, venue: card.venue, program: card.program, winners: {}, payouts: {} })), 1);

    const byDate = [...wanted].sort((a, b) => a.date.localeCompare(b.date));
    const rates = new Rates();
    let position = 0;
    for (const card of byDate) {
      for (; position < past.length && past[position].date < card.date; position += 1) rates.add(past[position].horses, past[position].winners);
      const prefix = `${card.date}|${card.venue}|`;
      const programs = new Map(parser.parseRacesDetailed(card.program).races.map((race) => [Number(race.no), race]));
      const cache = new Map();
      const chance = (race, ranked) => {
        if (!cache.has(ranked)) cache.set(ranked, new Map(probabilities(model, scope, race, ranked, rates).map((p, index) => [Number(ranked[index].number), p])));
        return cache.get(ranked);
      };
      const races = measured.races.filter((race) => race.key.startsWith(prefix)).map(({ key, ranked }) => {
        const no = Number(key.split('|')[2]);
        const p = chance(programs.get(no), ranked);
        const shares = ranked.map((horse) => Math.max(1e-6, horse.modelShare || 0));
        return { no, at: ranked.map((horse) => Number(horse.number)), agf: marketShare(ranked).map((v) => +v.toFixed(5)), t0: calibrate(shares).map((v) => +v.toFixed(5)), v2: ranked.map((horse) => +p.get(Number(horse.number)).toFixed(5)) };
      });
      const pools = measured.pools.filter((pool) => pool.key.startsWith(prefix)).map((pool) => {
        const t0 = {};
        for (const budget of gate.BUDGETS) {
          const plan = gate.couponOf(pool, budget);
          if (plan) t0[budget] = { tl: plan.plan.total, legs: plan.picks.map((pick) => pick.ranked.slice(0, pick.count).map((unit) => (unit.members || [unit]).map((horse) => Number(horse.number)))) };
        }
        const legs = pool.legs.map(({ race, ranked }) => {
          const p = chance(programs.get(Number(race.no)), ranked);
          const units = selectionUnits(ranked).map((unit) => (unit.members || [unit]).map((horse) => Number(horse.number)));
          return { units, p: units.map((unit) => unit.reduce((sum, no) => sum + p.get(no), 0)), banned: ranked.filter((horse) => horse.overbetRisk?.preventSingle === true).map((horse) => Number(horse.number)) };
        });
        // Aday, canlı kuponun o bütçede harcadığı paradan fazlasını harcayamaz.
        const v2 = coupons(legs, Object.fromEntries(Object.entries(t0).map(([budget, coupon]) => [budget, coupon.tl])), pool.unit, scope);
        return { ayak: pool.legs.map((leg) => Number(leg.race.no)), alan: legs.map((leg) => leg.units.length), entropi: legs.map((leg) => +entropy(leg.p).toFixed(3)), t0, v2 };
      });
      records.push({ tip: 'tahmin', kart: cardKey(card), races, pools });
    }
  }
  return records;
}

// Verilen havuzda AGF'si yayımlanmış koşu sayısı.
function pricedRaces(program, ordinal) {
  const { races } = parser.parseRacesDetailed(program);
  foreignRace.applyPoolAgf(races, ordinal);
  return races.filter((race) => running(race.horses).reduce((sum, horse) => sum + (Number(horse.agf) || 0), 0) > 50).length;
}

// ---------- ağ ----------
async function collect(log) {
  const model = JSON.parse(fs.readFileSync(MODEL, 'utf8'));
  const today = todayInTurkey(new Date());
  const settledKeys = new Set(log.filter((entry) => entry.tip === 'sonuc').map((entry) => entry.kart));
  const closed = new Set(log.filter((entry) => entry.tip === 'kapali').map((entry) => entry.gun));
  const venues = [...new Set(gunzip(FIXTURE).map((card) => card.venue))];
  const jobs = [];
  for (let date = START; date <= shiftDate(today, 1); date = shiftDate(date, 1)) {
    if (closed.has(date)) continue;
    for (const [scope, list] of [['domestic', TURKISH_COURSE_NAMES], ['foreign', venues]]) {
      for (const venue of list) if (!settledKeys.has(`${scope}|${date}|${venue}`)) jobs.push({ scope, date, venue });
    }
  }
  const cards = [];
  const failed = [];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      try {
        const file = (kind) => fetchCsv(csvUrl(kind, job.date, job.venue.replace(/\s+/g, '')));
        const program = await file('GunlukYarisProgrami');
        if (program) cards.push({ ...job, program: job.scope === 'foreign' ? programText(program) : program, result: await file('GunlukYarisSonuclari') });
      } catch (error) { failed.push([job.date, `${job.date} ${job.venue}: ${error.message}`]); }
    }
  }));
  cards.sort((a, b) => cardKey(a).localeCompare(cardKey(b)));

  const settled = settledCards(log);
  const latest = new Map(log.filter((entry) => entry.tip === 'tahmin').map((entry) => [entry.kart, entry]));
  const fresh = []; // tahmini yazılacak kartlar
  const finished = [];
  const waiting = new Set();
  for (const card of cards) {
    const races = parser.parseRacesDetailed(card.program).races;
    // Altılı dışındaki koşuya AGF basılmaz; en az bir altılılık (6 koşu) AGF yayımlanmadan kart yazılmaz.
    const priced = [1, 2].some((ordinal) => pricedRaces(card.program, ordinal) >= 6);
    const started = Boolean(card.result);
    const { winners, payouts } = parseResults(card.result || '');
    const complete = started && (races.every((race) => winners[race.no]?.length) || (card.date <= shiftDate(today, -SETTLE_DAYS) && Object.keys(winners).length > 0));
    const key = cardKey(card);
    const program = crypto.createHash('sha256').update(card.program).digest('hex').slice(0, 12);
    if (priced && (!started ? latest.get(key)?.program !== program : complete && !latest.has(key))) fresh.push({ card, started, program });
    if (complete && (priced || latest.has(key))) finished.push({ card, winners, payouts });
    else if (!complete) waiting.add(card.date);
  }
  const version = /CACHE_NAME\s*=\s*"([^"]+)"/.exec(fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8'))[1];
  const meta = { zaman: new Date().toISOString(), canli: version, model: model.id };
  // Tahmin fonksiyonuna sonuç dosyası VERİLMEZ. Kendi gününden önceki sonuçlar geçmişe girer.
  const blind = fresh.map(({ card }) => ({ scope: card.scope, date: card.date, venue: card.venue, program: card.program }));
  const past = [...settled, ...finished.map(({ card, winners }) => settledCard({ ...card, winners }))];
  const records = new Map(predict(blind, past, model).map((record) => [record.kart, record]));
  for (const { card, started, program } of fresh) write({ ...records.get(cardKey(card)), ...meta, onceden: !started, program });
  for (const { card, winners, payouts } of finished) write({ tip: 'sonuc', kart: cardKey(card), zaman: meta.zaman, winners, payouts, dosya: pack({ program: card.program, result: card.scope === 'domestic' ? card.result : undefined }) });
  for (let date = START; date < shiftDate(today, -SETTLE_DAYS); date = shiftDate(date, 1)) {
    if (!closed.has(date) && !waiting.has(date) && !failed.some(([day]) => day === date)) write({ tip: 'kapali', gun: date });
  }
  console.log(`${fresh.length} tahmin (${fresh.filter((item) => !item.started).length} koşudan önce) · ${finished.length} sonuç yazıldı`);
  if (failed.length) console.log(`OKUNAMADI, sonraki çalıştırmada yeniden denenir: ${failed.map(([, text]) => text).join(' · ')}`);
}

function settledCard({ scope, date, venue, program, result, winners }) {
  const meeting = scope === 'domestic' ? readMeeting({ programCsv: program, resultCsv: result, date, city: venue }) : null;
  return { scope, date, venue, program, winners, rows: meeting?.rows };
}
function settledCards(log) {
  return log.filter((entry) => entry.tip === 'sonuc').map((entry) => {
    const [scope, date, venue] = entry.kart.split('|');
    return settledCard({ scope, date, venue, ...unpack(entry.dosya), winners: entry.winners });
  });
}

// ---------- kıyas ----------
function report(log) {
  const last = new Map(log.filter((entry) => entry.tip === 'tahmin').map((entry) => [entry.kart, entry]));
  const results = new Map(log.filter((entry) => entry.tip === 'sonuc').map((entry) => [entry.kart, entry]));
  const finalWindow = todayInTurkey(new Date()) > shiftDate(DECISION_END, SETTLE_DAYS);
  const pairs = [...results].filter(([key]) => last.has(key) && (!finalWindow || key.split('|')[1] <= DECISION_END)).map(([key, result]) => ({ key, scope: key.split('|')[0], card: last.get(key), result }));
  const versions = new Set(pairs.map(({ card }) => `${card.canli} / ${card.model}`));
  console.log(`\nGÖLGE KIYAS · ${START} sonrası · ${last.size} kart kayıtlı, ${pairs.length} sonuçlandı (${pairs.filter(({ card }) => card.onceden).length} tahmin koşudan önce yazıldı)`);
  if (versions.size > 1) console.log(`UYARI: kayıtlar birden çok sürüm içeriyor: ${[...versions].join(' · ')}`);
  for (const scope of ['domestic', 'foreign']) {
    const side = () => ({ races: {}, budgets: Object.fromEntries(gate.BUDGETS.map((budget) => [budget, {}])) });
    const sides = { t0: side(), v2: side() };
    const loss = { agf: [], t0: [], v2: [] };
    for (const { key, scope: own, card, result } of pairs) {
      if (own !== scope) continue;
      const id = key.split('|').slice(1).join('|');
      for (const race of card.races) {
        const winners = result.winners[race.no];
        if (!winners?.some((no) => race.at.includes(no))) continue;
        for (const name of Object.keys(loss)) loss[name].push(-Math.log(Math.max(1e-9, race.at.reduce((sum, no, index) => sum + (winners.includes(no) ? race[name][index] : 0), 0))));
        for (const name of ['t0', 'v2']) {
          const order = name === 't0' ? race.at : [...race.at.keys()].sort((a, b) => race.v2[b] - race.v2[a]).map((index) => race.at[index]);
          sides[name].races[`${id}|${race.no}`] = order.findIndex((no) => winners.includes(no)) + 1;
        }
      }
      card.pools.forEach((pool, index) => {
        const winners = pool.ayak.map((no) => result.winners[no]);
        if (winners.some((list) => !list?.length)) return;
        const payout = result.payouts[pool.ayak.at(-1)];
        for (const budget of gate.BUDGETS) for (const name of ['t0', 'v2']) {
          const coupon = pool[name][budget];
          if (!coupon) continue;
          const hit = coupon.legs.map((units, leg) => units.flat().some((no) => winners[leg].includes(no)));
          const singles = hit.filter((_, leg) => coupon.legs[leg].length === 1 && pool.alan[leg] > 1);
          const hits = hit.filter(Boolean).length;
          sides[name].budgets[budget][`${id}|${index}`] = [hits, singles.length, singles.filter(Boolean).length, payout ? Math.round(coupon.tl) : 0, payout && hits === 6 ? Math.round(payout) : 0];
        }
      });
    }
    const label = scope === 'domestic' ? 'YERLİ' : 'YABANCI';
    if (!loss.t0.length) { console.log(`\n${label}: sonuçlanan kart yok`); continue; }
    const result = gate.compare(sides.v2, sides.t0);
    const average = (list) => (list.reduce((a, b) => a + b, 0) / list.length).toFixed(3);
    console.log(`\n${label} · ${result.races} koşu · log-loss AGF ${average(loss.agf)}, T0 ${average(loss.t0)}, v2 ${average(loss.v2)} · ilk 1 %${result.top1.join(' → %')} · ilk 3 %${result.top3.join(' → %')}`);
    for (const budget of gate.BUDGETS) {
      const { pools, old, now, p6, p5 } = result.budgets[budget];
      console.log(`  ${String(budget).padStart(4)} TL · ${pools} altılı · 6/6 ${old.hit6} → ${now.hit6} (p=${p6.p}) · 5/6+ ${old.hit5} → ${now.hit5} (p=${p5.p}) · tek ${old.singleHits}/${old.singles} → ${now.singleHits}/${now.singles} · geri dönüş %${old.returnRate} → %${now.returnRate}`);
    }
    if (!finalWindow) { console.log(`  ARA DURUM, karar değildir. Karar ${DECISION_END} sonrasında bir kez verilir.`); continue; }
    const verdict = gate.decideProven(result, scope);
    console.log(verdict.passed ? '  GEÇTİ: yalnız öneridir, kullanıcı onayı ister.' : `  KALDI: ${verdict.reasons.join(' · ')}`);
  }
}

async function main() {
  if (!process.argv.includes('--rapor')) await collect(readLog());
  report(readLog());
}

if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1; });
module.exports = { FIELDS, SURFACES, Rates, rawFeatures, standardize, marketShare, raceColumns, raceType, probabilities, coupons, entropy, pastRaces, programRows, predict };
