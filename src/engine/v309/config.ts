// v309.1 sendika yapılandırması: tek yerde, denetlenebilir sabitler.
// Buradaki hiçbir sayı at/hipodrom/tarih sabiti değildir; hepsi ölçek, eşik veya orandır.

type UnionFlags = import('./types.ts').UnionFlags;
type V309Config = import('./types.ts').V309Config;

const FULL_FLAGS: UnionFlags = {
  benterSoftmax: true,
  trackVariant: true,
  paceMeltdown: true,
  pedigreeJockey: true,
  ambush: true,
  budgetFill: true,
  archiveFixes: true
};

const BASELINE_FLAGS: UnionFlags = {
  benterSoftmax: true,
  trackVariant: false,
  paceMeltdown: false,
  pedigreeJockey: false,
  ambush: false,
  budgetFill: false,
  archiveFixes: false
};

const BASE: V309Config = {
  version: 'v309.1',
  flags: FULL_FLAGS,
  // Softmax sıcaklığı v308 olasılık ölçeğiyle aynı: sigma = 7 + (100-kapsam)*0.08.
  softmaxTau: 7,
  simulationDraws: 10000,
  // P_model = (1-blend)*softmax + blend*simulation. Simülasyon tempo fiziğini taşır.
  simulationBlend: 0.4,
  // Çapraz kupon sigortası
  chainConfidenceFloor: 0.85,
  surpriseAgfMax: 15,
  // Gösterim/teşhis bayrakları
  solidFavoriteShare: 0.28,
  smartMoneyAgfMax: 15,
  overlayThreshold: 1.35,
  overlayBonusCap: 2,
  ambushBonusCap: 1.5,
  speedTiltCap: 1,
  overlaySaturation: 2.5,
  // Yan sinyallerin (overlay + tempo + pusu) toplam tavanı: anayasadaki ±4 kuralı.
  sideSignalCap: 4,
  maidenMaxStarts: 2,
  // Maiden profilinde kan hattı + jokey payı; spec bandı %55-%65.
  maidenLineShare: 0.6,
  goldenDebutMultiplier: 1.35,
  meltdownFrontRunners: 3,
  // Kısa/uzun mesafe hız farkı eşiği (saniye/km). Fiziksel büyüklük; nicelik dilimi değil.
  speedTypeFrontDelta: 0.75,
  meltdownFrontPenalty: 6,
  meltdownCloserBonus: 5,
  eliteJockeyMinStarts: 20,
  eliteJockeyWinRate: 0.15,
  rookieJockeyMinStarts: 10,
  rookieJockeyMaxWinRate: 0.06,
  rookiePenalty: 3,
  provenDamLineWinRate: 0.2,
  ambushTop: 5,
  ambushMinAgfRank: 4,
  budgetFillTarget: 0.92,
  budgetFillCeiling: 1,
  ratePriorWin: 0.09,
  ratePriorWeight: 15,
  ratePriorPlace: 0.3
};

function configFor(mode: 'v309-baseline' | 'v309.1'): V309Config {
  const flags = mode === 'v309.1' ? FULL_FLAGS : BASELINE_FLAGS;
  return {
    ...BASE,
    version: mode,
    flags: { ...flags }
  };
}

export { BASE, FULL_FLAGS, BASELINE_FLAGS, configFor };
