// v330.0 — Robot 2: Bülten ve AGF Kayma Bekçisi.
// (Koşmaz) atları havuzdan çıkarır, eküri güncellemelerini uygular ve
// GERÇEK zamanlı AGF hareketini (aynı atın iki ayrı okuma anı) koruma altına alır.
//
// v330 DÜZELTMESİ: TJK bülteninde alt alta basılan iki AGF satırı 1. Altılı ve 2. Altılı
// havuz paylarıdır; "para girişi/çıkışı" DEĞİLDİR. Eski kod `agfValues[0] -> agfValues[1]`
// farkını hareket sanıp sahada %45'e varan sahte -1/+1.5 puan kesiyordu (ölçüm: Penn National
// TJK kopyası, 80 atın 36'sı). Artık `agfValues` HİÇ okunmaz; yalnız iki ayrı okuma anı
// (`marketMovement` / `agfBefore`+`agfAfter` / `oddsBefore`+`oddsAfter`) hareket sayılır.
// Saf modül: rastgelelik / ağ / DOM / depolama / saat YOKTUR.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceMeshBulletinDrift = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const ID = 'bulletin-drift';
  const VERSION = 'v330.0';
  const CAP = 4;
  const JUMP_RATIO = 1.2;
  const DROP_RATIO = 0.8;

  function number(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function isScratched(horse) {
    return horse?.scratched === true || horse?.isScratched === true;
  }

  // (Koşmaz) atları çıkarır; eküri grubundan tek üye kaldıysa eküriyi çözer.
  function run({ ranked = [] } = {}) {
    const list = (Array.isArray(ranked) ? ranked : []).filter((horse) => !isScratched(horse));
    const groups = new Map();
    for (const horse of list) {
      const group = String(horse?.couplingGroup || '').trim();
      if (!group) continue;
      const members = groups.get(group) || [];
      members.push(horse);
      groups.set(group, members);
    }
    for (const [group, members] of groups) {
      if (members.length !== 1) continue;
      const only = members[0];
      if (only && only.isCoupled === true) {
        const index = list.indexOf(only);
        list[index] = { ...only, isCoupled: false, couplingGroup: '' };
      }
      groups.delete(group);
    }
    return { ranked: list, removed: (Array.isArray(ranked) ? ranked.length : 0) - list.length };
  }

  // Gerçek zamanlı piyasa hareketi: yalnız AYNI atın iki ayrı OKUMA ANI karşılaştırılır.
  // `agfValues` (1./2. Altılı havuz payı) burada kasten okunmaz.
  function marketMovementOf(horse) {
    const movement = horse?.marketMovement && typeof horse.marketMovement === 'object' ? horse.marketMovement : null;
    const agfBefore = number(movement?.agfBefore ?? horse?.agfBefore ?? horse?.agfSnapshotBefore);
    const agfAfter = number(movement?.agfAfter ?? horse?.agfAfter ?? horse?.agfSnapshotAfter);
    if (agfBefore !== null && agfAfter !== null && agfBefore > 0) {
      return { kind: 'agf', before: agfBefore, after: agfAfter };
    }
    const oddsBefore = number(movement?.oddsBefore ?? horse?.oddsBefore ?? horse?.previousOdds);
    const oddsAfter = number(movement?.oddsAfter ?? horse?.oddsAfter ?? horse?.odds);
    if (oddsBefore !== null && oddsAfter !== null && oddsBefore > 0) {
      return { kind: 'odds', before: oddsBefore, after: oddsAfter };
    }
    return null;
  }

  function adjust(horse, race, ctx = {}) {
    const labels = [];
    let delta = 0;
    const movement = marketMovementOf(horse);
    if (movement) {
      const { kind, before, after } = movement;
      // Oran düşüşü = para girişi (olumlu), AGF yükselişi = pay artışı (olumlu).
      const ratio = kind === 'odds' ? before / after : after / before;
      if (before > 0 && ratio >= JUMP_RATIO) {
        delta += 1.5;
        labels.push(kind === 'odds'
          ? `Oran düştü (${before} -> ${after}), para girişi`
          : `AGF yükseldi (%${before} -> %${after}), pay arttı`);
      } else if (before > 0 && ratio <= DROP_RATIO) {
        delta -= 1;
        labels.push(kind === 'odds'
          ? `Oran yükseldi (${before} -> ${after}), para çıkışı`
          : `AGF düştü (%${before} -> %${after}), pay azaldı`);
      }
    }
    const odds = number(horse?.odds);
    const raw = number(horse?.oddsRaw);
    if (odds === null && raw !== null && raw >= 900) {
      delta += 0.5;
      labels.push('Oran henüz açılmamış (yer tutucu)');
    }
    const bounded = Math.max(-CAP, Math.min(CAP, delta));
    return bounded ? { delta: bounded, labels } : { delta: 0, labels: [] };
  }

  return { id: ID, version: VERSION, CAP, run, adjust, marketMovementOf };
});
