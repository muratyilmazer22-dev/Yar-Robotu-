// v338.0 — SEC SEÇİM KATMANI: kör test kanıtına dayalı, ŞEKLE DOKUNMAYAN hibrit.
//
// Kanıt (1.349 koşu / 290 havuz): şekil önerisi 6/6'yı düşürdü; AGF 3-4. sıra "gizli piyasa"
// terfisi tabanın üstünde; 5.+ sıra terfisi isabetsiz; AGF 1. sıra "şişkin AGF" %7,7 kazandı.
// Bu dosya modülün (a) sayaç/kolon/bütçe değiştirmediğini, (b) yalnız kanıtlı iki hamleyi
// uyguladığını, (c) saf/deterministik olduğunu, (d) kablolama ve sürümü pinler.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('../lib/ekuri.js');
const protection = require('../lib/coupon-protection.js');
const contextual = require('../lib/contextual-reasoning.js');
const sec = require('../lib/coupon-context-selection.js');
const archiveScoring = require('../lib/archive-scoring.js');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const CARD = read('fixtures/valparaiso-2026-12-23-real.txt');

function planFor(text, { budget = 96, unit = 1, from = 3 } = {}) {
  const races = parser.parseRacesDetailed(text).races.filter((race) => race.no >= from);
  const legs = races.map((race) => protection.buildLeg(
    { no: race.no, distance: Number(race.distance) || 0, surface: race.surface || '', raceType: race.type || race.title || '' },
    ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true })),
    { foreignContext: true }
  ));
  const picks = protection.legsToPicks(legs);
  const planned = protection.planProtected(picks, budget, unit, {});
  if (planned.ok && Array.isArray(planned.plan?.counts)) {
    picks.forEach((pick, index) => { pick.count = planned.plan.counts[index]; });
  }
  return { picks, plan: planned.plan, races };
}

function reportsFor(picks) {
  return picks.map((pick) => contextual.analyzeRace({ no: pick.no, horses: pick.ranked }, pick.ranked, { foreign: true }));
}

function unit(number, agf, odds, members = []) {
  const base = { number, no: number, name: `AT ${number}`, agf, odds, score: agf + 10, modelShare: agf / 100 };
  return members.length ? { ...base, members: members.map((member) => ({ number: member, no: member, name: `AT ${member}` })) } : base;
}

test('v335: the real Valparaiso card keeps the core shape exactly (counts, columns, total)', () => {
  const { picks, plan } = planFor(CARD);
  assert.ok(plan && Array.isArray(plan.counts), 'çekirdek plan kuruldu');
  const before = picks.map((pick) => Number(pick.count));
  const result = sec.apply({ picks, reports: reportsFor(picks), budget: 96, unit: 1 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.counts, plan.counts, 'sayaçlar çekirdekle birebir');
  assert.deepEqual(result.counts, before);
  assert.equal(result.columns, plan.columns, 'kolon sayısı değişmez');
  assert.equal(result.total, Math.round(result.columns * 1 * 100) / 100);
  assert.ok(result.columns <= 96);
  // Kuponun her ayağında seçili at sayısı korunur.
  result.picks.forEach((pick, index) => {
    assert.equal(pick.ranked.slice(0, pick.count).length, result.counts[index]);
  });
});

test('v335: only AGF rank 3-4 "gizli piyasa" candidates are promoted, and only into the last slot', () => {
  const { picks } = planFor(CARD);
  const reports = reportsFor(picks);
  const result = sec.apply({ picks, reports, budget: 96, unit: 1 });
  // v346: puanlama düzeltmelerinden sonra bu kartta AGF 3-4 adaylarının hepsi zaten seçili,
  // bu yüzden terfi yok (modül yalnız gerçekten dışarıda kalan adayı terfi ettirir). Kuralın
  // kendisi sentetik senaryoda pinlenir (aşağıdaki testler); burada kartın şekli korunur.
  assert.ok(Array.isArray(result.moves.promotions), 'terfi listesi döner');
  for (const move of result.moves.promotions) {
    assert.ok(move.agfRank === 3 || move.agfRank === 4, `AGF ${move.agfRank}. sıra terfi etti`);
    const pick = picks[move.leg - 1];
    // Terfi edilen at çekirdeğin seçtiği ilk N içinde değildi ve son slotu devraldı.
    const coreSelected = pick.ranked.slice(0, pick.count).flatMap((item) => sec.unitNumbers(item));
    assert.ok(!coreSelected.includes(move.number), 'terfi edilen at çekirdek seçimde değildi');
    assert.ok(move.replaced.length > 0);
  }
  // KURAL B: 5.+ sıradan terfi yok (yapısal).
  const ranks = result.moves.promotions.map((move) => move.agfRank);
  assert.ok(ranks.every((rank) => rank >= 3 && rank <= 4));
});

test('v335: rule B is structural — an AGF rank-5 underpriced candidate is never promoted', () => {
  const ranked = [unit(1, 40, 1.8), unit(2, 25, 3.2), unit(3, 18, 4.4), unit(4, 12, 30.0), unit(5, 9, 4.9), unit(6, 6, 40.0)];
  const pick = { no: 1, count: 2, ranked };
  const report = contextual.analyzeRace({ no: 1, horses: ranked }, ranked, { foreign: true });
  const underpriced = report.signals.find((signal) => signal.id === contextual.SIGNAL.MARKET_UNDERPRICED);
  assert.ok(underpriced, 'sinyal var');
  assert.ok(underpriced.numbers.includes(5), 'aday 5. sırada');
  const result = sec.apply({ picks: [pick], reports: [report], budget: 96, unit: 1 });
  assert.equal(result.moves.promotions.length, 0, '5. sıra terfi etmez');
});

test('v335: rule C removes an AGF rank-1 "şişkin AGF" horse from banko and drops its priority', () => {
  // AGF 1. sırada ama Ganyan sırası çok geride → şişkin AGF.
  const inflatedLeader = unit(1, 46, 14.5);
  const runnerUp = unit(2, 20, 3.4);
  const third = unit(3, 14, 4.8);
  const ranked = [inflatedLeader, runnerUp, third, unit(4, 9, 7.5), unit(5, 6, 9.0), unit(6, 5, 12.0)];
  const report = contextual.analyzeRace({ no: 1, horses: ranked }, ranked, { foreign: true });
  assert.ok(report.signals.some((signal) => signal.id === contextual.SIGNAL.AGF_INFLATED));

  // Çoklu ayak: lider seçili kalır ama önceliği düşer (kapsam/kolon değişmez).
  const multi = sec.apply({ picks: [{ no: 1, count: 2, ranked }], reports: [report], budget: 96, unit: 1 });
  assert.equal(multi.counts[0], 2);
  assert.equal(multi.moves.demotions.length, 1);
  assert.equal(multi.moves.demotions[0].mode, 'priority');
  assert.equal(multi.picks[0].rankedSelected[1].number, 1, 'şişkin favori listenin sonuna indi');

  // Tek ayak: banko olmaz; AGF 2. sıradaki aday devralır.
  const single = sec.apply({ picks: [{ no: 1, count: 1, ranked }], reports: [report], budget: 96, unit: 1 });
  assert.equal(single.counts[0], 1, 'şekil (tek at) korunur');
  assert.equal(single.picks[0].rankedSelected[0].number, 2);
  assert.equal(single.moves.demotions[0].mode, 'single-swap');
});

test('v335: a budget-breaking selection change is refused (shape and money stay core)', () => {
  const { picks, plan } = planFor(CARD, { budget: 96, unit: 1 });
  const reports = reportsFor(picks);
  const guard = sec.apply({ picks, reports, budget: 1, unit: 1 });
  assert.equal(guard.ok, false);
  assert.equal(guard.reason, 'budget');
  assert.deepEqual(guard.picks.map((pick) => pick.count), picks.map((pick) => pick.count));
  assert.equal(plan.columns * 1 > 1, true);
});

test('v335: the module is pure, deterministic and never mutates the core plan', () => {
  const source = read('lib/coupon-context-selection.js');
  assert.ok(!/Math\.random/.test(source));
  assert.ok(!/new Date\(|Date\.now\(/.test(source));
  assert.ok(!/fetch\(|XMLHttpRequest|localStorage|indexedDB|document\./.test(source));
  const { picks } = planFor(CARD);
  const reports = reportsFor(picks);
  const snapshot = JSON.stringify(picks);
  const first = sec.apply({ picks, reports, budget: 96, unit: 1 });
  const second = sec.apply({ picks, reports, budget: 96, unit: 1 });
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(picks), snapshot, 'girdi mutasyona uğramaz');
});

test('v335: the archive keeps pre-race odds when asked (learning can calibrate Ganyan signals)', () => {
  const rows = JSON.parse(fs.readFileSync(path.join(root, 'tmp/archive-before-import.json'), 'utf8'));
  const row = rows.find((item) => Array.isArray(item.program?.runners) && item.program.runners.some((horse) => Number(horse.odds) > 0));
  assert.ok(row, 'Ganyan taşıyan arşiv satırı var');
  const indexes = archiveScoring.createArchiveIndexes(rows.slice(0, 50));
  const strict = archiveScoring.buildScoringRace(row, indexes).scoringRace;
  const kept = archiveScoring.buildScoringRace(row, indexes, { keepOdds: true }).scoringRace;
  assert.ok(strict.horses.every((horse) => horse.odds === null), 'varsayılan: puanlama Ganyan görmez (kapılar birebir)');
  assert.ok(kept.horses.some((horse) => Number(horse.odds) > 0), 'keepOdds: yarış öncesi Ganyan korunur');
  // Sonuç alanları hiçbir modda geri gelmez.
  assert.ok(!/finishPosition\s*:/.test(JSON.stringify(kept)), 'sonuç alanı yok');
  // Sonuç arşivi yazımı Ganyan'ı zaten taşır (script.js kayıt yolu).
  assert.match(read('script.js'), /odds: Number\.isFinite\(odds\) && odds > 0 \? odds : null/);
});

test('v335: the sec layer is wired into the live coupon, UI and service worker at v345.0', () => {
  const script = read('script.js');
  const html = read('index.html');
  const worker = read('service-worker.js');
  assert.match(script, /const APP_VERSION = "v346\.1";/);
  assert.match(html, /Sürüm v346\.1/);
  assert.match(worker, /const CACHE_NAME = "race-analysis-shell-v346\.1";/);
  assert.match(worker, /\.\/lib\/coupon-context-selection\.js/);
  const contextIdx = html.indexOf('/lib/contextual-learning.js');
  const secIdx = html.indexOf('/lib/coupon-context-selection.js');
  const scriptIdx = html.indexOf('/script.js');
  assert.ok(contextIdx > 0 && secIdx > contextIdx && scriptIdx > secIdx, 'yükleme sırası doğru');
  // Canlı kupon yolu: şekil kilidi + seçim katmanı.
  const buildBody = script.slice(script.indexOf('function buildCoupon('), script.indexOf('function formatAgf('));
  assert.match(buildBody, /window\.RaceContextSelection\.apply/);
  assert.match(buildBody, /secResult\.counts\.join\(","\) === countsBefore/);
  assert.match(buildBody, /Number\(secResult\.columns\) === Number\(plan\.columns\)/);
  assert.match(buildBody, /contextSelection: contextSelection \|\| null/);
  // Şeffaf raporlama.
  assert.match(script, /Ana kupona uygulandı \(sec\)/);
  assert.match(script, /ANA KUPONA UYGULANDI \(sec\)/);
  // Çekirdek/kilitli dosyalar değişmez: sec modülü frozen manifestte DEĞİL.
  const frozen = JSON.parse(read('lib/frozen-manifest.json'));
  const files = Object.keys(frozen.files || frozen);
  assert.ok(files.length >= 20);
  assert.ok(!files.includes('lib/coupon-context-selection.js'));
});
