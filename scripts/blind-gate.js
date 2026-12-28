#!/usr/bin/env node
// Kör test kapısı (v350): gerçek TJK programları, kazananlar GİZLİ, eski sürümle yan yana.
//
//   fixtures/blind/foreign-cards.json.gz  1 Eylül - 25 Aralık 2026 yabancı kartların program metni
//   fixtures/blind/domestic-rows.json.gz  aynı dönemin yerli koşuları; v351'de resmî CSV'lerden temiz kuruldu
//                                         (adı olan koşular önceki koşuya karışmıyor, 1.990 koşu)
//   fixtures/blind/apprentices.json.gz    aynı koşularda çırak (AP) binişleri: "gün|hipodrom" → koşu → at numaraları
//   fixtures/blind/baseline-v349.json.gz  v349.0'ın aynı kartlardaki sonucu (kendi koduyla ölçüldü)
//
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
//
// Yabancı form adayı: npm run blind:gate -- --candidate=foreign-form
// Yalnız bu araçta yaşar; canlı kupona bağlı değildir (aşağıda FOREIGN_FORM).
//
// Yerli adaylar: npm run blind:gate -- --candidate=maiden-no-single | veteran-best-time
// Onlar da yalnız bu araçta yaşar (aşağıda MAIDEN_NO_SINGLE ve VETERAN_BEST_TIME).
//
// "0" hanesi adayı: npm run blind:gate -- --candidate=form-tenth
// Son 6'daki 0'ı (10. ve sonrası) puan yolunda da sayar; iki kapsamı canlıyla yan yana ölçer.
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
const liveChain = require('../lib/live-chain');
const ladder = require('../lib/value-ladder');
const foreignEngine = require('../lib/foreign-engine');
const foreignRace = require('../lib/intelligence/foreignRaceAnalyzer');
const optimizer = require('../lib/coupon-optimizer');
const v309 = require('../lib/v309-engine');
const jockeyPair = require('../lib/jockey-pair');
const modelSelection = require('../lib/model-selection');
const approvedWeights = require('../lib/approved-weights');
const workoutArchive = require('../lib/workout-archive');
const workoutBulletin = require('../lib/workout-bulletin');
const timeEstimate = require('../lib/distance-time-estimate');
const { poolWindows, mcnemarExact } = require('./coupon-gate');

// Canlı uygulamanın kullandığı ağırlık (onaylı aday yoksa temel ağırlık).
const liveWeights = () => modelSelection.resolveActiveModel({ approved: approvedWeights.approved, baseWeights: globalThis.RaceScoring.BASE_WEIGHTS });

const BUDGETS = [100, 300, 600, 1200];
const MIN_MASS = 50;
const POST_RACE = ['time', 'margin', 'marginLengths', 'finishPosition', 'speed', 'basicSpeed', 'speedRating'];

// ADAY, canlıda YOK. Yabancı kartta piyasa son forma fazla değer veriyor: düzeltilmiş AGF =
// AGF × e^(−rate × (atın form puanı − sahanın form ortalaması)). Yalnız dağıtım sırasına girer; tek yazılan
// ayak ve tek kararı aynen kalır. Katsayı 1 Eylül - 24 Aralık fikstüründen öğrenildi ve sabittir: o dönemdeki
// artış kanıt sayılmaz, karar yalnız `from` gününden sonraki kartlarla verilir. İkisi de sonuca bakıp değiştirilmez.
const FOREIGN_FORM = Object.freeze({ name: 'foreign-form', rate: 0.017, from: '2026-12-28' });

// ADAY, canlıda YOK. Yerli Maiden koşuda AGF favorisi (en az `minAgf`) derecesizse veya sahanın en iyi
// derecesinden en az `slowBy` saniye yavaşsa o ayak tek yazılmaz; at sırası değişmez. Fikir 1 Eylül - 27 Aralık
// yarışlarından çıktı, o dönem kanıt sayılmaz; karar yalnız `from` gününden sonrasıyla verilir. Eşikler sabittir.
const MAIDEN_NO_SINGLE = Object.freeze({ name: 'maiden-no-single', minAgf: 35, slowBy: 1.5, from: '2026-12-28' });

// ADAY, canlıda YOK. Yerli kartta en az `minAge` yaşında, en az `minHp` HP'li ve sahanın en iyi derecesine sahip at
// AGF favorisi değilse, tek yazılmayan ayakta liderin hemen arkasına alınır. Zayıf adaydır: 1 Eylül - 25 Aralık'ta
// yalnız 40 at (7 kazanan); eşikler o dönemdeki bültenlerden çıktı ve sabittir.
const VETERAN_BEST_TIME = Object.freeze({ name: 'veteran-best-time', minAge: 8, minHp: 85, from: '2026-12-28' });

const read = (name) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'fixtures', 'blind', name))));
const numberOf = (horse) => Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
const massOf = (ranked) => ranked.reduce((sum, horse) => sum + (Number(horse.agf) || 0), 0);
const covers = (unit, winners) => winners.includes(numberOf(unit)) || (unit.members || []).some((member) => winners.includes(numberOf(member)));

function withBots(run) {
  const previous = globalThis.RACE_BOTS_ENABLED;
  globalThis.RACE_BOTS_ENABLED = true;
  try { return run(); } finally { globalThis.RACE_BOTS_ENABLED = previous; }
}

function rankLive(race, core, index, foreign, weights) {
  return withBots(() => liveChain.rank(race, core, {
    foreign, weights,
    v309Stage: (target, list) => v309.orchestrateRace({ horses: list, race: target, index, config: v309.configFor('v309.1') }).horses
  }).ranked).filter((horse) => horse.scratched !== true);
}

// { key, date, unit, foreign, legs: [{ race, ranked }], winners() } — kazanan yalnız işlevle açılır.
function foreignPools(cards, step, weights = liveWeights()) {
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
      const ranked = new Map();
      // 2. havuzda yalnız altılının kendi ayakları yeniden sıralanır (AGF'leri farklıdır).
      const inPool = (race) => ordinal === 1 || starts.some(({ start }) => race.no >= start && race.no <= start + 5);
      for (const race of list.filter(inPool)) {
        const field = race.horses.filter((horse) => !horse.scratched);
        if (field.length < 2 || massOf(field) <= MIN_MASS) continue;
        const full = { ...race, date: card.date, city: card.venue, countryCode: 'XX', foreignCard: true, formKnown: race.horses.some((horse) => String(horse.form || '').trim()) };
        const core = globalThis.RaceScoring.analyzeBulletinRace(full, full.horses.map(() => ({})), weights);
        ranked.set(race.no, { race: full, ranked: rankLive(full, core, index, true, weights.modelWeights) });
      }
      for (const [no, entry] of ranked) {
        const key = `${card.date}|${card.venue}|${no}`;
        if (!races.some((item) => item.key === key)) races.push({ key, date: card.date, ranked: entry.ranked, winners: () => card.winners[no] });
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
const { pageTime } = timeEstimate;

// Resmî sonuç dosyası çırak ekini yazmaz, program ve TJK sayfası "E.AKPINAR AP" yazar. Ek yalnız puanlanan
// koşuya konur; geçmiş dizini arşivdeki gibi eksiz kalır (canlıdaki durum).
let apprentices = null;
function pageJockey(row, horse, extra = {}) {
  apprentices ||= read('apprentices.json.gz');
  const meeting = `${row.race_date}|${row.city}`;
  const marked = (extra[meeting] || apprentices[meeting])?.[row.race_no]?.includes(Number(horse.horseNumber));
  return marked ? `${horse.jockey} AP` : horse.jockey;
}

function domesticPools(data, from, keep = () => true, weights = liveWeights(), workoutsOf = null) {
  // Satırlar TJK'nın resmî CSV'lerinden kurulu ama kaynak adresi taşımıyor. Adres olmayınca at geçmişi
  // dizini boş kalıyor, kapı canlıdan farklı bir zinciri ölçüyordu.
  const rows = normalizeArchiveRows(data.rows).map((row) => ({ ...row, sourceUrls: row.sourceUrls || { tjk: 'https://www.tjk.org/' } }));
  const indexes = createArchiveIndexes(rows);
  const index = v309.buildIndex(rows);
  const pairs = jockeyPair.createIndex(rows);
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
    // Canlıdaki sıra: idmandan sonra, derecesi boş ata yalnız eski koşularından hız tahmini.
    timeEstimate.attachToRaces([scoringRace], { raceDate, startsFor: (name) => globalThis.RaceContextPerformance.findHorseStarts(indexes.contextIndex, name, raceDate) });
    const race = {
      ...scoringRace, no: Number(row.race_no), date: row.race_date, city: row.city, countryCode: 'TR',
      raceType: row.program.raceType, type: row.program.raceCategory || row.program.raceType, trackCondition: row.program.trackCondition, formKnown: true
    };
    const core = globalThis.RaceScoring.analyzeRace(scoringRace, weights);
    if (core.length) ranked.set(keyOf(row), { row, race, ranked: rankLive(race, core, index, false, weights.modelWeights), winners });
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

function formFactor(ranked) {
  const formOf = (horse) => (Number.isFinite(horse?.features?.form) ? horse.features.form : null);
  const known = ranked.map(formOf).filter((value) => value !== null);
  const mean = known.reduce((sum, value) => sum + value, 0) / (known.length || 1);
  return (horse) => (formOf(horse) === null ? 1 : Math.exp(-FOREIGN_FORM.rate * (formOf(horse) - mean)));
}

// Tek ayak canlı AGF ile belirlenir ve düzeltilmez; yoksa kaos eşiği kayıp tek kararını değiştirirdi.
function correctForm(picks, legs, options) {
  const { soft } = ladder.build(picks, options);
  return picks.map((pick, index) => {
    if (soft[index] === 1) return pick;
    const factor = formFactor(legs[index].ranked);
    return { ...pick, ranked: pick.ranked.map((unit) => (Number.isFinite(unit.agf) ? { ...unit, agf: unit.agf * factor(unit) } : unit)) };
  });
}

// Kupondan bağımsız ve daha duyarlı ölçü: düzeltme, kazanan ata AGF'den yüksek pay veriyor mu? log(yeni pay / AGF payı)
function formSignal(ranked, winners) {
  const factor = formFactor(ranked);
  const share = (weightOf) => {
    const total = ranked.reduce((sum, horse) => sum + weightOf(horse), 0);
    return ranked.filter((horse) => winners.includes(numberOf(horse))).reduce((sum, horse) => sum + weightOf(horse), 0) / total;
  };
  const market = (horse) => Math.max(0.3, Number(horse.agf) || 0);
  const gain = Math.log(share((horse) => market(horse) * factor(horse)) / share(market));
  return Number.isFinite(gain) ? gain : null;
}

const agfOf = (horse) => Number(horse.agf) || 0;
const secondsOf = (horse) => timeEstimate.parseTimeToSeconds(horse.bestTime);
const runnersOf = (race) => race.horses.filter((horse) => !horse.scratched);
const favoriteOf = (field) => field.reduce((best, horse) => (best && agfOf(best) >= agfOf(horse) ? best : horse), null);
const fastestOf = (field) => Math.min(...field.map((horse) => secondsOf(horse) || Infinity));

// Maiden koşunun AGF favorisi: { number, share, trap }. `share` koşan atlar içindeki AGF payı. Ölçüye girmeyen koşuda null.
function maidenFavorite(race) {
  if (!/maiden/i.test(String(race.raceType || ''))) return null;
  const field = runnersOf(race);
  const favorite = favoriteOf(field);
  if (!favorite || agfOf(favorite) < MAIDEN_NO_SINGLE.minAgf) return null;
  const time = secondsOf(favorite);
  // Yüzde bire yuvarlanır: 77,88 − 76,38 kayan noktada 1,5'in altında kalabiliyor.
  const trap = !time || Math.round((time - fastestOf(field)) * 100) / 100 >= MAIDEN_NO_SINGLE.slowBy;
  return { number: numberOf(favorite), share: agfOf(favorite) / massOf(field), trap };
}

// En iyi dereceli veteranlar: { numbers, share }. En iyi dereceyi iki veteran paylaşırsa ikisi de sayılır. Yoksa null.
function veteransOf(race) {
  const field = runnersOf(race);
  const favorite = favoriteOf(field);
  const fastest = fastestOf(field);
  const list = field.filter((horse) => horse !== favorite && Number(horse.age) >= VETERAN_BEST_TIME.minAge
    && Number(horse.handicapPoints ?? horse.hp) >= VETERAN_BEST_TIME.minHp && secondsOf(horse) === fastest);
  return list.length ? { numbers: list.map(numberOf), share: massOf(list) / massOf(field) } : null;
}

// live-chain.decideSingles'ın "tek değil" kararıyla aynı alanlar.
const NOT_SINGLE = { noSingle: true, singleEligible: false, bankoLocked: false, bankoCandidate: false, riskDonor: false, dominantFavorite: false };
const banMaidenSingles = (picks, legs) => picks.map((pick, index) => (maidenFavorite(legs[index].race)?.trap ? { ...pick, ...NOT_SINGLE } : pick));

// Dağıtım sırası AGF'dir: veteranın AGF'si ikinci atın hemen üstüne çekilir. Tek ayağa dokunulmaz.
function liftVeterans(picks, legs, options) {
  const { soft } = ladder.build(picks, options);
  return picks.map((pick, index) => {
    const veterans = soft[index] === 1 ? null : veteransOf(legs[index].race);
    if (!veterans) return pick;
    const second = pick.ranked.map(agfOf).sort((a, b) => b - a)[1] || 0;
    return { ...pick, ranked: pick.ranked.map((unit) => (veterans.numbers.includes(numberOf(unit)) && agfOf(unit) < second ? { ...unit, agf: second + 0.01 } : unit)) };
  });
}

// Yerli adaylar. `watch`: kupondan bağımsız ölçü için izlenen at(lar) → { group, numbers, share } ya da null.
const DOMESTIC_CANDIDATES = {
  [MAIDEN_NO_SINGLE.name]: {
    rule: MAIDEN_NO_SINGLE, title: 'Maiden tek yasağı', picks: banMaidenSingles,
    watch: (race) => {
      const favorite = maidenFavorite(race);
      return favorite && { group: favorite.trap ? 'derecesiz/yavaş Maiden favorisi' : 'dereceli Maiden favorisi', numbers: [favorite.number], share: favorite.share };
    }
  },
  [VETERAN_BEST_TIME.name]: {
    rule: VETERAN_BEST_TIME, title: 'en iyi dereceli veteran öne', picks: liftVeterans,
    watch: (race) => {
      const veterans = veteransOf(race);
      return veterans && { group: 'en iyi dereceli veteran', ...veterans };
    }
  }
};
const domesticCandidate = (name) => (Object.hasOwn(DOMESTIC_CANDIDATES, name || '') ? DOMESTIC_CANDIDATES[name] : null);

function candidatePicks(candidate, live, pool, options) {
  if (candidate === FOREIGN_FORM.name && pool.foreign) return correctForm(live, pool.legs, options);
  if (!pool.foreign && domesticCandidate(candidate)) return domesticCandidate(candidate).picks(live, pool.legs, options);
  return live;
}

function couponOf(pool, budget, candidate = null) {
  const byRace = new Map(pool.legs.map((leg) => [leg.race, leg.ranked]));
  const built = withBots(() => liveChain.picks(pool.legs.map((leg) => leg.race), { rankOf: (race) => byRace.get(race), foreignOf: () => pool.foreign }));
  if (built.error) return null;
  const options = { mode: 'form', fullFill: true, foreign: pool.foreign };
  const live = pool.foreign ? foreignEngine.applyToPicks(built.openLegs, built.picks, {}) : built.picks;
  const planned = ladder.plan(candidatePicks(candidate, live, pool, options), budget, pool.unit, options);
  return planned.ok ? planned : null;
}

function measure({ pools, races }, candidate = null) {
  const result = { races: {}, budgets: {}, signal: {} };
  for (const race of races) {
    const winners = race.winners();
    if (winners?.length) result.races[race.key] = race.ranked.findIndex((horse) => covers(horse, winners)) + 1;
    if (winners?.length && candidate === FOREIGN_FORM.name) result.signal[race.key] = formSignal(race.ranked, winners);
    const watched = winners?.length ? domesticCandidate(candidate)?.watch(race.race) : null;
    if (watched) result.signal[race.key] = { group: watched.group, share: watched.share, won: watched.numbers.some((number) => winners.includes(number)) };
  }
  for (const budget of BUDGETS) {
    result.budgets[budget] = {};
    for (const pool of pools) {
      const coupon = couponOf(pool, budget, candidate);
      const winners = pool.winners();
      if (!coupon || winners.some((list) => !list?.length)) continue;
      const hit = coupon.picks.map((pick, index) => pick.ranked.slice(0, pick.count).some((unit) => covers(unit, winners[index])));
      const singles = coupon.picks.map((pick, index) => (pick.count === 1 && pick.ranked.length > 1 ? Number(hit[index]) : null)).filter((value) => value !== null);
      const hits = hit.filter(Boolean).length;
      const payout = pool.payout();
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

// Fikstür + fikstürün son gününden sonraki resmî arşiv koşuları (ikramiyesi olmayan altılı geri dönüşe girmez).
function domesticData(extraRows = []) {
  const data = read('domestic-rows.json.gz');
  const last = data.rows.reduce((day, row) => (row.race_date > day ? row.race_date : day), '');
  return { ...data, rows: [...data.rows, ...extraRows.filter((row) => row.race_date > last)] };
}

function runWorkouts({ records, extraRows = [], attach, shard: [part, parts] = [0, 1] }) {
  const workoutsOf = workoutIndex(records);
  const covered = (date, city) => Number(date.slice(-2)) % parts === part && workoutsOf(date, city).length > 0;
  return measure(domesticPools(domesticData(extraRows), '', covered, undefined, attach ? workoutsOf : null));
}

function run(options = {}) {
  // Her işçi kendi süreç belleğinde çalışır; anahtar canlı uygulamaya sızmaz.
  if (options.formTenth) globalThis.RACE_FORM_TENTH = true;
  if (options.workouts) return runWorkouts({ ...options.workouts, shard: options.shard });
  const scope = options.scope || 'foreign';
  const [part, parts] = options.shard || [0, 1];
  const excluded = new Set(options.exclude || []);
  const data = scope === 'foreign'
    ? foreignPools((options.cards || read('foreign-cards.json.gz')).filter((card, index) => card.date >= (options.from || '') && index % parts === part && !excluded.has(card.date)), options.step || 1, options.weights)
    : domesticPools(options.domestic || read('domestic-rows.json.gz'), options.from || '', (date) => Number(date.slice(-2)) % parts === part && !excluded.has(date), options.weights);
  // Aday, canlı kuponla aynı sıralamadan ölçülür: `live` aynı kartların bugünkü kuponudur.
  return options.candidate ? { ...measure(data, options.candidate), live: measure(data) } : measure(data);
}

// Aynı ölçüm, kartlar süreçlere bölünerek. Kartlar birbirinden bağımsızdır; sonuç birebir aynıdır.
async function runParallel(options = {}) {
  const parts = Math.max(1, Math.min(4, os.availableParallelism()));
  const results = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { ...options, shard: [part, parts] } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  const merge = (items) => items.reduce((all, item) => {
    Object.assign(all.races, item.races);
    Object.assign(all.signal, item.signal);
    for (const budget of BUDGETS) all.budgets[budget] = { ...all.budgets[budget], ...item.budgets[budget] };
    return all;
  }, { races: {}, budgets: {}, signal: {} });
  return options.candidate ? { ...merge(results), live: merge(results.map((item) => item.live)) } : merge(results);
}

function baselineOf(scope) {
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'fixtures', 'blind', 'baseline-v349.json.gz'))))[scope];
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

// Aynı kartlar: canlı kupon → form düzeltmeli kupon. `cards` verilmezse fikstür ölçülür.
async function formGate(cards) {
  const measured = await runParallel({ scope: 'foreign', candidate: FOREIGN_FORM.name, ...(cards ? { cards } : {}) });
  const report = compare(measured, measured.live);
  const gains = Object.values(measured.signal).filter((value) => value !== null);
  const mean = gains.reduce((sum, value) => sum + value, 0) / (gains.length || 1);
  const deviation = Math.sqrt(gains.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, gains.length - 1));
  const signal = { races: gains.length, mean, z: deviation ? mean / (deviation / Math.sqrt(gains.length)) : 0 };
  return { report, signal, enough: report.budgets[300].pools >= MIN_POOLS, ...decideProven(report, 'foreign') };
}

async function formMain() {
  // Tembel yükleme: normal kör test ağa çıkmaz.
  const { loadForeignCards } = require('./foreign-cards');
  const print = (title, { report, signal }) => {
    console.log(`${title}\nCanlı → form düzeltmesi · ${format('foreign', report)}`);
    console.log(`  form sinyali · ${signal.races} koşu · kazananın payı koşu başına ${signal.mean >= 0 ? '+' : ''}${(signal.mean * 100).toFixed(2)} (log ×100) · z ${signal.z.toFixed(2)}`);
  };
  print('ESKİ DÖNEM: katsayı buradan öğrenildi, kanıt değildir', await formGate());
  const to = require('../lib/race-dates').todayInTurkey(new Date());
  if (to < FOREIGN_FORM.from) { console.log(`YENİ VERİ YOK: sınama ${FOREIGN_FORM.from} yarışlarıyla başlar.`); return; }
  const venues = [...new Set(read('foreign-cards.json.gz').map((card) => card.venue))];
  const { cards, failed, waiting } = await loadForeignCards({ from: FOREIGN_FORM.from, to, venues });
  console.log(`Yeni yabancı kart: ${cards.length} · sonucu henüz yok ${waiting.length} · okunamayan ${failed.length} (${FOREIGN_FORM.from} – ${to}; eski dönemdeki ${venues.length} hipodrom aranır)`);
  if (failed.length) { console.log(`ÖLÇÜM EKSİK, karar verilmez. İlk hata: ${failed[0]}`); process.exitCode = 1; return; }
  if (!cards.length) { console.log('YENİ VERİ YOK.'); return; }
  const result = await formGate(cards);
  print('YENİ DÖNEM: formülün hiç görmediği yarışlar', result);
  if (!result.enough) { console.log(`VERİ YETERSİZ: ${result.report.budgets[300].pools}/${MIN_POOLS} altılı; bu sayılarla karar verilmez.`); return; }
  console.log(result.passed ? 'GEÇTİ: canlıya almak için kullanıcı onayı gerekir.' : `KALDI: ${result.reasons.join(' · ')}`);
  if (!result.passed) process.exitCode = 1;
}

// Aynı koşular: canlı kupon → yerli aday. `domestic` verilmezse fikstür ölçülür.
async function domesticGate(candidate, { domestic, from = '' } = {}) {
  const measured = await runParallel({ scope: 'domestic', candidate, from, ...(domestic ? { domestic } : {}) });
  const report = compare(measured, measured.live);
  const signal = {};
  for (const { group, share, won } of Object.values(measured.signal)) {
    const item = signal[group] ||= { races: 0, won: 0, expected: 0 };
    item.races += 1;
    item.won += Number(won);
    item.expected += share;
  }
  return { report, signal, enough: report.budgets[300].pools >= MIN_POOLS, ...decideProven(report) };
}

async function domesticMain({ rule, title }) {
  // Tembel yükleme: normal kör test ağa çıkmaz.
  const { loadDomesticMeetings } = require('./domestic-meetings');
  const { fillDamSires } = require('../import-tjk-history');
  const { shiftDate, todayInTurkey } = require('../lib/race-dates');
  const print = (heading, { report, signal }) => {
    console.log(`${heading}\nCanlı → ${title} · ${format('domestic', report)}`);
    for (const group of Object.keys(signal).sort()) console.log(`  ${group}: ${signal[group].races} koşuda ${signal[group].won} kazandı (AGF payına göre ${signal[group].expected.toFixed(1)})`);
  };
  print('ESKİ DÖNEM: fikir buradan çıktı, kanıt değildir', await domesticGate(rule.name));
  const to = todayInTurkey(new Date());
  if (to < rule.from) { console.log(`YENİ VERİ YOK: sınama ${rule.from} yarışlarıyla başlar.`); return; }
  // Fikstürün bittiği günle `from` arası yalnız at geçmişi için alınır, ölçülmez.
  const past = domesticData();
  const start = shiftDate(past.rows.reduce((day, row) => (row.race_date > day ? row.race_date : day), ''), 1);
  const { data, failed, waiting } = await loadDomesticMeetings({ from: start, to });
  const fresh = new Set(data.rows.filter((row) => row.race_date >= rule.from).map((row) => `${row.race_date}|${row.city}`));
  console.log(`Yeni yerli toplantı: ${fresh.size} · sonucu yok ya da eksik ${waiting.length} · okunamayan ${failed.length} (${rule.from} – ${to})`);
  if (failed.length) { console.log(`ÖLÇÜM EKSİK, karar verilmez. İlk hata: ${failed[0]}`); process.exitCode = 1; return; }
  if (!fresh.size) { console.log('YENİ VERİ YOK.'); return; }
  fillDamSires(data.rows, past.rows);
  const domestic = { rows: [...past.rows, ...data.rows], payouts: { ...past.payouts, ...data.payouts }, apprentices: data.apprentices };
  const result = await domesticGate(rule.name, { domestic, from: rule.from });
  print('YENİ DÖNEM: kuralın hiç görmediği yarışlar', result);
  if (!result.enough) { console.log(`VERİ YETERSİZ: ${result.report.budgets[300].pools}/${MIN_POOLS} altılı; bu sayılarla karar verilmez.`); return; }
  console.log(result.passed ? 'GEÇTİ: canlıya almak için kullanıcı onayı gerekir.' : `KALDI: ${result.reasons.join(' · ')}`);
  if (!result.passed) process.exitCode = 1;
}

// Doğru okuma ile bugünkü puan yolu, aynı kartlarda. Kural: 6/6, 5/6+ ve tek isabeti düşerse alınmaz.
async function tenthMain() {
  const drops = [];
  for (const scope of ['domestic', 'foreign']) {
    const live = await runParallel({ scope });
    const report = compare(await runParallel({ scope, formTenth: true }), live);
    console.log(`Canlı → 0 hanesi 10. sayılır · ${format(scope, report)}`);
    for (const budget of BUDGETS) {
      const { old, now } = report.budgets[budget];
      for (const [key, label] of [['hit6', '6/6'], ['hit5', '5/6+'], ['singleHits', 'tek']]) {
        if (now[key] < old[key]) drops.push(`${scope} ${budget} TL ${label} ${old[key]} → ${now[key]}`);
      }
    }
  }
  console.log(drops.length ? `KALDI: ${drops.join(' · ')}` : 'GEÇTİ: canlıya almak için kullanıcı onayı gerekir.');
  if (drops.length) process.exitCode = 1;
}

async function main() {
  const arg = (name, fallback = '') => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  if (arg('candidate') === FOREIGN_FORM.name) return formMain();
  if (arg('candidate') === 'form-tenth') return tenthMain();
  if (domesticCandidate(arg('candidate'))) return domesticMain(domesticCandidate(arg('candidate')));
  if (arg('candidate')) throw new Error(`Bilinmeyen aday: ${arg('candidate')}. Tanımlı adaylar: ${[FOREIGN_FORM.name, 'form-tenth', ...Object.keys(DOMESTIC_CANDIDATES)].join(', ')}`);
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

module.exports = { BUDGETS, foreignPools, domesticPools, measure, compare, run, runParallel, baselineOf, format, candidateFrom, decide, writeApproval, workoutIndex, attachWorkouts, workoutGate, decideProven, FOREIGN_FORM, couponOf, formSignal, formGate, MAIDEN_NO_SINGLE, maidenFavorite, VETERAN_BEST_TIME, veteransOf, domesticGate };
