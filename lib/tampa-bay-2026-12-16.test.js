// 16.12.2026 Tampa Bay Downs (ABD) simülasyonu — veri eksikliği koruması + akıllı bütçe dağıtımı.
//
// FİKSTÜR DÜRÜSTLÜK NOTU: Bu ortamda TJK/CDN'den 16.12.2026 Tampa Bay Downs kartı çekilemedi
// (TJK 429 döndü). Fikstürdeki DUELA DENT (#5, AGF %25), WICKED LEGACY (#8, AGF %26) ve
// DEBT CEILING (#5, AGF %61) kullanıcının bildirdiği gerçek satırlardır; diğer atlar kuponu
// uçtan uca çalıştırmak için temsilîdir. Uydurma sonuç yoktur.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser');
const pipeline = require('./pipeline');
const guard = require('./data-fallback');
const coupon = require('./coupon-optimizer');

const root = path.join(__dirname, '..');
const fixture = fs.readFileSync(path.join(root, 'fixtures/tampa-bay-downs-2026-12-16-sim.txt'), 'utf8');
const golden = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
const goldenContext = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));

function run(text, options = {}) {
  return pipeline.runAnalysisPipeline(text, {
    budget: 96,
    unit: 1.0,
    historicalSignals: {},
    raceEdgeProtection: true,
    ...options
  });
}

function pickedNumbers(pick) {
  return pick.ranked.slice(0, pick.count).map((unit) => Number(unit.number));
}

test('the Tampa Bay Downs card parses with the foreign currency and the thin-data mode', () => {
  const parsed = parser.parseRacesDetailed(fixture);
  assert.equal(parsed.races.length, 6);
  assert.equal(parser.detectBulletinCurrency(fixture), '$');
  for (const race of parsed.races) {
    assert.equal(race.currency, '$');
    assert.equal(guard.isThinRace(race, race.horses), true, `${race.no}. koşu veri eksik modunda olmalı`);
  }
  // Gerçek AGF satırları korunuyor.
  const first = parsed.races[0].horses;
  assert.equal(first.find((horse) => horse.name.startsWith('DUELA')).agf, 25);
  assert.equal(first.find((horse) => horse.name.startsWith('WICKED')).agf, 26);
  assert.equal(parsed.races[1].horses.find((horse) => horse.name.startsWith('DEBT')).agf, 61);
});

test('96 TL coupon keeps AGF favourite #5 DUELA DENT in leg 1 and does not waste a third horse on the 61% leg', () => {
  const result = run(fixture);
  assert.equal(result.ok, true, result.error);
  const { plan, picks } = result;
  assert.ok(Math.abs(plan.columns * 1.0 - plan.total) < 0.011, 'kolon × birim = tutar');
  assert.ok(plan.total <= 96 + 1e-9, `bütçe aşılmamalı, gelen ${plan.total}`);
  assert.equal(plan.columns, plan.counts.reduce((product, count) => product * count, 1));

  const leg1 = picks[0];
  const leg1Picks = pickedNumbers(leg1);
  assert.ok(leg1Picks.includes(5), `1. koşuda #5 DUELA DENT kuponda olmalı, gelen ${leg1Picks}`);
  assert.ok(leg1Picks.includes(8), `1. koşuda #8 WICKED LEGACY kuponda olmalı, gelen ${leg1Picks}`);
  assert.equal(leg1.thinDataMode, true);

  const leg2 = picks[1];
  assert.equal(leg2.bankoCandidate, true, 'AGF %61 lider "Banko Adayı" olmalı');
  assert.ok(Number(leg2.count) <= 2, `%61 AGF ayağına 3+ at yazılmamalı, gelen ${leg2.count}`);
  assert.ok(pickedNumbers(leg2).includes(5), '61% AGF favorisi #5 DEBT CEILING kuponda olmalı');

  // Ekstra at hakkı yüksek riskli ayağa gider (satış/handikap).
  const riskLegs = picks.map((pick, index) => (pick.riskLeg ? index : -1)).filter((index) => index >= 0);
  assert.ok(riskLegs.length > 0, 'en az bir yüksek riskli ayak işaretlenmeli');
  const maxCount = Math.max(...plan.counts);
  const maxIndex = plan.counts.indexOf(maxCount);
  assert.ok(picks[maxIndex].riskLeg === true || picks[maxIndex].bankoCandidate !== true,
    'bütçe banko adayı olmayan/riskli ayağa yığılmalı');
});

test('every leg keeps the AGF top two inside its first two picks in thin-data mode', () => {
  const result = run(fixture);
  assert.equal(result.ok, true, result.error);
  result.picks.forEach((pick, index) => {
    const topAgf = guard.agfOrder(pick.ranked).slice(0, 2).map((unit) => Number(unit.number));
    const covered = pickedNumbers(pick).slice(0, 2);
    for (const number of topAgf) {
      assert.ok(covered.includes(number), `${index + 1}. ayakta AGF favorisi #${number} ilk 2 seçimde olmalı (${covered})`);
    }
  });
});

test('the guard is what keeps the favourites: without the foreign currency signal the old path drops them', () => {
  // HP dolu ama favorilerin HP'si düşük: model onları alt sıralara atar (gerçek Tampa vakası).
  const agfByNumber = { 1: 12, 2: 10, 3: 9, 4: 8, 5: 26, 6: 6, 7: 4, 8: 25 };
  const build = (currency) => [1, 2, 3, 4, 5, 6].map((no) => ({
    no,
    currency,
    countryCode: '',
    distance: 1400,
    surface: 'Kum',
    raceType: 'Handikap',
    title: 'Handikap',
    horses: Object.keys(agfByNumber).map(Number).map((number) => {
      const favourite = number === 5 || number === 8;
      const weak = no === 1 && favourite;
      return {
        number,
        name: `AT ${no}-${number}`,
        agf: agfByNumber[number],
        odds: 100 / agfByNumber[number],
        hp: weak ? 18 : 72,
        handicapPoints: weak ? 18 : 72,
        form: weak ? '6654' : '1234',
        weight: 55,
        jockey: `J${number}`,
        age: 4,
        scratched: false
      };
    })
  }));

  const protectedRun = pipeline.runAnalysisPipeline(null, { races: build('$'), budget: 96, unit: 1, historicalSignals: {}, raceEdgeProtection: true });
  assert.equal(protectedRun.ok, true, protectedRun.error);
  const leg1 = pickedNumbers(protectedRun.picks[0]);
  assert.ok(leg1.includes(5) && leg1.includes(8), `veri eksik modu favorileri korumalı, gelen ${leg1}`);

  const legacyRun = pipeline.runAnalysisPipeline(null, { races: build(''), budget: 96, unit: 1, historicalSignals: {}, raceEdgeProtection: true });
  assert.equal(legacyRun.ok, true, legacyRun.error);
  const legacyTop = legacyRun.picks[0].ranked.slice(0, 3).map((unit) => Number(unit.number));
  assert.equal(legacyTop.includes(5) && legacyTop.includes(8), false,
    'sinyal olmadan model favorileri dışarıda bırakıyor; koruma katmanı bu yüzden gerekli');
});

test('the plan stays monotone and deterministic across budgets', () => {
  const budgets = [96, 120, 160, 200, 300, 600, 1200];
  const plans = budgets.map((budget) => run(fixture, { budget }));
  plans.forEach((result, index) => {
    assert.equal(result.ok, true, `${budgets[index]} TL: ${result.error}`);
    assert.ok(result.plan.total <= budgets[index] + 1e-9, `${budgets[index]} TL: bütçe aşıldı`);
  });
  for (let index = 1; index < plans.length; index += 1) {
    const previous = plans[index - 1].plan.counts;
    const next = plans[index].plan.counts;
    next.forEach((count, legIndex) => {
      assert.ok(count >= previous[legIndex], `${budgets[index]} TL: ${legIndex + 1}. ayak küçüldü (${previous[legIndex]} → ${count})`);
    });
  }
  const first = run(fixture);
  const second = run(fixture);
  assert.deepEqual(first.plan.counts, second.plan.counts);
  assert.deepEqual(first.picks.map(pickedNumbers), second.picks.map(pickedNumbers));
});

test('a data-rich domestic card is untouched: no thin-data flags and the golden plan is unchanged', () => {
  const result = pipeline.runAnalysisPipeline(golden, {
    budget: 600,
    unit: 1.25,
    historicalSignals: goldenContext,
    raceEdgeProtection: true
  });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.plan.counts, [3, 3, 2, 4, 2, 3]);
  assert.equal(result.plan.columns, 432);
  assert.equal(result.plan.total, 540);
  assert.equal(result.picks.some((pick) => pick.thinDataMode), false, 'yerli veri dolu kartta veri eksik modu açılmamalı');
  // v307: banko/riskli ayak işaretleri artık YERLİ kartta da kanıta bağlı olarak kullanılır.
  // Kural: bayrak varsa kanıtı da olmalı — banko adayı yalnız doğrulanmış kilitten, riskli ayak
  // yalnız geniş Maiden/Şartlı 1 sınıfından gelir. Plansız/uydurma bayrak yok.
  result.picks.forEach((pick, index) => {
    if (pick.bankoCandidate) assert.equal(pick.bankoLocked, true, `${index + 1}. ayakta kanıtsız banko adayı`);
    if (pick.riskLeg) assert.equal(pick.allocationTier, 'hard', `${index + 1}. ayakta kanıtsız riskli ayak`);
  });
  assert.equal(result.picks.filter((pick) => pick.bankoCandidate).length <= 2, true, 'en fazla iki banko');
});

test('unit prices stay 1.25 TL domestic and 1.00 TL foreign', () => {
  assert.equal(coupon.recommendedUnitPrice('İstanbul', {}).price, 1.25);
  assert.equal(coupon.recommendedUnitPrice('Tampa Bay Downs', { foreign: true }).price, 1.00);
  const result = run(fixture);
  assert.equal(result.ok, true, result.error);
  assert.equal(Math.round(result.plan.columns * 1.0 * 100) / 100, result.plan.total);
});

test('the module is loaded before the edge layer, precached and visible in the coupon card', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const worker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
  const edgeSource = fs.readFileSync(path.join(root, 'lib/race-edge-protection.js'), 'utf8');
  assert.match(html, /<script src="\/lib\/data-fallback\.js"><\/script>/);
  assert.ok(html.indexOf('/lib/data-fallback.js') < html.indexOf('/lib/race-edge-protection.js'), 'data-fallback önce yüklenmeli');
  assert.match(worker, /\.\/lib\/data-fallback\.js/);
  assert.match(edgeSource, /require\('\.\/data-fallback'\)/);
  assert.match(edgeSource, /dataFallback\.isThinRace/);
  assert.match(edgeSource, /dataFallback\.anchorAgfTop/);
  // v353: ayak profili sıralamadan ayrılan ayak korumasında okunur.
  const legSource = fs.readFileSync(path.join(root, 'lib/edge-leg-guard.js'), 'utf8');
  assert.match(legSource, /require\('\.\/data-fallback'\)/);
  assert.match(legSource, /dataFallback\.legProfile/);
  assert.ok(html.indexOf('/lib/data-fallback.js') < html.indexOf('/lib/edge-leg-guard.js'), 'data-fallback önce yüklenmeli');
  assert.match(script, /Banko adayı/);
  assert.match(script, /Yüksek riskli ayak/);
  assert.match(script, /Veri eksik modu/);
});
