// v322.0 — Robot 2: Bülten ve AGF Kayma Bekçisi.
// (Koşmaz) atları havuzdan çıkarır, eküri güncellemelerini uygular ve
// 1. AGF -> 2. AGF sıçraması yapan atları koruma altına alır.
// Saf modül: rastgelelik / ağ / DOM / depolama / saat YOKTUR.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceMeshBulletinDrift = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const ID = 'bulletin-drift';
  const VERSION = 'v322.0';
  const CAP = 4;
  const JUMP_RATIO = 1.2;
  const DROP_RATIO = 0.8;

  function number(value) {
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

  function adjust(horse, race, ctx = {}) {
    const values = Array.isArray(horse?.agfValues) ? horse.agfValues.map(Number).filter((value) => Number.isFinite(value)) : [];
    const labels = [];
    let delta = 0;
    if (values.length >= 2) {
      const first = values[0];
      const second = values[1];
      if (first > 0 && second >= first * JUMP_RATIO) {
        delta += 1.5;
        labels.push(`AGF sıçraması (%${first} -> %${second})`);
      } else if (first > 0 && second <= first * DROP_RATIO) {
        delta -= 1;
        labels.push(`AGF düşüşü (%${first} -> %${second})`);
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

  return { id: ID, version: VERSION, CAP, run, adjust };
});
