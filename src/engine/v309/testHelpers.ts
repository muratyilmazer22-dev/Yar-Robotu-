// Test yardımcıları (test dosyası DEĞİL: `node --test` bunu koşmaz).
// Sentetik satırlar yalnız birim testi iskeletidir; hiçbir ölçüm raporunda "gerçek kart" diye sunulmaz.

import { buildIndex } from './context.ts';

export interface TestHorse {
  name: string;
  number: number;
  place?: number;
  time?: string;
  jockey?: string;
  trainer?: string;
  sire?: string;
  dam?: string;
  damSire?: string;
  weight?: number;
  agf?: number;
  form?: string;
  hp?: number;
  distance?: number;
  surface?: string;
  trackCondition?: string;
}

export interface TestRow {
  date: string;
  city: string;
  raceNo: number;
  distance: number;
  surface: string;
  trackCondition?: string;
  horses: TestHorse[];
}

/** Arşiv satırı biçiminde sentetik kayıt (personalArchive=true → güvenilir kaynak). */
export function makeRow(spec: TestRow): Record<string, any> {
  return {
    race_date: spec.date,
    race_no: spec.raceNo,
    city: spec.city,
    countryCode: 'TR',
    personalArchive: true,
    program: {
      distance: spec.distance,
      surface: spec.surface,
      trackCondition: spec.trackCondition || 'Normal',
      countryCode: 'TR',
      runners: spec.horses.map((horse) => ({
        number: horse.number,
        horseNumber: horse.number,
        name: horse.name,
        jockey: horse.jockey || '',
        trainer: horse.trainer || '',
        sire: horse.sire || '',
        dam: horse.dam || '',
        damSire: horse.damSire || '',
        weight: horse.weight ?? 55,
        agf: horse.agf ?? null,
        form: horse.form || '',
        hp: horse.hp ?? null
      }))
    },
    results: {
      runners: spec.horses
        .filter((horse) => Number.isFinite(horse.place))
        .map((horse) => ({
          horseNumber: horse.number,
          finishPosition: horse.place,
          time: horse.time || ''
        }))
    }
  };
}

export function buildTestIndex(rows: TestRow[]): ReturnType<typeof buildIndex> {
  return buildIndex(rows.map(makeRow));
}

/** v308 `analyzeRace` çıktısına benzeyen sahte skorlanmış at (yalnız birim testi). */
export function scoredHorse(overrides: Record<string, any> = {}): Record<string, any> {
  return {
    number: 1,
    name: 'AT',
    score: 55,
    modelShare: 0.2,
    agf: 20,
    odds: null,
    coverage: 70,
    independentCoverage: 60,
    marketAgreement: null,
    marketScore: 50,
    historicalStarts: 5,
    features: {
      market: 50,
      rating: 50,
      form: 50,
      pedigree: null,
      jockeyFit: null,
      speed: null,
      weightFit: 50,
      s20Fit: null,
      restFit: 50
    },
    ...overrides
  };
}

/** `mm:ss.hh` → saniye. */
export function raceTime(text: string): number {
  const match = String(text).match(/^(\d+):(\d+)\.(\d+)$/);
  if (!match) return NaN;
  return Number(match[1]) * 60 + Number(match[2]) + Number(`0.${match[3]}`);
}
