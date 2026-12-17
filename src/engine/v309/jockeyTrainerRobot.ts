// 4b) JOKEY / ANTRENÖR NİYETİ
// "Elit jokey" bir isim listesi DEĞİLDİR: arşivdeki küçük örneklem düzeltmeli kazanma oranı
// eşiğiyle veriden türetilir (anti-hardcoding). İlk koşu (0 start) + elit jokey = ahır hazırlık
// niyeti; iyi orjinli taya acemi jokey = eğitim koşusu (puan kırpılır).

type JockeyResult = import('./types.ts').JockeyResult;
type V309Config = import('./types.ts').V309Config;
type V309Index = import('./context.ts').V309Index;

function composite(jockeyScore: number | null, trainerScore: number | null): number | null {
  if (jockeyScore === null && trainerScore === null) return null;
  if (jockeyScore === null) return trainerScore;
  if (trainerScore === null) return jockeyScore;
  return Math.round((jockeyScore * 0.7 + trainerScore * 0.3) * 10) / 10;
}

function rateToScore(rate: { winRate: number; placeRate: number } | null): number | null {
  if (!rate) return null;
  const raw = 50 + (rate.placeRate - 0.3) * 80 + (rate.winRate - 0.09) * 120;
  return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
}

export function computeJockeyTrainer(
  horse: Record<string, any>,
  race: { date: string },
  index: V309Index,
  config: V309Config,
  starts: number,
  lineScore: number | null
): JockeyResult {
  const cutoff = String(race?.date || '').slice(0, 10);
  const jockeyRate = index.rateOf('jockey', horse?.jockey, cutoff, config);
  const trainerRate = index.rateOf('trainer', horse?.trainer, cutoff, config);
  const score = composite(rateToScore(jockeyRate), rateToScore(trainerRate));

  const jockeyStarts = jockeyRate?.starts ?? 0;
  const jockeyWinRate = jockeyRate ? Math.round(jockeyRate.winRate * 10000) / 10000 : null;
  const elite = Boolean(jockeyRate && jockeyStarts >= config.eliteJockeyMinStarts && (jockeyRate.winRate >= config.eliteJockeyWinRate));
  const rookie = Boolean(jockeyRate && jockeyStarts >= config.rookieJockeyMinStarts && jockeyRate.winRate <= config.rookieJockeyMaxWinRate);
  const debutJockeyIntent = starts === 0 && elite;
  const trainingRun = Boolean(
    starts <= config.maidenMaxStarts
    && rookie
    && lineScore !== null
    && lineScore >= 55
  );

  return {
    hasData: score !== null,
    score,
    jockeyWinRate,
    jockeyStarts,
    trainerWinRate: trainerRate ? Math.round(trainerRate.winRate * 10000) / 10000 : null,
    trainerStarts: trainerRate?.starts ?? 0,
    elite,
    rookie,
    debutJockeyIntent,
    trainingRun
  };
}

export { rateToScore };
