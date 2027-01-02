#!/usr/bin/env node
// Kör test kapısı: gerçek TJK programları, kazananlar GİZLİ, bir önceki sürümle yan yana.
//
//   fixtures/blind/foreign-cards.json.gz    1 Eylül - 24 Aralık 2026 yabancı kartların program metni
//   fixtures/blind/domestic-rows.json.gz    1 Eylül - 25 Aralık 2026 yerli koşular (resmî CSV)
//   fixtures/blind/recent-domestic.json.gz  ondan sonraki resmî yerli günler
//   fixtures/blind/apprentices.json.gz      aynı koşularda çırak (AP) binişleri
//   fixtures/blind/win-walk.json.gz         haftalık olasılık modelleri: her hafta yalnız ÖNCEKİ günlerden öğrenir
//   fixtures/blind/long-history-exam.json.gz  yerli uzun geçmiş katmanı: 1 Ekim'den önceki beş yılla eğitilmiş, sonrası gün gün eklenir
//   fixtures/blind/foreign-history-exam.json.gz  yabancı uzun geçmiş katmanı (v381): yalnız 1 Ekim'den önceki günlerle; sonrası eklenmez
//   fixtures/blind/last800.json.gz          kör kartların resmî "Son 800" süreleri (v378; yalnız biten koşulardan okunur)
//   fixtures/blind/pool-starts.json.gz      kör kartların programında yazan altılı başlangıçları (v379)
//   fixtures/blind/baseline-v363.json.gz    v363.0'ın aynı kartlardaki sonucu (kendi koduyla ölçüldü)
//
// Uygulamadaki model (lib/win-model.js) bu günleri gördüğü için kapıda KULLANILMAZ; her koşu, o haftadan önce
// eğitilmiş modelle sıralanır. İlk ay yalnız eğitimdir, ölçüm 1 Ekim'de başlar.
// Yabancı kart uygulamanın kendi okuyucusundan geçer; sıralama ve kupon kurulana kadar kazanan
// alanına hiç bakılmaz. Yerli satırda sonuç alanları silinir, geçmiş yalnız `date < koşu tarihi`.
// Geri dönüş, TJK'nın o gün gerçekten ödediği altılı ikramiyesiyle hesaplanır.
//
// Kullanım: npm run blind:gate [-- --scope=foreign|domestic] [--step=N] [--from=YYYY-MM-DD] [--json]
//
// Aday ağırlık: npm run blind:gate -- --weights=<uygulamadan indirilen yedek.json> [--approve]
// Aday, canlıdaki ağırlıkla aynı koşularda karşılaştırılır. Adayın eğitildiği günler ölçümden çıkar;
// yoksa kazananı görmüş ağırlık kör test edilmiş gibi görünürdü. `--approve` yalnız geçen adayı
// lib/approved-weights.js dosyasına yazar; canlı puana başka yoldan ağırlık girmez.
//
// İdman: npm run workout:gate [-- --workouts=<yedek.json>]
// Galop arşivi olan toplantılar iki kez ölçülür: idmansız ve canlıdaki yapıştırma yoluyla idmanlı.
// Fikstürden sonraki günlerin sonucu resmî arşivden gelir. Yalnız ölçer; puana ve onay dosyasına yazmaz.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

const root = path.join(__dirname, '..');
globalThis.RaceScoring = require('../scoring');
globalThis.RaceContextPerformance = require('../lib/race-context');
const parser = require('../parser');
const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');
const { normalizeArchiveRows } = require('../lib/archive-normalization');
const { loadBacktestRows } = require('../lib/archive-file');
const strategy = require('../lib/strategy-summary');
const win = require('../lib/win-probability');
const raceKnowledge = require('../lib/race-knowledge');
const liveChain = require('../lib/live-chain');
const freeSingle = require('../lib/free-single');
const foreignEngine = require('../lib/foreign-engine');
const foreignRace = require('../lib/intelligence/foreignRaceAnalyzer');
const optimizer = require('../lib/coupon-optimizer');
const v309 = require('../lib/v309-engine');
const jockeyPair = require('../lib/jockey-pair');
const longHistory = require('../lib/long-history');
const foreignHistory = require('../lib/foreign-history');
const foreignForm = require('../lib/foreign-form');
const { shiftDate } = require('../lib/race-dates');
const overlooked = require('../lib/overlooked-horse');
const modelSelection = require('../lib/model-selection');
const approvedWeights = require('../lib/approved-weights');
const workoutArchive = require('../lib/workout-archive');
const workoutBulletin = require('../lib/workout-bulletin');
const { poolWindows, mcnemarExact } = require('./coupon-gate');

// Canlı uygulamanın kullandığı ağırlık (onaylı aday yoksa temel ağırlık).
const liveWeights = () => modelSelection.resolveActiveModel({ approved: approvedWeights.approved, baseWeights: globalThis.RaceScoring.BASE_WEIGHTS });

const BUDGETS = [100, 150, 300, 600, 1200];
const MIN_MASS = 50;
const POST_RACE = ['time', 'margin', 'marginLengths', 'finishPosition', 'speed', 'basicSpeed', 'speedRating'];

// Olasılık modelinin ilk sınav günü: öncesi yalnız eğitimdir.
const EXAM_FROM = '2026-10-01';

const read = (name) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'fixtures', 'blind', name))));
const numberOf = (horse) => Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
const massOf = (ranked) => ranked.reduce((sum, horse) => sum + (Number(horse.agf) || 0), 0);
const covers = (unit, winners) => winners.includes(numberOf(unit)) || (unit.members || []).some((member) => winners.includes(numberOf(member)));

function withBots(run) {
  const previous = globalThis.RACE_BOTS_ENABLED;
  globalThis.RACE_BOTS_ENABLED = true;
  try { return run(); } finally { globalThis.RACE_BOTS_ENABLED = previous; }
}

// Haftalık modeller: { from, exponent, trees } + haftalık isim artışları. Hafta N yalnız 0..N-1'i bilir.
const walks = new Map();
function walkModels(scope) {
  if (!walks.has(scope)) walks.set(scope, expandWalk(read('win-walk.json.gz')[scope]));
  return walks.get(scope);
}
function expandWalk({ weeks, rates, zones }) {
  const book = new Map();
  const tracks = {};
  const models = weeks.map((week, index) => {
    for (const [key, starts, wins, expected] of rates[index] || []) {
      const sum = book.get(key) || [0, 0, 0];
      book.set(key, [sum[0] + starts, sum[1] + wins, sum[2] + expected]);
    }
    for (const [key, row] of Object.entries(zones[index] || {})) tracks[key] = (tracks[key] || [0, 0, 0]).map((value, column) => value + row[column]);
    return { ...week, rates: new Map(book), zones: { ...tracks } };
  });
  // Koşu gününden önce ya da o gün başlayan son hafta; ilk aydan önce model yoktur.
  return (date) => models.findLast((model) => model.from <= date) || null;
}

// Yerli uzun geçmiş katmanı: eğitim 1 Ekim'den önce biter; koşu gününden önceki sonuçlar canlıdaki yoldan eklenir.
let examHistory = null;
function historyOf(rows) {
  examHistory ||= read('long-history-exam.json.gz');
  const opened = longHistory.open(examHistory, rows);
  return (date) => (date > examHistory.to ? opened.at(date) : null);
}

// Yabancı uzun geçmiş katmanı: isim sayaçları canlıdaki gibi donuktur; at defteri kartın iki gün öncesine kadarki sonuçlarla kurulur
// (canlıda günlük görev önceki günü sabah yazar, geç biten toplantı bir gün daha gecikebilir).
const BOOK_LAG_DAYS = 1;
let examForeign;
let examBook;
let examWalk = null;
const foreignHistoryOf = () => (examForeign ||= foreignHistory.open(read('foreign-history-exam.json.gz')));
function foreignHistoryAt(date, races) {
  if (!(date > foreignHistoryOf().to)) return null;
  examBook ||= read('foreign-form-exam.json.gz');
  const before = shiftDate(date, -BOOK_LAG_DAYS);
  if (!examWalk || examWalk.before > before) examWalk = { book: foreignForm.openBook(examBook.book), through: examBook.to };
  examWalk = { book: examWalk.book, through: foreignForm.learnDays(examWalk.book, examBook.days, examWalk.through, before), before };
  const names = races.flatMap((race) => race.horses.map((horse) => foreignForm.horseKey(horse.name)));
  return foreignHistory.withHorses(foreignHistoryOf(), Object.fromEntries(names.map((name) => [name, examWalk.book.get(name)]).filter(([, record]) => record)));
}

function rankLive(race, core, index, foreign, weights, winModel, starts = null, history = null) {
  return withBots(() => liveChain.rank(race, core, {
    foreign, weights, winModel, knowledge: { starts }, [foreign ? 'foreignHistory' : 'longHistory']: history,
    v309Stage: (target, list) => v309.orchestrateRace({ horses: list, race: target, index, config: v309.configFor('v309.1') }).horses
  }).ranked).filter((horse) => horse.scratched !== true);
}

// { key, date, unit, foreign, legs: [{ race, ranked }], winners() } — kazanan yalnız işlevle açılır.
function foreignPools(cards, step, weights = liveWeights(), models = walkModels('foreign')) {
  const index = v309.buildIndex(normalizeArchiveRows(loadBacktestRows({ scope: 'domestic' })));
  const pools = [];
  const races = [];
  cards.forEach((card, position) => {
    if (position % step) return;
    const parsed = parser.parseRacesDetailed(card.program);
    const plan = optimizer.getPoolPlan([...parsed.races].sort((a, b) => a.no - b.no), card.program);
    for (const ordinal of [1, 2]) {
      const starts = plan.filter((pool) => (pool.ordinal === 2 ? 2 : 1) === ordinal);
      if (!starts.length) continue;
      const list = JSON.parse(JSON.stringify(parsed.races));
      foreignRace.applyPoolAgf(list, ordinal);
      const difficulties = foreignHistory.difficultiesOf(list, plan);
      const history = foreignHistoryAt(card.date, list);
      const ranked = new Map();
      // 2. havuzda yalnız altılının kendi ayakları yeniden sıralanır (AGF'leri farklıdır).
      const inPool = (race) => ordinal === 1 || starts.some(({ start }) => race.no >= start && race.no <= start + 5);
      for (const race of list.filter(inPool)) {
        const field = race.horses.filter((horse) => !horse.scratched);
        if (field.length < 2 || massOf(field) <= MIN_MASS) continue;
        const full = { ...race, poolDifficulties: difficulties.get(Number(race.no)) ?? null, date: card.date, city: race.city || card.venue, countryCode: 'XX', foreignCard: true, formKnown: race.horses.some((horse) => String(horse.form || '').trim()) };
        const core = globalThis.RaceScoring.analyzeBulletinRace(full, full.horses.map(() => ({})), weights);
        ranked.set(race.no, { race: full, ranked: rankLive(full, core, index, true, weights.modelWeights, models?.(card.date) || null, null, history) });
      }
      for (const [no, entry] of ranked) {
        const key = `${card.date}|${card.venue}|${no}`;
        if (!races.some((item) => item.key === key)) races.push({ key, date: card.date, race: entry.race, ranked: entry.ranked, winners: () => card.winners[no] });
      }
      for (const { start } of starts) {
        const legs = [0, 1, 2, 3, 4, 5].map((offset) => ranked.get(start + offset));
        if (legs.some((leg) => !leg)) continue;
        pools.push({
          key: `${card.date}|${card.venue}|${start}`, date: card.date, unit: 1, foreign: true, legs,
          winners: () => legs.map((leg) => card.winners[leg.race.no]), payout: () => card.payouts[start + 5]
        });
      }
    }
  });
  return { pools, races };
}

// Program yabancı doğumlu atı "AD (IRE)" yazar, sonuç dosyası ülke ekini basmaz.
const horseKey = (name) => workoutBulletin.normalizeName(String(name || '').replace(/\s*\([A-Z]{2,3}\)\s*$/, ''));

// Yarış günü + hipodrom → idman satırları. Hipodromu yazılmamış kayıt o günün bütün kartlarında aranır.
function workoutIndex(records) {
  const byMeeting = new Map();
  for (const record of workoutArchive.combine([records], Infinity)) {
    const key = `${record.d}|${horseKey(record.c)}`;
    byMeeting.set(key, workoutArchive.unpack(record).filter((row) => row.date && row.date <= record.d));
  }
  return (day, city) => [...(byMeeting.get(`${day}|${horseKey(city)}`) || []), ...(byMeeting.get(`${day}|`) || [])];
}

// Arşiv satırı yeniden İdman tablosuna çevrilir ve uygulamanın kendi yapıştırma yolundan geçer:
// kapı ayrı bir idman formülü değil, canlıdaki kuralı ölçer.
function attachWorkouts(race, rows, raceDate) {
  const names = new Map(race.horses.map((horse) => [horseKey(horse.name), horse.name]));
  const field = rows.filter((row) => names.has(horseKey(row.name)));
  if (!field.length) return 0;
  const distances = [...new Set(field.flatMap((row) => Object.keys(row.times).map(Number)))].sort((a, b) => b - a);
  const table = [
    ['At Adı', ...distances.map((distance) => `${distance}m`), 'İ. Tarihi', 'Pist', 'İ. Türü', 'İ. Jokeyi'],
    ...field.map((row) => [names.get(horseKey(row.name)), ...distances.map((distance) => (row.times[distance] ? workoutBulletin.formatSeconds(row.times[distance]) : '')),
      row.date.split('-').reverse().join('.'), row.track, row.type, row.jockey])
  ].map((cells) => cells.join('\t')).join('\n');
  return workoutBulletin.attachToRaces([race], table, { raceDate }).horses;
}

// Canlı yapıştırma yolundaki derece çevirisinin aynısı (CSV "1:17.88" → sayfa "1.17.88").
const { pageTime } = require('../lib/form-parser');

// Resmî sonuç dosyası çırak ekini yazmaz, program ve TJK sayfası "E.AKPINAR AP" yazar. Ek yalnız puanlanan
// koşuya konur; geçmiş dizini arşivdeki gibi eksiz kalır (canlıdaki durum).
let apprentices = null;
function pageJockey(row, horse, extra = {}) {
  apprentices ||= read('apprentices.json.gz');
  const meeting = `${row.race_date}|${row.city}`;
  const marked = (extra[meeting] || apprentices[meeting])?.[row.race_no]?.includes(Number(horse.horseNumber));
  return marked ? `${horse.jockey} AP` : horse.jockey;
}

function domesticPools(data, from, keep = () => true, weights = liveWeights(), workoutsOf = null, models = walkModels('domestic'), useHistory = Boolean(models)) {
  // Satırlar TJK'nın resmî CSV'lerinden kurulu ama kaynak adresi taşımıyor. Adres olmayınca at geçmişi
  // dizini boş kalıyor, kapı canlıdan farklı bir zinciri ölçüyordu.
  const rows = normalizeArchiveRows(data.rows).map((row) => ({ ...row, sourceUrls: row.sourceUrls || { tjk: 'https://www.tjk.org/' } }));
  const indexes = createArchiveIndexes(rows);
  const index = v309.buildIndex(rows);
  const pairs = jockeyPair.createIndex(rows);
  const starts = raceKnowledge.createStarts(rows);
  const historyAt = useHistory ? historyOf(rows) : () => null;
  // Altılının öteki ayakları: canlıda bülten işaretinden, burada aynı programdan çıkarılmış başlangıçlardan (yarış öncesi bilgi).
  const meetings = Map.groupBy(rows.filter((row) => row.race_date >= from), (row) => `${row.race_date}|${row.city}`);
  const difficulties = new Map([...meetings].map(([key, list]) => [key, overlooked.difficultiesOf(list.map((row) => ({ no: row.race_no, horses: row.program.runners })), data.pools?.[key])]));
  const ranked = new Map();
  const keyOf = (row) => `${row.race_date}|${row.city}|${row.race_no}`;
  for (const row of rows) {
    if (row.race_date < from || !keep(row.race_date, row.city)) continue;
    const winners = row.results.runners.filter((horse) => Number(horse.finishPosition) === 1).map((horse) => Number(horse.horseNumber));
    const runners = row.program.runners.map((horse) => {
      const masked = { ...horse };
      POST_RACE.forEach((field) => delete masked[field]);
      masked.bestTime = pageTime(horse.bestTime);
      masked.jockey = pageJockey(row, horse, data.apprentices);
      return masked;
    });
    const { scoringRace, raceDate } = buildScoringRace({ ...row, results: undefined, program: { ...row.program, runners } }, indexes);
    scoringRace.horses = scoringRace.horses.map((horse) => ({ ...horse, jockeyPairFit: jockeyPair.record(pairs, horse, raceDate)?.fitScore ?? null }));
    if (workoutsOf) attachWorkouts(scoringRace, workoutsOf(row.race_date, row.city), row.race_date);
    const race = {
      ...scoringRace, no: Number(row.race_no), date: row.race_date, city: row.city, countryCode: 'TR',
      raceType: row.program.raceType, type: row.program.raceCategory || row.program.raceType, trackCondition: row.program.trackCondition, formKnown: true,
      poolDifficulty: difficulties.get(`${row.race_date}|${row.city}`).get(Number(row.race_no)) ?? null
    };
    const core = globalThis.RaceScoring.analyzeRace(scoringRace, weights);
    if (core.length) ranked.set(keyOf(row), { row, race, ranked: rankLive(race, core, index, false, weights.modelWeights, models?.(row.race_date) || null, starts, historyAt(row.race_date)), winners });
  }
  const races = [...ranked].map(([key, entry]) => ({ key, date: entry.row.race_date, race: entry.race, ranked: entry.ranked, winners: () => entry.winners }));
  const pools = poolWindows([...ranked.values()].map((entry) => entry.row)).map((window) => {
    const legs = window.races.map((row) => ranked.get(keyOf(row)));
    const last = window.races.at(-1);
    return {
      key: `${window.date}|${last.city}|${window.races[0].race_no}`, date: window.date, unit: 1.25, foreign: false, legs,
      winners: () => legs.map((leg) => leg.winners), payout: () => data.payouts[`${window.date}|${last.city}|${last.race_no}`]
    };
  });
  return { pools, races };
}

function couponOf(pool, budget) {
  const byRace = new Map(pool.legs.map((leg) => [leg.race, leg.ranked]));
  const built = withBots(() => liveChain.picks(pool.legs.map((leg) => leg.race), { rankOf: (race) => byRace.get(race), foreignOf: () => pool.foreign }));
  if (built.error) return null;
  const options = { mode: 'form', fullFill: true, foreign: pool.foreign };
  const live = pool.foreign ? foreignEngine.applyToPicks(built.openLegs, built.picks, {}) : built.picks;
  const planned = freeSingle.plan(live, budget, pool.unit, options);
  return planned.ok ? planned : null;
}

// Usta Strateji Özeti'nin arşiv kanıtı (toplanabilir sayaçlar):
//   bands[zorluk] = [koşu, ilk-1, ilk-3] · trap/value = [at, AGF'nin beklediği kazanma, gerçek kazanma]
//   banko/forced  = [tek, tutan] · six[bütçe] = [altılı, kuponların söylediği 6/6 toplamı, gerçek 6/6]
const emptyProof = () => ({
  bands: strategy.BANDS.map(() => [0, 0, 0]), trap: [0, 0, 0], value: [0, 0, 0], banko: [0, 0], forced: [0, 0],
  six: Object.fromEntries(BUDGETS.map((budget) => [budget, [0, 0, 0]]))
});
const addTo = (target, values) => values.forEach((value, index) => { target[index] += value; });
function mergeProof(all, item) {
  for (const key of ['trap', 'value', 'banko', 'forced']) addTo(all[key], item[key]);
  item.bands.forEach((band, index) => addTo(all.bands[index], band));
  for (const budget of BUDGETS) addTo(all.six[budget], item.six[budget]);
  return all;
}
function proveRace(proof, ranked, winners) {
  const field = ranked.filter((horse) => horse.winProbability > 0).map((horse) => ({ chance: horse.winProbability, market: horse.marketProbability, won: Number(covers(horse, winners)) }));
  if (field.length < 2 || !field.some((horse) => horse.won)) return;
  const place = field.findIndex((horse) => horse.won) + 1;
  addTo(proof.bands[strategy.bandOf(win.entropy(field.map((horse) => horse.chance)))], [1, Number(place === 1), Number(place <= strategy.TOP)]);
  const signals = strategy.signalsOf(field);
  if (signals.trap) addTo(proof.trap, [1, field[signals.leader].market, field[signals.leader].won]);
  for (const index of signals.values) addTo(proof.value, [1, field[index].market, field[index].won]);
}

function measure({ pools, races }) {
  const result = { races: {}, budgets: {}, proof: emptyProof() };
  for (const race of races) {
    const winners = race.winners();
    if (!winners?.length) continue;
    result.races[race.key] = race.ranked.findIndex((horse) => covers(horse, winners)) + 1;
    proveRace(result.proof, race.ranked, winners);
  }
  for (const budget of BUDGETS) {
    result.budgets[budget] = {};
    for (const pool of pools) {
      const coupon = couponOf(pool, budget);
      const winners = pool.winners();
      if (!coupon || winners.some((list) => !list?.length)) continue;
      const hit = coupon.picks.map((pick, index) => pick.ranked.slice(0, pick.count).some((unit) => covers(unit, winners[index])));
      const singles = coupon.picks.map((pick, index) => (pick.count === 1 && pick.ranked.length > 1 ? Number(hit[index]) : null)).filter((value) => value !== null);
      const hits = hit.filter(Boolean).length;
      const payout = pool.payout();
      if (coupon.plan.probabilitySource === 'calibrated') addTo(result.proof.six[budget], [1, coupon.plan.sixLegProbability, Number(hits === 6)]);
      if (budget === BUDGETS[0]) coupon.picks.forEach((pick, index) => { if (pick.count === 1 && pick.singleKind) addTo(result.proof[pick.singleKind], [1, Number(hit[index])]); });
      result.budgets[budget][pool.key] = [hits, singles.length, singles.reduce((sum, value) => sum + value, 0), payout ? Math.round(coupon.plan.total) : 0, payout && hits === 6 ? Math.round(payout) : 0];
    }
  }
  return result;
}

function compare(current, baseline, from = '') {
  const pct = (value, total) => (total ? Math.round((value / total) * 1000) / 10 : null);
  const raceKeys = Object.keys(current.races).filter((key) => key in baseline.races && key >= from);
  const rate = (data, limit) => pct(raceKeys.filter((key) => data.races[key] >= 1 && data.races[key] <= limit).length, raceKeys.length);
  const report = { races: raceKeys.length, top1: [rate(baseline, 1), rate(current, 1)], top3: [rate(baseline, 3), rate(current, 3)], budgets: {} };
  for (const budget of BUDGETS) {
    const keys = Object.keys(current.budgets[budget]).filter((key) => key in baseline.budgets[budget] && key >= from);
    const side = (data) => {
      const rows = keys.map((key) => data.budgets[budget][key]);
      const sum = (index) => rows.reduce((total, row) => total + row[index], 0);
      const count = (hits) => rows.filter((row) => row[0] >= hits).length;
      return { hit6: count(6), hit5: count(5), hit4: count(4), singles: sum(1), singleHits: sum(2), singleRate: pct(sum(2), sum(1)), returnRate: pct(sum(4), sum(3)) };
    };
    const paired = (hits) => {
      const wins = keys.filter((key) => current.budgets[budget][key][0] >= hits && baseline.budgets[budget][key][0] < hits).length;
      const losses = keys.filter((key) => current.budgets[budget][key][0] < hits && baseline.budgets[budget][key][0] >= hits).length;
      return { wins, losses, p: Math.round(mcnemarExact(wins, losses) * 10000) / 10000 };
    };
    report.budgets[budget] = { pools: keys.length, old: side(baseline), now: side(current), p6: paired(6), p5: paired(5), p4: paired(4) };
  }
  return report;
}

const foreignCards = () => read('foreign-cards.json.gz');

// Fikstür + ondan sonraki resmî günler (ikramiyesi olmayan altılı geri dönüşe girmez).
function domesticData(extraRows = []) {
  const data = read('domestic-rows.json.gz');
  const recent = read('recent-domestic.json.gz');
  const rows = [...data.rows];
  for (const more of [recent.rows, extraRows]) {
    const last = rows.reduce((day, row) => (row.race_date > day ? row.race_date : day), '');
    rows.push(...more.filter((row) => row.race_date > last));
  }
  // Son 800 sonuç dosyasında değil sonuç PDF'inde yazar; canlıda günlük görev arşiv satırına ekler.
  const times = read('last800.json.gz');
  const timed = rows.map((row) => { const found = times[`${row.race_date}|${row.city}`]?.[row.race_no]; return found && !row.results.last800 ? { ...row, results: { ...row.results, last800: found } } : row; });
  return { rows: timed, payouts: { ...data.payouts, ...recent.payouts }, apprentices: recent.apprentices, pools: read('pool-starts.json.gz') };
}

function runWorkouts({ records, extraRows = [], attach, shard: [part, parts] = [0, 1] }) {
  const workoutsOf = workoutIndex(records);
  const covered = (date, city) => Number(date.slice(-2)) % parts === part && workoutsOf(date, city).length > 0;
  return measure(domesticPools(domesticData(extraRows), '', covered, undefined, attach ? workoutsOf : null));
}

function run(options = {}) {
  // Her işçi kendi süreç belleğinde çalışır; anahtar canlı uygulamaya sızmaz.
  if (options.workouts) return runWorkouts({ ...options.workouts, shard: options.shard });
  const scope = options.scope || 'foreign';
  const from = options.from || EXAM_FROM;
  const [part, parts] = options.shard || [0, 1];
  const excluded = new Set(options.exclude || []);
  const data = scope === 'foreign'
    ? foreignPools(foreignCards().filter((card, index) => card.date >= from && index % parts === part && !excluded.has(card.date)), options.step || 1, options.weights)
    : domesticPools(domesticData(), from, (date) => Number(date.slice(-2)) % parts === part && !excluded.has(date), options.weights);
  return measure(data);
}

// Aynı ölçüm, kartlar süreçlere bölünerek. Kartlar birbirinden bağımsızdır; sonuç birebir aynıdır.
async function runParallel(options = {}) {
  const parts = Math.max(1, Math.min(4, os.availableParallelism()));
  const results = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { ...options, shard: [part, parts] } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  return results.reduce((all, item) => {
    Object.assign(all.races, item.races);
    for (const budget of BUDGETS) all.budgets[budget] = { ...all.budgets[budget], ...item.budgets[budget] };
    mergeProof(all.proof, item.proof);
    return all;
  }, { races: {}, budgets: {}, proof: emptyProof() });
}

function baselineOf(scope) {
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'fixtures', 'blind', 'baseline-v363.json.gz'))))[scope];
}

function format(scope, report) {
  const lines = [`${scope === 'foreign' ? 'YABANCI' : 'YERLİ'} · ${report.races} koşu · ilk-1 %${report.top1[0]} → %${report.top1[1]} · ilk-3 %${report.top3[0]} → %${report.top3[1]}`];
  for (const budget of BUDGETS) {
    const { pools, old, now, p6, p5, p4 } = report.budgets[budget];
    lines.push(`  ${String(budget).padStart(4)} TL · ${pools} altılı · 6/6 ${old.hit6} → ${now.hit6} (p=${p6.p}) · 5/6+ ${old.hit5} → ${now.hit5} (p=${p5.p}) · 4/6+ ${old.hit4} → ${now.hit4} (p=${p4.p}) · tek ${old.singleHits}/${old.singles} → ${now.singleHits}/${now.singles} (%${now.singleRate}) · gerçek geri dönüş %${old.returnRate} → %${now.returnRate}`);
  }
  return lines.join('\n');
}

// Uygulama yedeğinden aday: ağırlıklar + eğitimde kullanılan yarış günleri.
function candidateFrom(backup) {
  const keys = Object.keys(globalThis.RaceScoring.BASE_WEIGHTS);
  if (!modelSelection.hasCompleteWeights(backup?.modelWeights, keys)) throw new Error('Dosyada eksiksiz model ağırlığı yok.');
  if (!Array.isArray(backup.outcomes)) throw new Error('Dosyada sonuç kayıtları yok; adayın hangi günlerde eğitildiği bilinmeden kör test yapılamaz.');
  const pick = (weights) => Object.fromEntries(keys.map((key) => [key, weights[key]]));
  const contexts = modelSelection.keepCompleteContexts(backup.contextWeights, keys);
  const weights = { modelWeights: pick(backup.modelWeights), contextWeights: Object.fromEntries(Object.entries(contexts).map(([key, value]) => [key, pick(value)])) };
  if (!modelSelection.hasCandidate({ ...weights, baseWeights: globalThis.RaceScoring.BASE_WEIGHTS })) throw new Error('Dosyadaki ağırlık temel ağırlıkla aynı; ölçülecek aday yok.');
  const trainedDays = [...new Set(backup.outcomes.filter((item) => !item?.retrospective).flatMap((item) => [item.date, item.at]).map((value) => String(value || '').slice(0, 10)).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)))].sort();
  if (!trainedDays.length) throw new Error('Adayın eğitim günleri okunamadı; kör test yapılamaz.');
  return { weights, trainedDays };
}

// Geçme koşulu: yerli ve yabancıda, hiçbir bütçede 6/6, 5/6+ ve tek isabeti düşmez; en az biri artar.
const MIN_POOLS = 200;
function decide(reports, scopes = ['domestic', 'foreign']) {
  const reasons = [];
  let gained = false;
  for (const scope of scopes) {
    const report = reports[scope];
    if (!report) { reasons.push(`${scope}: ölçülmedi`); continue; }
    for (const budget of BUDGETS) {
      const { pools, old, now } = report.budgets[budget];
      if (pools < MIN_POOLS) reasons.push(`${scope} ${budget} TL: yalnız ${pools} altılı (en az ${MIN_POOLS})`);
      for (const [key, label] of [['hit6', '6/6'], ['hit5', '5/6+'], ['singleRate', 'tek isabeti']]) {
        if ((now[key] ?? 0) < (old[key] ?? 0)) reasons.push(`${scope} ${budget} TL ${label} düştü: ${old[key]} → ${now[key]}`);
        if (key !== 'singleRate' && now[key] > old[key]) gained = true;
      }
    }
  }
  if (!gained) reasons.push('hiçbir ölçüde artış yok');
  return { passed: reasons.length === 0, reasons };
}

function writeApproval(weights, reports, file = path.join(root, 'lib', 'approved-weights.js')) {
  const { reasons, passed } = decide(reports);
  if (!passed) throw new Error(`Kör testten geçmedi: ${reasons.join(' · ')}`);
  const measured = Object.fromEntries(Object.entries(reports).map(([scope, report]) => [scope, { races: report.races, altili: report.budgets[300].pools, hit6: [report.budgets[300].old.hit6, report.budgets[300].now.hit6], hit5: [report.budgets[300].old.hit5, report.budgets[300].now.hit5] }]));
  const approval = { approvedAt: new Date().toISOString().slice(0, 10), measured, ...weights };
  const source = fs.readFileSync(file, 'utf8');
  const next = source.replace(/const approved = [\s\S]*?;\n/, () => `const approved = ${JSON.stringify(approval)};\n`);
  if (next === source) throw new Error('Onay dosyası yazılamadı.');
  fs.writeFileSync(file, next);
}

async function candidateGate(file, { approve = false, step = 1 } = {}) {
  const { weights, trainedDays } = candidateFrom(JSON.parse(fs.readFileSync(file, 'utf8')));
  console.log(`Aday ağırlık · eğitimde görülen ${trainedDays.length} gün ölçümden çıkarıldı.`);
  const reports = {};
  for (const scope of ['domestic', 'foreign']) {
    const options = { scope, step, exclude: trainedDays };
    const live = await runParallel(options);
    reports[scope] = compare(await runParallel({ ...options, weights }), live);
    console.log(format(scope, reports[scope]));
  }
  const verdict = decide(reports);
  console.log(verdict.passed ? 'GEÇTİ: aday canlı puana alınabilir.' : `KALDI: ${verdict.reasons.join(' · ')}`);
  if (!verdict.passed) { process.exitCode = 1; return; }
  if (approve && step !== 1) throw new Error('Onay yalnız tam ölçümle verilir (--step olmadan).');
  if (approve) { writeApproval(weights, reports); console.log('lib/approved-weights.js yazıldı. Yayın için kilit onayı ve sürüm artışı gerekir.'); }
}

// İdmansız → idmanlı. Yabancı kartta idman kullanılmaz, bu yüzden yalnız yerli ölçülür.
async function workoutGate({ records, extraRows }) {
  const without = await runParallel({ workouts: { records, extraRows, attach: false } });
  const report = compare(await runParallel({ workouts: { records, extraRows, attach: true } }), without);
  return { report, enough: report.budgets[300].pools >= MIN_POOLS, ...decideProven(report) };
}

// Rastgele üretilen idman bile 467 altılıda tek bir hücreyi p=0,04 ile artırdı. Bu yüzden "biri artsın"
// yetmez: artışlardan en az biri, bütçe × (6/6, 5/6+) karşılaştırma sayısına göre düzeltilmiş anlamlı olmalı.
function decideProven(report, scope = 'domestic') {
  const { reasons } = decide({ [scope]: report }, [scope]);
  const limit = 0.05 / (BUDGETS.length * 2);
  const proven = BUDGETS.some((budget) => ['p6', 'p5'].some((key) => {
    const { wins, losses, p } = report.budgets[budget][key];
    return wins > losses && p < limit;
  }));
  if (!proven) reasons.push(`artış şanstan ayrılamıyor (p < ${limit.toFixed(4)} olan artış yok)`);
  return { passed: reasons.length === 0, reasons };
}

async function workoutMain(backup) {
  // Tembel yükleme: normal kör test buluta bağlanmaz.
  const { loadWorkoutRecords } = require('./workout-status');
  const { records, source } = await loadWorkoutRecords({ backup });
  const archive = await require('../lib/archive-store').loadArchive();
  console.log(source);
  console.log(`Resmî sonuç: ${archive.source}${archive.cloud.error ? ` (bulut: ${archive.cloud.error})` : ''} · son gün ${archive.rows[0]?.race_date || '-'}`);
  const total = workoutArchive.summary(records);
  console.log(`Galop arşivi: ${total.meetings} toplantı · ${total.horses} at · ${total.workouts} idman`);
  if (!records.length) { console.log('VERİ YOK: ölçülecek galop kaydı bulunamadı.'); return; }
  const result = await workoutGate({ records, extraRows: archive.rows });
  console.log(`İdmansız → idmanlı · ${format('domestic', result.report)}`);
  if (!result.enough) { console.log(`VERİ YETERSİZ: ${result.report.budgets[300].pools}/${MIN_POOLS} altılı; bu sayılarla karar verilmez.`); return; }
  console.log(result.passed ? 'GEÇTİ: canlıdaki idman kuralı kazandırıyor.' : `KALDI: ${result.reasons.join(' · ')}`);
  if (!result.passed) process.exitCode = 1;
}

async function main() {
  const arg = (name, fallback = '') => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  if (arg('weights')) return candidateGate(arg('weights'), { approve: process.argv.includes('--approve'), step: Number(arg('step', 1)) || 1 });
  if (arg('workouts') || process.argv.includes('--workouts')) return workoutMain(arg('workouts'));
  const scopes = arg('scope') ? [arg('scope')] : ['domestic', 'foreign'];
  for (const scope of scopes) {
    const current = await runParallel({ scope, step: Number(arg('step', 1)) || 1, from: arg('from') });
    if (process.argv.includes('--raw')) { process.stdout.write(JSON.stringify(current)); continue; }
    const report = compare(current, baselineOf(scope), arg('from'));
    console.log(process.argv.includes('--json') ? JSON.stringify(report, null, 2) : format(scope, report));
  }
}

if (!isMainThread && workerData?.shard) parentPort.postMessage(run(workerData));
else if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });

module.exports = { BUDGETS, EXAM_FROM, foreignCards, domesticData, expandWalk, walkModels, foreignHistoryAt, foreignPools, domesticPools, measure, compare, run, runParallel, baselineOf, format, candidateFrom, decide, writeApproval, workoutIndex, attachWorkouts, workoutGate, decideProven, couponOf };
