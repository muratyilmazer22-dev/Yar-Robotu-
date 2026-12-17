// 4a) 5 KATMANLI KAN HATTI
// Katmanlar: (1) baba hattı, (2) anne hattı, (3) kısrak babası, (4) kardeş DNA kanıtı,
// (5) DI/CD pist-mesafe uyumu. Hepsi yarıştan ÖNCEKİ startlardan; atın kendi geçmişi
// katman toplamından çıkarılır. Veri yoksa katman null kalır, uydurma puan yazılmaz.

type PedigreeLayer = import('./types.ts').PedigreeLayer;
type PedigreeResult = import('./types.ts').PedigreeResult;
type V309Config = import('./types.ts').V309Config;
type V309Index = import('./context.ts').V309Index;
type RateStat = import('./types.ts').RateStat;

const LAYER_WEIGHTS: Record<string, number> = { sire: 0.25, dam: 0.25, damSire: 0.2, dosage: 0.3 };

/** Oran → 0-100 puan. Nötr taban: kazanma %9, ilk-3 %30. */
export function rateToScore(rate: RateStat | null): number | null {
  if (!rate) return null;
  const raw = 50 + (rate.placeRate - 0.3) * 80 + (rate.winRate - 0.09) * 120;
  return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
}

function dosageLayer(horse: Record<string, any>): number | null {
  const candidates = [
    horse?.dosageDistanceFit,
    horse?.pedigreeAnalysis?.dosageDistanceFit,
    horse?.pedigreeAnalysis?.pedigreeScore
  ];
  for (const value of candidates) {
    if (value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))) {
      return Math.max(0, Math.min(100, Number(value)));
    }
  }
  return null;
}

export function computePedigree(
  horse: Record<string, any>,
  race: { date: string },
  index: V309Index,
  config: V309Config
): PedigreeResult {
  const cutoff = String(race?.date || '').slice(0, 10);
  const self = horse?.name;
  const layers: PedigreeLayer[] = [];

  const sire = index.rateOf('sire', horse?.sire, cutoff, config, self);
  const dam = index.rateOf('dam', horse?.dam, cutoff, config, self);
  const damSire = index.rateOf('damSire', horse?.damSire, cutoff, config, self);
  const dosage = dosageLayer(horse);

  layers.push({ key: 'sire', score: rateToScore(sire), starts: sire?.starts ?? 0 });
  layers.push({ key: 'dam', score: rateToScore(dam), starts: dam?.starts ?? 0 });
  layers.push({ key: 'damSire', score: rateToScore(damSire), starts: damSire?.starts ?? 0 });
  layers.push({ key: 'dosage', score: dosage, starts: dosage === null ? 0 : 1 });

  // Kardeş DNA kanıtı: aynı kısrağın diğer yavruları (atın kendisi hariç).
  const siblingRaw = index.rawRateOf('dam', horse?.dam, cutoff, self);
  const siblingStarts = siblingRaw?.starts ?? 0;
  const siblingWins = siblingRaw?.wins ?? 0;
  const siblingPlaces = siblingRaw?.places ?? 0;
  const siblingWinRate = siblingStarts ? siblingWins / siblingStarts : 0;
  const provenBySiblings = siblingStarts >= 1
    && ((siblingWins >= 1 && siblingWinRate >= config.provenDamLineWinRate) || siblingPlaces >= 2);
  const provenDamLine = provenBySiblings || horse?.damLineProven === true;

  const parts = layers.filter((layer) => layer.score !== null);
  if (!parts.length) {
    return { hasData: false, score: null, layers, provenDamLine, siblingStarts, siblingWins };
  }
  const weightTotal = parts.reduce((sum, layer) => sum + LAYER_WEIGHTS[layer.key], 0);
  const score = parts.reduce((sum, layer) => sum + (layer.score as number) * LAYER_WEIGHTS[layer.key], 0) / weightTotal;
  return {
    hasData: true,
    score: Math.round(score * 10) / 10,
    layers,
    provenDamLine,
    siblingStarts,
    siblingWins
  };
}

export { LAYER_WEIGHTS };
