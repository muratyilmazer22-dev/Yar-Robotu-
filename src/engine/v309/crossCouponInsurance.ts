// ORTAK AYAK ÇAPRAZ KUPON SİGORTASI (1. Altılı ↔ 2. Altılı)
// İki oyunun kesiştiği ortak ayaklarda:
//   1) ZİNCİR VE SÜRPRİZ KORUMASI: güven skoru %85'in altındaki bir at iki kuponda birden
//      TEK bırakılmaz (2. Altılı ayağı en az 2 seçime çıkarılır → `minPicks`).
//   2) GÖREV PAYLAŞIMI (SPLIT-TICKET HEDGING): 1. Altılı favori bloğunu (model ilk 3) korur;
//      2. Altılı yalnız 1 numaralı çekirdeği koruyup 2./3. sıraya en yüksek EV'li
//      pusu/sürpriz adaylarını (AGF < %15 · AMBUSH_CANDIDATE · SMART_MONEY) yerleştirir.
// Tüm kararlar deterministik; sayaçlar (kolon/bütçe) DEĞİŞMEZ — yalnız sıra ve taban değişir.

type V309Config = import('./types.ts').V309Config;

export interface InsuranceLeg {
  no: number;
  ranked: any[];
  count?: number;
  minPicks?: number;
  [key: string]: any;
}

export interface HedgeAction {
  leg: number;
  type: 'chain-protect' | 'split-favorite' | 'split-surprise' | 'no-action';
  before: number[];
  after: number[];
  confidence: number | null;
  reason: string;
}

export interface HedgeResult {
  first: InsuranceLeg[];
  second: InsuranceLeg[];
  sharedLegs: number[];
  actions: HedgeAction[];
  notes: string[];
}

function horseNumberOf(unit: any): number | null {
  const value = Number(unit?.number ?? unit?.horseNumber ?? unit?.no);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function memberNumbers(unit: any): number[] {
  const own = horseNumberOf(unit);
  const members = Array.isArray(unit?.members) ? unit.members.map(horseNumberOf).filter((value) => value !== null) : [];
  return [...new Set([...(own !== null ? [own] : []), ...members])];
}

/** Ayaktaki olasılık kütlesi (eküri birimleri üye paylarını toplar). */
function unitShare(unit: any): number {
  const direct = Number(unit?.modelShare);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const members = Array.isArray(unit?.members) ? unit.members : [];
  const summed = members.reduce((sum: number, member: any) => sum + (Number(member?.modelShare) || 0), 0);
  return summed > 0 ? summed : 0;
}

/** Güven skoru: en güçlü birimin ayaktaki payı (0-1). Veri yoksa null. */
export function legConfidence(leg: InsuranceLeg | null | undefined): number | null {
  const ranked = Array.isArray(leg?.ranked) ? leg.ranked : [];
  if (!ranked.length) return null;
  const shares = ranked.map(unitShare);
  const total = shares.reduce((sum, value) => sum + value, 0);
  if (!(total > 0)) return null;
  return shares[0] / total;
}

/** Sürpriz/pusu adayı: piyasanın gerisinde kalan değerli at. */
export function isSurpriseCandidate(unit: any, config: V309Config): boolean {
  const flags = Array.isArray(unit?.v309?.flags) ? unit.v309.flags : [];
  if (flags.includes('AMBUSH_CANDIDATE') || flags.includes('SMART_MONEY')) return true;
  const agf = Number(unit?.agf);
  return Number.isFinite(agf) && agf > 0 && agf < config.surpriseAgfMax;
}

function expectedValue(unit: any): number {
  const share = Number(unit?.modelShare);
  if (Number.isFinite(share) && share > 0) return share;
  const score = Number(unit?.score);
  return Number.isFinite(score) ? score / 100 : 0;
}

/**
 * Ortak ayaklarda zincir koruması + görev paylaşımı uygular.
 * `first` = 1. Altılı, `second` = 2. Altılı. Girdi dizileri MUTASYONA UĞRATILMAZ (kopya döner).
 */
export function hedgeCrossCoupon(
  first: InsuranceLeg[],
  second: InsuranceLeg[],
  options: { config: V309Config; splitDepth?: number }
): HedgeResult {
  const config = options.config;
  const splitDepth = Math.max(2, Math.min(3, Number(options.splitDepth) || 3));
  const firstPicks = (Array.isArray(first) ? first : []).map((leg) => ({ ...leg, ranked: Array.isArray(leg.ranked) ? [...leg.ranked] : [] }));
  const secondPicks = (Array.isArray(second) ? second : []).map((leg) => ({ ...leg, ranked: Array.isArray(leg.ranked) ? [...leg.ranked] : [] }));
  const firstByNo = new Map(firstPicks.map((leg) => [Number(leg.no), leg]));
  const sharedLegs = secondPicks.map((leg) => Number(leg.no)).filter((no) => firstByNo.has(no)).sort((a, b) => a - b);
  const actions: HedgeAction[] = [];
  const notes: string[] = [];

  for (const no of sharedLegs) {
    const favorite = firstByNo.get(no) as InsuranceLeg;
    const hedge = secondPicks.find((leg) => Number(leg.no) === no) as InsuranceLeg;
    const confidence = legConfidence(favorite);
    const before = hedge.ranked.slice(0, splitDepth).flatMap(memberNumbers);

    // 1) ZİNCİR KORUMASI: iki kuponda da tek at + düşük güven → 2. Altılı ayağını genişlet.
    const firstSingle = Number(favorite.count) === 1 || Number(favorite.minPicks) === 1;
    const secondSingle = Number(hedge.count) === 1 || Number(hedge.minPicks) === 1;
    const lowConfidence = confidence !== null && confidence < config.chainConfidenceFloor;
    const canExtend = hedge.ranked.length >= 2;
    let protectedByChain = false;
    if (lowConfidence && canExtend && secondSingle && firstSingle) {
      hedge.minPicks = Math.max(2, Number(hedge.minPicks) || 0);
      protectedByChain = true;
      actions.push({
        leg: no,
        type: 'chain-protect',
        before,
        after: hedge.ranked.slice(0, 2).flatMap(memberNumbers),
        confidence,
        reason: `Güven %${((confidence as number) * 100).toFixed(1)} < %${(config.chainConfidenceFloor * 100).toFixed(0)}; iki kuponda birden tek bırakılmadı, 2. Altılı ayağı en az 2 seçime çıkarıldı.`
      });
    }

    // 2) GÖREV PAYLAŞIMI: 2. Altılı'da çekirdek #1 kalır, 2./3. sıraya sürpriz adayları girer.
    const core = hedge.ranked[0];
    if (!core) continue;
    const rest = hedge.ranked.slice(1);
    const surprises = rest.filter((unit) => isSurpriseCandidate(unit, config))
      .sort((a, b) => expectedValue(b) - expectedValue(a));
    const favorites = rest.filter((unit) => !isSurpriseCandidate(unit, config));
    const keepFavorites = Math.max(0, splitDepth - 1 - surprises.length);
    const chosenSurprises = surprises.slice(0, splitDepth - 1);
    const reordered = [core, ...favorites.slice(0, keepFavorites), ...chosenSurprises, ...rest.filter((unit) => unit !== core && !chosenSurprises.includes(unit) && !favorites.slice(0, keepFavorites).includes(unit))];
    const after = reordered.slice(0, splitDepth).flatMap(memberNumbers);
    const changed = after.join(',') !== before.join(',');
    if (changed) {
      hedge.ranked = reordered;
      actions.push({
        leg: no,
        type: chosenSurprises.length ? 'split-surprise' : 'split-favorite',
        before,
        after,
        confidence,
        reason: chosenSurprises.length
          ? `1. Altılı favori bloğunu tutuyor; 2. Altılı çekirdek #${memberNumbers(core).join('/')} + sürpriz adayı ${chosenSurprises.map((unit) => `#${memberNumbers(unit).join('/')}`).join(', ')} ile ayrıştırıldı.`
          : `Ortak ayakta sürpriz adayı yok; 2. Altılı favori bloğunu korudu.`
      });
    } else if (!protectedByChain) {
      actions.push({
        leg: no,
        type: 'no-action',
        before,
        after,
        confidence,
        reason: confidence !== null && confidence >= config.chainConfidenceFloor
          ? `Güven %${(confidence * 100).toFixed(1)} ≥ %${(config.chainConfidenceFloor * 100).toFixed(0)}; zincir koruması gerekmedi.`
          : 'Ortak ayakta değişiklik gerekmedi.'
      });
    }

    // 1. Altılı favori bloğu: ilk `splitDepth` at model sırasıyla sabitlenir (bilgi amaçlı kayıt).
    if (favorite.ranked.length && actions.every((action) => action.leg !== no || action.type !== 'chain-protect')) {
      const favoriteBlock = favorite.ranked.slice(0, splitDepth).flatMap(memberNumbers);
      notes.push(`${no}. koşu ortak ayak: 1. Altılı favori bloğu ${favoriteBlock.map((value) => `#${value}`).join(' · ')} olarak korunuyor.`);
    }
  }

  const protectedCount = actions.filter((action) => action.type === 'chain-protect').length;
  const splitCount = actions.filter((action) => action.type === 'split-surprise').length;
  if (sharedLegs.length) {
    notes.unshift(`Ortak ayaklar: ${sharedLegs.join(', ')}. ${protectedCount} zincir koruması, ${splitCount} sürpriz paylaşımı uygulandı.`);
  } else {
    notes.unshift('İki altılı arasında ortak ayak yok; çapraz sigorta uygulanmadı.');
  }
  return { first: firstPicks, second: secondPicks, sharedLegs, actions, notes };
}
