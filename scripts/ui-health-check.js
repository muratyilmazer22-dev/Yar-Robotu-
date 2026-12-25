#!/usr/bin/env node
/*
 * UI health gate: no browser required.
 * It checks the shipped layout contract and runs the real bulletin -> score -> coupon path on
 * the domestic and foreign fixtures. It never changes scoring, coupon allocation or unit prices.
 */
const fs = require('fs');
const path = require('path');
const parser = require('../parser');
const scoring = require('../scoring');
const pipeline = require('../lib/pipeline');
const activeTrack = require('../lib/active-track');
const coupon = require('../lib/coupon-optimizer');
const drawWeight = require('../lib/intelligence/drawWeightAnalyzer');
const domestic = require('../lib/intelligence/domesticRaceAnalyzer');
const foreign = require('../lib/intelligence/foreignRaceAnalyzer');
const startClass = require('../lib/intelligence/start-class');
const support = require('../lib/intelligence/support');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const results = [];
let failures = 0;

function check(name, fn) {
  const started = process.hrtime.bigint();
  try {
    const value = fn();
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    results.push({ name, ok: true, ms: Math.round(ms * 10) / 10, value });
    console.log(`✓ ${name} (${ms.toFixed(1)} ms)`);
  } catch (error) {
    failures += 1;
    results.push({ name, ok: false, error: error.message });
    console.error(`✗ ${name}: ${error.message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const html = read('index.html');
const script = read('script.js');
const serviceWorker = read('service-worker.js');
const bursaText = read('fixtures/bursa-2026-12-14-excerpt.txt');
const ziaText = read('fixtures/zia-park-2026-12-14-excerpt.txt');
const bursaRaces = parser.parseRacesDetailed(bursaText).races;
const ziaRaces = parser.parseRacesDetailed(foreign.mergeAgfContinuationLines(ziaText)).races;
const bursaByNo = new Map(bursaRaces.map((race) => [race.no, race]));

console.log('\nUI contract');
check('viewport is pinned to 100dvh with horizontal clipping and no rubber band', () => {
  assert(/overflow-x:clip/.test(html), 'html/body must clip horizontal overflow');
  assert(/min-height:100dvh/.test(html), 'body must use 100dvh');
  assert(/overscroll-behavior-y:contain/.test(html), 'body must contain vertical overscroll');
  assert(/scroll-padding-top:76px/.test(html), 'sticky navigation needs scroll padding');
});
check('cards virtualize offscreen paint and remember their size', () => {
  assert(/\.race\{[^}]*content-visibility:auto/.test(html), '.race must skip offscreen paint');
  assert(/\.race\{[^}]*contain-intrinsic-size:auto/.test(html), '.race must remember its measured height');
  assert(/\.coupon-detail[^{]*\{[^}]*content-visibility:auto/.test(html), 'coupon cards must skip offscreen paint');
  assert(/\.coupon-record[^{]*\{[^}]*content-visibility:auto/.test(html), 'coupon rows must skip offscreen paint');
  assert(!/backdrop-filter\s*:/i.test(html), 'mobile scroll must not use backdrop blur');
  assert(/\.commentary-horse p,\.coupon-leg-reason,\.pool-value-line\{content-visibility:auto/.test(html), 'long text blocks must defer painting');
  assert(/\.analysis-table-wrap\{[^}]*touch-action:pan-x pan-y/.test(html), 'nested table scroller must allow vertical page scroll');
});
check('tables and previews scroll inside their own boxes on mobile', () => {
  assert(/\.bulletin-preview\{[^}]*overflow-x:auto/.test(html), 'bulletin preview needs its own scroller');
  assert(/\.analysis-table-wrap\{[^}]*overflow-x:auto/.test(html), 'analysis table needs its own scroller');
  assert(/overscroll-behavior-x:contain/.test(html), 'nested scrollers must contain horizontal overscroll');
});
check('buttons give immediate active feedback and reduced-motion is honoured', () => {
  assert(/\.btn:active:not\(:disabled\)\{transform:translateY\(1px\)/.test(html), 'active button feedback missing');
  assert(/prefers-reduced-motion:reduce/.test(html), 'reduced-motion fallback missing');
  assert(/touch-action:manipulation/.test(html), 'tap delay guard missing');
});
check('analysis renders in one DOM write and coupon refresh cannot run mid-analysis', () => {
  assert(/markup\.push\(/.test(script), 'renderAnalysis must collect markup');
  assert(/insertAdjacentHTML\("beforeend", markup\.join\(""\)\)/.test(script), 'single insert missing');
  assert(/const refreshKurgu = \(\) => \{\n    if \(analysisInProgress\) return;/.test(script), 'coupon refresh guard missing');
});
check('boot paints from localStorage and restores IndexedDB in the background', () => {
  assert(/setBootStep\("● Yerel hafıza okunuyor…", 20\)/.test(script), 'local state boot step missing');
  assert(/state = loadLegacyState\(\);/.test(script), 'localStorage state must be read synchronously');
  assert(/void restoreState\(\)\.then/.test(script), 'IndexedDB restore must run after first paint');
  assert(!/await Promise\.race\(\[\s*restorePromise/.test(script), 'boot must not await IndexedDB');
  assert(/window\.__bootHandlerStart/.test(script), 'boot handler timing marker missing');
  assert(/window\.__bootInertAt/.test(script), 'boot inert timing marker missing');
  assert(/id="bootProgress"/.test(html), 'boot progress element missing');
  assert(/\.boot-progress>span\{[^}]*transform:scaleX\(var\(--boot-progress/.test(html), 'boot progress must animate transform, not layout');
});
check('no production scroll/touch/wheel listener is left unpinned', () => {
  const listeners = [...script.matchAll(/addEventListener\(\s*["'](scroll|touchmove|wheel)["']/g)];
  for (const match of listeners) {
    const window = script.slice(match.index, match.index + 240);
    assert(/passive:\s*true/.test(window), `non-passive listener: ${match[1]}`);
  }
});
check('service worker cache is versioned and precaches the UI modules', () => {
  assert(/race-analysis-shell-v\d+/.test(serviceWorker), 'cache name missing');
  assert(/lib\/intelligence\/index\.js/.test(serviceWorker), 'intelligence index not precached');
  assert(/lib\/active-track\.js/.test(serviceWorker), 'active-track not precached');
});

console.log('\nDomestic bulletin (Bursa 14.12.2026 excerpt)');
check('parser reads the three real races without a blocking warning', () => {
  assert(bursaRaces.length === 3, `expected 3 races, got ${bursaRaces.length}`);
  const detail = parser.parseRacesDetailed(bursaText);
  assert((detail.blockingWarnings || []).length === 0, 'blocking warning on a valid excerpt');
});
check('unit price is automatically 1.25 TL for the domestic card', () => {
  const active = activeTrack.resolve(bursaText, { venues: parser.parseBulletinVenues(bursaText) });
  assert(active && active.countryCode === 'TR', 'active track must be TR');
  const unit = coupon.recommendedUnitPrice(`${active.city} · ${active.country}`, { foreign: false });
  assert(unit.price === 1.25, `expected 1.25 TL, got ${unit.price}`);
});
check('draw-weight layer marks ZENG inside/light and the outside heavy pair', () => {
  const result = drawWeight.analyzeRace(bursaByNo.get(3));
  const zeng = result.horses.find((horse) => horse.name === 'ZENG');
  const aydinefesi = result.horses.find((horse) => horse.name === 'AYDINEFESİ');
  const ogul = result.horses.find((horse) => horse.name === 'OĞUL ÇINAR');
  assert(zeng.badges.some((badge) => badge.label === 'Kulvar + Kilo Avantajı'), 'ZENG badge missing');
  assert(aydinefesi.badges.some((badge) => badge.label === 'Dış Kulvar + Ağır Sıklet Riski'), 'AYDINEFESİ risk badge missing');
  assert(ogul.badges.some((badge) => badge.label === 'Dış Kulvar + Ağır Sıklet Riski'), 'OĞUL ÇINAR risk badge missing');
});
check('core drawFit/weightFit ranks ZENG first in race 3', () => {
  const ranked = scoring.analyzeBulletinRace(bursaByNo.get(3), []);
  assert(ranked[0].name === 'ZENG', `expected ZENG first, got ${ranked[0].name}`);
  assert(ranked.find((horse) => horse.name === 'AYDINEFESİ').features.drawFit < ranked[0].features.drawFit, 'outside draw must be lower');
});
check('1900 m weight difference keeps GONE WITH STORM ahead of the 61 kg pair', () => {
  const ranked = scoring.analyzeBulletinRace(bursaByNo.get(5), []);
  assert(ranked[0].name === 'GONE WITH STORM', `expected GONE WITH STORM first, got ${ranked[0].name}`);
  const racing = ranked.find((horse) => horse.name === 'RACING RAPTURE');
  assert(ranked[0].features.weightFit > racing.features.weightFit, 'light weight feature must win');
});
check('1400 m race keeps 46 kg KÜÇÜK HASO ahead of 54 kg MESTAN', () => {
  const ranked = scoring.analyzeBulletinRace(bursaByNo.get(7), []);
  assert(ranked[0].name === 'KÜÇÜK HASO', `expected KÜÇÜK HASO first, got ${ranked[0].name}`);
  const mestan = ranked.find((horse) => horse.name === 'MESTAN');
  assert(ranked[0].features.drawFit > mestan.features.drawFit, 'inside draw must beat outside draw');
});
check('domestic race-type layer fires inside/light and outside/heavy signals', () => {
  const result = domestic.analyzeRace(bursaByNo.get(3), { city: 'Bursa', countryCode: 'TR' });
  assert(result.isDomestic === true, 'Bursa must be domestic');
  assert(result.signals.some((signal) => signal.number === 13 && /İç Kulvar/.test(signal.label)), 'ZENG inside signal missing');
  assert(result.signals.some((signal) => signal.number === 13 && /Hafif Sıklet/.test(signal.label)), 'ZENG light signal missing');
  assert(result.signals.some((signal) => signal.number === 2 && /Dış Kulvar/.test(signal.label)), 'AYDINEFESİ outside signal missing');
  assert(result.signals.some((signal) => signal.number === 2 && /Ağır Sıklet/.test(signal.label)), 'AYDINEFESİ heavy signal missing');
});
check('first-start fallback is not zero and family surname matching is real', () => {
  const s20Field = support.fieldValueStats([{ s20: 60 }, { s20: 70 }, { s20: 80 }, { s20: 90 }], 's20');
  const debut = startClass.classify({ name: 'BABA PATRON', form: '', s20: null }, { hasFormColumn: true, marketScore: 55, pedigreeScore: 62, drawScore: 54, s20Field });
  assert(debut.key === 'debut', 'debut bucket missing');
  assert(debut.fallback.score === 58, `expected fallback 58, got ${debut.fallback.score}`);
  assert(support.sameSurname('SEYFİ ALTIN', 'FER.ALTIN') === true, 'ALTIN surname must match');
});

console.log('\nForeign bulletin (Zia Park 14.12.2026 excerpt)');
check('active-track protection overrides the menu and selects Zia Park / US', () => {
  const active = activeTrack.resolve(ziaText, { venues: parser.parseBulletinVenues(ziaText) });
  assert(active && active.city === 'Zia Park', `expected Zia Park, got ${active?.city}`);
  assert(active.countryCode === 'US', `expected US, got ${active.countryCode}`);
});
check('unit price is automatically 1.00 TL for the foreign card', () => {
  const active = activeTrack.resolve(ziaText, { venues: parser.parseBulletinVenues(ziaText) });
  const unit = coupon.recommendedUnitPrice(`${active.city} · ${active.country}`, { foreign: active.countryCode !== 'TR' });
  assert(unit.price === 1, `expected 1.00 TL, got ${unit.price}`);
});
check('(Koşmaz) horses are removed from the coupon pool', () => {
  const races = parser.parseRacesDetailed(foreign.mergeAgfContinuationLines(ziaText)).races;
  const cleanup = foreign.applyScratches(races);
  assert(cleanup.removed.length === 3, `expected 3 removed, got ${cleanup.removed.length}`);
  const names = cleanup.removed.map((entry) => entry.name).join('|');
  assert(/PALS WILD LIBERTY/.test(names), 'PALS missing');
  assert(/KING ADOLIS/.test(names), 'KING ADOLIS missing');
  assert(/PROCEEDTOTHEFRONT/.test(names), 'PROCEEDTOTHEFRONT missing');
  assert(!races.some((race) => race.horses.some((horse) => /Koşmaz/.test(horse.name))), 'scratched horse still present');
});
check('double AGF continuation is folded into one horse row', () => {
  const pals = ziaRaces.find((race) => race.no === 1).horses.find((horse) => /PALS WILD LIBERTY/.test(horse.name));
  assert(pals, 'PALS row missing');
  assert(pals.agfValues.join(',') === '30,34', `expected 30,34 got ${pals.agfValues.join(',')}`);
  assert(pals.agf === 34, `expected final AGF 34, got ${pals.agf}`);
});
check('KISS FOR LULU gets the early-favourite signal and must-include flag', () => {
  const races = parser.parseRacesDetailed(foreign.mergeAgfContinuationLines(ziaText)).races;
  const race = races.find((entry) => entry.no === 2);
  foreign.markMorningLine(races);
  const kiss = race.horses.find((horse) => /KISS FOR LULU/.test(horse.name));
  const analysis = foreign.analyzeRace(race, { text: ziaText });
  assert(kiss.mustInclude === true, 'morning-line must-include missing');
  assert(analysis.earlyFavorites.some((entry) => /KISS FOR LULU/.test(entry.name)), 'early favourite missing');
  assert(analysis.earlyFavorites[0].signals.some((signal) => /Erken Favori/.test(signal.label)), 'early-favourite label missing');
});
check('HONOR THE GIANTS 294-day break cannot be a single', () => {
  const race = ziaRaces.find((entry) => entry.no === 1);
  const honor = race.horses.find((horse) => /HONOR THE GIANTS/.test(horse.name));
  const signal = foreign.longBreakSignal(honor, race.horses);
  assert(signal && signal.preventSingle === true, 'long-break preventSingle missing');
});
check('claiming races are flagged and cannot be singled', () => {
  for (const no of [3, 4]) {
    const race = ziaRaces.find((entry) => entry.no === no);
    const claiming = foreign.claimingInfo(race, ziaText);
    assert(claiming.isClaiming === true, `race ${no} claiming missing`);
    assert(claiming.avoidSingle === true, `race ${no} avoidSingle missing`);
  }
});

console.log('\nCoupon protection on the golden card');
check('golden plan stays 432 columns / 540 TL (v346.1 distribution [3,3,2,4,2,3])', () => {
  const text = read('fixtures/istanbul-2026-11-15-r1-r6.txt');
  const context = JSON.parse(read('fixtures/istanbul-2026-11-15-r1-r6.context.json'));
  const run = pipeline.runAnalysisPipeline(text, { budget: 600, unit: 1.25, historicalSignals: context });
  assert(JSON.stringify(run.plan.counts) === JSON.stringify([3, 3, 2, 4, 2, 3]), `plan ${JSON.stringify(run.plan.counts)}`);
  assert(run.plan.columns === 432, `columns ${run.plan.columns}`);
  assert(run.plan.total === 540, `total ${run.plan.total}`);
  assert(Number.isFinite(run.plan.sixLegProbability), 'six-leg probability is not finite');
  for (const leg of run.plan.picks || []) {
    const ranked = run.rankings[leg.no - 1] || [];
    const top = ranked.slice(0, leg.count).map((horse) => horse.number).sort((a, b) => a - b);
    const picked = (leg.horses || []).map((horse) => horse.number).sort((a, b) => a - b);
    if (top.length && picked.length) assert(JSON.stringify(top) === JSON.stringify(picked), `leg ${leg.no} lost the model top picks`);
  }
});
check('parse + score + plan stays inside the local performance budget', () => {
  const text = read('fixtures/istanbul-2026-11-15-r1-r6.txt');
  const context = JSON.parse(read('fixtures/istanbul-2026-11-15-r1-r6.context.json'));
  const started = process.hrtime.bigint();
  pipeline.runAnalysisPipeline(text, { budget: 600, unit: 1.25, historicalSignals: context });
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert(ms < 3000, `pipeline took ${ms.toFixed(0)} ms (limit 3000)`);
  return Math.round(ms);
});

const payload = { ok: failures === 0, failures, checks: results };
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(payload, null, 2));
} else {
  console.log(`\nUI HEALTH: ${failures === 0 ? 'PASS' : 'FAIL'} · ${results.length} checks · ${failures} failure(s)`);
}
process.exit(failures === 0 ? 0 : 1);
