// 5b) BÜTÇE KAPASİTE DÜZELTMESİ
// v308 dağıtıcısı bütçenin altında kalabiliyor (300 TL'de ortalama ~208 / 240 kolon = %86,6).
// Bu robot v308 planını TABAN alır ve YALNIZCA genişletir:
//   • hiçbir ayaktan at düşmez → monoton çekirdek (KURAL A) bozulmaz,
//   • kilitli banko ayağı (tek at) büyütülmez → LOCKED_NO_BANKO korunur,
//   • toplam kolon bütçeyi aşmaz.
// Seçim tam DP ile yapılır: kolon çarpımı ≤ bütçe kısıtı altında seçilen atların toplam
// model olasılığı (EV vekili) en büyüklenir; %90 doluluk hedefi karşılanabiliyorsa zorunludur.
// Tek adımlı açgözlü genişletme 216 → 288 sıçraması yüzünden 240'a oturamıyordu; DP oturur.

type V309Config = import('./types.ts').V309Config;

export interface FillResult {
  counts: number[];
  columns: number;
  total: number;
  filledRatio: number;
  unusedBudget: number;
  expansions: Array<{ leg: number; from: number; to: number; columns: number }>;
  overBudget: boolean;
  reachedTarget: boolean;
}

function product(counts: number[]): number {
  return counts.reduce((value, count) => value * count, 1);
}

/**
 * @param counts v308 planının sayaçları (taban; asla küçültülmez)
 * @param valueOf (legIndex, nextCount) → eklenecek atın model olasılığı (EV vekili)
 */
export function fillBudget(
  picks: Array<Record<string, any>>,
  counts: number[],
  budget: number,
  unit: number,
  valueOf: (legIndex: number, nextCount: number) => number,
  config: V309Config
): FillResult {
  const baseCounts = counts.map((count) => Math.max(1, Math.floor(Number(count) || 1)));
  const baseColumns = product(baseCounts);
  const maxColumns = Math.floor(Number(budget) / Number(unit) + 1e-9);
  const expansions: FillResult['expansions'] = [];
  const result = (finalCounts: number[]): FillResult => {
    const columns = product(finalCounts);
    const total = Math.round(columns * unit * 100) / 100;
    return {
      counts: finalCounts,
      columns,
      total,
      filledRatio: Number(budget) > 0 ? Math.round((total / Number(budget)) * 10000) / 10000 : 0,
      unusedBudget: Math.max(0, Math.round((Number(budget) - total) * 100) / 100),
      expansions,
      overBudget: total > Number(budget) + 1e-9,
      reachedTarget: Number(budget) > 0 && total >= Number(budget) * config.budgetFillTarget - 1e-9
    };
  };

  if (!Number.isFinite(maxColumns) || maxColumns < baseColumns) return result(baseCounts);

  const upper: number[] = [];
  const cumulative: number[][] = [];
  for (let leg = 0; leg < baseCounts.length; leg += 1) {
    const pick = picks[leg] || {};
    const ranked = Array.isArray(pick.ranked) ? pick.ranked : [];
    const locked = baseCounts[leg] === 1 && (pick.bankoCandidate === true || pick.bankoLocked === true);
    const limit = locked ? baseCounts[leg] : Math.max(baseCounts[leg], Math.min(ranked.length, maxColumns));
    upper.push(limit);
    const cum: number[] = [0];
    for (let count = 1; count <= limit; count += 1) {
      cum.push(cum[count - 1] + Math.max(0, Number(valueOf(leg, count)) || 0));
    }
    cumulative.push(cum);
  }

  let states = new Map<number, { ev: number; counts: number[] }>();
  states.set(1, { ev: 0, counts: [] });
  for (let leg = 0; leg < baseCounts.length; leg += 1) {
    const next = new Map<number, { ev: number; counts: number[] }>();
    for (const [prod, state] of states) {
      for (let count = baseCounts[leg]; count <= upper[leg]; count += 1) {
        const nextProd = prod * count;
        if (nextProd > maxColumns) break;
        const ev = state.ev + cumulative[leg][count];
        const existing = next.get(nextProd);
        if (!existing || ev > existing.ev + 1e-12) {
          next.set(nextProd, { ev, counts: [...state.counts, count] });
        }
      }
    }
    states = next;
    if (!states.size) return result(baseCounts);
  }

  const targetColumns = Math.max(baseColumns, Math.ceil(maxColumns * config.budgetFillTarget));
  let best: { prod: number; ev: number; counts: number[] } | null = null;
  let bestAny: { prod: number; ev: number; counts: number[] } | null = null;
  for (const [prod, state] of states) {
    if (prod < baseColumns) continue;
    const candidate = { prod, ev: state.ev, counts: state.counts };
    if (!bestAny || candidate.prod > bestAny.prod || (candidate.prod === bestAny.prod && candidate.ev > bestAny.ev)) {
      bestAny = candidate;
    }
    if (prod >= targetColumns) {
      if (!best || candidate.ev > best.ev + 1e-12 || (Math.abs(candidate.ev - best.ev) <= 1e-12 && candidate.prod > best.prod)) {
        best = candidate;
      }
    }
  }
  const chosen = best || bestAny;
  if (!chosen) return result(baseCounts);

  for (let leg = 0; leg < chosen.counts.length; leg += 1) {
    if (chosen.counts[leg] !== baseCounts[leg]) {
      expansions.push({ leg: leg + 1, from: baseCounts[leg], to: chosen.counts[leg], columns: chosen.prod });
    }
  }
  return result(chosen.counts);
}

export { product };
