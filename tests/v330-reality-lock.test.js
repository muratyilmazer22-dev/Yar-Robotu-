// v331.0 — GERÇEKLİK KİLİDİ: çift AGF / havuz sızıntısı / etiket ayrımı / sahte yüzde.
//
// Bu dosya, adli teşhis paketinde ÖLÇÜLEN dört sınıf hatayı bir daha sessizce geri gelmemesi
// için pinler:
//   1) 1./2. Altılı AGF sütunu "oran hareketi" sanılıp puan kesilemez (drift + trackside).
//   2) Havuz AGF'si değişince v309 önbelleği ve AGF gösterimi havuzla birlikte değişir.
//   3) `noSingle` (tek at yasak) ile gerçek piyasa dağınıklığı ("Kaos ayak") ayrı etiketlenir;
//      kupon sayaçları bu ayrımdan ETKİLENMEZ (KURAL A / KURAL B matematiği birebir).
//   4) Alt kupon kartındaki 261 havuzluk yüzde "bu kuponun şansı" gibi gösterilemez; karta özel
//      canlı olasılık AGF paylarından hesaplanır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const drift = require('../lib/autonomous-mesh/bulletin-drift-bot');
const trackside = require('../lib/autonomous-mesh/trackside-micro-signal-bot');
const foreign = require('../lib/intelligence/foreignRaceAnalyzer');
const chaos = require('../lib/chaos-legs');
const locks = require('../lib/v290-locks');
const smallKurgu = require('../lib/small-kurgu');
const protection = require('../lib/coupon-protection');
const scoring = require('../scoring');
const parser = require('../parser');
const workoutBulletin = require('../lib/workout-bulletin');

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// ---------------------------------------------------------------- 1) ÇİFT AGF ≠ HAREKET
test('drift-bot: 1./2. Altılı AGF sütunu hareket sayılmaz, gerçek okuma farkı sayılır', () => {
  const dual = { number: 1, name: 'ÇİFT AGF', agf: 13, agfValues: [28, 13], odds: 5.2 };
  assert.deepEqual(drift.adjust(dual, {}, {}), { delta: 0, labels: [] });
  // Aynı bültende iki ayrı okuma anı → gerçek hareket.
  assert.equal(drift.adjust({ agf: 28, marketMovement: { agfBefore: 13, agfAfter: 28 } }, {}, {}).delta, 1.5);
  assert.equal(drift.adjust({ agf: 13, marketMovement: { agfBefore: 28, agfAfter: 13 } }, {}, {}).delta, -1);
  // Oranla gelen para girişi/çıkışı da gerçek harekettir.
  assert.equal(drift.adjust({ oddsBefore: 6.0, oddsAfter: 4.0 }, {}, {}).delta, 1.5);
  assert.equal(drift.adjust({ oddsBefore: 4.0, oddsAfter: 6.0 }, {}, {}).delta, -1);
  assert.equal(drift.adjust({ oddsRaw: 999.99 }, {}, {}).delta, 0.5);
});

test('trackside-micro: AGF_YÜKSELİŞİ yalnız iki okuma anından gelir', () => {
  const dual = trackside.adjust({ number: 1, agf: 13, agfValues: [10, 14] }, { distance: 1600 }, { ranked: [] });
  assert.equal(dual.delta, 0);
  const stacked = trackside.adjust({ number: 2, agf: 18, agfPrevious: 12 }, { distance: 1600 }, { ranked: [] });
  assert.equal(stacked.delta, 0);
  const real = trackside.adjust({ number: 3, agf: 18, marketMovement: { agfBefore: 12, agfAfter: 18 } }, { distance: 1600 }, { ranked: [] });
  assert.equal(real.delta, 1.5);
  assert.ok(real.labels.includes('AGF_YÜKSELİŞİ'));
});

test('mesh kaynağı: hiçbir robot firması agfValues farkını puan olarak kullanmaz', () => {
  const stripComments = (source) => source.split('\n').filter((line) => !/^\s*\/\//.test(line)).join('\n');
  for (const file of ['lib/autonomous-mesh/bulletin-drift-bot.js', 'lib/autonomous-mesh/trackside-micro-signal-bot.js']) {
    const source = stripComments(read(file));
    // Kodda `horse.agfValues` okuması kalmamalı (yalnız yorumlarda anılabilir).
    assert.ok(!/horse\??\.agfValues/.test(source), `${file}: kodda agfValues okuması kalmamalı`);
    assert.ok(!/agfPrevious/.test(source), `${file}: aynı satırdaki üst AGF hareket sayılmamalı`);
    assert.match(source, /marketMovement/, `${file}: gerçek hareket kaynağı marketMovement olmalı`);
  }
});

// ---------------------------------------------------------------- 2) HAVUZ AYRIMI / MEMO
test('havuz AGF imzası 1. ve 2. Altılı için farklı, aynı veri için deterministik', () => {
  const pool1 = [{ agf: 28 }, { agf: 25 }, { agf: 22 }];
  const pool2 = [{ agf: 13 }, { agf: 12 }, { agf: 11 }];
  const signature1 = foreign.poolAgfSignature(pool1);
  assert.equal(signature1, foreign.poolAgfSignature(pool1.map((unit) => ({ ...unit }))));
  assert.notEqual(signature1, foreign.poolAgfSignature(pool2));
  assert.match(signature1, /^3:[0-9a-f]+$/);
});

test('applyPoolAgf havuzu gerçekten değiştirir (1. sütun / son sütun)', () => {
  const race = { horses: [
    { number: 1, agf: 13, agfValues: [28, 13] },
    { number: 2, agf: 12, agfValues: [25, 12] }
  ] };
  assert.equal(foreign.applyPoolAgf([race], 1), 2);
  assert.deepEqual(race.horses.map((horse) => horse.agf), [28, 25]);
  assert.equal(foreign.applyPoolAgf([race], 2), 2);
  assert.deepEqual(race.horses.map((horse) => horse.agf), [13, 12]);
});

test('v309 memo anahtarı havuz AGF imzasını taşır ve havuz değişiminde sıfırlanır', () => {
  const script = read('script.js');
  assert.match(script, /const memoKey = `\$\{v309Memo\.key\}\|\$\{Number\(race\.no\)\}\|\$\{agfSignature\}`/);
  assert.match(script, /poolAgfSignature\(ranked\)/);
  // Havuz AGF'si değişince hem skor hem v309 belleği tazelenir.
  assert.match(script, /applyPoolAgf\(races, poolOrdinal\)[\s\S]{0,320}resetV309Memo\(\)/);
});

test('çift AGF gösterimi iki değeri de etiketler (tek sayı çelişkisi kalkar)', () => {
  const script = read('script.js');
  assert.match(script, /function horseAgfValues\(horse\)/);
  assert.match(script, /function formatAgfPair\(horse\)/);
  assert.match(script, /1\. Altılı[\s\S]{0,40}2\. Altılı/);
  assert.match(script, /AGF \$\{formatAgfPair\(horse\)\}/);
});

// ---------------------------------------------------------------- 3) noSingle ≠ chaos
function pick(no, doubles, extra = {}) {
  const ranked = doubles.map(([agf, number]) => ({ number, name: `AT ${number}`, agf }));
  return { no, ranked, ...extra };
}

test('chaosFlagsFor: tek at yasağı kaos bayrağına yazılmaz, ayrı bayrakta durur', () => {
  const picks = [
    pick(1, [[40, 1], [30, 2], [10, 3]], { noSingle: true }),
    pick(2, [[12, 1], [11, 2], [10, 3]]),
    pick(3, [[10, 1], [9, 2], [8, 3]])
  ];
  const info = chaos.chaosFlagsFor(picks);
  assert.deepEqual(info.singleBanned, [true, false, false]);
  // Gerçek dağınıklık: ilk-2 AGF payı en düşük iki ayak (2 ve 3), 1. ayak değil.
  assert.equal(info.flags[0], false, 'dağınık olmayan yasaklı ayak "Kaos" damgası almamalı');
  assert.equal(info.flags[1], true);
  assert.equal(info.flags[2], true);
  assert.deepEqual(info.effectiveFlags, [true, true, true], 'taban/doğrulama matematiği eskisiyle aynı');
});

test('etiket: "Kaos ayak" yalnız gerçek dağınıklıkta, yasaklı ayak kendi etiketini taşır', () => {
  assert.deepEqual(locks.labelForCount(4, { chaos: true }), { key: 'chaos', label: 'Kaos ayak' });
  assert.deepEqual(locks.labelForCount(4, { chaos: false, singleBanned: true }), { key: 'banned', label: 'Tek at yasak · geniş tarama' });
  assert.deepEqual(locks.labelForCount(5, { chaos: false, singleBanned: true }), { key: 'banned', label: 'Tek at yasak · geniş tarama' });
  assert.deepEqual(locks.labelForCount(4, { chaos: false, singleBanned: false }), { key: 'hard', label: 'Zorlu ayak' });
  assert.deepEqual(locks.labelForCount(5, { chaos: false, singleBanned: false }), { key: 'wide', label: 'Geniş tarama (5+ at)' });
});

test('plan: sayaçlar değişmez, "Kaos ayak" sayısı 2 ile sınırlı, tek at yasaklı ayak tek ata inmez', () => {
  const races = parser.parseRacesDetailed(read('fixtures/istanbul-2026-11-15-r1-r6.txt')).races;
  const legs = races.map((race) => {
    const ranked = scoring.analyzeBulletinRace(race, []).map((horse) => ({ ...horse }));
    return protection.buildLeg(race, ranked, { marketFirst: true });
  }).map((leg, index) => ({ ...leg, no: index + 1 }));
  const picks = protection.legsToPicks(legs);
  // İlk ayağı tek at yasaklı işaretle (Satış/Handikap/Maiden sınıfı): etiket ayrımını bu zorlar.
  picks[0] = { ...picks[0], noSingle: true };
  assert.equal(picks[0].noSingle, true);
  for (const budget of [300, 600, 1200]) {
    const result = protection.planCoupon(picks, budget, 1.25, 'auto', {});
    assert.equal(result.ok, true, `${budget} TL plan kurulmalı`);
    const { plan } = result;
    // Etiket kaynağı: en fazla 2 gerçek kaos ayağı.
    assert.ok(plan.chaosLegs.length <= chaos.CHAOS_LEG_COUNT, 'kaos etiketi en fazla 2 ayak');
    // Doğrulama tarafı: tek at yasaklı ayak asla 1 seçim taşımaz.
    assert.ok(plan.counts[0] >= 2, 'tek at yasaklı ayak en az 2 at taşımalı');
    // Etiket ↔ at sayısı kilidi: "Kaos ayak" yazan ayak 4+ at taşır. (Etiketler `picks`
    // nesnelerine yazılır; plan aynı referansları kullanır.)
    picks.forEach((leg, index) => {
      if (leg.difficulty && leg.difficulty.key === 'chaos') {
        assert.ok(plan.counts[index] >= 4, `${index + 1}. ayak "Kaos ayak" ise 4+ at taşımalı`);
        assert.equal(plan.chaosLegs.includes(index + 1), true);
      }
    });
  }
});

// ---------------------------------------------------------------- 4) DONMUŞ YÜZDE
test('küçük kurgu: "bu kart" olasılığı AGF paylarından hesaplanır, veri yoksa null', () => {
  const picks = [
    pick(1, [[40, 1], [30, 2], [20, 3], [10, 4]]),
    pick(2, [[50, 1], [30, 2], [20, 3], [0, 4]])
  ];
  const withMarket = smallKurgu.options(picks, 1.25, 100);
  const twoLeg = withMarket.find((plan) => plan.key === '2x2');
  assert.ok(twoLeg, 'piyasa verisi varken 2x2 planı üretilmeli');
  assert.ok(Number.isFinite(twoLeg.liveProbability) && twoLeg.liveProbability > 0 && twoLeg.liveProbability <= 100);
  // 1. ayakta ilk 2 at %70, 2. ayakta ilk 2 at %80 → 0,56 × 0,75 kalibrasyon = %42
  assert.equal(twoLeg.liveProbability, 42);
  // Piyasa verisi yoksa canlı olasılık uydurulmaz.
  const noMarket = smallKurgu.options([pick(1, [[0, 1], [0, 2], [0, 3], [0, 4]]), pick(2, [[0, 1], [0, 2], [0, 3], [0, 4]])], 1.25, 100);
  noMarket.forEach((plan) => assert.equal(plan.liveProbability, null));
});

test('küçük kurgu arayüzü tarihsel yüzdeyi "bu kart" diye sunmaz', () => {
  const script = read('script.js');
  assert.match(script, /Bu kart<\/th><th>Tarihsel tam/);
  assert.match(script, /261 havuzluk arşiv taramasıdır[\s\S]{0,120}bu kuponun şansı değildir/);
  assert.match(script, /plan\.liveProbability/);
});

test('6/6 kapsama tablosu mevcut kupon kolonunu ve farkı yazar', () => {
  const script = read('script.js');
  assert.match(script, /Mevcut kupon \$\{currentColumns\.toLocaleString/);
  assert.match(script, /Öneri uygulanmadı; kupon matematiği \(KURAL A\) değişmedi/);
});

// ---------------------------------------------------------------- 5) İDMAN / EN İYİ D.
test('idman tablosu bültenin kendi "En İyi D." derecesini ezmez', () => {
  // Gerçek TJK idman tablosu biçimi (sütun başlıkları firmadan alındı); at satırı ve derece
  // temsilî, çünkü bu vaka kaynak kodun dalını sınıyor: bülten derecesi korunmalı.
  const workoutText = [
    'İdman Bilgileri',
    'At No | At Adı | 2200m | 2000m | 1800m | 1600m | 1400m | 1200m | 1000m | 800m | 600m | 400m | 200m | İdman Jokeyi | İdman Tarihi | Pist',
    '1 | BULTEN ATI | | | | | | | 1.02.15 | | | | | M.A.AKGÖBEK | 20.12.2026 | Kum'
  ].join('\n');
  const races = [{ no: 1, raceType: 'HANDİKAP', horses: [{ number: 1, name: 'BULTEN ATI', jockey: 'M.A.AKGÖBEK', workoutTime: '1.09.90' }] }];
  const summary = workoutBulletin.attachToRaces(races, workoutText, { raceDate: '2026-12-22' });
  assert.equal(summary.horses, 1);
  const horse = races[0].horses[0];
  assert.equal(horse.bulletinWorkoutTime, '1.09.90', 'bülten derecesi ayrı alanda korunmalı');
  assert.equal(horse.workoutTableTime, '1.02.15', 'idman tablosu derecesi ayrı alanda tutulmalı');
  assert.equal(horse.workoutTime, '1.09.90', 'bülten derecesi idman tablosuyla EZİLMEMELİ');
});

test('yalnız idman yapıştırılırsa kullanıcıya açık uyarı gösterilir', () => {
  const script = read('script.js');
  assert.match(script, /Yalnız idman \(galop\) bloğu bulundu; analiz için koşu\/at satırlarını içeren bülten de gerekir/);
  const omni = require('../lib/omni-paste-parser');
  const text = read('fixtures/tjk-all-select-v302.txt');
  const split = omni.analyze(text);
  // Yalnız idman metni program olarak tanınmaz; guard bu yüzden şart.
  const only = omni.analyze(split.workoutText || '');
  assert.equal(only.blocks.program, false, 'yalnız idman bloğu program sayılmaz');
  assert.ok(only.counts.workouts > 0, 'idman satırları okunmuş olmalı');
});

// ---------------------------------------------------------------- 6) AĞIRLIK KARARI (ÖLÇÜMLE)
test('weightFit ağırlığı ölçümsüz değiştirilemez (0 ve 3,5 kapıyı geçmedi)', () => {
  // Ölçüm (290 havuz, canlı kupon yolu, `npm run coupon:gate`):
  //   4/6+ · 5/6+ · 6/6      in-sample        test
  //   weightFit = 7 (mevcut) 48,73 · 20,73 · 4,73 | 45,45 · 18,88 · 4,90
  //   weightFit = 3,5        47,83 · 19,57 · 4,71 | 45,83 · 17,36 · 3,47
  //   weightFit = 0          46,57 · 19,49 · 4,33 | 44,14 · 17,93 · 3,45
  // → 50 yarışlık kör testte görülen "-1,63 ters işaret" bir SINIF sinyalidir (handikapta ağır
  //   at = sınıf); ağırlığı sıfırlamak kuponu ölçülebilir şekilde KÖTÜLEŞTİRİYOR. Kanıt kapısı
  //   geçmediği için ağırlık DEĞİŞMEDİ.
  assert.equal(scoring.BASE_WEIGHT_POINTS.weightFit, 7);
});

// ------------------------------------------- 7) EN İYİ DERECE AKTİF KULLANIM (v346)
test('En İyi Derece doğrudan timeFit olarak kullanılır; sahte süre/bonus üretilmez', () => {
  // v330'da bayrak arkasında (varsayılan kapalı) ±12 tavanlı bir vekildi. v346: bültendeki
  // "En İyi D." aynı pist/mesafe için AKTİF olarak puana girer (0-100 ölçek), bayrak kaldırıldı.
  const race = {
    distance: 1300,
    surface: 'Kum',
    type: 'HANDİKAP',
    horses: [
      { number: 1, name: 'HIZLI', hp: 50, agf: 20, last6: '111111', bestTime: '1.18.98' },
      { number: 2, name: 'ORTA', hp: 50, agf: 20, last6: '222222', bestTime: '1.22.00' },
      { number: 3, name: 'YAVAŞ', hp: 50, agf: 20, last6: '333333', bestTime: '1.40.00' }
    ]
  };
  globalThis.RACE_TIMEFIT_BESTTIME_PROXY = true; // eski bayrak artık hiçbir şey yapmaz
  try {
    const ranked = scoring.analyzeBulletinRace(JSON.parse(JSON.stringify(race)), []);
    ranked.forEach((horse) => {
      assert.ok(Number.isFinite(horse.features.timeFit), 'her at derecesiyle puanlanmalı');
      assert.equal(horse.features.timeFitProxy, undefined, 'vekil katmanı kaldırıldı');
    });
    const fastest = ranked.find((horse) => horse.number === 1);
    const slowest = ranked.find((horse) => horse.number === 3);
    assert.equal(fastest.features.timeFit, 100, 'en hızlı derece 100');
    assert.equal(slowest.features.timeFit, 0, 'en yavaş derece 0 (0-100 ölçek)');
    const again = scoring.analyzeBulletinRace(JSON.parse(JSON.stringify(race)), []);
    assert.deepEqual(again.map((horse) => horse.score), ranked.map((horse) => horse.score), 'deterministik');
  } finally {
    delete globalThis.RACE_TIMEFIT_BESTTIME_PROXY;
  }
  // Derece YOKSA uydurma süre üretilmez (HP/s20'den tahmin kaldırıldı).
  const noTimes = scoring.analyzeBulletinRace({ distance: 1300, type: 'HANDİKAP', horses: [
    { number: 1, name: 'A', hp: 70, agf: 20, last6: '111111' },
    { number: 2, name: 'B', hp: 40, agf: 20, last6: '222222' }
  ] }, []);
  assert.ok(noTimes.every((horse) => horse.features.timeFit === null), 'derece yoksa timeFit null kalır');
});

// ---------------------------------------------------------------- 8) KİLİT/KAYNAK SÖZLEŞMESİ
test('sürüm ve kaynak sözleşmesi: v330 damgası ve değişen modüller', () => {
  assert.match(read('lib/autonomous-mesh/bulletin-drift-bot.js'), /const VERSION = 'v330\.0'/);
  assert.match(read('lib/autonomous-mesh/trackside-micro-signal-bot.js'), /const VERSION = 'v330\.0'/);
  assert.match(read('lib/chaos-legs.js'), /effectiveFlags/);
  assert.match(read('lib/v290-locks.js'), /Tek at yasak · geniş tarama/);
});
