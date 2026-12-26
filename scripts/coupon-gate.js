#!/usr/bin/env node
// Coupon gate: blind, chronological out-of-sample check of coupon policies on the committed archive.
//
// The repository rule is that a coupon change is never promoted on an in-sample gain. This gate
// hides every post-race field, proves the masking, then compares the live planner against the
// candidate orderings on the SAME legs and budget, with a train/test split and exact McNemar.
// It never changes a weight or a plan; it only answers "does the difference generalize?".
//
// The `live` line is the chain the app really runs: lib/live-chain.js (all robot layers, v309
// included) + lib/coupon-ladder.js. `core` keeps the same coupon ladder on the bare scoring core.
//
// Usage: npm run coupon:gate [-- --json] [--budget=300] [--unit=1.25] [--limit=N]
const path = require('node:path');
globalThis.RaceScoring = require('../scoring');
globalThis.RaceContextPerformance = require('../lib/race-context');
const { analyzeRace } = globalThis.RaceScoring;
const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');
const { normalizeArchiveRows } = require('../lib/archive-normalization');
const { selectionUnits } = require('../lib/ekuri');
const coupon = require('../lib/coupon-optimizer');
const pipeline = require('../lib/pipeline');
const protection = require('../lib/coupon-protection');
const liveChain = require('../lib/live-chain');
const ladder = require('../lib/coupon-ladder');
const v309 = require('../lib/v309-engine');
const jockeyPair = require('../lib/jockey-pair');
const { loadBacktestRows } = require('../lib/archive-file');
const archiveNumbering = require('../lib/archive-numbering');

const POST_RACE_HORSE_FIELDS = ['time', 'margin', 'marginLengths', 'finishPosition', 'speed', 'basicSpeed', 'speedRating'];
const POLICIES = ['live', 'core', 'union', 'market', 'break'];
// Canlı zincir tam satırla da çalıştırılıp maskeli sonuçla kıyaslanır; süre için her beşinci koşuda.
const CHAIN_LEAK_STEP = 5;
// Kıyas satırı: 'break' artık eski planlayıcıyı ölçer (canlı akış tek dağıtıcıya bağlı).
const POLICY_LABELS = { live: 'live (canlı zincir)', core: 'core (yalnız çekirdek)', union: 'union', market: 'market', break: 'break (eski planlayıcı · kıyas)' };

function argValue(name, fallback = null) {
  const hit = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

// Exact two-sided binomial p for McNemar (b wins for X, c wins for Y).
function mcnemarExact(b, c) {
  const n = b + c;
  if (!n) return 1;
  const logChoose = (n, k) => {
    let sum = 0;
    for (let i = 1; i <= k; i += 1) sum += Math.log(n - k + i) - Math.log(i);
    return sum;
  };
  const k = Math.min(b, c);
  let tail = 0;
  for (let i = 0; i <= k; i += 1) tail += Math.exp(logChoose(n, i) - n * Math.LN2);
  return Math.min(1, 2 * tail);
}

function maskRow(row) {
  const program = row.program || {};
  const runners = (Array.isArray(program.runners) ? program.runners : []).map((horse) => {
    const masked = { ...horse };
    for (const field of POST_RACE_HORSE_FIELDS) delete masked[field];
    return masked;
  });
  return { ...row, program: { ...program, runners }, results: undefined };
}

function winnerNumber(row) {
  const finishers = Array.isArray(row.results?.runners) ? row.results.runners : [];
  const winner = finishers.find((horse) => Number(horse.finishPosition) === 1);
  if (!winner) return null;
  const number = Number(winner.horseNumber ?? winner.no);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

const horseKey = (horse) => Number(horse.number ?? horse.horseNumber ?? horse.no);

function unitCoversWinner(unit, winner) {
  if (!unit) return false;
  if (horseKey(unit) === Number(winner)) return true;
  return Array.isArray(unit.members) && unit.members.some((member) => horseKey(member) === Number(winner));
}

function pct(hit, total) {
  return total ? Math.round((hit / total) * 10000) / 100 : null;
}

function poolWindows(rows) {
  const byMeeting = new Map();
  for (const row of rows) {
    const key = `${row.race_date}|${row.city}`;
    if (!byMeeting.has(key)) byMeeting.set(key, []);
    byMeeting.get(key).push(row);
  }
  const windows = [];
  for (const races of byMeeting.values()) {
    races.sort((a, b) => Number(a.race_no) - Number(b.race_no));
    if (races.length < 6) continue;
    const add = (slice) => {
      if (slice.length === 6 && new Set(slice.map((race) => Number(race.race_no))).size === 6) {
        const signature = slice.map((race) => `${race.race_date}:${race.city}:${race.race_no}`).join('|');
        if (!windows.some((window) => window.signature === signature)) windows.push({ signature, date: slice[0].race_date, races: slice });
      }
    };
    add(races.slice(0, 6));
    add(races.slice(-6));
  }
  return windows;
}

function orderUnits(units, kind) {
  if (kind === 'market') {
    return [...units].sort((a, b) => Number(b.agf || 0) - Number(a.agf || 0) || Number(b.score || 0) - Number(a.score || 0));
  }
  if (kind === 'union') return coupon.buildMarketModelUnion(units).ranked;
  return [...units].sort((a, b) => Number(b.score) - Number(a.score) || Number(b.modelShare) - Number(a.modelShare));
}

function buildPick(race, units, kind) {
  const ranked = orderUnits(units, kind);
  const program = race.program || {};
  return {
    no: Number(race.race_no),
    ranked,
    singleEligible: coupon.isValidatedSingle(ranked),
    distance: Number(program.distance) || 0,
    surface: program.surface || ''
  };
}

// Uygulamadaki `scoreRace` ile aynı sıra: çekirdek → robot katmanları → son puan.
function liveRanking(row, indexes, layers) {
  const { scoringRace, raceDate } = buildScoringRace(row, indexes);
  scoringRace.horses = scoringRace.horses.map((horse) => ({ ...horse, jockeyPairFit: jockeyPair.record(layers.jockeyPairs, horse, raceDate)?.fitScore ?? null }));
  const program = row.program || {};
  const race = {
    ...scoringRace,
    no: Number(row.race_no),
    date: String(row.race_date).slice(0, 10),
    city: row.city,
    countryCode: program.countryCode || 'TR',
    raceType: program.raceType || program.title || '',
    type: program.raceCategory || program.raceType || '',
    trackCondition: program.trackCondition,
    formKnown: (program.runners || []).some((horse) => String(horse.form || '').trim())
  };
  const ranked = analyzeRace(scoringRace);
  if (!ranked.length) return { race, core: ranked, live: ranked };
  const live = withBots(() => liveChain.rank(race, ranked, {
    v309Stage: (target, list) => v309.orchestrateRace({ horses: list, race: target, index: layers.v309, config: v309.configFor('v309.1') }).horses
  }).ranked);
  return { race, core: ranked, live };
}

// Mikro robotlar tarayıcıda bu bayrakla çalışır; bayrak kapı dışına sızmasın diye geri alınır.
function withBots(run) {
  const previous = globalThis.RACE_BOTS_ENABLED;
  globalThis.RACE_BOTS_ENABLED = true;
  try { return run(); } finally { globalThis.RACE_BOTS_ENABLED = previous; }
}

function scoreArchive(rows) {
  const indexes = createArchiveIndexes(rows);
  const layers = { v309: v309.buildIndex(rows), jockeyPairs: jockeyPair.createIndex(rows) };
  const scored = [];
  let leakage = 0;
  let omitted = 0;
  for (const row of rows) {
    const winner = winnerNumber(row);
    if (winner === null) { omitted += 1; continue; }
    const { race, core: masked, live } = liveRanking(maskRow(row), indexes, layers);
    if (!masked.length) { omitted += 1; continue; }
    const signature = (list) => list.map((horse) => `${horseKey(horse)}:${horse.score}`).join(',');
    const checkChain = scored.length % CHAIN_LEAK_STEP === 0;
    const full = checkChain ? liveRanking(row, indexes, layers) : null;
    if (full && (signature(masked) !== signature(full.core) || signature(live) !== signature(full.live))) leakage += 1;
    scored.push({ row, race, live, scores: masked, winner });
  }
  return { scored, leakage, omitted };
}

// Eski planlayıcı (kıyas satırı). Canlı akışta çağrılmaz; pipeline.planCoupon artık
// coupon-protection.planCoupon'a delege eder.
function legacyBreakPlan(picks, budget, unit) {
  const plan = coupon.getBreakPlan(picks, budget, unit);
  if (!plan || plan.error) return { ok: false, error: plan?.error || 'eski planlayıcı plan üretemedi' };
  return { ok: true, plan };
}

function collectPools(scored, budget, unit) {
  const byKey = new Map(scored.map((entry) => [`${entry.row.race_date}|${entry.row.city}|${entry.row.race_no}`, entry]));
  const pools = [];
  for (const window of poolWindows(scored.map((entry) => entry.row))) {
    const entries = window.races.map((race) => byKey.get(`${race.race_date}|${race.city}|${race.race_no}`));
    if (entries.some((entry) => !entry)) continue;
    const units = entries.map((entry) => selectionUnits(entry.scores));
    const winners = entries.map((entry) => entry.winner);
    const chainPicks = (key) => withBots(() => liveChain.picks(entries.map((entry) => entry.race), {
      rankOf: (race) => entries.find((entry) => entry.race === race)[key]
    }).picks);
    const livePicks = chainPicks('live');
    const corePicks = chainPicks('scores');
    const unionPicks = entries.map((entry, index) => buildPick(entry.row, units[index], 'union'));
    const marketPicks = entries.map((entry, index) => buildPick(entry.row, units[index], 'market'));
    const breakPicks = pipeline.legsToPicks(entries.map((entry, index) => pipeline.buildCouponLeg(
      { no: Number(window.races[index].race_no) },
      units[index],
      { foreignContext: false }
    )));
    const results = {
      live: ladder.plan(livePicks, budget, unit, { mode: 'form', fullFill: true }),
      core: ladder.plan(corePicks, budget, unit, { mode: 'form', fullFill: true }),
      union: protection.planProtected(unionPicks, budget, unit, {}),
      market: protection.planProtected(marketPicks, budget, unit, {}),
      // ESKİ PLANLAYICI (KIYAS): canlı akış artık coupon-protection.planCoupon kullanır; bu satır
      // yalnız kıyas için eski kırılma planını ölçer (getBreakPlan doğrudan çağrılır).
      break: legacyBreakPlan(breakPicks, budget, unit)
    };
    const picksBy = { live: results.live.picks || livePicks, core: results.core.picks || corePicks, union: unionPicks, market: marketPicks, break: breakPicks };
    const outcome = { date: window.date, hits: {} };
    for (const policy of POLICIES) {
      const result = results[policy];
      if (!result || !result.ok) { outcome.hits[policy] = null; continue; }
      let hits = 0;
      result.plan.counts.forEach((count, index) => {
        const selected = picksBy[policy][index].ranked.slice(0, count);
        if (selected.some((unitHorse) => unitCoversWinner(unitHorse, winners[index]))) hits += 1;
      });
      outcome.hits[policy] = hits;
    }
    pools.push(outcome);
  }
  return pools;
}

function summarize(pools) {
  const summary = {};
  for (const policy of POLICIES) {
    const usable = pools.filter((pool) => pool.hits[policy] !== null);
    const hit6 = usable.filter((pool) => pool.hits[policy] === 6).length;
    const hit5 = usable.filter((pool) => pool.hits[policy] >= 5).length;
    const hit4 = usable.filter((pool) => pool.hits[policy] >= 4).length;
    summary[policy] = {
      pools: usable.length,
      hit6,
      rate6: pct(hit6, usable.length),
      hit5plus: hit5,
      rate5: pct(hit5, usable.length),
      hit4plus: hit4,
      rate4: pct(hit4, usable.length)
    };
  }
  return summary;
}

function paired(pools, challenger, baseline, threshold) {
  let challengerOnly = 0;
  let baselineOnly = 0;
  let usable = 0;
  for (const pool of pools) {
    const a = pool.hits[challenger];
    const b = pool.hits[baseline];
    if (a === null || b === null) continue;
    usable += 1;
    const aHit = a >= threshold;
    const bHit = b >= threshold;
    if (aHit && !bHit) challengerOnly += 1;
    else if (!aHit && bHit) baselineOnly += 1;
  }
  return { pools: usable, challengerOnly, baselineOnly, p: Number(mcnemarExact(challengerOnly, baselineOnly).toFixed(4)) };
}

// A candidate is only "ready" when it beats the live planner in the TEST half with a paired
// p < 0,05 AND a strictly higher rate. In-sample gains never qualify.
function isCandidateReady(testSummary, testPaired) {
  if (!testSummary || !testPaired) return false;
  const live = testSummary.live;
  return ['core', 'union', 'market', 'break'].some((policy) => {
    const candidate = testSummary[policy];
    const prefix = policy === 'break' ? 'break' : policy;
    const wins5 = testPaired[`${prefix}_vs_live_5`];
    const wins4 = testPaired[`${prefix}_vs_live_4`];
    const better5 = Number.isFinite(candidate?.rate5) && Number.isFinite(live?.rate5) && candidate.rate5 > live.rate5 && wins5 && wins5.p < 0.05;
    const better4 = Number.isFinite(candidate?.rate4) && Number.isFinite(live?.rate4) && candidate.rate4 > live.rate4 && wins4 && wins4.p < 0.05;
    return better5 || better4;
  });
}

function evaluate(options = {}) {
  const budget = Number.isFinite(Number(options.budget)) && Number(options.budget) > 0 ? Number(options.budget) : 300;
  const unit = Number.isFinite(Number(options.unit)) && Number(options.unit) > 0 ? Number(options.unit) : 1.25;
  const limit = Number.isFinite(Number(options.limit)) && Number(options.limit) > 0 ? Number(options.limit) : 0;
  const rawRows = options.rows || loadBacktestRows({ scope: 'domestic', limit: limit || undefined });
  if (!rawRows) throw new Error('Arşiv dosyası tam değil (meta.complete !== true); kupon kapısı çalıştırılamaz.');
  const rows = normalizeArchiveRows(rawRows).filter((row) => Array.isArray(row.program?.runners) && row.program.runners.length >= 2);
  for (const row of rows) archiveNumbering.repairFinishOrder(row);
  const { scored, leakage, omitted } = scoreArchive(rows);
  const pools = collectPools(scored, budget, unit);
  const dates = [...new Set(pools.map((pool) => pool.date))].sort();
  const cut = dates.length >= 2 ? dates[Math.floor(dates.length / 2)] : null;
  const train = cut ? pools.filter((pool) => pool.date < cut) : [];
  const test = cut ? pools.filter((pool) => pool.date >= cut) : [];
  const candidateStats = (subset) => {
    const live = summarize(subset).live;
    const stats = {};
    for (const policy of ['core', 'union', 'market', 'break']) {
      const summary = summarize(subset)[policy];
      stats[policy] = {
        rate4: summary.rate4,
        rate5: summary.rate5,
        rate6: summary.rate6,
        delta4: Number.isFinite(summary.rate4) && Number.isFinite(live.rate4) ? Math.round((summary.rate4 - live.rate4) * 100) / 100 : null,
        delta5: Number.isFinite(summary.rate5) && Number.isFinite(live.rate5) ? Math.round((summary.rate5 - live.rate5) * 100) / 100 : null,
        delta6: Number.isFinite(summary.rate6) && Number.isFinite(live.rate6) ? Math.round((summary.rate6 - live.rate6) * 100) / 100 : null
      };
    }
    return stats;
  };
  const testPaired = cut ? {
    core_vs_live_4: paired(test, 'core', 'live', 4),
    core_vs_live_5: paired(test, 'core', 'live', 5),
    union_vs_live_4: paired(test, 'union', 'live', 4),
    union_vs_live_5: paired(test, 'union', 'live', 5),
    market_vs_live_5: paired(test, 'market', 'live', 5),
    break_vs_live_5: paired(test, 'break', 'live', 5),
    break_vs_live_4: paired(test, 'break', 'live', 4)
  } : null;
  const testSummary = cut ? summarize(test) : null;
  const ready = isCandidateReady(testSummary, testPaired);
  return {
    archive: { rows: rows.length, scoredRaces: scored.length, omitted, pools: pools.length, budget, unit, from: dates[0] || null, to: dates.at(-1) || null },
    masking: { leakageMismatches: leakage, verified: leakage === 0 },
    split: { cut, trainPools: train.length, testPools: test.length },
    all: summarize(pools),
    test: testSummary,
    candidateVsLiveTest: cut ? candidateStats(test) : null,
    pairedTest: testPaired,
    verdict: {
      candidateReady: ready,
      note: ready
        ? 'Bir aday test yarısında canlıyı anlamlı geçiyor (p<0,05): incelemeye alınabilir; yine de walk-forward ve dondurulmuş çekirdek onayı gerekir.'
        : 'Hiçbir aday test yarısında canlıyı anlamlı geçmiyor: değişiklik gerekçesiz. Tüm arşivdeki fark dış örnekleme taşınmıyor.'
    }
  };
}

function format(report) {
  const line = (label, value) => `${label.padEnd(26, ' ')} ${String(value).padStart(9, ' ')}`;
  const rows = [];
  rows.push(`Arşiv: ${report.archive.scoredRaces} koşu · ${report.archive.pools} havuz · ${report.archive.from} → ${report.archive.to}`);
  rows.push(`Gizleme doğrulaması: ${report.masking.verified ? 'GEÇTİ' : 'BAŞARISIZ'} (${report.masking.leakageMismatches} sızıntı farkı)`);
  rows.push(`Bölme: ${report.split.cut || '—'} · eğitim ${report.split.trainPools} · test ${report.split.testPools} havuz`);
  rows.push('');
  rows.push(line('TÜM ARŞİV', '4/6+ · 5/6+ · 6/6 %'));
  for (const policy of POLICIES) {
    const s = report.all[policy];
    rows.push(line(POLICY_LABELS[policy] || policy, `${s.rate4} · ${s.rate5} · ${s.rate6}`));
  }
  if (report.test) {
    rows.push('');
    rows.push(line('TEST (dış örneklem)', '4/6+ · 5/6+ · 6/6 %'));
    for (const policy of POLICIES) {
      const s = report.test[policy];
      rows.push(line(POLICY_LABELS[policy] || policy, `${s.rate4} · ${s.rate5} · ${s.rate6}`));
    }
    const p = report.pairedTest;
    rows.push(`Eşleşmiş test: union-vs-live 5/6+ p=${p.union_vs_live_5.p} · market-vs-live 5/6+ p=${p.market_vs_live_5.p} · break-vs-live 5/6+ p=${p.break_vs_live_5.p}`);
  }
  rows.push('');
  rows.push(report.verdict.candidateReady ? 'SONUÇ: ADAY HAZIR (test yarısında anlamlı).' : 'SONUÇ: DEĞİŞİKLİK GEREKÇESİZ; in-sample fark dış örnekleme taşınmıyor.');
  return rows.join('\n');
}

if (require.main === module) {
  try {
    const report = evaluate({
      budget: argValue('budget', 300),
      unit: argValue('unit', 1.25),
      limit: argValue('limit', 0)
    });
    if (process.argv.includes('--json')) {
      const target = argValue('out', path.join(__dirname, '..', 'tmp', 'coupon-gate.json'));
      require('node:fs').mkdirSync(path.dirname(target), { recursive: true });
      require('node:fs').writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`);
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(format(report));
    }
    if (!report.masking.verified) process.exit(1);
  } catch (error) {
    console.error(error?.message || String(error));
    process.exit(1);
  }
}

module.exports = { evaluate, isCandidateReady, mcnemarExact, format, poolWindows, summarize };
