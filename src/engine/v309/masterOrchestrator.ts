// BAŞ ORKESTRATÖR
// 1) Benter koşul bağımlı softmax + 10.000 adımlı MC simülasyonu + overlay
// 2) pist varyantı hız figürü (workoutSpeedRobot)
// 3) tempo fiziği / kaçak çarpışması (paceTrackPostRobot)
// 4) kan hattı + jokey niyeti, maiden ağırlık kaydırması, GOLDEN_DEBUT ×1.35
// 5) pusu değeri (ambushValueRobot)
// Çekirdek puan (v308 `score`) DEĞİŞTİRİLMEZ; motor yalnızca kendi katmanını ekler ve
// nihai puanı/olasılığı üretir. Ağ yok, Math.random yok, sabit tohumlu PRNG var.

type AmbushResult = import('./types.ts').AmbushResult;
type HorseUnion = import('./types.ts').HorseUnion;
type JockeyResult = import('./types.ts').JockeyResult;
type OrchestrationResult = import('./types.ts').OrchestrationResult;
type PaceProfile = import('./types.ts').PaceProfile;
type PedigreeResult = import('./types.ts').PedigreeResult;
type ScoredHorse = import('./types.ts').ScoredHorse;
type SpeedFigure = import('./types.ts').SpeedFigure;
type V309Config = import('./types.ts').V309Config;
type V309Index = import('./context.ts').V309Index;
import { createRng, raceSeed } from './prng.ts';
import scoringNs from '../../../scoring.js';
const { weightedFeatureScore } = scoringNs;
import { computeSpeedFigures, horseKey } from './workoutSpeedRobot.ts';
import { buildPaceField } from './paceTrackPostRobot.ts';
import { computePedigree } from './pedigreeClassRobot.ts';
import { computeJockeyTrainer } from './jockeyTrainerRobot.ts';
import { ambushBonus, computeAmbush, parseFormPlaces, rankAmbush } from './ambushValueRobot.ts';

// Maiden profili özellik ağırlıkları: kan hattı + jokey = 0.55 (spec bandı %55-%65), idman
// (galop kalitesi) 0.15; form ve derece (timeFit) sıfır, piyasa korunur. Uzun ara (KGS) burada
// yer almaz: tek kaynak lib/rest-policy.js'tir.
const MAIDEN_WEIGHTS: Record<string, number> = {
  market: 0.2,
  pedigree: 0.28,
  jockeyFit: 0.27,
  workoutFit: 0.15,
  speed: 0.05,
  weightFit: 0.03,
  s20Fit: 0.02
};

const EMPTY_SPEED: SpeedFigure = { hasData: false, figure: null, bestAdjusted: null, timedStarts: 0, speedTypeDelta: null };
const EMPTY_PACE: PaceProfile = { hasStyleData: false, speedTypeDelta: null, frontRunner: false, closer: false };
const EMPTY_PEDIGREE: PedigreeResult = { hasData: false, score: null, layers: [], provenDamLine: false, siblingStarts: 0, siblingWins: 0 };
const EMPTY_JOCKEY: JockeyResult = {
  hasData: false,
  score: null,
  jockeyWinRate: null,
  jockeyStarts: 0,
  trainerWinRate: null,
  trainerStarts: 0,
  elite: false,
  rookie: false,
  debutJockeyIntent: false,
  trainingRun: false
};

export interface OrchestrateInput {
  horses: ScoredHorse[];
  race: { date?: string; city?: string; raceNo?: number | string; distance?: number | null; surface?: string; trackCondition?: string; formKnown?: boolean };
  index: V309Index;
  config: V309Config;
}

function number(horse: Record<string, any>): number | null {
  const value = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** v308 sıralamasıyla birebir aynı karşılaştırıcı (pay → AGF → ad → numara). */
export function compareV309(a: Record<string, any>, b: Record<string, any>): number {
  const share = (Number(b.modelShare) || 0) - (Number(a.modelShare) || 0);
  if (Math.abs(share) > 1e-12) return share;
  const agf = (Number(b.agf) || 0) - (Number(a.agf) || 0);
  if (agf) return agf;
  const name = String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR');
  if (name) return name;
  const left = number(a) ?? Number.MAX_SAFE_INTEGER;
  const right = number(b) ?? Number.MAX_SAFE_INTEGER;
  return left - right;
}

export function softmax(scores: number[], tau: number): number[] {
  if (!scores.length) return [];
  const scaled = scores.map((score) => score / Math.max(1e-6, tau));
  const max = Math.max(...scaled);
  const exps = scaled.map((value) => Math.exp(value - max));
  const total = exps.reduce((sum, value) => sum + value, 0) || 1;
  return exps.map((value) => value / total);
}

function sigmaOf(horse: Record<string, any>): number {
  const coverage = Number(horse?.coverage);
  const base = Number.isFinite(coverage) ? 7 + (100 - Math.max(0, Math.min(100, coverage))) * 0.08 : 12;
  return Math.max(4, base);
}

/** 10.000 adımlı MC simülasyonu: Normal(puan, sigma) + tempo meltdown. */
export function simulateWins(
  entries: Array<{ score: number; sigma: number; delta: number }>,
  draws: number,
  seed: string
): number[] {
  const counts = new Array(entries.length).fill(0);
  if (!entries.length) return counts;
  const rng = createRng(seed);
  for (let draw = 0; draw < draws; draw += 1) {
    let bestValue = -Infinity;
    let bestIndex = 0;
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const value = entry.score + entry.delta + entry.sigma * rng.gauss();
      if (value > bestValue) {
        bestValue = value;
        bestIndex = index;
      }
    }
    counts[bestIndex] += 1;
  }
  return counts.map((count) => count / draws);
}

function marketProbabilities(horses: ScoredHorse[]): Array<number | null> {
  const agf = horses.map((horse) => Number(horse?.agf));
  const agfTotal = agf.reduce((sum, value) => sum + (Number.isFinite(value) && value > 0 ? value : 0), 0);
  if (agfTotal > 0) {
    return agf.map((value) => (Number.isFinite(value) && value > 0 ? value / agfTotal : null));
  }
  const implied = horses.map((horse) => {
    const odds = Number(horse?.odds);
    return Number.isFinite(odds) && odds > 1 ? 1 / odds : 0;
  });
  const impliedTotal = implied.reduce((sum, value) => sum + value, 0);
  if (!impliedTotal) return horses.map(() => null);
  return implied.map((value) => (value > 0 ? value / impliedTotal : null));
}

function overlayBonusOf(overlay: number | null, config: V309Config): number {
  if (overlay === null || !Number.isFinite(overlay) || overlay < config.overlayThreshold) return 0;
  const span = Math.max(1e-6, config.overlaySaturation - config.overlayThreshold);
  return Math.min(config.overlayBonusCap, ((overlay - config.overlayThreshold) / span) * config.overlayBonusCap);
}

function clamp(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value));
}

export function orchestrateRace(input: OrchestrateInput): OrchestrationResult {
  const { config, index } = input;
  const race = input.race || {};
  const cutoff = String(race.date || '').slice(0, 10);
  const horses = (Array.isArray(input.horses) ? input.horses : []).filter((horse) => !horse?.scratched);
  if (!horses.length) {
    return {
      horses: [],
      flags: { earlyPaceMeltdown: false, frontRunnerCount: 0, goldenDebutHorses: [], styleDataHorses: 0 },
      diagnostics: {
        configVersion: config.version,
        draws: config.simulationDraws,
        maidenProfileHorses: 0,
        overlayBonusHorses: 0,
        meltdownApplied: false,
        seed: ''
      }
    };
  }

  const keys = horses.map((horse) => horseKey(horse));
  const speedFigures = config.flags.trackVariant
    ? computeSpeedFigures(horses, { date: cutoff }, index, config)
    : new Map<string, SpeedFigure>();
  const paceField = config.flags.paceMeltdown
    ? buildPaceField(speedFigures, config)
    : {
      profiles: new Map<string, PaceProfile>(),
      frontRunnerCount: 0,
      closerCount: 0,
      earlyPaceMeltdown: false,
      styleDataHorses: 0,
      frontRunnerKeys: [] as string[],
      closerKeys: [] as string[]
    };

  const agfOrder = horses
    .map((horse, position) => ({ horse, position, agf: Number(horse?.agf) }))
    .filter((entry) => Number.isFinite(entry.agf) && entry.agf > 0)
    .sort((a, b) => b.agf - a.agf);
  const agfRank = new Map<number, number>();
  agfOrder.forEach((entry, position) => agfRank.set(entry.position, position + 1));

  interface Draft {
    horse: ScoredHorse;
    position: number;
    key: string;
    starts: number;
    coreScore: number;
    speed: SpeedFigure;
    pace: PaceProfile;
    pedigree: PedigreeResult;
    jockey: JockeyResult;
    ambush: AmbushResult;
    lineScore: number | null;
    baseScore: number;
    speedTilt: number;
    features: Record<string, any>;
    flags: string[];
    goldenDebut: boolean;
  }

  const drafts: Draft[] = horses.map((horse, position) => {
    const key = keys[position];
    const speed = speedFigures.get(key) ?? EMPTY_SPEED;
    const pace = paceField.profiles.get(key) ?? EMPTY_PACE;
    const priorStarts = index.priorStarts(horse?.name, cutoff);
    const historical = Number(horse?.historicalStarts);
    const fromForm = parseFormPlaces(horse?.last6 ?? horse?.form).length;
    const starts = Math.max(Number.isFinite(historical) ? historical : 0, fromForm, priorStarts.length ? Math.min(priorStarts.length, 6) : 0);

    const pedigree = config.flags.pedigreeJockey
      ? computePedigree(horse, { date: cutoff }, index, config)
      : EMPTY_PEDIGREE;

    const lineParts: Array<[number | null, number]> = [
      [pedigree.score, 0.5],
      [null, 0]
    ];
    // jokey puanı kan hattıyla birlikte hesaplanır (maiden profilinde ikisi birlikte %55-%65 taşır).
    const jockeyDraft = config.flags.pedigreeJockey
      ? computeJockeyTrainer(horse, { date: cutoff }, index, config, starts, pedigree.score)
      : EMPTY_JOCKEY;
    lineParts[1] = [jockeyDraft.score, 0.5];
    const availableLine = lineParts.filter(([value]) => value !== null && Number.isFinite(value as number));
    const lineScore = availableLine.length
      ? availableLine.reduce((sum, [value, weight]) => sum + (value as number) * weight, 0)
        / availableLine.reduce((sum, [, weight]) => sum + weight, 0)
      : null;

    const ambush = config.flags.ambush
      ? computeAmbush(
        {
          form: horse?.form,
          last6: horse?.last6,
          formScore: horse?.formScore,
          priorPlaces: priorStarts.map((start) => start.place)
        },
        speed,
        pedigree.score,
        config
      )
      : { hasData: false, score: null, source: 'none' as const, formQuality: null, valueRank: null };

    const flags: string[] = [];
    const goldenDebut = Boolean(pedigree.provenDamLine && jockeyDraft.debutJockeyIntent);
    if (pedigree.provenDamLine) flags.push('PROVEN_DAM_LINE');
    if (jockeyDraft.debutJockeyIntent) flags.push('DEBUT_JOCKEY_INTENT');
    if (goldenDebut) flags.push('GOLDEN_DEBUT');
    if (jockeyDraft.trainingRun) flags.push('TRAINING_RUN');
    if (ambush.hasData) flags.push('AMBUSH_CANDIDATE');

    const adjustedLine = lineScore === null
      ? null
      : goldenDebut
        ? Math.max(0, Math.min(100, 50 + (lineScore - 50) * config.goldenDebutMultiplier))
        : lineScore;

    const coreScore = Number.isFinite(Number(horse?.score)) ? Number(horse.score) : 50;
    // Start sayısı yalnız bültende "Son 6" sütunu varsa bilinir. Sütun yoksa boş form "hiç
    // koşmadı" demek değildir; deneyimli ata maiden profili uygulanmaz.
    const maiden = race.formKnown !== false && starts <= config.maidenMaxStarts;

    // v309 özellik katmanı: v308'de boş olan hız/kan hattı/jokey sinyalleri doldurulur.
    const features: Record<string, any> = { ...(horse?.features || {}) };
    if (config.flags.trackVariant && speed.hasData && !Number.isFinite(features.speed)) features.speed = speed.figure;
    if (config.flags.pedigreeJockey) {
      if (pedigree.hasData && !Number.isFinite(features.pedigree)) features.pedigree = pedigree.score;
      if (jockeyDraft.hasData && !Number.isFinite(features.jockeyFit)) features.jockeyFit = jockeyDraft.score;
    }
    // GOLDEN_DEBUT sinerjisi: kan hattı + jokey bloğu nötr 50 etrafında ×1.35.
    if (goldenDebut) {
      for (const key of ['pedigree', 'jockeyFit']) {
        if (Number.isFinite(features[key])) {
          features[key] = Math.max(0, Math.min(100, 50 + (Number(features[key]) - 50) * config.goldenDebutMultiplier));
        }
      }
    }

    let baseScore = coreScore;
    const maidenProfile = maiden
      && config.flags.pedigreeJockey
      && (Number.isFinite(features.pedigree) || Number.isFinite(features.jockeyFit));
    if (maidenProfile) {
      // Maiden / az koşmuş: form-derece ağırlığı KISILIR, kan hattı + jokey payı %58'e çıkar.
      // Ağırlıklar özellik düzeyinde uygulanır; piyasa (market) tamamen atılmaz.
      baseScore = weightedFeatureScore(features, MAIDEN_WEIGHTS, MAIDEN_WEIGHTS, horse?.marketAgreement).score;
    } else if (adjustedLine !== null) {
      // Deneyimli at: kan hattı ±4 yan sinyal.
      baseScore = coreScore + ((adjustedLine - 50) / 50) * 4;
    }
    if (maidenProfile) flags.push('MAIDEN_PROFILE');
    if (jockeyDraft.trainingRun) baseScore -= config.rookiePenalty;

    // Pist varyantı hız figürü deneyimli atlarda ±2 yan sinyal (toplam yan sinyal ±4 içinde).
    const speedTilt = config.flags.trackVariant && speed.hasData && speed.figure !== null && !maidenProfile
      ? Math.max(-config.speedTiltCap, Math.min(config.speedTiltCap, ((speed.figure - 50) / 50) * config.speedTiltCap))
      : 0;

    return {
      horse,
      position,
      key,
      starts,
      coreScore,
      speed,
      pace,
      pedigree,
      jockey: jockeyDraft,
      ambush,
      lineScore: adjustedLine,
      baseScore,
      speedTilt,
      features,
      flags,
      goldenDebut
    };
  });

  rankAmbush(drafts.map((draft) => ({ key: draft.key, result: draft.ambush })), config);

  const meltdown = paceField.earlyPaceMeltdown;
  const simulationOrder = [...drafts].sort((a, b) => {
    const left = number(a.horse) ?? Number.MAX_SAFE_INTEGER;
    const right = number(b.horse) ?? Number.MAX_SAFE_INTEGER;
    return left - right || String(a.horse?.name || '').localeCompare(String(b.horse?.name || ''), 'tr-TR');
  });
  const seed = raceSeed(race, simulationOrder.map((draft) => String(draft.horse?.name || '')));

  const deltaOf = (draft: Draft): number => {
    if (!meltdown) return 0;
    if (draft.pace.frontRunner) return -config.meltdownFrontPenalty;
    if (draft.pace.closer) return config.meltdownCloserBonus;
    return 0;
  };

  const probabilitiesFor = (scores: number[]): { pSoftmax: number[]; pSimulation: number[]; pModel: number[] } => {
    const pSoftmax = softmax(scores, config.softmaxTau);
    const entries = simulationOrder.map((draft) => ({
      score: scores[draft.position],
      sigma: sigmaOf(draft.horse),
      delta: deltaOf(draft)
    }));
    const simulated = simulateWins(entries, config.simulationDraws, seed);
    const pSimulation = new Array(drafts.length).fill(0);
    simulationOrder.forEach((draft, index) => { pSimulation[draft.position] = simulated[index]; });
    const pModel = pSoftmax.map((value, position) => (1 - config.simulationBlend) * value + config.simulationBlend * pSimulation[position]);
    return { pSoftmax, pSimulation, pModel };
  };

  // 1. geçiş: overlay için ön olasılık (ambush bonusu dahil, overlay bonusu hariç).
  const ambushValues = drafts.map((draft) => (config.flags.ambush
    ? ambushBonus(draft.ambush, agfRank.get(draft.position) ?? null, config)
    : 0));
  const pass1Scores = drafts.map((draft, position) => draft.baseScore + ambushValues[position]);
  const pass1 = probabilitiesFor(pass1Scores);
  const pMarket = marketProbabilities(horses);
  const overlays = drafts.map((draft, position) => {
    const market = pMarket[position];
    const model = pass1.pModel[position];
    return market && market > 0 ? model / market : null;
  });
  const overlayBonuses = config.flags.benterSoftmax
    ? overlays.map((overlay) => overlayBonusOf(overlay, config))
    : drafts.map(() => 0);

  const finalScores = drafts.map((draft, position) => {
    const side = clamp(ambushValues[position] + overlayBonuses[position] + draft.speedTilt, config.sideSignalCap);
    return draft.baseScore + side;
  });
  const final = probabilitiesFor(finalScores);

  const unions = new Map<number, HorseUnion>();
  const enriched = drafts.map((draft, position) => {
    const sideBonus = Math.round((finalScores[position] - draft.baseScore) * 100) / 100;
    const flags = [...draft.flags];
    if (overlayBonuses[position] > 0) flags.push('OVERLAY_VALUE');
    // SMART_MONEY: piyasa uzun oranlı, model güçlü (Overlay ≥ eşik) → "akıllı para" adayı.
    if (Number.isFinite(Number(overlays[position])) && (overlays[position] as number) >= config.overlayThreshold
      && Number(draft.horse?.agf) > 0 && Number(draft.horse?.agf) < config.smartMoneyAgfMax) {
      flags.push('SMART_MONEY');
    }
    if (draft.pace.closer) flags.push('CLOSER');
    if (draft.pace.frontRunner) flags.push('FRONT_RUNNER');
    // VETO: bu ata tek (banko) güvenilmez — eğitim koşusu (acemi jokey) veya erime
    // senaryosunda önde giden kaçak. Deterministik; yalnız uyarı bayrağıdır, puan kırmaz.
    if (draft.flags.includes('TRAINING_RUN')) flags.push('VETO');
    if (meltdown && draft.pace.frontRunner) flags.push('VETO');
    const union: HorseUnion = {
      number: number(draft.horse),
      name: String(draft.horse?.name || ''),
      coreScore: Math.round(draft.coreScore * 10) / 10,
      finalScore: Math.round(finalScores[position] * 10) / 10,
      pSoftmax: Math.round(final.pSoftmax[position] * 1e6) / 1e6,
      pSimulation: Math.round(final.pSimulation[position] * 1e6) / 1e6,
      pModel: Math.round(final.pModel[position] * 1e6) / 1e6,
      pMarket: pMarket[position] === null ? null : Math.round((pMarket[position] as number) * 1e6) / 1e6,
      overlay: overlays[position] === null ? null : Math.round((overlays[position] as number) * 1000) / 1000,
      overlayBonus: Math.round(overlayBonuses[position] * 100) / 100,
      flags,
      lineScore: draft.lineScore === null ? null : Math.round(draft.lineScore * 10) / 10,
      sideBonus,
      speed: draft.speed,
      pace: draft.pace,
      pedigree: draft.pedigree,
      jockey: draft.jockey,
      ambush: draft.ambush
    };
    unions.set(position, union);
    return {
      ...draft.horse,
      score: union.finalScore,
      modelShare: final.pModel[position],
      theoreticalProbability: final.pModel[position],
      v309: union
    };
  });

  const sorted = enriched.sort(compareV309);
  // SOLID_FAVORITE: modelin en güçlü tek adayı (pay ≥ eşik) — karne/otopsi bu bayrağı okur.
  if (sorted.length && Number(sorted[0].modelShare) >= config.solidFavoriteShare) {
    sorted[0].v309.flags.push('SOLID_FAVORITE');
  }

  return {
    horses: sorted,
    flags: {
      earlyPaceMeltdown: meltdown,
      frontRunnerCount: paceField.frontRunnerCount,
      goldenDebutHorses: drafts.filter((draft) => draft.goldenDebut).map((draft) => number(draft.horse)).filter((value): value is number => value !== null),
      styleDataHorses: paceField.styleDataHorses
    },
    diagnostics: {
      configVersion: config.version,
      draws: config.simulationDraws,
      maidenProfileHorses: drafts.filter((draft) => draft.flags.includes('MAIDEN_PROFILE')).length,
      overlayBonusHorses: overlayBonuses.filter((bonus) => bonus > 0).length,
      meltdownApplied: meltdown,
      seed
    }
  };
}

export { overlayBonusOf, sigmaOf, marketProbabilities, MAIDEN_WEIGHTS };
