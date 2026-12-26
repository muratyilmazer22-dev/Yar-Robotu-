const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const scoring = require('../scoring');
const ekuri = require('./ekuri');
const protection = require('./coupon-protection');
const maiden = require('./maiden-protection');

const root = path.join(__dirname, '..');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/adana-2026-12-15-r2-silent-deep.json'), 'utf8'));

function horse(overrides = {}) {
  return {
    number: 1,
    name: 'AT',
    age: 3,
    hp: 40,
    agf: 20,
    form: '21',
    bestTime: '1.24.00',
    s20: 14,
    daysSinceLastRace: 20,
    weight: 56,
    features: {},
    score: 50,
    modelShare: 0.1,
    ...overrides
  };
}

test('isMaidenRace recognises Maiden and Şartlı 1 but not Handikap or Şartlı 2', () => {
  assert.equal(maiden.isMaidenRace({ type: 'Maiden' }), true);
  assert.equal(maiden.isMaidenRace({ raceType: { label: 'Maiden / Şartlı' } }), true);
  assert.equal(maiden.isMaidenRace({ type: 'Şartlı 1' }), true);
  assert.equal(maiden.isMaidenRace({ title: '2 Yaşlı İngiliz Maiden' }), true);
  assert.equal(maiden.isMaidenRace({ type: 'Handikap 16' }), false);
  assert.equal(maiden.isMaidenRace({ type: 'Şartlı 2' }), false);
  assert.equal(maiden.isMaidenRace({}), false);
});

test('maiden neutral floor lifts a data-less horse to 85% of the race average', () => {
  const race = { no: 1, type: 'Maiden', horses: [] };
  const ranked = [
    horse({ number: 1, name: 'GÜÇLÜ', hp: 50, bestTime: '1.22.00', score: 80, modelShare: 0.5 }),
    horse({ number: 2, name: 'ORTA', hp: 45, bestTime: '1.23.00', score: 60, modelShare: 0.3 }),
    horse({ number: 3, name: 'VERİSİZ', hp: null, bestTime: '', score: 20, modelShare: 0.2 })
  ];
  const result = maiden.protectRanking(race, ranked);
  const target = result.find((entry) => entry.number === 3);
  // average = (80 + 60 + 20) / 3 = 53.33; floor = 45.33
  assert.equal(target.protection.applied.includes('neutralBase'), true);
  assert.ok(Math.abs(target.protection.neutralBase - 45.3) < 0.06, `neutral ${target.protection.neutralBase}`);
  assert.ok(target.score >= 45.3, `score ${target.score}`);
  assert.equal(result.maidenProtection.neutralApplied, 1);
});

test('non-maiden race does not apply the neutral floor', () => {
  const race = { no: 1, type: 'Handikap', horses: [] };
  const ranked = [
    horse({ number: 1, name: 'A', hp: 50, score: 80 }),
    horse({ number: 2, name: 'B', hp: null, bestTime: '', score: 20 })
  ];
  const result = maiden.protectRanking(race, ranked);
  assert.equal(result.find((entry) => entry.number === 2).protection.applied.includes('neutralBase'), false);
});

test('restFit ağırlığı 0: dinlenme cezası silme kolu yok, yalnız hazırlık teyidi var', () => {
  // v292: restFit ağırlığı 0 olduğu için "cezayı %70 sil" kolu skoru hiç değiştiremiyordu;
  // hazır at da artık ceza almıyor (restFit 65). Kol kaldırıldı, hazırlık teyidi korundu.
  const race = { no: 1, type: 'Handikap', horses: [] };
  const ranked = [
    horse({ number: 1, name: 'UZUN ARA', age: 2, daysSinceLastRace: 181, s20: 19, features: { restFit: 65 }, score: 50 }),
    horse({ number: 2, name: 'NORMAL', age: 5, daysSinceLastRace: 20, s20: 19, features: { restFit: 65 }, score: 50 })
  ];
  const result = maiden.protectRanking(race, ranked);
  const target = result.find((entry) => entry.number === 1);
  assert.equal(target.protection.applied.includes('kgsRelief'), false, 'ceza silme kolu artık yok');
  assert.equal(target.protection.applied.includes('kgsReady'), true, 'hazırlık teyidi verilmeli');
  assert.ok(target.protection.kgsReady > 0);
});

test('a ready long-rest horse (restFit >= 50) gets the bounded readiness bonus', () => {
  const race = { no: 1, type: 'Maiden', horses: [] };
  const ranked = [
    horse({ number: 1, name: 'HAZIR', age: 3, daysSinceLastRace: 150, s20: 18, features: { restFit: 65 }, score: 50 }),
    horse({ number: 2, name: 'KISA', age: 3, daysSinceLastRace: 20, s20: 18, features: { restFit: 65 }, score: 50 })
  ];
  const result = maiden.protectRanking(race, ranked);
  const target = result.find((entry) => entry.number === 1);
  assert.equal(target.protection.applied.includes('kgsReady'), true);
  assert.equal(target.protection.kgsReady, maiden.KGS_READY_BONUS);
  assert.equal(result.find((entry) => entry.number === 2).protection.applied.includes('kgsReady'), false);
});

test('stable win-rate bonus uses archive statistics, never a hard-coded name list', () => {
  // v346 — Koda gömülü sahip/eküri isim listesi KALDIRILDI. Bonus artık yalnız arşiv
  // istatistiğiyle (en az 20 start + >= %20 kazanma oranı) ve pedigri ilk-3 şartıyla verilir.
  const race = { no: 1, type: 'Handikap', horses: [] };
  const ranked = [
    horse({ number: 1, name: 'İSTATİSTİKLİ', owner: 'SERDAL ADALI', stableStarts: 40, stableWinRate: 0.28, features: { pedigree: 90 }, score: 50 }),
    horse({ number: 2, name: 'İKİ', features: { pedigree: 80 }, score: 50 }),
    horse({ number: 3, name: 'ÜÇ', features: { pedigree: 70 }, score: 50 }),
    horse({ number: 4, name: 'SADECE İSİM', trainer: 'FEDAI KAHRAMAN', features: { pedigree: 10 }, score: 50 })
  ];
  const result = maiden.protectRanking(race, ranked);
  const withStats = result.find((entry) => entry.number === 1);
  assert.equal(withStats.protection.eliteBonus, 3);
  assert.deepEqual(withStats.protection.stableRate, { starts: 40, winRate: 0.28 });
  assert.ok(withStats.score >= 53, `score ${withStats.score}`);
  // Aynı isim listesi artık tek başına bonus üretmez; örneklem de yetersiz.
  const noStats = maiden.protectRanking(race, [
    horse({ number: 1, name: 'İSİM', owner: 'SERDAL ADALI', stableStarts: 5, stableWinRate: 0.5, features: { pedigree: 90 }, score: 50 }),
    horse({ number: 2, name: 'İKİ', features: { pedigree: 80 }, score: 50 }),
    horse({ number: 3, name: 'ÜÇ', features: { pedigree: 70 }, score: 50 })
  ]).find((entry) => entry.number === 1);
  assert.equal(noStats.protection?.eliteBonus, undefined);
  assert.equal(maiden.ELITE_STABLES, undefined, 'sabit isim listesi kaldırıldı');
});

test('a proven dam line adds the +5 sibling bonus', () => {
  const race = { no: 1, type: 'Handikap', horses: [] };
  const ranked = [
    horse({ number: 1, name: 'KANITLI', damLineProven: true, score: 50 }),
    horse({ number: 2, name: 'KANITSIZ', damLineProven: false, score: 50 })
  ];
  const result = maiden.protectRanking(race, ranked);
  const proven = result.find((entry) => entry.number === 1);
  assert.equal(proven.protection.damLineBonus, maiden.DAM_LINE_BONUS);
  assert.equal(proven.protection.applied.includes('damLine'), true);
  assert.ok(proven.score >= 55, `score ${proven.score}`);
  assert.equal(result.find((entry) => entry.number === 2).protection.damLineBonus, undefined);
});

test('market-model mismatch becomes a surprise/capping candidate with a bounded nudge', () => {
  const race = { no: 1, type: 'Handikap', horses: [] };
  const ranked = [1, 2, 3, 4, 5, 6].map((number) => horse({
    number,
    name: `A${number}`,
    agf: number === 6 ? 7 : 20 - number,
    score: 60 - number * 5,
    marketConflict: true
  }));
  const result = maiden.protectRanking(race, ranked);
  const target = result.find((entry) => entry.number === 6);
  assert.equal(target.protection.surpriseCapping, true);
  assert.equal(target.protection.label, 'Sürpriz / Kapatma Adayı');
  assert.equal(target.protection.surpriseNudge, maiden.SURPRISE_NUDGE);
  assert.equal(target.marketConflict, false);
  // A horse with AGF below 5 is not flagged.
  const low = maiden.protectRanking(race, [
    ...ranked.slice(0, 5),
    horse({ number: 7, name: 'DÜŞÜK AGF', agf: 3, score: 10 })
  ]).find((entry) => entry.number === 7);
  assert.notEqual(low.protection.label, 'Sürpriz / Kapatma Adayı');
});

test('maiden chaos leg cannot be reduced to a single horse', () => {
  const race = { no: 2, type: 'Maiden', horses: [] };
  const ranked = [
    horse({ number: 1, name: 'A', form: '', daysSinceLastRace: 20 }),
    horse({ number: 2, name: 'B', form: '', daysSinceLastRace: 200 }),
    horse({ number: 3, name: 'C', form: '21', daysSinceLastRace: 20 })
  ];
  const leg = maiden.protectLeg(race, { ranked });
  assert.equal(leg.noSingle, true);
  assert.equal(leg.maidenChaos, true);
  const picks = maiden.applyToPicks([leg], [{ ranked, noSingle: false }]);
  assert.equal(picks[0].noSingle, true);
  assert.equal(picks[0].maidenChaos, true);
});

test('protectRanking is deterministic, does not mutate input, and is a no-op when disabled', () => {
  const race = fixture.races[1];
  const base = scoring.analyzeBulletinRace(race, []);
  const snapshot = base.map((entry) => [entry.number, entry.score, entry.modelShare]);
  const first = maiden.protectRanking(race, base);
  const second = maiden.protectRanking(race, base);
  assert.deepEqual(first.map((entry) => [entry.number, entry.score, entry.modelShare]), second.map((entry) => [entry.number, entry.score, entry.modelShare]));
  assert.deepEqual(base.map((entry) => [entry.number, entry.score, entry.modelShare]), snapshot);
  assert.equal(maiden.protectRanking(race, base, { enabled: false }), base);
});

test('a race with no protective signal keeps every score and share unchanged', () => {
  // Five runners: there is no sixth AGF horse, so the surprise/capping rule cannot fire.
  // v300: form '21' artık az koşulu kazanan/plase korumasına hak kazanır (2 start + 1.lik), bu
  // yüzden "koruyucu sinyal yok" kartı 4+ startlı ve 1./2.lik içermeyen bir formla kurulur.
  const race = {
    no: 1,
    type: 'Handikap',
    horses: [1, 2, 3, 4, 5].map((number) => ({
      number, name: `A${number}`, age: 4, hp: 50 - number, agf: 30 - number * 4,
      form: '6543', bestTime: '1.23.00', s20: 14, daysSinceLastRace: 20, weight: 56
    }))
  };
  const base = scoring.analyzeBulletinRace(race, []);
  const result = maiden.protectRanking(race, base);
  assert.deepEqual(
    result.map((entry) => [entry.number, entry.score, entry.modelShare]),
    base.map((entry) => [entry.number, entry.score, entry.modelShare])
  );
});

function buildPool(useProtection, budget = 300) {
  const rankings = fixture.races.map((race) => scoring.analyzeBulletinRace(race, []));
  const finalRankings = rankings.map((ranking, index) => (useProtection
    ? maiden.protectRanking(fixture.races[index], ranking)
    : ranking));
  const legs = fixture.races.map((race, index) => {
    let leg = protection.buildLeg(race, ekuri.selectionUnits(finalRankings[index]), { marketFirst: true });
    if (useProtection) leg = maiden.protectLeg(race, leg);
    return leg;
  });
  let picks = protection.legsToPicks(legs);
  if (useProtection) picks = maiden.applyToPicks(legs, picks);
  const planned = protection.planCoupon(picks, budget, 1.25, 'auto', {});
  return { rankings: finalRankings, legs, picks, planned };
}

test('15.12.2026 Adana R2 · SILENT DEEP is outside the base coupon and inside the protected coupon', () => {
  const base = buildPool(false);
  const prot = buildPool(true);
  assert.equal(base.planned.ok, true, base.planned.error);
  assert.equal(prot.planned.ok, true, prot.planned.error);

  const silentBase = base.rankings[1].find((entry) => entry.number === 10);
  const silentProt = prot.rankings[1].find((entry) => entry.number === 10);
  assert.equal(silentBase.name, 'SILENT DEEP');
  assert.equal(silentBase.protection, undefined);
  // v346.1: En İyi Derece 0-100 ölçeğinde timeFit olarak puana giriyor; eksik-veri çekmesi
  // 50 yerine saha ortalamasına döndüğü için SILENT DEEP hem KGS hazırlık hem maiden-kaos
  // hem de sürpriz adayı kurallarını alır (puan taban sıralamasından yüksek).
  assert.deepEqual(silentProt.protection.applied.sort(), ['kgsReady', 'maidenChaos', 'surprise']);
  // v346.1: eksik-veri çekmesi saha ortalamasına döndüğü için SILENT DEEP artık sürpriz/
  // kapatma adayı olarak da etiketlenir (piyasa-model uyumsuzluğu sinyali); etiket gerçek
  // sinyalden geliyor, uydurma yok.
  assert.equal(silentProt.protection.label, 'Sürpriz / Kapatma Adayı');
  assert.equal(silentProt.score > silentBase.score, true);

  // KAPSAM KANITI (P0-3 sonrası): 300 TL'de ayak 6 at taşıdığı için #10 her iki planda da
  // kapsanır; asıl fark SIRADADIR — koruma #10'u mustInclude ile 2. sıraya taşır. Dar bütçede
  // (120 TL, ayak 3 at) fark kapsama dönüşür: taban #10'u dışarıda bırakır, koruma içeri alır.
  const basePicks = base.picks[1].ranked.slice(0, base.picks[1].count).map((unit) => unit.number);
  const protPicks = prot.picks[1].ranked.slice(0, prot.picks[1].count).map((unit) => unit.number);
  assert.equal(protPicks.indexOf(10), 1, `protected order ${protPicks.join(',')} · mustInclude #10 ikinci sırada olmalı`);
  const baseNarrow = buildPool(false, 120);
  const protNarrow = buildPool(true, 120);
  const narrowBase = baseNarrow.picks[1].ranked.slice(0, baseNarrow.picks[1].count).map((unit) => unit.number);
  const narrowProt = protNarrow.picks[1].ranked.slice(0, protNarrow.picks[1].count).map((unit) => unit.number);
  assert.equal(narrowBase.includes(10), false, `120 TL base picks ${narrowBase.join(',')}`);
  assert.equal(narrowProt.includes(10), true, `120 TL protected picks ${narrowProt.join(',')}`);
  // Rule 3 adds at least one extra horse to the maiden chaos leg instead of passing with two.
  assert.ok(protNarrow.picks[1].count >= 3, `maiden leg count ${protNarrow.picks[1].count}`);

  // Money and budget invariants are untouched.
  assert.equal(prot.planned.plan.columns * 1.25, prot.planned.plan.total);
  assert.ok(prot.planned.plan.total <= 300);
  assert.equal(prot.planned.plan.budgetExceeded, false);
});

test('protected picks stay monotone in the budget (KURAL A)', () => {
  const engine = require('./engine');
  const prot = buildPool(true);
  const ladder = engine.coupon.planLadder(prot.picks, [60, 80, 100, 120, 200, 300, 400, 500, 600, 800, 1200], 1.25);
  assert.equal(ladder.ok, true, JSON.stringify(ladder.steps?.filter((step) => step.ok && !step.ruleA.ok)));
  const steps = ladder.steps.filter((step) => step.ok);
  for (let index = 1; index < steps.length; index += 1) {
    steps[index].counts.forEach((count, leg) => {
      assert.ok(count >= steps[index - 1].counts[leg], `leg ${leg + 1} ${steps[index - 1].counts[leg]} -> ${count}`);
    });
  }
});

test('the protection layer is wired into the live page, precached and feature-flagged', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  const flags = fs.readFileSync(path.join(root, 'lib/feature-flags.js'), 'utf8');
  const chain = fs.readFileSync(path.join(root, 'lib/live-chain.js'), 'utf8');
  assert.match(html, /<script src="\/lib\/maiden-protection\.js"><\/script>[\s\S]*<script src="\/script\.js"/);
  assert.match(sw, /"\.\/lib\/maiden-protection\.js"/);
  assert.match(flags, /maidenProtection:\s*true/);
  assert.match(chain, /maiden\?\.protectRanking\(race, list/);
  assert.match(chain, /maiden\?\.protectLeg\(race, leg\)/);
  assert.match(chain, /maiden\?\.applyToPicks\(locked, list\)/);
  assert.match(script, /function maidenProtectionBadge\(horse\)/);
  assert.match(script, /function maidenProtectionMarkup\(ranked\)/);
  assert.match(script, /\$\{maidenProtectionNote\}/);
  // The protective layer is outside the frozen core.
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'lib/frozen-manifest.json'), 'utf8'));
  assert.equal(Boolean(manifest.files['lib/maiden-protection.js']), false);
});
