// v339.0 — ASTRA KÖR TESTİ (BLIND BACKTEST).
//
// Arşivdeki GERÇEK tamamlanmış yarışlardan örnek koşular seçer, **kazanan ve tüm yarış sonu
// alanlarını gizler**, koşuyu hem yerel uzman kopyasına (`localAstraCore`) hem — istenirse —
// canlı `gpt-6.3-astra` ucuna analiz ettirir; sonra gizlenen gerçek sonuçla kıyaslar.
//
//   node scripts/astra-blind-backtest.js [--sample=120] [--live=0] [--json]
//        [--endpoint=https://yaris-robotu.vercel.app/api/astra-orchestrator]
//
// Ölçülenler (hepsi gizli sonuca karşı):
//   * model taban: top-1 / top-3 isabet (referans),
//   * favori tuzağı: işaretli favorilerin GERÇEK kazanma oranı vs işaretsiz favoriler (lift),
//   * sürpriz radarı: 5.-10. sırada kalıp kazanan atların ne kadarı yakalandı (kapsama) ve
//     işaretlenen adayların isabet oranı (kesinlik),
//   * karar kalibrasyonu: `onay/dikkat/riskli` gruplarında favori kazanma oranı.
//
// SIZINTI KANITI: her koşu maskelenmiş ve tam satırla iki kez puanlanır; sıralama birebir aynı
// değilse test DURUR (uydurma/kaçak veri yok).
const fs = require('node:fs');
const path = require('node:path');

const scoring = require('../scoring');
const astra = require('../lib/astra-orchestrator.js');
const core = require('../lib/local-astra-core.js');
const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');
const { loadArchiveRows } = require('../lib/archive-file.js');

const POST_RACE_HORSE_FIELDS = ['time', 'margin', 'marginLengths', 'finishPosition', 'speed', 'basicSpeed', 'speedRating'];

function parseArgs(argv) {
  const options = { sample: 120, live: 0, json: false, endpoint: 'https://yaris-robotu.vercel.app/api/astra-orchestrator', unit: 1.25 };
  for (const arg of argv) {
    if (arg === '--json') options.json = true;
    else if (arg.startsWith('--sample=')) options.sample = Math.max(6, Number(arg.slice(9)) || 120);
    else if (arg.startsWith('--live=')) options.live = Math.max(0, Number(arg.slice(7)) || 0);
    else if (arg.startsWith('--unit=')) options.unit = Number(arg.slice(7)) || 1.25;
    else if (arg.startsWith('--endpoint=')) options.endpoint = arg.slice(11);
  }
  return options;
}

// Yarış sonu bilgisini siler: kazanan, derece, fark, bitiş sırası ve kapanış oranı görünmez.
function maskRow(row) {
  const program = row.program || {};
  const runners = (Array.isArray(program.runners) ? program.runners : []).map((horse) => {
    const masked = { ...horse };
    for (const field of POST_RACE_HORSE_FIELDS) delete masked[field];
    delete masked.odds;
    delete masked.oddsPrevious;
    delete masked.agfPrevious;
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

function horseNumber(horse) {
  return Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
}

function poolWindows(rows) {
  const byMeeting = new Map();
  for (const row of rows) {
    const key = `${row.race_date || row.raceDate}|${row.city}`;
    if (!byMeeting.has(key)) byMeeting.set(key, []);
    byMeeting.get(key).push(row);
  }
  const windows = [];
  for (const races of byMeeting.values()) {
    races.sort((a, b) => Number(a.race_no ?? a.raceNo) - Number(b.race_no ?? b.raceNo));
    if (races.length < 6) continue;
    const push = (slice) => {
      if (slice.length !== 6) return;
      const signature = slice.map((race) => `${race.race_date}:${race.city}:${race.race_no}`).join('|');
      if (!windows.some((window) => window.signature === signature)) windows.push({ signature, races: slice });
    };
    push(races.slice(0, 6));
    push(races.slice(-6));
  }
  return windows.sort((a, b) => a.signature.localeCompare(b.signature));
}

function ratio(part, total) {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : null;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const rows = loadArchiveRows().filter((row) => row && row.program && Array.isArray(row.program.runners) && row.results);
  const allWindows = poolWindows(rows);
  // ZAMAN YAYILIMI: ilk N havuzu almak tüm örneklemi arşivin ilk günlerine sıkıştırır; o günlerde
  // geçmiş start (dolayısıyla gerçek timePace) olmadığı için tempo matrisi hep "veri-yetersiz"
  // çıkardı. Havuzlar tüm arşive eşit aralıkla yayılır (deterministik: sabit adım).
  const wanted = Math.max(1, Math.ceil(options.sample / 6));
  const step = Math.max(1, Math.floor(allWindows.length / wanted));
  const windows = [];
  for (let index = 0; index < allWindows.length && windows.length < wanted; index += step) windows.push(allWindows[index]);
  if (!windows.length) throw new Error('Kör test için tamamlanmış 6 ayaklı havuz bulunamadı.');
  const indexes = createArchiveIndexes(rows);

  const leakage = { checked: 0, mismatches: [] };
  const raceStats = [];
  const trapOutcomes = [];
  const sleeperOutcomes = [];
  let bandHorses = 0;
  let bandWinners = 0;
  const verdictBuckets = new Map();
  const pools = [];

  for (const window of windows) {
    const legs = [];
    const rankedByRace = [];
    let poolUsable = true;
    for (const row of window.races) {
      const winner = winnerNumber(row);
      if (!winner) { poolUsable = false; break; }
      const { scoringRace } = buildScoringRace(row, indexes);
      const ranked = scoring.analyzeRace(scoringRace);
      if (!Array.isArray(ranked) || ranked.length < 3) { poolUsable = false; break; }
      // SIZINTI KANITI: maskeli satır aynı sıralamayı vermek zorunda.
      const { scoringRace: maskedRace } = buildScoringRace(maskRow(row), indexes);
      const maskedRanked = scoring.analyzeRace(maskedRace);
      const full = ranked.map(horseNumber).join(',');
      const masked = maskedRanked.map(horseNumber).join(',');
      leakage.checked += 1;
      if (full !== masked) leakage.mismatches.push(`${row.race_date} ${row.city} ${row.race_no}`);
      const rank = ranked.findIndex((horse) => horseNumber(horse) === winner) + 1;
      legs.push({ row, ranked, winner, rank });
      rankedByRace.push(ranked);
    }
    if (!poolUsable) continue;
    const races = legs.map((leg) => leg.row.program ? { no: Number(leg.row.race_no), type: leg.row.program.raceType || leg.row.program.raceCategory || '', distance: leg.row.program.distance, surface: leg.row.program.surface } : {});
    const digestRaces = legs.map((leg, index) => ({
      no: Number(leg.row.race_no) || index + 1,
      type: leg.row.program?.raceType || leg.row.program?.raceCategory || leg.row.program?.title || '',
      distance: Number(leg.row.program?.distance) || null,
      surface: leg.row.program?.surface || '',
      city: leg.row.city,
      date: leg.row.race_date || leg.row.raceDate
    }));
    const input = astra.buildInput({
      races: digestRaces,
      rankedByRace,
      meta: { city: window.races[0].city, date: window.races[0].race_date, unitPrice: options.unit }
    });
    const report = core.buildReport(input, 'blind-backtest');
    pools.push({ signature: window.signature, input, report, legs });

    legs.forEach((leg, index) => {
      const legReport = report.steps.tempoModel.legs[index] || {};
      const favorite = leg.ranked.find((horse) => Number(horse.marketRank) === 1) || leg.ranked[0];
      const favoriteNumber = horseNumber(favorite);
      const favoriteWon = favoriteNumber === leg.winner;
      const favoriteRank = leg.ranked.findIndex((horse) => horseNumber(horse) === favoriteNumber) + 1;
      const traps = (report.favoriteRisks || []).filter((row) => Number(row.leg) === index + 1);
      const trapOnFavorite = traps.find((row) => Number(row.number) === favoriteNumber) || null;
      const sleepers = (report.sleepers || []).filter((row) => Number(row.leg) === index + 1);
      // TUZAK KESİNLİĞİ (at düzeyi): işaretlenen her favori GERÇEKTEN kaybetti mi?
      for (const trap of traps) {
        trapOutcomes.push({
          race: `${leg.row.race_date} ${leg.row.city} R${leg.row.race_no}`,
          number: Number(trap.number),
          severity: trap.severity,
          won: Number(trap.number) === leg.winner
        });
      }
      for (const sleeper of sleepers) {
        sleeperOutcomes.push({
          race: `${leg.row.race_date} ${leg.row.city} R${leg.row.race_no}`,
          number: Number(sleeper.number),
          won: Number(sleeper.number) === leg.winner
        });
      }
      const sleeperHit = sleepers.some((row) => Number(row.number) === leg.winner);
      const winnerWasSleeperBand = leg.rank >= core.SLEEPER_MIN_RANK && leg.rank <= core.SLEEPER_MAX_RANK;
      // Taban oran: banttaki (5.-10.) at sayısı — sürpriz kesinliği bu tabanla kıyaslanır.
      bandHorses += leg.ranked.filter((horse, position) => position + 1 >= core.SLEEPER_MIN_RANK && position + 1 <= core.SLEEPER_MAX_RANK).length;
      if (winnerWasSleeperBand) bandWinners += 1;
      const winnerFlagged = winnerWasSleeperBand && sleeperHit;
      raceStats.push({
        race: `${leg.row.race_date} ${leg.row.city} R${leg.row.race_no}`,
        scenario: legReport.scenario || null,
        favoriteNumber,
        favoriteRank,
        favoriteWon,
        trapSeverity: trapOnFavorite?.severity || null,
        trapRiskScore: trapOnFavorite?.riskScore ?? null,
        winnerRank: leg.rank,
        winnerWasSleeperBand,
        winnerFlagged
      });
    });
    const bucket = verdictBuckets.get(report.verdict.status) || { legs: 0, favoriteWins: 0, leaderWins: 0, secondWins: 0, flagged: 0, flaggedLost: 0 };
    for (const leg of legs) {
      const favorite = leg.ranked.find((horse) => Number(horse.marketRank) === 1) || leg.ranked[0];
      bucket.legs += 1;
      if (horseNumber(favorite) === leg.winner) bucket.favoriteWins += 1;
      // Tuzak taraması PUAN sıralamasının 1.-2. atına bakar; kalibrasyon da o sıralara göre ölçülür.
      if (horseNumber(leg.ranked[0]) === leg.winner) bucket.leaderWins += 1;
      if (leg.ranked[1] && horseNumber(leg.ranked[1]) === leg.winner) bucket.secondWins += 1;
    }
    verdictBuckets.set(report.verdict.status, bucket);
  }

  if (leakage.mismatches.length) {
    process.stderr.write(`SIZINTI: maskeli ve tam satır farklı sıralama verdi (${leakage.mismatches.length}). Örnek: ${leakage.mismatches.slice(0, 3).join(' | ')}\n`);
    process.exit(2);
  }

  const flagged = raceStats.filter((row) => row.trapSeverity === 'yüksek' || row.trapSeverity === 'orta');
  const clean = raceStats.filter((row) => !row.trapSeverity || row.trapSeverity === 'düşük');
  const favoriteWinsFlagged = flagged.filter((row) => row.favoriteWon).length;
  const favoriteWinsClean = clean.filter((row) => row.favoriteWon).length;
  const sleeperBand = raceStats.filter((row) => row.winnerWasSleeperBand);
  const sleeperCaught = sleeperBand.filter((row) => row.winnerFlagged).length;
  const sleeperCandidates = raceStats.reduce((sum, row) => sum + (row.winnerFlagged ? 1 : 0), 0);

  const summary = {
    version: core.VERSION,
    sample: { pools: pools.length, legs: raceStats.length, races: raceStats.length, unit: options.unit },
    leakage: { checked: leakage.checked, mismatches: leakage.mismatches.length },
    model: {
      top1: ratio(raceStats.filter((row) => row.winnerRank === 1).length, raceStats.length),
      top3: ratio(raceStats.filter((row) => row.winnerRank <= 3).length, raceStats.length)
    },
    favoriteTrap: {
      flaggedLegs: flagged.length,
      cleanLegs: clean.length,
      favoriteWinRateFlagged: ratio(favoriteWinsFlagged, flagged.length),
      favoriteWinRateClean: ratio(favoriteWinsClean, clean.length),
      liftPoints: ratio(favoriteWinsClean, clean.length) !== null && ratio(favoriteWinsFlagged, flagged.length) !== null
        ? Math.round((ratio(favoriteWinsClean, clean.length) - ratio(favoriteWinsFlagged, flagged.length)) * 10) / 10
        : null
    },
    trapOutcomes: {
      flaggedHorses: trapOutcomes.length,
      flaggedLost: trapOutcomes.filter((row) => !row.won).length,
      precision: ratio(trapOutcomes.filter((row) => !row.won).length, trapOutcomes.length),
      falseAlarm: ratio(trapOutcomes.filter((row) => row.won).length, trapOutcomes.length),
      serious: trapOutcomes.filter((row) => row.severity !== 'düşük').length,
      seriousPrecision: ratio(
        trapOutcomes.filter((row) => row.severity !== 'düşük' && !row.won).length,
        trapOutcomes.filter((row) => row.severity !== 'düşük').length
      ),
      highSeverity: trapOutcomes.filter((row) => row.severity === 'yüksek').length,
      highSeverityPrecision: ratio(
        trapOutcomes.filter((row) => row.severity === 'yüksek' && !row.won).length,
        trapOutcomes.filter((row) => row.severity === 'yüksek').length
      )
    },
    sleeperOutcomes: {
      flagged: sleeperOutcomes.length,
      hit: sleeperOutcomes.filter((row) => row.won).length,
      precision: ratio(sleeperOutcomes.filter((row) => row.won).length, sleeperOutcomes.length)
    },
    sleeperRadar: {
      winnerInBand: sleeperBand.length,
      winnerFlagged: sleeperCaught,
      bandHorses,
      bandBaseRate: ratio(bandWinners, bandHorses),
      liftVsBand: ratio(sleeperOutcomes.filter((row) => row.won).length, sleeperOutcomes.length) !== null && ratio(bandWinners, bandHorses) !== null
        ? Math.round((ratio(sleeperOutcomes.filter((row) => row.won).length, sleeperOutcomes.length) / ratio(bandWinners, bandHorses)) * 100) / 100
        : null,
      coverage: ratio(sleeperCaught, sleeperBand.length),
      precision: ratio(sleeperCandidates, raceStats.filter((row) => row.winnerFlagged).length || 0)
    },
    verdictCalibration: Array.from(verdictBuckets.entries()).map(([status, bucket]) => ({
      status,
      legs: bucket.legs,
      leaderWinRate: ratio(bucket.leaderWins, bucket.legs),
      secondWinRate: ratio(bucket.secondWins, bucket.legs),
      favoriteWinRate: ratio(bucket.favoriteWins, bucket.legs)
    })),
    tempo: raceStats.reduce((acc, row) => {
      const key = row.scenario || 'yok';
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {})
  };

  // Canlı Şef (opsiyonel): aynı kör paketler üretim ucuna gönderilir; canlı rapor da gizli sonuçla kıyaslanır.
  if (options.live > 0) {
    const picked = pools.slice(0, options.live);
    const liveRows = [];
    for (const pool of picked) {
      try {
        const response = await fetch(options.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: pool.input })
        });
        const payload = await response.json();
        const liveReport = payload.report || null;
        const liveRisks = (liveReport?.favoriteRisks || []).length;
        const liveSleepers = (liveReport?.sleepers || []).length;
        const actualWinners = pool.legs.map((leg) => leg.winner);
        const sleeperHits = (liveReport?.sleepers || []).filter((row) => actualWinners.includes(Number(row.number))).length;
        const riskHits = (liveReport?.favoriteRisks || []).filter((row) => {
          const leg = pool.legs[Number(row.leg) - 1];
          return leg && Number(row.number) === leg.winner;
        }).length;
        liveRows.push({
          signature: pool.signature,
          http: response.status,
          ok: payload.ok === true,
          engine: payload.engine || (liveReport?.engine ?? 'gpt-6.3-astra'),
          model: payload.model || null,
          verdict: liveReport?.verdict?.status || null,
          liveRisks,
          liveSleepers,
          sleeperHitsOnWinner: sleeperHits,
          riskHitsOnWinner: riskHits,
          localCoreDigest: payload.localCore || null
        });
      } catch (error) {
        liveRows.push({ signature: pool.signature, error: String(error && error.message ? error.message : error) });
      }
    }
    summary.live = liveRows;
  }

  if (options.json) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    return;
  }
  const lines = [];
  lines.push(`ASTRA KÖR TESTİ · ${summary.version}`);
  lines.push(`Havuz ${summary.sample.pools} · ayak ${summary.sample.legs} · birim ${summary.sample.unit} TL`);
  lines.push(`Sızıntı kontrolü: ${summary.leakage.checked} koşu maskeli/tam karşılaştırıldı, fark ${summary.leakage.mismatches}`);
  lines.push(`Model taban (gizli sonuç): top-1 %${summary.model.top1} · top-3 %${summary.model.top3}`);
  lines.push(`Favori tuzağı: işaretli ${summary.favoriteTrap.flaggedLegs} ayakta favori kazanma %${summary.favoriteTrap.favoriteWinRateFlagged}`
    + ` vs temiz ${summary.favoriteTrap.cleanLegs} ayakta %${summary.favoriteTrap.favoriteWinRateClean}`
    + ` → lift ${summary.favoriteTrap.liftPoints} puan`);
  lines.push(`Tuzak kesinliği (at düzeyi): işaretli ${summary.trapOutcomes.flaggedHorses} favoriden ${summary.trapOutcomes.flaggedLost} tanesi gerçekten kaybetti`
    + ` (%${summary.trapOutcomes.precision}) · CİDDİ (orta+yüksek) ${summary.trapOutcomes.serious} at → %${summary.trapOutcomes.seriousPrecision}`
    + ` · yüksek şiddette %${summary.trapOutcomes.highSeverityPrecision} (${summary.trapOutcomes.highSeverity} at)`);
  lines.push(`Sürpriz kesinliği: işaretli ${summary.sleeperOutcomes.flagged} adaydan ${summary.sleeperOutcomes.hit} tanesi kazandı (%${summary.sleeperOutcomes.precision})`
    + ` · bant tabanı %${summary.sleeperRadar.bandBaseRate} (${summary.sleeperRadar.bandHorses} at) → ${summary.sleeperRadar.liftVsBand}x`);
  lines.push(`Sürpriz radarı: 5.-10. sırada kazanan ${summary.sleeperRadar.winnerInBand} ayak, yakalanan ${summary.sleeperRadar.winnerFlagged}`
    + ` (kapsama %${summary.sleeperRadar.coverage})`);
  lines.push(`Karar kalibrasyonu (puan sırası): ${summary.verdictCalibration.map((row) => `${row.status} → model lideri %${row.leaderWinRate} · 2. sıra %${row.secondWinRate} (${row.legs} ayak)`).join(' · ')}`);
  lines.push(`Tempo dağılımı: ${Object.entries(summary.tempo).map(([key, value]) => `${key} ${value}`).join(' · ')}`);
  if (summary.live) {
    lines.push('Canlı Şef (kör paket):');
    for (const row of summary.live) {
      lines.push(row.error
        ? `  ${row.signature} → HATA ${row.error}`
        : `  ${row.signature} → HTTP ${row.http} ok=${row.ok} motor=${row.engine} karar=${row.verdict} risk=${row.liveRisks} sürpriz=${row.liveSleepers} (kazananı yakalayan sürpriz ${row.sleeperHitsOnWinner})`);
    }
  }
  process.stdout.write(`${lines.join('\n')}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`Kör test hatası: ${error && error.stack ? error.stack : error}\n`);
    process.exit(1);
  });
}

module.exports = { maskRow, winnerNumber, poolWindows, main };
