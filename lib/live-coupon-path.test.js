const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser');
const scoring = require('../scoring');
const ekuri = require('./ekuri');
const pipeline = require('./pipeline');
const protection = require('./coupon-protection');

// script.js'in canlı kupon yolu `window.RaceCouponProtection` (planProtected) kullanır; golden
// snapshot ve `npm run smoke` ise `runAnalysisPipeline` üzerinden PARALEL planlayıcıyı
// (coupon-optimizer getFlexibleCouponPlan/getSixHunterPlan) sınar. İkisi AYNI fikstürde farklı
// dağıtım üretir (300 TL: canlı 224 kolon vs pipeline 240 kolon). Bu dosya canlı planlayıcıyı
// gerçek kart üzerinde uçtan uca pinler, böylece canlı kupondaki bir regresyon golden/smoke'tan
// kaçamaz.
const root = path.join(__dirname, '..');
const fixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
const context = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));
const unit = 1.25;

function liveRankings() {
  const detailed = parser.parseRacesDetailed(fixture);
  // Üretim yolu bağlam özelliklerini yarış tarihinden önceki arşivden okur (context fixture).
  return detailed.races.map((race) => scoring.analyzeBulletinRace(race, context[race.no] || []));
}

// script.js `buildCoupon` / `couponLegsForRaces` ile birebir aynı kompozisyon.
function buildLivePlan(budget) {
  const detailed = parser.parseRacesDetailed(fixture);
  const rankings = liveRankings();
  const openLegs = detailed.races.map((race, index) => protection.buildLeg(
    race,
    ekuri.selectionUnits(rankings[index]),
    { marketFirst: true }
  ));
  const picks = protection.legsToPicks(openLegs);
  return protection.planCoupon(picks, budget, unit, 'auto', {});
}

// Canlı planlayıcının sabitlenmiş çıktısı (gerçek kart, gerçek bağlam). Kasıtlı bir kural
// değişikliği bu değerleri değiştirirse bilinçli olarak burada güncellenir ve gerekçesi yazılır.
// 2026-12-14 (v261): dağıtım artık bütçeye göre monoton (KURAL A) ve kaos/sürpriz ayaklara
// banko yazılmıyor (KURAL B). Bu iki kural bilinçli bir politika değişikliğidir; sayaçlar
// küçük bütçede daha az kolon kullanır çünkü bir sonraki kapsam adımı bütçeyi aşar.
// 2026-12-17 (ADIM 3 — banko kilidi + zorlu ayağa yüklen): 3. ayak piyasa lideri %58 ile net
// banko olduğu için 1 ata iniyor ve tasarruf edilen kolonlar zorlu 4. ayağa yazılıyor. Ölçüm
// (290 havuz): 4/6+ 45,0→47,1 · 5/6+ 17,7→19,6 · 6/6 2,6→4,4 (test yarısı 40,4→43,8 / 17,0→18,1
// / 2,8→4,9). 600 TL planı DEĞİŞMEDİ. 80 TL'de kullanılmayan 20 TL kartta yazılıdır ve
// "Bütçeyi tam doldur" anahtarıyla kapatılabilir.
// 2026-12-25 (v346 — BANKO KİLİDİ DÜZELTMESİ): 3. ayakta model lideri ile 2. at arasındaki
// fark "eşit rakip" bandındaydı (<= 6 puan); AGF payı %58 olsa bile artık banko kilitlenmiyor
// (tek at yazılmıyor). Tasarruf edilen kolonlar zorlu ayaklara dağıtılır; toplam kolon/tutar
// bütçe içinde kalır ve KURAL A korunur. 80 TL artık bütçeyi tam kullanır (64 kolon / 80 TL).
const LIVE_GOLDEN = [
  { budget: 80, counts: [2, 2, 2, 2, 2, 2], columns: 64, total: 80 },
  { budget: 300, counts: [3, 3, 2, 3, 2, 2], columns: 216, total: 270 },
  { budget: 600, counts: [3, 3, 2, 4, 2, 3], columns: 432, total: 540 }
];

test('the live coupon path (coupon-protection) matches its pinned plan on the real card', () => {
  for (const golden of LIVE_GOLDEN) {
    const planned = buildLivePlan(golden.budget);
    assert.equal(planned.ok, true, `${golden.budget} TL: ${planned.error || ''}`);
    assert.deepEqual(planned.plan.counts, golden.counts, `${golden.budget} TL dağıtımı değişti`);
    assert.equal(planned.plan.columns, golden.columns);
    assert.equal(planned.plan.total, golden.total);
    assert.equal(planned.verification.ok, true);
  }
});

test('the live coupon respects budget, unit price and the model top-N order at every budget', () => {
  for (const budget of [80, 120, 160, 240, 300, 480, 600, 1200]) {
    const detailed = parser.parseRacesDetailed(fixture);
    const rankings = liveRankings();
    const openLegs = detailed.races.map((race, index) => protection.buildLeg(
      race, ekuri.selectionUnits(rankings[index]), { marketFirst: true }
    ));
    const picks = protection.legsToPicks(openLegs);
    const planned = protection.planCoupon(picks, budget, unit, 'auto', {});
    if (!planned.ok) {
      // 60 TL'nin altındaki bütçe güvenli tabanı karşılamaz; reddetmek doğru davranıştır.
      assert.match(String(planned.error), /en az|taban/i);
      continue;
    }
    const { counts, columns, total } = planned.plan;
    assert.equal(columns, counts.reduce((product, count) => product * count, 1), `${budget} TL kolon çarpımı`);
    assert.ok(Math.abs(columns * unit - total) < 0.011, `${budget} TL tutar != kolon*birim`);
    assert.ok(total <= budget + 1e-9, `${budget} TL bütçe aşıldı: ${total}`);
    // Her ayak: seçilen ilk `count` at, kupon sırasının ilk `count` atı olmalı. v330 tek kural:
    // sıra **kartta gösterilen PUAN** azalan; `modelShare` yalnız eşit puanda eşitlik kırıcıdır.
    // Böylece "yüksek puanlı at neden kuponda arkada" çelişkisi oluşamaz.
    picks.forEach((pick, index) => {
      const count = counts[index];
      assert.ok(count >= 1 && count <= pick.ranked.length, `${budget} TL ${index + 1}. ayak sayım geçersiz`);
      const scores = pick.ranked.map((unitPick) => Number(unitPick.score));
      for (let i = 1; i < scores.length; i += 1) {
        assert.ok(scores[i - 1] >= scores[i] - 1e-12, `${budget} TL ${index + 1}. ayak gösterilen PUAN sırası bozuk`);
      }
      // Bağımsız çapraz kontrol: kupon sırası, ham birimlerin PUAN'a göre sıralanmış sırasıyla
      // aynı olmalı (kartta gösterilen puan sırası = kupon sırası).
      const expected = ekuri.selectionUnits(rankings[index])
        .slice()
        .sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0)
          || (Number(b.modelShare) || 0) - (Number(a.modelShare) || 0))
        .map((unitPick) => unitPick.number);
      assert.deepEqual(pick.ranked.map((unitPick) => unitPick.number), expected, `${budget} TL ${index + 1}. ayak kupon sırası PUAN sırasından farklı`);
    });
  }
});

test('the live coupon is deterministic and stable across repeated runs', () => {
  const first = buildLivePlan(300);
  const second = buildLivePlan(300);
  assert.deepEqual(first.plan.counts, second.plan.counts);
  assert.equal(first.plan.total, second.plan.total);
  assert.equal(first.plan.sixLegProbability, second.plan.sixLegProbability);
});

test('the live planner keeps protective floors that the budget can afford', () => {
  for (const budget of [120, 160, 240, 300, 480, 600]) {
    const detailed = parser.parseRacesDetailed(fixture);
    const rankings = liveRankings();
    const openLegs = detailed.races.map((race, index) => protection.buildLeg(
      race, ekuri.selectionUnits(rankings[index]), { marketFirst: true }
    ));
    const picks = protection.legsToPicks(openLegs);
    const planned = protection.planCoupon(picks, budget, unit, 'auto', {});
    const floors = picks.map((pick) => protection.singleFloorOf(pick));
    const floorProduct = floors.reduce((product, floor) => product * floor, 1);
    const maxColumns = Math.floor(budget / unit + 1e-9);
    if (floorProduct <= maxColumns) {
      picks.forEach((pick, index) => {
        assert.ok(
          planned.plan.counts[index] >= floors[index],
          `${budget} TL ${index + 1}. ayak tabanı (${floors[index]}) sığdığı halde ihlal edildi`
        );
      });
    }
  }
});
