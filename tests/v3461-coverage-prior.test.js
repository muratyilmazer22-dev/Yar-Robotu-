// v346.1 — EKSİK VERİ ÖNCÜLÜ (kapsam karekök çekmesinin yerine).
//
// Eski davranış: `score = 50 + (ham - 50) * sqrt(kapsam)` — az verili atı sabit 50'ye
// çekiyordu; bu hem zayıf atı YUKARI (şişirme, kullanıcı maddesi 8) hem güçlü atı AŞAĞI
// çekiyordu. Yeni davranış:
//   * Puan, mevcut bileşenlerin orantılı ağırlıklı ortalamasıdır (rawScore).
//   * Kapsamı %100'ün altındaki at, GÜVENİLİR ATLARIN (kapsam >= %50) saha ortalamasına
//     yalnız ORTALAMANIN ÜSTÜNDEKİ sapma için, kapsam oranında çekilir.
//   * Ortalamanın altındaki at ASLA yukarı çekilmez (eksik veriden puan kazanmaz).
//   * Hiç ölçülebilir özelliği olmayan at (%0 kapsam) saha ortalamasını devralmaz: nötr 50.
const test = require('node:test');
const assert = require('node:assert/strict');
const scoring = require('../scoring');
const banko = require('../lib/banko-decision');

const round1 = (value) => Math.round(value * 10) / 10;

test('v346.1: tam kapsamlı atın puanı ham puanıdır (hiç çekilmez)', () => {
  const race = {
    distance: 1400,
    surface: 'Kum',
    horses: [
      { number: 1, weight: 56, handicapPoints: 70, agf: 30, odds: 2.4, form: '123', s20: 18, bestTime: '1.24.10', jockey: 'A', trainer: 'B', startStall: 2, daysSinceLastRace: 20 },
      { number: 2, weight: 57, handicapPoints: 60, agf: 20, odds: 4.0, form: '214', s20: 15, bestTime: '1.25.20', jockey: 'C', trainer: 'D', startStall: 4, daysSinceLastRace: 25 },
      { number: 3, weight: 55, handicapPoints: 55, agf: 15, odds: 6.0, form: '334', s20: 12, bestTime: '1.26.00', jockey: 'E', trainer: 'F', startStall: 6, daysSinceLastRace: 30 },
      { number: 4, weight: 58, handicapPoints: 50, agf: 10, odds: 9.0, form: '456', s20: 10, bestTime: '1.27.40', jockey: 'G', trainer: 'H', startStall: 8, daysSinceLastRace: 45 }
    ]
  };
  // Çekirdek formül: ağırlıklı özellik puanı artık kapsamla 50'ye ÇEKİLMEZ.
  const weights = scoring.BASE_WEIGHTS;
  const full = scoring.weightedFeatureScore({ market: 80, rating: 75, form: 70, timeFit: 65, weightFit: 60 }, weights, weights);
  assert.equal(full.score, full.rawScore, 'tam kapsamda puan ham puana eşit');
  const partial = scoring.weightedFeatureScore({ market: 80, rating: 75 }, weights, weights);
  assert.equal(partial.score, partial.rawScore, 'eksik kapsamda da puan ham puana eşit (50 çekmesi yok)');
  assert.ok(partial.coverage < full.coverage, 'kapsam yine ölçülür (belirsizlik oradan gelir)');

  // Koşu düzeyinde: sıralama puanı hiçbir atı ham puanının tersine çevirmez.
  const ranked = scoring.analyzeRace(race);
  for (const horse of ranked) {
    assert.ok(horse.score <= Math.max(horse.rawScore, horse.fieldMean ?? horse.rawScore) + 1e-9, `#${horse.number} ham puanın üstüne çıkmamalı`);
    assert.ok(horse.score >= Math.min(horse.rawScore, horse.fieldMean ?? horse.rawScore) - 1e-9, `#${horse.number} ortalamanın altına itilmemeli`);
  }
});

test('v346.1: ortalamanın ALTINDAKİ az verili at yukarı çekilmez (şişirme yok)', () => {
  const horses = [
    { number: 1, weight: 56, handicapPoints: 80, agf: 34, odds: 2.2, form: '111', s20: 20, bestTime: '1.23.00', jockey: 'A', trainer: 'B', startStall: 1, daysSinceLastRace: 14 },
    { number: 2, weight: 57, handicapPoints: 75, agf: 28, odds: 3.1, form: '112', s20: 19, bestTime: '1.23.60', jockey: 'C', trainer: 'D', startStall: 3, daysSinceLastRace: 18 },
    { number: 3, weight: 58, handicapPoints: 70, agf: 22, odds: 4.5, form: '123', s20: 17, bestTime: '1.24.20', jockey: 'E', trainer: 'F', startStall: 5, daysSinceLastRace: 21 },
    { number: 4, weight: 59, handicapPoints: 65, agf: 16, odds: 6.5, form: '234', s20: 15, bestTime: '1.25.10', jockey: 'G', trainer: 'H', startStall: 7, daysSinceLastRace: 26 },
    // Yalnız sıkleti olan at: ham puanı nötr tabana yakın, saha ortalamasının ALTINDA.
    { number: 5, weight: 60 }
  ];
  const ranked = scoring.analyzeRace({ distance: 1400, surface: 'Kum', horses });
  const thin = ranked.find((horse) => horse.number === 5);
  assert.ok(thin.coverage < 50, `az verili olmalı: ${thin.coverage}`);
  assert.ok(thin.score <= thin.rawScore + 1e-9, `ortalamanın altındaki at yukarı çekilmemeli: ${thin.score} > ${thin.rawScore}`);
  assert.ok(thin.score <= 60, `nötr banda yakın kalmalı: ${thin.score}`);
});

test('v346.1: ortalamanın ÜSTÜNDEKİ az verili at saha ortalamasına çekilir, 100 puana fırlamaz', () => {
  const horses = [
    { number: 1, weight: 56, handicapPoints: 40, agf: 26, odds: 3.4, form: '321', s20: 14, bestTime: '1.25.80', jockey: 'A', trainer: 'B', startStall: 2, daysSinceLastRace: 20 },
    { number: 2, weight: 57, handicapPoints: 36, agf: 22, odds: 4.6, form: '432', s20: 13, bestTime: '1.26.40', jockey: 'C', trainer: 'D', startStall: 4, daysSinceLastRace: 24 },
    { number: 3, weight: 55, handicapPoints: 32, agf: 18, odds: 6.2, form: '543', s20: 11, bestTime: '1.27.00', jockey: 'E', trainer: 'F', startStall: 6, daysSinceLastRace: 28 },
    { number: 4, weight: 58, handicapPoints: 28, agf: 14, odds: 8.0, form: '654', s20: 9, bestTime: '1.27.90', jockey: 'G', trainer: 'H', startStall: 8, daysSinceLastRace: 36 },
    // Sahadaki en yüksek HP ama başka hiçbir ölçütü yok: eski formülde 100 puana çıkıyordu.
    { number: 5, handicapPoints: 42 }
  ];
  const ranked = scoring.analyzeRace({ distance: 1400, surface: 'Kum', horses });
  const thin = ranked.find((horse) => horse.number === 5);
  assert.ok(thin.coverage < 50, `az verili olmalı: ${thin.coverage}`);
  assert.ok(Number.isFinite(thin.fieldMean), 'saha ortalaması rapora yazılmalı');
  assert.ok(thin.score < thin.rawScore, `az verili atın sapması ortalamaya çekilmeli: ${thin.score} < ${thin.rawScore}`);
  assert.ok(thin.score <= 100, 'puan 100 tavanını aşmamalı');
  assert.notEqual(ranked[0].number, 5, 'tek özellikli at sıralamada 1. olmamalı');
});

test('v346.1: hiç ölçülebilir özelliği olmayan at nötr 50 alır, saha ortalamasını devralmaz', () => {
  const horses = [
    { number: 1, weight: 56, handicapPoints: 80, agf: 34, odds: 2.2, form: '111', s20: 20, bestTime: '1.23.00', jockey: 'A', trainer: 'B', startStall: 1, daysSinceLastRace: 14 },
    { number: 2, weight: 57, handicapPoints: 74, agf: 26, odds: 3.4, form: '212', s20: 18, bestTime: '1.24.00', jockey: 'C', trainer: 'D', startStall: 3, daysSinceLastRace: 19 },
    { number: 3, weight: 58, handicapPoints: 66, agf: 18, odds: 5.5, form: '323', s20: 15, bestTime: '1.25.40', jockey: 'E', trainer: 'F', startStall: 5, daysSinceLastRace: 23 },
    { number: 4, name: 'HİÇ VERİ', weight: '', handicapPoints: '', agf: '', odds: '', form: '', s20: '', bestTime: '' }
  ];
  const ranked = scoring.analyzeRace({ distance: 1400, surface: 'Kum', horses });
  const empty = ranked.find((horse) => horse.number === 4);
  assert.equal(empty.coverage, 0);
  assert.equal(empty.score, 50, 'veri yoksa puan nötr tabandır');
  assert.ok(Number.isFinite(empty.modelShare) && empty.modelShare > 0, 'olasılık yine üretilir (belirsizlik geniş)');
  assert.notEqual(empty.modelShare, Math.max(...ranked.map((horse) => horse.modelShare)), 'veri yok diye favori olmaz');
});

test('v346.1: gizli form adayı olan ayak banko kilitlenmez (v344 KURAL 3 korunur)', () => {
  const leg = [
    { number: 1, name: 'LİDER', score: 92.4, agf: 40, hiddenFormCandidate: false },
    { number: 2, name: 'İKİNCİ', score: 70.2, agf: 20, hiddenFormCandidate: false },
    { number: 3, name: 'TILISIM', score: 61.8, agf: 12, hiddenFormCandidate: true }
  ];
  const decision = banko.evaluate(leg);
  assert.equal(decision.modelLeader, true);
  assert.ok(decision.gap >= banko.CONFIG.SINGLE_GAP, `fark eşiği aşmalı: ${decision.gap}`);
  assert.equal(decision.locked, false, 'gizli form adayı varken banko kilidi açılmaz');
  assert.ok(decision.reasons.includes('hidden-form-candidate'));

  // Aday yoksa aynı ayak aynı farkla banko kilitlenir (kural yalnız gizli formu korur).
  const clean = banko.evaluate(leg.map((unit) => ({ ...unit, hiddenFormCandidate: false })));
  assert.equal(clean.locked, true);
});

test('v346.1: eşit rakip bandında banko yok, fark sıfır/negatifse banko yok', () => {
  const near = banko.evaluate([
    { number: 1, score: round1(70.0), agf: 30 },
    { number: 2, score: round1(66.0), agf: 26 }
  ]);
  assert.equal(near.locked, false);
  assert.equal(near.nearTie, true);
  assert.equal(near.label, 'Eşit Rakip');

  const tie = banko.evaluate([
    { number: 1, score: 70, agf: 45 },
    { number: 2, score: 70, agf: 20 }
  ]);
  assert.equal(tie.locked, false, 'AGF %45 tek başına banko üretmez');
  assert.ok(tie.reasons.includes('no-positive-gap'));
});
