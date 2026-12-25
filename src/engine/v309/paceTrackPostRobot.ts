// 3) TEMPO FİZİĞİ VE KAÇAK ÇARPIŞMASI
// TJK bülteni koşu stili yayınlamaz (arşivde runningStyle 0/14.680). Bu yüzden stil, veriden
// TÜRETİLEN bir vekille ölçülür: kısa mesafe hızı ile uzun mesafe hızı arasındaki fark
// (speedTypeDelta). Pozitif = kısa mesafede görece hızlı → kaçak/sürat tipi; negatif = kapanışçı.
// Vekil veri yoksa sınıflandırma yapılmaz (hasStyleData=false) ve meltdown tetiklenmez.

type PaceProfile = import('./types.ts').PaceProfile;
type SpeedFigure = import('./types.ts').SpeedFigure;
type V309Config = import('./types.ts').V309Config;

export interface PaceField {
  profiles: Map<string, PaceProfile>;
  frontRunnerCount: number;
  closerCount: number;
  earlyPaceMeltdown: boolean;
  styleDataHorses: number;
  /** Stil, viraj pozisyonu yerine kısa/uzun mesafe hız farkından TÜRETİLİR. */
  styleLabel: string;
  estimatedStyle: boolean;
  frontRunnerKeys: string[];
  closerKeys: string[];
}

function quantile(values: number[], q: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

export function buildPaceField(figures: Map<string, SpeedFigure>, config: V309Config): PaceField {
  const deltas = [...figures.entries()]
    .filter(([, figure]) => figure.speedTypeDelta !== null && Number.isFinite(figure.speedTypeDelta as number))
    .map(([key, figure]) => ({ key, delta: figure.speedTypeDelta as number }));
  const threshold = config.speedTypeFrontDelta;
  const profiles = new Map<string, PaceProfile>();
  const frontRunnerKeys: string[] = [];
  const closerKeys: string[] = [];

  for (const [key, figure] of figures.entries()) {
    const delta = figure.speedTypeDelta;
    const hasStyleData = delta !== null && Number.isFinite(delta as number);
    // Kaçak vekili: kısa mesafede uzun mesafeye göre belirgin hızlı (mutlak eşik, saniye/km).
    const frontRunner = hasStyleData && (delta as number) >= threshold;
    const closer = hasStyleData && (delta as number) <= -threshold;
    if (frontRunner) frontRunnerKeys.push(key);
    if (closer) closerKeys.push(key);
    profiles.set(key, {
      hasStyleData,
      speedTypeDelta: delta,
      frontRunner,
      closer
    });
  }

  return {
    profiles,
    frontRunnerCount: frontRunnerKeys.length,
    closerCount: closerKeys.length,
    earlyPaceMeltdown: frontRunnerKeys.length >= config.meltdownFrontRunners,
    styleDataHorses: deltas.length,
    // v346 — Stil vekildir: "Tahmini Stil" etiketi ölçüm değil tahmin olduğunu yazar.
    styleLabel: 'Tahmini Stil',
    estimatedStyle: true,
    frontRunnerKeys,
    closerKeys
  };
}

export { quantile };
