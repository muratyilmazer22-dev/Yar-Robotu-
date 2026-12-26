const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const v290 = require('./v290-locks');
const coupon = require('./coupon-optimizer');
const protection = require('./coupon-protection');
const pipeline = require('./pipeline');

const root = path.join(__dirname, '..');
const goldenFixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
const goldenContext = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));
const simFixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-12-16-altili2-sim.txt'), 'utf8');

function horse(overrides = {}) {
  return { number: 1, name: 'AT', agf: 10, modelShare: 0.1, score: 50, features: {}, ...overrides };
}

// ---- ADIM 3: Value = modelOlasiligi / AGFOlasiligi ----
test('valueRatio is model probability over AGF probability', () => {
  assert.ok(Math.abs(v290.valueRatio(0.3, 0.2) - 1.5) < 1e-9);
  assert.equal(v290.valueRatio(null, 0.2), null);
  assert.equal(v290.valueRatio(0.3, 0), null);
});

test('the value bonus lands +6..+10 on an AGF 2-5 horse with a form/weight advantage', () => {
  const field = [
    horse({ number: 1, name: 'FAV', agf: 40, modelShare: 0.45, features: { form: 60, trackFit: 50, distanceFit: 50, weightFit: 50 } }),
    horse({ number: 2, name: 'VAL', agf: 20, modelShare: 0.30, features: { form: 90, trackFit: 50, distanceFit: 50, weightFit: 50 } }),
    horse({ number: 3, name: 'C', agf: 15, modelShare: 0.10, features: { form: 40, trackFit: 50, distanceFit: 50, weightFit: 50 } }),
    horse({ number: 4, name: 'D', agf: 10, modelShare: 0.08, features: { form: 30, trackFit: 50, distanceFit: 50, weightFit: 50 } })
  ];
  const result = v290.valueBonus(field[1], 2, field);
  assert.ok(result.bonus >= 6 && result.bonus <= 10, `bonus ${result.bonus}`);
  assert.ok(result.advantage.includes('form'));
  // AGF 1 (rank 1) never gets a value bonus.
  assert.equal(v290.valueBonus(field[0], 1, field).bonus, 0);
  // A flat field (all equal features) gives no advantage -> no bonus.
  const flat = field.map((entry) => ({ ...entry, features: { form: 50, trackFit: 50, distanceFit: 50, weightFit: 50 } }));
  assert.equal(v290.valueBonus(flat[1], 2, flat).bonus, 0);
});

// ---- ADIM 3: sahte favori cezasi ----
test('an AGF favourite with two or more risks takes the -8 fake-favourite penalty', () => {
  const risky = horse({ number: 1, agf: 40, modelShare: 0.4, daysSinceLastRace: 60, weightExtra: 4, features: { form: 50, trackFit: 50, distanceFit: 50 } });
  const field = [risky, horse({ number: 2, agf: 20 })];
  const result = v290.fakeFavoritePenalty(risky, 1, field);
  assert.equal(result.penalty, -8);
  assert.ok(result.risks.length >= 2);
  // One risk only -> no penalty.
  const oneRisk = horse({ number: 1, agf: 40, daysSinceLastRace: 60, features: { form: 50, trackFit: 50, distanceFit: 50 } });
  assert.equal(v290.fakeFavoritePenalty(oneRisk, 1, [oneRisk, horse({ number: 2 })]).penalty, 0);
  // Not the AGF favourite -> no penalty.
  assert.equal(v290.fakeFavoritePenalty(risky, 2, field).penalty, 0);
});

// ---- ADIM 4: tempo cakismasi ----
test('three or more front runners flip the tempo and move front horses down and closers up', () => {
  const feat = { form: 50, trackFit: 50, distanceFit: 50, weightFit: 50 };
  const field = [
    horse({ number: 1, name: 'F1', score: 60, runningStyle: 'front', features: feat }),
    horse({ number: 2, name: 'F2', score: 60, runningStyle: 'kaçak', features: feat }),
    horse({ number: 3, name: 'F3', score: 60, runningStyle: 'ön grup', features: feat }),
    horse({ number: 4, name: 'C1', score: 60, runningStyle: 'closer', features: feat }),
    horse({ number: 5, name: 'C2', score: 60, runningStyle: 'sprinter', features: feat })
  ];
  assert.equal(v290.tempoClash(field).active, true);
  const adjusted = v290.protectRanking({ no: 1 }, field, {});
  const byNumber = new Map(adjusted.map((entry) => [entry.number, entry]));
  assert.equal(byNumber.get(1).score, 56); // front -4 (tek risk -> sahte favori cezasi yok)
  assert.equal(byNumber.get(4).score, 66); // closer +6
  // Two front runners only -> tempo is normal, no adjustment.
  const calm = field.slice(0, 2).concat([horse({ number: 4, runningStyle: 'closer', features: feat })]);
  assert.equal(v290.tempoClash(calm).active, false);
});

// ---- ADIM 1: banko guven esigi ----
test('the banko gate needs the gap, the race type and no fake-favourite risk', () => {
  assert.equal(v290.bankoConditions({ type: 'Handikap' }, { ranked: [{ score: 70 }, { score: 58 }] }).ok, true);
  assert.equal(v290.bankoConditions({ type: 'Handikap' }, { ranked: [{ score: 70 }, { score: 60 }] }).ok, false, 'gap < 12');
  assert.equal(v290.bankoConditions({ type: 'Maiden' }, { ranked: [{ score: 70 }, { score: 58 }] }).ok, false, 'maiden');
  assert.equal(v290.bankoConditions({ type: 'Şartlı 1' }, { ranked: [{ score: 70 }, { score: 58 }] }).ok, false, 'şartlı-1');
  assert.equal(v290.bankoConditions({ type: 'Handikap' }, { ranked: Array.from({ length: 14 }, (_, i) => ({ score: 70 - i })) }).ok, false, '14+ handikap');
  const risky = { ranked: [{ score: 70, daysSinceLastRace: 50 }, { score: 55 }] };
  assert.equal(v290.bankoConditions({ type: 'Handikap' }, risky).ok, false, 'sahte favori riski');
});

// ---- ADIM 2: etiket <-> at sayisi kilidi ----
test('labelForCount never lets a label contradict its horse count', () => {
  for (let count = 1; count <= 7; count += 1) {
    for (const chaos of [true, false]) {
      const label = v290.labelForCount(count, { chaos, shape: { key: 'hard' } });
      if (label.key === 'chaos') assert.ok(count >= 4, `${count} at "Kaos" olamaz`);
      if (label.key === 'banko') assert.equal(count, 1);
      if (label.key === 'easy') assert.ok(count >= 2 && count <= 3);
      if (label.key === 'hard') assert.ok(count >= 3 && count <= 4);
    }
  }
});

test('a single-pick leg names its real reason: validated banko, budget cut or one-horse field', () => {
  const validated = v290.labelForCount(1, { validated: true });
  const budget = v290.labelForCount(1, { validated: false });
  const onlyOne = v290.labelForCount(1, { validated: false, onlyOneHorse: true });
  assert.equal(validated.label, 'Banko ayak (tek at)');
  assert.equal(budget.label, 'Tek at (bütçe)');
  assert.equal(onlyOne.label, 'Tek at (sahada tek)');
  // "Banko" yalnızca doğrulanmış tek atta yazılır; üçü de tek atlı ayaktır (anahtar korunur).
  for (const label of [validated, budget, onlyOne]) assert.equal(label.key, 'banko');
  assert.notEqual(budget.label, validated.label);
});

// ---- ADIM 5 TEST 1: birim fiyat ----
test('TEST 1 · 72 columns cost 90.00 TL domestic and 72.00 TL foreign', () => {
  const domestic = coupon.recommendedUnitPrice('İstanbul', {});
  const foreign = coupon.recommendedUnitPrice('Gulfstream Park', { foreign: true });
  assert.equal(domestic.price, 1.25);
  assert.equal(foreign.price, 1.0);
  assert.equal(Math.round(72 * domestic.price * 100) / 100, 90);
  assert.equal(Math.round(72 * foreign.price * 100) / 100, 72);
  // A real plan always keeps total = columns x unit (unit price never changes the picks).
  const run = pipeline.runAnalysisPipeline(goldenFixture, { budget: 600, unit: 1.25, historicalSignals: goldenContext });
  assert.equal(run.ok, true, run.error);
  assert.equal(Math.round(run.plan.columns * 1.25 * 100) / 100, run.plan.total);
});

// ---- ADIM 5 TEST 2: kaos >= 4, banko yalnizca sartlarla ----
test('TEST 2 · no leg labelled "Kaos ayak" carries fewer than 4 horses, and no unvalidated single', () => {
  const cases = [
    { fixture: goldenFixture, context: goldenContext, budgets: [80, 120, 200, 300, 400, 600, 900, 1200] },
    { fixture: simFixture, context: null, budgets: [80, 120, 200, 300, 400, 600, 900, 1200] }
  ];
  for (const { fixture, context, budgets } of cases) {
    for (const budget of budgets) {
      const run = pipeline.runAnalysisPipeline(fixture, { budget, unit: 1.25, historicalSignals: context });
      assert.equal(run.ok, true, `${budget} TL: ${run.error}`);
      run.plan.counts.forEach((count, index) => {
        const key = run.picks[index].difficulty.key;
        if (key === 'chaos') assert.ok(count >= 4, `${budget} TL ${index + 1}. ayak "Kaos ayak" ama ${count} at`);
        if (count === 1 && run.picks[index].ranked.length > 1) {
          const pick = run.picks[index];
          assert.equal(protection.isValidatedSingle(pick), true, `${budget} TL ${index + 1}. ayak dogrulanmamis tek at`);
          // İki meşru kaynak: v290 banko şartları VEYA banko kilidi (kanıtı yeniden hesaplanır).
          const v290ok = v290.bankoConditions(run.races[index], pick).ok;
          const lockOk = pick.bankoLocked === true && protection.bankoLockOf(pick).locked === true;
          assert.equal(v290ok || lockOk, true, `${budget} TL ${index + 1}. ayak banko sarti saglanmiyor`);
        }
      });
    }
  }
});

// ---- ADIM 5 TEST 3: 16.12.2026 Istanbul 2. Altili simulasyonu ----
test('TEST 3 · the 16.12.2026 Istanbul 2nd Altili simulation keeps leg 1 off a single and loads the wide Maiden leg', () => {
  const run = pipeline.runAnalysisPipeline(simFixture, { budget: 300, unit: 1.25 });
  assert.equal(run.ok, true, run.error);
  assert.equal(run.races.length, 6, '6 ayak okunmalı');
  // 1. ayak tek ata inmez (banko sartlari saglanmiyor).
  assert.ok(run.plan.counts[0] >= 2, `1. ayak tek at: ${run.plan.counts[0]}`);
  assert.notEqual(run.picks[0].difficulty.key, 'banko');
  // v307: tasarruf edilen kolonlar GENİŞ Maiden/Şartlı 1 ayağına yığılır (bu kartta 6. koşu,
  // 1200 m Kum, 10 at) ve o ayak 4-6 at taşır. Toplam kolon/tutar bütçe içinde kalır.
  assert.ok(run.plan.counts[5] >= 4, `Maiden ayak ${run.plan.counts[5]} at`);
  // Etiket↔at sayısı kilidi her ayakta korunur: "Kaos ayak" 4'ten az at taşıyamaz.
  run.picks.forEach((pick, index) => {
    if (pick.difficulty?.key === 'chaos') assert.ok(run.plan.counts[index] >= 4, `${index + 1}. ayak Kaos ama ${run.plan.counts[index]} at`);
  });
  // Doğrulanmamış tek at yok.
  run.plan.counts.forEach((count, index) => {
    if (count === 1) assert.equal(run.picks[index].bankoLocked, true, `${index + 1}. ayak doğrulanmamış tek at`);
  });
});

// ---- REGRESYON: altin kartta v290 hicbir kural tetiklenmez (bayt-esit) ----
test('the v290 scoring layer is a byte-equal no-op on the golden card', () => {
  const run = pipeline.runAnalysisPipeline(goldenFixture, { budget: 600, unit: 1.25, historicalSignals: goldenContext });
  const withoutV290 = pipeline.runAnalysisPipeline(goldenFixture, { budget: 600, unit: 1.25, historicalSignals: goldenContext, v290Scoring: false });
  assert.deepEqual(run.plan.counts, withoutV290.plan.counts);
  assert.deepEqual(
    run.rankings.map((race) => race.map((horse) => [horse.number, horse.score])),
    withoutV290.rankings.map((race) => race.map((horse) => [horse.number, horse.score]))
  );
  assert.equal(run.plan.columns, 432);
  assert.equal(run.plan.total, 540);
});

test('protectRanking is deterministic and leaves the input untouched when disabled', () => {
  const field = [
    horse({ number: 1, score: 60, runningStyle: 'front', agf: 40, modelShare: 0.4 }),
    horse({ number: 2, score: 60, runningStyle: 'kaçak', agf: 20, modelShare: 0.2 }),
    horse({ number: 3, score: 60, runningStyle: 'ön grup', agf: 15, modelShare: 0.15 }),
    horse({ number: 4, score: 60, runningStyle: 'closer', agf: 10, modelShare: 0.1 })
  ];
  const frozen = JSON.parse(JSON.stringify(field));
  const disabled = v290.protectRanking({ no: 1 }, field, { enabled: false });
  assert.equal(disabled, field, 'enabled:false ayni diziyi donmeli');
  assert.deepEqual(field, frozen, 'girdi degismemeli');
  const a = v290.protectRanking({ no: 1 }, field, {});
  const b = v290.protectRanking({ no: 1 }, field, {});
  assert.deepEqual(a.map((entry) => [entry.number, entry.score]), b.map((entry) => [entry.number, entry.score]));
});

// ---- KABLOLAMA: modul index.html ve service worker'da, coupon-protection'dan once ----
test('the module is wired before coupon-protection and precached', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const worker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  const protectionSrc = fs.readFileSync(path.join(root, 'lib/coupon-protection.js'), 'utf8');
  assert.ok(html.indexOf('/lib/v290-locks.js') < html.indexOf('/lib/coupon-protection.js'), 'v290-locks coupon-protection oncesinde yuklenmeli');
  assert.match(worker, /"\.\/lib\/v290-locks\.js"/);
  assert.match(protectionSrc, /require\('\.\/v290-locks'\)/);
  assert.match(protectionSrc, /bankoConditions/);
  assert.match(protectionSrc, /labelForCount/);
  assert.match(protectionSrc, /scratched === true/, 'buildLeg cikti/kosmaz atlari suzmeli');
});

// ---- KURAL 3: NaN guvenligi (maiden/tay, veri yok) ----
test('a maiden with no workout/history never produces NaN in the scoring layer', () => {
  const feat = { form: null, trackFit: null, distanceFit: null, weightFit: null };
  const field = [
    { number: 1, name: 'TAY A', agf: null, modelShare: null, score: 50, features: feat, runningStyle: 'front' },
    { number: 2, name: 'TAY B', agf: 10, modelShare: null, score: 50, features: feat, runningStyle: 'kaçak' },
    { number: 3, name: 'TAY C', agf: 5, modelShare: null, score: 50, features: feat, runningStyle: 'ön grup' },
    { number: 4, name: 'TAY D', agf: null, modelShare: null, score: 50, features: feat, runningStyle: 'closer' }
  ];
  const out = v290.protectRanking({ no: 1, raceType: 'Maiden' }, field, {});
  for (const horse of out) {
    assert.ok(Number.isFinite(horse.score), `skor NaN: #${horse.number}`);
    assert.ok(horse.modelShare === undefined || Number.isFinite(horse.modelShare), `modelShare NaN: #${horse.number}`);
  }
  // Bolme guvenligi: payda 0/null/undefined -> null (NaN degil).
  assert.equal(v290.valueRatio(0.2, 0), null);
  assert.equal(v290.valueRatio(0.2, null), null);
  assert.equal(v290.valueRatio(null, 0.2), null);
});

// ---- KURAL 4: cikti / kosmaz at kupona girmez, banko olmaz ----
test('scratched horses are filtered from the coupon and never adjusted or banko', () => {
  const units = [
    { number: 1, name: 'AKTİF', score: 70, agf: 30, modelShare: 0.3, features: {}, scratched: false },
    { number: 2, name: 'ÇIKTI', score: 99, agf: 40, modelShare: 0.4, features: {}, scratched: true }
  ];
  const leg = protection.buildLeg({ no: 1, horses: units }, units, {});
  assert.ok(!leg.ranked.some((unit) => unit.number === 2), 'cikti at kupon siralamasinda');
  const adjusted = v290.protectRanking({ no: 1 }, units, {});
  const scratchedEntry = adjusted.find((horse) => horse.number === 2);
  assert.ok(scratchedEntry, 'cikti at korunmali (siralama disi)');
  assert.equal(scratchedEntry.score, 99, 'cikti atin skoru degismemeli');
  assert.ok(!adjusted.slice(0, adjusted.length - 1).some((horse) => horse.number === 2), 'cikti at aktiflerin arasina girmemeli');
});

// ---- KURAL 7: mantiksal celiski oz-denetimi (a/b/c) ----
test('self-audit: no Kaos<4 label, no invalid banko, total never exceeds budget', () => {
  const cases = [
    { fixture: goldenFixture, context: goldenContext },
    { fixture: simFixture, context: null }
  ];
  const budgets = [80, 120, 200, 300, 400, 600, 900, 1200, 1800];
  for (const { fixture, context } of cases) {
    for (const budget of budgets) {
      const run = pipeline.runAnalysisPipeline(fixture, { budget, unit: 1.25, historicalSignals: context });
      if (!run.ok) continue; // dusuk butcede ekonomik yol script.js'te; burada yalniz dogrulanmis planlar.
      assert.ok(run.plan.total <= budget + 1e-9, `(c) ${budget} TL asildi: ${run.plan.total}`);
      run.plan.counts.forEach((count, index) => {
        const key = run.picks[index].difficulty.key;
        // (a) "Kaos ayak" etiketi 4'ten az atla gorunmez.
        if (key === 'chaos') assert.ok(count >= 4, `(a) ${budget} TL ${index + 1}. ayak Kaos ${count} at`);
        // (b) Banko (tek at) yalnizca dort sart saglaninca.
        if (count === 1 && run.picks[index].ranked.length > 1) {
          assert.equal(protection.isValidatedSingle(run.picks[index]), true, `(b) ${budget} TL ${index + 1}. ayak dogrulanmamis tek at`);
          {
            const pick = run.picks[index];
            const v290ok = v290.bankoConditions(run.races[index], pick).ok;
            const lockOk = pick.bankoLocked === true && protection.bankoLockOf(pick).locked === true;
            assert.equal(v290ok || lockOk, true, `(b) ${budget} TL ${index + 1}. ayak banko sarti`);
          }
        }
      });
    }
  }
});

// ---- KURAL 5: dusuk butce kilitlemez + uyari metni ----
test('the low-budget chaos warning is wired in the UI and the budget is never locked', () => {
  const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
  assert.match(script, /Seçilen bütçe tüm kaos ayakları 4 atla kapatmak için yetersiz, maksimum kapsama göre optimize edildi\./);
  assert.match(script, /const chaosShort = Array\.isArray\(coupon\.picks\)/);
  assert.match(script, /pick\.chaosLeg === true && Number\(pick\.count\) < 4/);
  // Ekonomik kurgu (dusuk butce) yolu korunuyor: sistem kilitlenmez, sigani uretir.
  assert.match(script, /economy: planned\.economy/);
});

// ---- KURAL 4 (BOLUM 1): kisa, sade rozetler ----
test('signalBadges turns v290 notes into short UI labels (value/fake-favorite/tempo)', () => {
  assert.deepEqual(v290.signalBadges({ v290: { notes: ['value'] } }), [{ key: 'value', label: 'Değer Bonusu', tone: 'good' }]);
  assert.deepEqual(v290.signalBadges({ v290: { notes: ['fakeFavorite'] } }), [{ key: 'fakeFavorite', label: 'Sahte Favori', tone: 'warn' }]);
  assert.deepEqual(v290.signalBadges({ v290: { notes: ['tempoFront'] } }), [{ key: 'tempoFront', label: 'Yüksek Tempo', tone: 'warn' }]);
  // Ekuri biriminde temsilci uyesinin rozeti bulunur.
  assert.equal(v290.signalBadges({ members: [{ v290: { notes: ['tempoCloser'] } }] })[0].label, 'Tempo +');
  assert.deepEqual(v290.signalBadges({}), []);
});

test('raceTempo flags 3+ front runners and ignores scratched horses', () => {
  const active = v290.raceTempo([
    { runningStyle: 'front' }, { runningStyle: 'kaçak' }, { runningStyle: 'ön grup' }, { runningStyle: 'closer' }
  ]);
  assert.equal(active.active, true);
  assert.equal(active.fronts, 3);
  assert.equal(active.closers, 1);
  const withScratched = v290.raceTempo([
    { runningStyle: 'front' }, { runningStyle: 'front' }, { runningStyle: 'front', scratched: true }, { runningStyle: 'closer' }
  ]);
  assert.equal(withScratched.fronts, 2);
  assert.equal(withScratched.active, false);
});
