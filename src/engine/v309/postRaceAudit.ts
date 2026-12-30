// YARIŞ SONRASI KENDİ KENDİNİ DENETLEME: DOĞRULUK KARNESİ + HATA OTOPSİSİ
// %100 deterministik: aynı girdi → aynı karne ve aynı hata listesi. Ağ yok, rastgelelik yok.
// Girdi: kayıtlı tahmin sıralamaları (v309 ise `v309` yüküyle), gerçek kazananlar ve kuponlar.

export const REFERENCE_BAND = {
  races: 1349,
  top1: 30.99,
  top3: 62.79,
  hit6At96: 2.41,
  hit6At180: 3.45,
  source: 'v309 kör arşiv referansı (1.349 koşu, 290 havuz, kazanan gizli)'
};

const ROBOT_LABELS: Record<string, string> = {
  core: 'Çekirdek puanlama (v308)',
  benter: 'Benter softmax + MC simülasyonu',
  speed: 'Pist varyantı hız robotu',
  pace: 'Tempo fiziği / hızlı at sayısı',
  pedigree: 'Kan hattı (5 katman)',
  jockey: 'Jokey / antrenör niyeti',
  ambush: 'Arşiv pusu robotu',
  budget: 'Bütçe / kolon dağıtımı'
};

function horseNumberOf(horse: any): number | null {
  const value = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function membersOf(unit: any): number[] {
  const own = horseNumberOf(unit);
  const members = Array.isArray(unit?.members) ? unit.members.map(horseNumberOf).filter((value) => value !== null) : [];
  return [...new Set([...(own !== null ? [own] : []), ...members])];
}

/** Model sırası: pay → puan → ad (tr-TR) → numara (v308 `rankUnits` ile aynı sözleşme). */
export function modelOrder(horses: any[]): any[] {
  return [...(Array.isArray(horses) ? horses : [])].sort((a, b) => {
    const share = (Number(b?.modelShare) || 0) - (Number(a?.modelShare) || 0);
    if (Math.abs(share) > 1e-12) return share;
    const score = (Number(b?.score) || 0) - (Number(a?.score) || 0);
    if (Math.abs(score) > 1e-12) return score;
    const name = String(a?.name || '').localeCompare(String(b?.name || ''), 'tr-TR');
    if (name) return name;
    return (horseNumberOf(a) ?? Number.MAX_SAFE_INTEGER) - (horseNumberOf(b) ?? Number.MAX_SAFE_INTEGER);
  });
}

function flagsOf(horse: any): string[] {
  return Array.isArray(horse?.v309?.flags) ? horse.v309.flags : [];
}

function featureOf(horse: any, key: string): number | null {
  const raw = horse?.features?.[key];
  // Number(null) === 0 tuzağı: eksik veri 0 sayılmaz, null kalır.
  if (raw === null || raw === undefined || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function numberOrNull(value: any): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function pct(hit: number, total: number): number | null {
  return total ? Math.round((hit / total) * 10000) / 100 : null;
}

/** Hangi alt robotun yanıldığını deterministik olarak sıralar (ilk madde ana nedendir). */
export function attributeFailure(context: {
  winner: any;
  winnerRank: number;
  coveredByCoupon: boolean;
  raceFlags?: { earlyPaceMeltdown?: boolean; frontRunnerCount?: number };
}): Array<{ key: string; label: string; verdict: string }> {
  const { winner, winnerRank, coveredByCoupon } = context;
  const flags = flagsOf(winner);
  const findings: Array<{ key: string; label: string; verdict: string }> = [];
  const add = (key: string, verdict: string) => findings.push({ key, label: ROBOT_LABELS[key] || key, verdict });

  const speedFeature = featureOf(winner, 'speed');
  const hasSpeedData = winner?.v309?.speed?.hasData === true;
  if (speedFeature === null && !hasSpeedData) {
    add('speed', 'Kazananda hız/galop verisi yoktu; pist varyantı figürü üretilemedi.');
  }
  if (context.raceFlags?.earlyPaceMeltdown && flags.includes('CLOSER')) {
    add('pace', `Sahada kısa mesafede hızlı ${context.raceFlags.frontRunnerCount ?? 3}+ at vardı; uzun mesafede hızlı bir at kazandı.`);
  }
  if (flags.includes('GOLDEN_DEBUT') || winner?.v309?.pedigree?.provenDamLine) {
    add('pedigree', 'Kanıtlanmış anne hattı / GOLDEN_DEBUT sinyali vardı; kan hattı robotu doğru okudu, sıralama ağırlığı yetmedi.');
  }
  if (flags.includes('AMBUSH_CANDIDATE') || flags.includes('SMART_MONEY')) {
    add('ambush', coveredByCoupon
      ? 'Pusu/değer adayıydı ve kupondaydı; kapsam doğruydu.'
      : 'Pusu/değer adayıydı ama kupona alınmadı; arşiv pusu robotu sinyali verdi, kolon ayrılmadı.');
  }
  const agf = numberOrNull(winner?.agf);
  if (agf !== null && agf >= 15 && winnerRank >= 4) {
    add('benter', `Piyasa AGF %${agf} ile atı öne koyuyordu; model ${winnerRank}. sırada tuttu (piyasa-model ayrışması).`);
  }
  if (agf !== null && agf < 15) {
    add('ambush', `AGF %${agf.toFixed(2)} (piyasa da geride bıraktı); pusu robotu bu atı aday göstermedi ya da kolon ayrılmadı.`);
  }
  if (flags.includes('OVERLAY_VALUE')) {
    add('benter', 'Overlay (model/piyasa) değer bonusu verilmişti; sinyal doğru, ağırlık yetersizdi.');
  }
  if (!findings.length) {
    add('core', 'Ölçülebilir bir robot hatası yok; sonuç sınıflandırılamayan varyans (kapsam/şans).');
  }
  return findings;
}

export interface AuditInput {
  rankings: Array<{ no: number; horses: any[]; raceFlags?: { earlyPaceMeltdown?: boolean; frontRunnerCount?: number } }>;
  results: Array<{ no: number; winner: number; winnerName?: string }>;
  coupons?: Array<{ poolType?: string; picks?: any[]; columns?: number; total?: number }>;
  date?: string;
  city?: string;
}

export interface AuditFailure {
  raceNo: number;
  code: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  winner: number | null;
  winnerName: string;
  winnerAgf: number | null;
  modelRank: number;
  coveredByCoupon: boolean;
  robots: Array<{ key: string; label: string; verdict: string }>;
}

export interface AuditResult {
  ok: boolean;
  date: string;
  city: string;
  races: number;
  scorecard: {
    top1: number | null;
    top3: number | null;
    top5: number | null;
    top1Count: number;
    top3Count: number;
    top5Count: number;
    coupon: Array<{ pool: string; legs: number; hits: number; hit6: boolean; columns: number | null; total: number | null }>;
    couponHitRate: number | null;
  };
  failures: AuditFailure[];
  reference: typeof REFERENCE_BAND;
  delta: { top1: number | null; top3: number | null };
  notes: string[];
}

/**
 * Karne + otopsi. `rankings` kayıtlı tahmin sıralamasıdır (model sırasına çevrilir).
 */
export function auditPostRace(input: AuditInput): AuditResult {
  const rankings = Array.isArray(input?.rankings) ? input.rankings : [];
  const results = Array.isArray(input?.results) ? input.results : [];
  const coupons = Array.isArray(input?.coupons) ? input.coupons : [];
  const notes: string[] = [];
  const resultByNo = new Map<number, { winner: number; winnerName?: string }>();
  for (const row of results) {
    const no = Number(row?.no);
    const winner = Number(row?.winner);
    if (Number.isSafeInteger(no) && Number.isSafeInteger(winner) && winner > 0) resultByNo.set(no, { winner, winnerName: row.winnerName });
  }

  let top1Count = 0;
  let top3Count = 0;
  let top5Count = 0;
  let scoredRaces = 0;
  const failures: AuditFailure[] = [];

  for (const ranking of rankings) {
    const no = Number(ranking?.no);
    const result = resultByNo.get(no);
    if (!result) continue;
    const order = modelOrder(ranking.horses);
    if (!order.length) continue;
    scoredRaces += 1;
    const winnerIndex = order.findIndex((horse) => membersOf(horse).includes(Number(result.winner)));
    const winnerRank = winnerIndex + 1;
    if (winnerRank === 1) top1Count += 1;
    if (winnerRank >= 1 && winnerRank <= 3) top3Count += 1;
    if (winnerRank >= 1 && winnerRank <= 5) top5Count += 1;
    const winner = winnerIndex >= 0 ? order[winnerIndex] : null;

    let covered = false;
    for (const coupon of coupons) {
      for (const pick of Array.isArray(coupon?.picks) ? coupon.picks : []) {
        if (Number(pick?.no) !== no) continue;
        const selected = (Array.isArray(pick.ranked) ? pick.ranked : []).slice(0, Math.max(1, Number(pick.count) || 1));
        if (selected.some((unit) => membersOf(unit).includes(Number(result.winner)))) covered = true;
      }
    }

    const winnerName = String(result.winnerName || winner?.name || '');
    const winnerAgf = numberOrNull(winner?.agf);
    const flags = flagsOf(winner);

    // 1) Yüksek güvenle öne çıkarılan at kaybetti.
    if (winnerRank > 1) {
      const favourite = order[0];
      const favouriteNumber = membersOf(favourite)[0] ?? null;
      const favouriteShare = Number(favourite?.modelShare);
      const isSolid = flags.includes('SOLID_FAVORITE') || (Number.isFinite(favouriteShare) && favouriteShare >= 0.28);
      if (isSolid) {
        failures.push({
          raceNo: no,
          code: 'SOLID_FAVORITE_LOST',
          severity: 'high',
          title: `${no}. koşu · ${favouriteNumber !== null ? `#${favouriteNumber} ` : ''}${String(favourite?.name || 'favori')} kaybetti`,
          detail: `Model ${Number.isFinite(favouriteShare) ? `%${(favouriteShare * 100).toFixed(1)} pay` : 'lider'} verdiği atı kazanamadı; kazanan #${result.winner} ${winnerName} model ${winnerRank}. sıradaydı${covered ? '' : ' ve kuponda yoktu'}.`,
          winner: result.winner,
          winnerName,
          winnerAgf,
          modelRank: winnerRank,
          coveredByCoupon: covered,
          robots: attributeFailure({ winner, winnerRank, coveredByCoupon: covered, raceFlags: ranking.raceFlags })
        });
      }
    }

    // 2) Kupon dışından düşük AGF'li sürpriz kazandı.
    if (!covered && winnerAgf !== null && winnerAgf < 15) {
      failures.push({
        raceNo: no,
        code: 'SURPRISE_OUTSIDE_COUPON',
        severity: 'high',
        title: `${no}. koşu · kupon dışı sürpriz #${result.winner} ${winnerName} (AGF %${Number(winnerAgf).toFixed(2)})`,
        detail: `AGF %15 altındaki kazanan kuponda yoktu; model ${winnerRank}. sırada tutuyordu.`,
        winner: result.winner,
        winnerName,
        winnerAgf,
        modelRank: winnerRank,
        coveredByCoupon: false,
        robots: attributeFailure({ winner, winnerRank, coveredByCoupon: false, raceFlags: ranking.raceFlags })
      });
    } else if (!covered && winnerRank >= 1 && winnerRank <= 5) {
      // 3) Model ilk 5'teydi ama kolon ayrılmadı → kapsam hatası (bütçe robotu).
      failures.push({
        raceNo: no,
        code: 'COVERAGE_GAP',
        severity: 'medium',
        title: `${no}. koşu · kazanan model ${winnerRank}. sıradaydı ama kuponda yoktu`,
        detail: `#${result.winner} ${winnerName} ilk 5 içindeydi; kolon dağıtımı bu ayağa yeterli seçim vermedi.`,
        winner: result.winner,
        winnerName,
        winnerAgf,
        modelRank: winnerRank,
        coveredByCoupon: false,
        robots: [{ key: 'budget', label: ROBOT_LABELS.budget, verdict: `Model ${winnerRank}. sıradaki atı kapsamak için ayak ${winnerRank} seçime çıkarılmalıydı.` }]
      });
    }

    if (winnerRank > 5 && covered) {
      notes.push(`${no}. koşu: kazanan model ${winnerRank}. sıradaydı ama kupon kapsadı (geniş ayak).`);
    }
  }

  const couponSummary = coupons.map((coupon, index) => {
    let hits = 0;
    let legs = 0;
    for (const pick of Array.isArray(coupon?.picks) ? coupon.picks : []) {
      const no = Number(pick?.no);
      const result = resultByNo.get(no);
      if (!result) continue;
      legs += 1;
      const selected = (Array.isArray(pick.ranked) ? pick.ranked : []).slice(0, Math.max(1, Number(pick.count) || 1));
      if (selected.some((unit) => membersOf(unit).includes(Number(result.winner)))) hits += 1;
    }
    return {
      pool: String(coupon?.poolType || coupon?.pool || `Kupon ${index + 1}`),
      legs,
      hits,
      hit6: legs >= 6 && hits === 6,
      columns: Number.isFinite(Number(coupon?.columns)) ? Number(coupon.columns) : null,
      total: Number.isFinite(Number(coupon?.total)) ? Number(coupon.total) : null
    };
  });

  const top1 = pct(top1Count, scoredRaces);
  const top3 = pct(top3Count, scoredRaces);
  const couponHitRate = couponSummary.length
    ? pct(couponSummary.reduce((sum, item) => sum + item.hits, 0), couponSummary.reduce((sum, item) => sum + item.legs, 0))
    : null;

  if (!scoredRaces) notes.push('Karşılaştırılabilir koşu yok: kayıtlı tahmin ve doğrulanmış kazanan bulunamadı.');
  if (!coupons.length) notes.push('Bu tarih/hipodrom için kayıtlı kupon yok; kupon tutma oranı hesaplanmadı.');

  return {
    ok: scoredRaces > 0,
    date: String(input?.date || ''),
    city: String(input?.city || ''),
    races: scoredRaces,
    scorecard: {
      top1,
      top3,
      top5: pct(top5Count, scoredRaces),
      top1Count,
      top3Count,
      top5Count,
      coupon: couponSummary,
      couponHitRate
    },
    failures: failures.sort((a, b) => (a.raceNo - b.raceNo) || a.code.localeCompare(b.code)),
    reference: REFERENCE_BAND,
    delta: {
      top1: top1 === null ? null : Math.round((top1 - REFERENCE_BAND.top1) * 100) / 100,
      top3: top3 === null ? null : Math.round((top3 - REFERENCE_BAND.top3) * 100) / 100
    },
    notes
  };
}
