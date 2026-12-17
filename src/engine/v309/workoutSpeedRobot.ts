// 2) PİST VARYANTI HIZ NORMALİZASYONU
// Farklı pist (Kum/Çim/Sentetik/Tapeta) ve pist durumu (Normal/Islak/Ağır…) derecelerini
// "mesafe bandı + pist + durum" par süresine göre arındırıp tek evrensel hız figürüne çevirir.
// Par süreleri yalnızca yarıştan ÖNCEKİ startlardan (date < cutoff) hesaplanır.
// Zaman verisi yoksa uydurma yapılmaz: hasData=false döner.

type SpeedFigure = import('./types.ts').SpeedFigure;
type StartRecord = import('./types.ts').StartRecord;
type V309Config = import('./types.ts').V309Config;
type V309Index = import('./context.ts').V309Index;

const MAX_TIMED_STARTS = 8;
const RECENCY_WEIGHTS = [0.5, 0.3, 0.2];
const SHORT_TRIP_LIMIT = 1400;

export function horseKey(horse: Record<string, any>): string {
  const number = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
  if (Number.isSafeInteger(number) && number > 0) return `n:${number}`;
  return `s:${String(horse?.name || '')}`;
}

function parFor(index: V309Index, start: StartRecord, cutoff: string): number | null {
  const band = Number.isFinite(start.distance as number) ? String(Math.round((start.distance as number) / 200) * 200) : 'yok';
  const value = index.medianPace(`${band}|${start.surface}|${start.trackCondition}`, cutoff);
  if (value !== null) return value;
  const bandOnly = index.medianPace(band, cutoff);
  return bandOnly;
}

/** At başına evrensel hız figürü. Dönüş: horseKey → SpeedFigure. */
export function computeSpeedFigures(
  horses: Array<Record<string, any>>,
  race: { date: string },
  index: V309Index,
  config: V309Config
): Map<string, SpeedFigure> {
  const cutoff = String(race?.date || '').slice(0, 10);
  const raw = new Map<string, { adjusted: number | null; short: number[]; long: number[]; timed: number }>();

  for (const horse of horses) {
    const key = horseKey(horse);
    const starts = index.priorStarts(horse?.name, cutoff)
      .filter((start) => start.pace !== null && Number.isFinite(start.distance as number))
      .slice(0, MAX_TIMED_STARTS);
    if (!starts.length) {
      raw.set(key, { adjusted: null, short: [], long: [] as number[], timed: 0 });
      continue;
    }
    const adjustedValues: number[] = [];
    const short: number[] = [];
    const long: number[] = [];
    for (const start of starts) {
      const par = parFor(index, start, cutoff);
      const adjusted = (start.pace as number) - (par ?? (start.pace as number));
      adjustedValues.push(adjusted);
      if ((start.distance as number) <= SHORT_TRIP_LIMIT) short.push(adjusted);
      else long.push(adjusted);
    }
    // En iyi 3 derece; yakınlık ağırlıklı (0.5/0.3/0.2).
    const best = [...adjustedValues].sort((a, b) => a - b).slice(0, RECENCY_WEIGHTS.length);
    const weightTotal = best.reduce((sum, _value, index2) => sum + RECENCY_WEIGHTS[index2], 0);
    const weighted = best.reduce((sum, value, index2) => sum + value * RECENCY_WEIGHTS[index2], 0) / weightTotal;
    raw.set(key, {
      adjusted: weighted,
      short,
      long,
      timed: adjustedValues.length
    });
  }

  // Saha içi normalize: düşük saniye/km = hızlı.
  const available = [...raw.values()].map((entry) => entry.adjusted).filter((value): value is number => value !== null && Number.isFinite(value));
  const mean = available.length ? available.reduce((sum, value) => sum + value, 0) / available.length : null;
  const variance = mean === null ? 0 : available.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, available.length);
  const spread = Math.max(0.5, Math.sqrt(variance));

  const figures = new Map<string, SpeedFigure>();
  for (const horse of horses) {
    const key = horseKey(horse);
    const entry = raw.get(key) ?? { adjusted: null, short: [], long: [], timed: 0 };
    const hasData = entry.adjusted !== null && mean !== null;
    const figure = hasData
      ? Math.max(0, Math.min(100, Math.round((50 + ((mean as number) - (entry.adjusted as number)) / spread * 15) * 10) / 10))
      : null;
    const shortMean = entry.short.length ? entry.short.reduce((sum, value) => sum + value, 0) / entry.short.length : null;
    const longMean = entry.long.length ? entry.long.reduce((sum, value) => sum + value, 0) / entry.long.length : null;
    figures.set(key, {
      hasData,
      figure,
      bestAdjusted: entry.adjusted === null ? null : Math.round(entry.adjusted * 1000) / 1000,
      timedStarts: entry.timed,
      speedTypeDelta: shortMean !== null && longMean !== null ? Math.round((longMean - shortMean) * 1000) / 1000 : null
    });
  }
  return figures;
}

export { MAX_TIMED_STARTS, RECENCY_WEIGHTS };
