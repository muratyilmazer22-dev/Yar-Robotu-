// Arşiv bağlam indeksi: yalnızca yarıştan ÖNCE biten startları okur (date < cutoff).
// v308'in `raceContext.createIndex` çıktısı güvenilir kaynak süzgecini zaten uygular; burada
// onun start nesneleri kan hattı / jokey / pist varyantı için yeniden indekslenir. Kopya ayrıştırma yok.

type RateStat = import('./types.ts').RateStat;
type StartRecord = import('./types.ts').StartRecord;
type V309Config = import('./types.ts').V309Config;

import raceContext from '../../../lib/race-context.js';
const normalize = raceContext.normalize as (value: unknown) => string;

interface Series {
  dates: string[];
  values: number[];
}

interface StatSeries {
  dates: string[];
  wins: number[];
  places: number[];
  cumWins: number[];
  cumPlaces: number[];
}

export interface V309Index {
  horseStarts: Map<string, StartRecord[]>;
  stats: {
    jockey: Map<string, StatSeries>;
    trainer: Map<string, StatSeries>;
    sire: Map<string, StatSeries>;
    dam: Map<string, StatSeries>;
    damSire: Map<string, StatSeries>;
  };
  pace: {
    combo: Map<string, Series>;
    band: Map<string, Series>;
    global: Series;
  };
  priorStarts(name: string, cutoff: string): StartRecord[];
  /** `excludeName`: kan hattı katmanlarında atın KENDİ geçmişi toplama katılmasın diye. */
  rateOf(
    kind: 'jockey' | 'trainer' | 'sire' | 'dam' | 'damSire',
    key: string,
    cutoff: string,
    config: V309Config,
    excludeName?: string
  ): RateStat | null;
  /** Ham (düzeltmesiz) oran: kanıt eşikleri için. */
  rawRateOf(
    kind: 'sire' | 'dam' | 'damSire',
    key: string,
    cutoff: string,
    excludeName?: string
  ): { starts: number; wins: number; places: number } | null;
  medianPace(key: string, cutoff: string): number | null;
  cutoffDate: string;
}

const SURFACE_ALIASES: Array<[RegExp, string]> = [
  [/tapeta/, 'tapeta'],
  [/sentetik|synthetic|polytrack|kum\s*sentetik/, 'sentetik'],
  [/cim|turf|grass/, 'cim'],
  [/kum|dirt|sand/, 'kum']
];

const CONDITION_ALIASES: Array<[RegExp, string]> = [
  [/agir|heavy/, 'agir'],
  [/islak|wet|sulu|slop|yagmur|yagisli|saganak/, 'islak'],
  [/nemli|damp/, 'nemli'],
  [/kuru|dry|hizli|fast/, 'kuru'],
  [/normal|good/, 'normal']
];

function canonical(list: Array<[RegExp, string]>, value: unknown, fallback: string): string {
  const folded = normalize(value);
  if (!folded) return fallback;
  for (const [pattern, key] of list) {
    if (pattern.test(folded)) return key;
  }
  return fallback;
}

export function surfaceKey(value: unknown): string {
  return canonical(SURFACE_ALIASES, value, 'bilinmiyor');
}

export function conditionKey(value: unknown): string {
  return canonical(CONDITION_ALIASES, value, 'bilinmiyor');
}

function distanceBand(distance: number | null): string {
  if (!Number.isFinite(distance as number) || (distance as number) <= 0) return 'yok';
  return String(Math.round((distance as number) / 200) * 200);
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** İlk `cutoff`'tan küçük tarihlerin indeksini döndürür (dates artan sıralı). */
function prefixLength(dates: string[], cutoff: string): number {
  if (!cutoff) return dates.length;
  let low = 0;
  let high = dates.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (dates[middle] < cutoff) low = middle + 1;
    else high = middle;
  }
  return low;
}

function pushSeries(map: Map<string, Series>, key: string, date: string, value: number): void {
  if (!key) return;
  const entry = map.get(key);
  if (entry) {
    entry.dates.push(date);
    entry.values.push(value);
  } else {
    map.set(key, { dates: [date], values: [value] });
  }
}

function pushStat(map: Map<string, StatSeries>, key: string, date: string, place: number): void {
  if (!key) return;
  const entry = map.get(key);
  if (entry) {
    entry.dates.push(date);
    entry.wins.push(place === 1 ? 1 : 0);
    entry.places.push(place <= 3 ? 1 : 0);
  } else {
    map.set(key, { dates: [date], wins: [place === 1 ? 1 : 0], places: [place <= 3 ? 1 : 0] });
  }
}

function finalizeStats(map: Map<string, StatSeries>): void {
  for (const series of map.values()) {
    const order = series.dates.map((date, index) => index).sort((a, b) => series.dates[a].localeCompare(series.dates[b]));
    const dates = order.map((index) => series.dates[index]);
    const wins = order.map((index) => series.wins[index]);
    const places = order.map((index) => series.places[index]);
    const cumWins: number[] = [];
    const cumPlaces: number[] = [];
    let winTotal = 0;
    let placeTotal = 0;
    for (let index = 0; index < dates.length; index += 1) {
      winTotal += wins[index];
      placeTotal += places[index];
      cumWins.push(winTotal);
      cumPlaces.push(placeTotal);
    }
    series.dates = dates;
    series.wins = wins;
    series.places = places;
    series.cumWins = cumWins;
    series.cumPlaces = cumPlaces;
  }
}

function finalizeSeries(map: Map<string, Series>): void {
  for (const series of map.values()) {
    const order = series.dates.map((date, index) => index).sort((a, b) => series.dates[a].localeCompare(series.dates[b]));
    series.dates = order.map((index) => series.dates[index]);
    series.values = order.map((index) => series.values[index]);
  }
}

function startFromContext(start: any, fallbackDate: string): StartRecord | null {
  const date = String(start?.date || fallbackDate || '').slice(0, 10);
  const place = Number(start?.place);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(place) || place < 1) return null;
  const distance = Number(start?.distance);
  return {
    date,
    place,
    pace: Number.isFinite(Number(start?.timePace)) && Number(start.timePace) > 0 ? Number(start.timePace) : null,
    surface: surfaceKey(start?.surface),
    trackCondition: conditionKey(start?.trackCondition),
    distance: Number.isFinite(distance) && distance > 0 ? distance : null,
    jockey: normalize(start?.jockey),
    trainer: normalize(start?.trainer),
    sire: normalize(start?.sire),
    dam: normalize(start?.dam),
    damSire: normalize(start?.damSire),
    fieldSize: Array.isArray(start?.field) ? start.field.length : 0
  };
}

/** Arşiv satırlarından tek geçişte indeks kurar. Ağ yok, rastgelelik yok. */
export function buildIndex(rows: unknown[]): V309Index {
  const contextIndex = raceContext.createIndex(rows as any[]);
  const horseStarts = new Map<string, StartRecord[]>();
  const stats = {
    jockey: new Map<string, StatSeries>(),
    trainer: new Map<string, StatSeries>(),
    sire: new Map<string, StatSeries>(),
    dam: new Map<string, StatSeries>(),
    damSire: new Map<string, StatSeries>()
  };
  const combo = new Map<string, Series>();
  const band = new Map<string, Series>();
  const global: Series = { dates: [], values: [] };
  const rateCache = new Map<string, RateStat | null>();
  const medianCache = new Map<string, number | null>();

  for (const [name, starts] of contextIndex as Map<string, any[]>) {
    if (!Array.isArray(starts) || !starts.length) continue;
    const records: StartRecord[] = [];
    for (const start of starts) {
      const record = startFromContext(start, '');
      if (!record) continue;
      records.push(record);
      pushStat(stats.jockey, record.jockey, record.date, record.place);
      pushStat(stats.trainer, record.trainer, record.date, record.place);
      pushStat(stats.sire, record.sire, record.date, record.place);
      pushStat(stats.dam, record.dam, record.date, record.place);
      pushStat(stats.damSire, record.damSire, record.date, record.place);
      if (record.pace !== null) {
        const bandKey = distanceBand(record.distance);
        pushSeries(combo, `${bandKey}|${record.surface}|${record.trackCondition}`, record.date, record.pace);
        pushSeries(band, bandKey, record.date, record.pace);
        global.dates.push(record.date);
        global.values.push(record.pace);
      }
    }
    if (records.length) horseStarts.set(name, records.sort((a, b) => b.date.localeCompare(a.date)));
  }

  for (const map of Object.values(stats)) finalizeStats(map);
  finalizeSeries(combo);
  finalizeSeries(band);
  {
    const order = global.dates.map((_date, index) => index).sort((a, b) => global.dates[a].localeCompare(global.dates[b]));
    global.dates = order.map((index) => global.dates[index]);
    global.values = order.map((index) => global.values[index]);
  }

  const medianFor = (series: Series | undefined, cutoff: string, key: string): number | null => {
    if (!series || !series.values.length) return null;
    const cacheKey = `${key}#${cutoff}`;
    if (medianCache.has(cacheKey)) return medianCache.get(cacheKey) ?? null;
    const limit = prefixLength(series.dates, cutoff);
    const value = limit ? median(series.values.slice(0, limit)) : null;
    medianCache.set(cacheKey, value);
    return value;
  };

  return {
    horseStarts,
    stats,
    pace: { combo, band, global },
    cutoffDate: '',
    priorStarts(name: string, cutoff: string): StartRecord[] {
      const key = normalize(name);
      const list = horseStarts.get(key);
      if (!list) return [];
      return cutoff ? list.filter((start) => start.date < cutoff) : [...list];
    },
    rateOf(kind, key, cutoff, config, excludeName): RateStat | null {
      // Çırak eki ("AP") adın parçası değildir; arşivde yazmaz.
      const lookup = kind === 'jockey' ? raceContext.jockeyKey(key) : normalize(key);
      const series = stats[kind]?.get(lookup);
      if (!series || !series.dates.length) return null;
      const cacheKey = `${kind}|${lookup}#${cutoff}#${excludeName ? normalize(excludeName) : ''}`;
      if (rateCache.has(cacheKey)) return rateCache.get(cacheKey) ?? null;
      const limit = prefixLength(series.dates, cutoff);
      let value: RateStat | null = null;
      if (limit > 0) {
        let starts = limit;
        let wins = series.cumWins[limit - 1];
        let places = series.cumPlaces[limit - 1];
        if (excludeName) {
          const self = horseStarts.get(normalize(excludeName)) || [];
          const priorSelf = self.filter((start) => start.date < cutoff);
          starts -= priorSelf.length;
          wins -= priorSelf.filter((start) => start.place === 1).length;
          places -= priorSelf.filter((start) => start.place <= 3).length;
        }
        if (starts > 0) {
          const k = config.ratePriorWeight;
          value = {
            starts,
            wins,
            places,
            winRate: (wins + config.ratePriorWin * k) / (starts + k),
            placeRate: (places + config.ratePriorPlace * k) / (starts + k)
          };
        }
      }
      rateCache.set(cacheKey, value);
      return value;
    },
    rawRateOf(kind, key, cutoff, excludeName) {
      const series = stats[kind]?.get(normalize(key));
      if (!series || !series.dates.length) return null;
      const limit = prefixLength(series.dates, cutoff);
      if (!limit) return null;
      let starts = limit;
      let wins = series.cumWins[limit - 1];
      let places = series.cumPlaces[limit - 1];
      if (excludeName) {
        const self = (horseStarts.get(normalize(excludeName)) || []).filter((start) => start.date < cutoff);
        starts -= self.length;
        wins -= self.filter((start) => start.place === 1).length;
        places -= self.filter((start) => start.place <= 3).length;
      }
      return starts > 0 ? { starts, wins, places } : null;
    },
    medianPace(key: string, cutoff: string): number | null {
      const [bandPart, surfacePart, conditionPart] = String(key).split('|');
      const direct = medianFor(combo.get(key), cutoff, `c|${key}`);
      if (direct !== null) return direct;
      if (surfacePart === undefined) {
        const bandValue = medianFor(band.get(bandPart), cutoff, `b|${bandPart}`);
        return bandValue ?? medianFor(global, cutoff, 'g|');
      }
      const bandValue = medianFor(band.get(bandPart), cutoff, `b|${bandPart}`);
      return bandValue ?? medianFor(global, cutoff, 'g|');
    }
  };
}

export { distanceBand, median };
