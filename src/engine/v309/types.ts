// v309 izole motorunun tip sözleşmeleri.
// Bu dosya yalnızca tip taşır; Node'un tip sıyırması (type stripping) çalışma zamanında siler.
// v308 üretim dosyalarına hiçbir bağımlılık yoktur: motor yalnızca v308'in *çıktısını* okur.

/** Arşivde bir atın tek startı (yalnızca yarıştan ÖNCE bilinen alanlar). */
export interface StartRecord {
  date: string;
  place: number;
  /** saniye/km; derece ve mesafe yoksa null. */
  pace: number | null;
  surface: string;
  trackCondition: string;
  distance: number | null;
  jockey: string;
  trainer: string;
  sire: string;
  dam: string;
  damSire: string;
  fieldSize: number;
}

/** Küçük örneklem düzeltmeli oran istatistiği. */
export interface RateStat {
  starts: number;
  wins: number;
  places: number;
  winRate: number;
  placeRate: number;
}

/** Evrensel hız figürü (pist varyantı normalize edilmiş). */
export interface SpeedFigure {
  hasData: boolean;
  /** 0-100, yüksek = hızlı. */
  figure: number | null;
  /** Pist/durum varyantından arındırılmış en iyi saniye/km. */
  bestAdjusted: number | null;
  timedStarts: number;
  /** Kısa mesafe ile uzun mesafe hızı arasındaki fark (saniye/km). Pozitif = kısa mesafe tipi. */
  speedTypeDelta: number | null;
}

/** Tempo fiziği profili. */
export interface PaceProfile {
  hasStyleData: boolean;
  speedTypeDelta: number | null;
  /** Kaçak (önde giden) vekili. */
  frontRunner: boolean;
  /** Kapanışçı vekili. */
  closer: boolean;
}

/** Kan hattı katmanı. */
export interface PedigreeLayer {
  key: 'sire' | 'dam' | 'damSire' | 'dosage';
  score: number | null;
  starts: number;
}

export interface PedigreeResult {
  hasData: boolean;
  score: number | null;
  layers: PedigreeLayer[];
  provenDamLine: boolean;
  siblingStarts: number;
  siblingWins: number;
}

export interface JockeyResult {
  hasData: boolean;
  score: number | null;
  jockeyWinRate: number | null;
  jockeyStarts: number;
  trainerWinRate: number | null;
  trainerStarts: number;
  elite: boolean;
  rookie: boolean;
  /** İlk koşu + elit jokey = ahır hazırlık niyeti. */
  debutJockeyIntent: boolean;
  /** İyi orjinli taya acemi jokey = eğitim koşusu. */
  trainingRun: boolean;
}

export interface AmbushResult {
  hasData: boolean;
  score: number | null;
  source: 'bulletin-form' | 'derived-form' | 'history' | 'none';
  formQuality: number | null;
  /** Pusu robotunun sırası (1 = en güçlü aday); veri yoksa null. */
  valueRank: number | null;
}

/** v308 `analyzeRace` çıktısı: dinamik alanlar taşır, motor yalnızca okur. */
export type ScoredHorse = Record<string, any>;

/** Motorun at başına ürettiği katkı ve bayraklar. */
export interface HorseUnion {
  number: number | null;
  name: string;
  coreScore: number;
  /** Sendika formülleri uygulanmış nihai puan. */
  finalScore: number;
  pSoftmax: number;
  pSimulation: number;
  pModel: number;
  pMarket: number | null;
  overlay: number | null;
  flags: string[];
  lineScore: number | null;
  sideBonus: number;
  speed: SpeedFigure;
  pace: PaceProfile;
  pedigree: PedigreeResult;
  jockey: JockeyResult;
  ambush: AmbushResult;
}

export interface RaceFlags {
  earlyPaceMeltdown: boolean;
  frontRunnerCount: number;
  goldenDebutHorses: number[];
  /** Kaçak/kapanışçı vekili verisi olan at sayısı. */
  styleDataHorses: number;
}

export interface OrchestrationResult {
  horses: Array<ScoredHorse & {
    v309: HorseUnion;
    score: number;
    modelShare: number;
    theoreticalProbability: number;
  }>;
  flags: RaceFlags;
  diagnostics: {
    configVersion: string;
    draws: number;
    maidenProfileHorses: number;
    overlayBonusHorses: number;
    meltdownApplied: boolean;
    seed: string;
  };
}

export interface UnionFlags {
  /** 1) Benter koşul bağımlı softmax + MC simülasyonu + overlay. */
  benterSoftmax: boolean;
  /** 2) Pist varyantı hız normalizasyonu. */
  trackVariant: boolean;
  /** 3) Tempo fiziği / kaçak çarpışması. */
  paceMeltdown: boolean;
  /** 4) 5 katmanlı kan hattı + jokey niyeti. */
  pedigreeJockey: boolean;
  /** 5a) Arşiv pusu robotu. */
  ambush: boolean;
  /** 5b) Bütçe kapasite düzeltmesi. */
  budgetFill: boolean;
  /** 5c) Arşiv veri uyumu (Son 6 / türetilmiş form). */
  archiveFixes: boolean;
}

export interface V309Config {
  version: string;
  flags: UnionFlags;
  softmaxTau: number;
  simulationDraws: number;
  simulationBlend: number;
  chainConfidenceFloor: number;
  surpriseAgfMax: number;
  solidFavoriteShare: number;
  smartMoneyAgfMax: number;
  overlayThreshold: number;
  overlayBonusCap: number;
  ambushBonusCap: number;
  speedTiltCap: number;
  overlaySaturation: number;
  sideSignalCap: number;
  maidenMaxStarts: number;
  maidenLineShare: number;
  goldenDebutMultiplier: number;
  meltdownFrontRunners: number;
  speedTypeFrontDelta: number;
  meltdownFrontPenalty: number;
  meltdownCloserBonus: number;
  eliteJockeyMinStarts: number;
  eliteJockeyWinRate: number;
  rookieJockeyMinStarts: number;
  rookieJockeyMaxWinRate: number;
  rookiePenalty: number;
  provenDamLineWinRate: number;
  ambushTop: number;
  ambushMinAgfRank: number;
  budgetFillTarget: number;
  budgetFillCeiling: number;
  /** Oran düzeltmesi: (wins + prior*K)/(starts + K). */
  ratePriorWin: number;
  ratePriorWeight: number;
  ratePriorPlace: number;
}
