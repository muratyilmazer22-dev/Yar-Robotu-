// 5a) ARŞİV PUSU ROBOTU
// Arşivde bülten "Son 6" sütunu boş ya da farklı biçimde gelir (ör. "9-99062", "0", "000000",
// "Ç6K6K1"). Robot form bilgisini üç kaynaktan sırayla okur: (1) bülten form dizesi,
// (2) arşivden TÜRETİLMİŞ form puanı (formScore), (3) geçmiş startların bitiriş sıraları.
// Hiçbiri yoksa uydurma yapılmaz: hasData=false.

type AmbushResult = import('./types.ts').AmbushResult;
type SpeedFigure = import('./types.ts').SpeedFigure;
type V309Config = import('./types.ts').V309Config;

export interface AmbushInput {
  form?: unknown;
  last6?: unknown;
  formScore?: unknown;
  priorPlaces?: number[];
}

/** Bülten form dizesi → bitiriş sıraları. 0 "koşmadı" demektir, 10. sıra sayılmaz. */
export function parseFormPlaces(value: unknown): number[] {
  if (value === null || value === undefined || value === '') return [];
  return String(value)
    .replace(/[^0-9]/g, '')
    .slice(0, 6)
    .split('')
    .map(Number)
    .filter((place) => place >= 1 && place <= 9);
}

export function placesToQuality(places: number[]): number | null {
  if (!places.length) return null;
  const average = places.reduce((sum, place) => sum + (10 - place), 0) / places.length;
  return Math.max(0, Math.min(100, Math.round(average * 10 * 10) / 10));
}

function weightedMean(parts: Array<[number | null, number]>): number | null {
  const available = parts.filter((entry): entry is [number, number] => entry[0] !== null && Number.isFinite(entry[0]));
  if (!available.length) return null;
  const total = available.reduce((sum, [, weight]) => sum + weight, 0);
  return Math.round((available.reduce((sum, [value, weight]) => sum + value * weight, 0) / total) * 10) / 10;
}

export function computeAmbush(
  input: AmbushInput,
  speed: SpeedFigure | null,
  pedigreeScore: number | null,
  config: V309Config
): AmbushResult {
  const bulletinPlaces = parseFormPlaces(input.form ?? input.last6);
  let formQuality: number | null = null;
  let source: AmbushResult['source'] = 'none';

  if (bulletinPlaces.length) {
    formQuality = placesToQuality(bulletinPlaces);
    source = 'bulletin-form';
  } else if (!config.flags.archiveFixes) {
    // Arşiv uyum onarımı KAPALI: yalnızca bülten form dizesi okunur (v308 davranışı).
    formQuality = null;
    source = 'none';
  } else if (input.formScore !== null && input.formScore !== undefined && input.formScore !== '' && Number.isFinite(Number(input.formScore))) {
    // v308 arşiv yolu form puanını geçmiş startlardan türetir; bu veri bültende görünmez.
    formQuality = Math.max(0, Math.min(100, Number(input.formScore)));
    source = 'derived-form';
  } else if (Array.isArray(input.priorPlaces) && input.priorPlaces.length) {
    formQuality = placesToQuality(input.priorPlaces.filter((place) => place >= 1 && place <= 9));
    source = formQuality === null ? 'none' : 'history';
  }

  const speedFigure = speed && speed.hasData ? speed.figure : null;
  const score = weightedMean([
    [formQuality, 0.45],
    [speedFigure, 0.3],
    [pedigreeScore, 0.25]
  ]);
  if (score === null) {
    return { hasData: false, score: null, source: 'none', formQuality, valueRank: null };
  }
  return { hasData: true, score, source, formQuality, valueRank: null };
}

/** Pusu adaylarını sıralar ve `valueRank` yazar (yalnızca verisi olan atlar). */
export function rankAmbush(entries: Array<{ key: string; result: AmbushResult }>, config: V309Config): string[] {
  const ranked = entries
    .filter((entry) => entry.result.hasData && entry.result.score !== null)
    .sort((a, b) => (b.result.score as number) - (a.result.score as number) || a.key.localeCompare(b.key));
  ranked.forEach((entry, index) => { entry.result.valueRank = index + 1; });
  for (const entry of entries) {
    if (!ranked.includes(entry)) entry.result.valueRank = null;
  }
  return ranked.slice(0, config.ambushTop).map((entry) => entry.key);
}

/** Pusu değer bonusu: yalnızca piyasada geri planda (AGF sırası kötü) ama verisi güçlü atlara. */
export function ambushBonus(result: AmbushResult, agfRank: number | null, config: V309Config): number {
  if (!result.hasData || result.score === null) return 0;
  if (agfRank !== null && agfRank < config.ambushMinAgfRank) return 0;
  if (result.score < 55) return 0;
  return Math.min(config.ambushBonusCap, ((result.score - 55) / 45) * config.ambushBonusCap);
}

