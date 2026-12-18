// v320.1 — ÇİFT AGF DEVAM SATIRI / YANLIŞ "Eksik kopyalama" UYARISI (golden).
//
// KÖK NEDEN: TJK çift AGF'li kartlarda 2. Altılı AGF'si at satırının ALTINDA ayrı bir satır
// olarak kopyalanır (`%27(2)`). Parser bu satırı bir üstteki atın AGF hücresine katlar ve
// `horse.agf` hücredeki SON değeri (2. Altılı) taşır. Uzun oranlı son atın 2. Altılı AGF'si
// `%0` olduğunda eski `hasMarket` testi (agf > 0 || odds > 0) bu atı "piyasa verisi yok" sanıp
// YANLIŞ yarım kopyalama uyarısı üretiyordu (Penn National / Turfway Park 3–6. koşular).
//
// FİKSTÜRLER SİMÜLASYONDUR: TJK program sayfası bu ortamdan alınamadı (HTTP 429). Kullanıcının
// verdiği gerçek yapı korunur (8 koşu, 3–6. koşularda çift AGF satırı, 999.99 yer tutucu oranlar,
// Koşmaz atlar, 2. Altılı AGF'si %0 olan son atlar). At adları temsilîdir; uydurma sonuç yoktur.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const parserGuard = require('../lib/parser-guard.js');
const bulletinStatus = require('../lib/bulletin-status.js');
const foreign = require('../lib/intelligence/foreignRaceAnalyzer.js');
const unitPrice = require('../lib/unit-price.js');
const scoring = require('../scoring.js');
const ekuri = require('../lib/ekuri.js');
const protection = require('../lib/coupon-protection.js');
const couponOptimizer = require('../lib/coupon-optimizer.js');
const couponEngine = require('../lib/coupon-engine.js');
const masterGate = require('../lib/master-audit-gate.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const FIXTURES = [
  { file: 'fixtures/penn-national-2026-12-18-tjk-copy.txt', city: 'Penn National', horses: 10, scratched: [[3, 7], [6, 3], [6, 4], [7, 2]] },
  { file: 'fixtures/turfway-park-2026-12-18-tjk-copy.txt', city: 'Turfway Park', horses: 9, scratched: [[3, 7], [6, 3], [6, 4], [7, 2]] }
];

function card(fixture) {
  const text = read(fixture.file);
  const detailed = parser.parseRacesDetailed(parserGuard.mergeAgfContinuationLines(text));
  const unit = unitPrice.resolveUnitPrice({ rawText: text, foreign: true });
  const guarded = parserGuard.guard(detailed, { unitPrice: unit, foreign: true });
  const inspection = bulletinStatus.inspect({ parsed: detailed, bulletinText: text });
  return { text, detailed, guarded, unit, inspection };
}

function buildPool(races, ordinal) {
  const start = ordinal === 1 ? 1 : 3;
  const poolRaces = JSON.parse(JSON.stringify(races.filter((race) => race.no >= start && race.no < start + 6)));
  foreign.applyPoolAgf(poolRaces, ordinal);
  const legs = poolRaces.map((race) => protection.buildLeg(
    race,
    ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true })),
    { foreignContext: true, marketFirst: true }
  ));
  return { poolRaces, legs, picks: protection.legsToPicks(legs) };
}

function planPool(pool, budget, unit) {
  const planned = protection.planCoupon(pool.picks, budget, unit, 'auto', {});
  assert.equal(planned.ok, true, planned.error);
  let picks = pool.picks;
  let plan = planned.plan;
  const audit = couponEngine.audit(picks, plan, budget, unit, { requireBudgetUse: true });
  if (audit.ok) { picks = audit.picks; plan = audit.plan; }
  const master = masterGate.run({
    picks,
    plan,
    budget,
    unit,
    guards: { parser: { signal: 'LOCAL_GUARD_PASS' }, analysis: { signal: 'LOCAL_GUARD_PASS' }, coupon: audit },
    repair: (failures, attempt, state) => {
      const repaired = couponEngine.repair(state.picks, state.plan, failures, budget, unit);
      return repaired?.ok ? { picks: repaired.picks, plan: repaired.plan } : null;
    },
    maxAttempts: 3
  });
  return { planned, audit, master, picks, plan };
}

test('v320.1: hasPublishedMarket — yayınlanmış AGF %0 veridir, 999.99 yer tutucu değildir', () => {
  assert.equal(parserGuard.hasPublishedMarket({ agf: 0, odds: null, agfValues: [1, 0] }), true, '%0 yayınlanmış AGF veridir');
  assert.equal(parserGuard.hasPublishedMarket({ agf: 0, odds: null, agfValues: [0, 0] }), true, 'her iki havuzda %0 de veridir');
  assert.equal(parserGuard.hasPublishedMarket({ agf: 27, odds: null }), true);
  assert.equal(parserGuard.hasPublishedMarket({ agf: null, odds: 4.2 }), true);
  assert.equal(parserGuard.hasPublishedMarket({ agf: null, odds: 999.99 }), false, '999.99 yer tutucu yayınlanmış oran değildir');
  assert.equal(parserGuard.hasPublishedMarket({ agf: null, odds: null, agfValues: [] }), false);
  assert.equal(parserGuard.hasPublishedMarket({}), false);
  assert.equal(parserGuard.isAgfContinuationLine('%27(2)'), true);
  assert.equal(parserGuard.isAgfContinuationLine('  %57 (1) '), true);
  assert.equal(parserGuard.isAgfContinuationLine('1 | PEN R3 H1 (USA) | 4y'), false);
});

test('v320.1: tam TJK kopyasında "Eksik kopyalama" uyarısı ÇIKMAZ (Penn National + Turfway Park)', () => {
  for (const fixture of FIXTURES) {
    const { detailed, inspection, unit, guarded } = card(fixture);
    assert.equal(detailed.races.length, 8, `${fixture.city}: 8 koşu`);
    assert.equal(guarded.ok, true, `${fixture.city}: ${guarded.errors.join(' ')}`);
    assert.equal(unit.price, 1.0);
    assert.equal(unit.foreign, true);
    assert.equal(parser.parseBulletinMetadata(read(fixture.file)).countryCode, 'US');
    assert.deepEqual(inspection.truncations, [], `${fixture.city}: yarım kopyalama uyarısı olmamalı`);
    assert.equal(inspection.hasTruncation, false);
    assert.equal(
      [...(detailed.warnings || []), ...(guarded.warnings || [])].some((line) => /Eksik kopyalama/.test(line)),
      false,
      `${fixture.city}: hiçbir katmanda "Eksik kopyalama" olmamalı`
    );
    // Tetikleyici at: 3. koşunun son atı, 2. Altılı AGF'si %0 ve oranı 999.99 (→ null).
    // Eski kural (agf > 0 || odds > 0) bu atı YANLIŞLIKLA yarım sanıyordu.
    const race3 = detailed.races.find((race) => race.no === 3);
    const last = race3.horses[race3.horses.length - 1];
    assert.equal(Number(last.agf), 0);
    assert.equal(last.odds, null);
    assert.equal(Array.isArray(last.agfValues) && last.agfValues.length, 2, 'iki AGF değeri korunur');
    assert.equal(parserGuard.hasPublishedMarket(last), true);
  }
});

test('v320.1: devam satırı (%27(2)) tek başına yarım satır sayılmaz', () => {
  const text = [
    'Turfway Park ABD 18.12.2026 Cuma',
    'İkramiye: 24.000 $',
    '1. Koşu 18.00 Handikap 14, 1300 Kum',
    ['N', 'At İsmi', 'Yaş', 'Sıklet', 'Jokey', 'HP', 'Son 6', 'KGS', 'Gny', 'AGF', 'St'].join('\t'),
    ['1', 'TUR R1 H1 (USA)', '4y', '55', 'J.RIDER', '78', '123456', '19', '4,40', '%28(1)', '1'].join('\t'),
    '%11(1)',
    ['2', 'TUR R1 H2 (USA)', '4y', '55', 'J.RIDER', '76', '123456', '20', '5,80', '%25(2)', '2'].join('\t'),
    '%0(2)'
  ].join('\n');
  const detailed = parser.parseRacesDetailed(parserGuard.mergeAgfContinuationLines(text));
  const inspection = bulletinStatus.inspect({ parsed: detailed, bulletinText: text });
  assert.deepEqual(inspection.truncations, []);
  assert.deepEqual(bulletinStatus.detectTruncatedTail(text, detailed.races), []);
  assert.equal(detailed.races[0].horses[1].agf, 0);
  assert.deepEqual(detailed.races[0].horses[1].agfValues, [25, 0]);
});

test('v320.1: gerçekten yarım kesilmiş satırda uyarı HÂLÂ tetiklenir', () => {
  const header = ['N', 'At İsmi', 'Yaş', 'Sıklet', 'Jokey', 'HP', 'Son 6', 'KGS', 'Gny', 'AGF', 'St'].join('\t');
  const full = [
    'Turfway Park ABD 18.12.2026 Cuma',
    'İkramiye: 24.000 $',
    '1. Koşu 18.00 Handikap 14, 1300 Kum',
    header,
    ['1', 'TUR R1 H1 (USA)', '4y', '55', 'J.RIDER', '78', '123456', '19', '4,40', '%28(1)', '1'].join('\t'),
    ['2', 'TUR R1 H2 (USA)', '4y', '55', 'J.RIDER', '76', '123456', '20', '5,80', '%25(2)', '2'].join('\t'),
    ['3', 'TUR R1 H3 (USA)', '4y', '55', 'J.RIDER', '74', '123456', '21', '7,20', '%22(3)', '3'].join('\t')
  ];

  // (a) Son at satırı AGF/Ganyan hücrelerinden ÖNCE kesilmiş: piyasa verisi hiç yok.
  const cutMidRow = [...full.slice(0, 6), ['3', 'TUR R1 H3 (USA)', '4y', '55', 'J.RIDER'].join('\t')].join('\n');
  const midParsed = parser.parseRacesDetailed(parserGuard.mergeAgfContinuationLines(cutMidRow));
  const midInspection = bulletinStatus.inspect({ parsed: midParsed, bulletinText: cutMidRow });
  assert.equal(midInspection.truncations.length >= 1, true, 'piyasa verisi olmayan kesik satır uyarı üretmeli');
  assert.match(midInspection.truncations[0].message, /^⚠️ Eksik kopyalama tespit edildi: 1\. Koşu 3 nolu atın verisi yarım!$/);

  // (b) Metin düzeyi: kuyruk satırı başlıktan dar ve at numarasıyla başlıyor.
  const cutTail = [...full, ['4', 'TUR R1 H4 (USA)', '4y'].join('\t')].join('\n');
  const tailParsed = parser.parseRacesDetailed(parserGuard.mergeAgfContinuationLines(cutTail));
  const tail = bulletinStatus.detectTruncatedTail(cutTail, tailParsed.races);
  assert.equal(tail.length, 1);
  assert.equal(tail[0].horseNo, 4);
  assert.match(tail[0].message, /Eksik kopyalama tespit edildi: 1\. Koşu 4 nolu atın verisi yarım!/);
});

test('v320.1: 1. ve 2. Altılı kuponları tek ata düşmeden kurulur, Koşmaz atlar elenir', () => {
  for (const fixture of FIXTURES) {
    const { text, guarded, unit } = card(fixture);
    const pools = couponOptimizer.getPoolPlan(guarded.races, text);
    assert.deepEqual(pools.map((pool) => pool.start), [1, 3], `${fixture.city}: 1–6 ve 3–8`);
    assert.deepEqual(pools.map((pool) => pool.ordinal), [1, 2]);
    for (const ordinal of [1, 2]) {
      const pool = buildPool(guarded.races, ordinal);
      const result = planPool(pool, 240, unit.price);
      assert.equal(result.master.ok, true, `${fixture.city} ${ordinal}. havuz: ${JSON.stringify(result.master.failures)}`);
      assert.equal(result.master.safeFallback, false, `${fixture.city} ${ordinal}. havuz güvenli yedeğe düşmemeli`);
      assert.equal(result.master.degraded, false, `${fixture.city} ${ordinal}. havuz kalkan uyarısına düşmemeli`);
      assert.equal(result.plan.counts.length, 6);
      assert.equal(result.plan.counts.every((count) => count >= 2), true, `${fixture.city} ${ordinal}. havuz tek ata düşmemeli: ${result.plan.counts}`);
      assert.ok(result.plan.columns * unit.price <= 240 + 1e-9);
      // Koşmaz atlar ne havuzda ne seçimlerde.
      for (const [raceNo, number] of fixture.scratched) {
        const race = pool.poolRaces.find((entry) => entry.no === raceNo);
        const numbers = race?.horses.map((horse) => Number(horse.number ?? horse.no)) || [];
        assert.equal(numbers.includes(number), false, `${fixture.city} ${ordinal}. havuz ${raceNo}. koşu #${number} elenmeli`);
        for (const pick of result.picks) {
          if (Number(pick.no) !== raceNo) continue;
          const selected = (pick.ranked || []).slice(0, Number(pick.count)).map((unitItem) => Number(unitItem.number ?? unitItem.no));
          assert.equal(selected.includes(number), false, `${fixture.city} ${ordinal}. havuz ${raceNo}. ayak #${number} seçilmemeli: ${selected}`);
        }
      }
    }
  }
});

test('v320.1: çift AGF havuz eşlemesi ve kupon determinizmi korunur', () => {
  for (const fixture of FIXTURES) {
    const first = card(fixture);
    const second = card(fixture);
    const a = planPool(buildPool(first.guarded.races, 2), 240, 1);
    const b = planPool(buildPool(second.guarded.races, 2), 240, 1);
    assert.deepEqual(a.plan.counts, b.plan.counts);
    assert.equal(a.plan.columns, b.plan.columns);
    // 2. Altılı alt AGF satırını kullanır (3. koşu #1: üst %28, alt %13).
    const secondPool = buildPool(first.guarded.races, 2);
    const race3 = secondPool.poolRaces.find((race) => race.no === 3);
    const top = race3.horses.find((horse) => Number(horse.number ?? horse.no) === 1);
    assert.deepEqual(top.agfValues, [28, 13]);
    assert.equal(top.agf, 13, '2. Altılı alt AGF satırını kullanmalı');
    const firstPool = buildPool(first.guarded.races, 1);
    const firstRace3 = firstPool.poolRaces.find((race) => race.no === 3);
    assert.equal(firstRace3.horses.find((horse) => Number(horse.number ?? horse.no) === 1).agf, 28);
  }
});
