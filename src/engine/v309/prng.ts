// Sabit tohumlu FNV-1a + xorshift32 akışı.
// Math.random YASAK: aynı tohum her zaman aynı diziyi üretir, böylece MC simülasyonu deterministiktir.

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a 32-bit: metin → tohum. */
function fnv1a(text: string): number {
  let hash = FNV_OFFSET;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index) & 0xff;
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash >>> 0;
}

export interface Rng {
  seed: number;
  next(): number;
  gauss(): number;
}

function createRng(seedText: string): Rng {
  const seed = fnv1a(String(seedText));
  // Sıfır durumu xorshift'i kilitler; sabit bir diziye düş.
  let state = seed || 0x9e3779b9;
  let spare: number | null = null;
  const next = (): number => {
    state ^= (state << 13) >>> 0;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= (state << 5) >>> 0;
    state >>>= 0;
    return state / 0x100000000;
  };
  const gauss = (): number => {
    if (spare !== null) {
      const value = spare;
      spare = null;
      return value;
    }
    const u1 = 1 - next();
    const u2 = next();
    const radius = Math.sqrt(-2 * Math.log(u1));
    const angle = 2 * Math.PI * u2;
    spare = radius * Math.sin(angle);
    return radius * Math.cos(angle);
  };
  return { seed, next, gauss };
}

/** Deterministik tohum: yarış kimliği + at listesi. Tarih/ad sabiti içermez. */
function raceSeed(race: { date?: string; city?: string; raceNo?: number | string }, names: string[]): string {
  return [race?.date || '', race?.city || '', race?.raceNo ?? '', names.join('|')].join('#');
}

export { fnv1a, createRng, raceSeed };
