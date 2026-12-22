// v330.0 — R21 · SAHA VE MİKRO SİNYAL ROBOTU (TracksideMicroSignalBot).
//
// Bülten satır aralarındaki 8 gizli sinyali yakalar:
//   a) [AGF_YÜKSELİŞİ] aynı atın iki ayrı okuma anında AGF yükselmesi +1.5
//      (v330: 1./2. Altılı havuz payı `agfValues` artık HAREKET sayılmaz)
//   b) [TAKI_DEĞİŞİKLİĞİ] KG/K/DB/SK/GKR/ÖG takı değişikliği +1.5
//   c) [HEDEF_YARIŞ] aprantiden 1. sınıf jokeye geçiş +2.0
//   d) [EKÜRİ_HEDEF_AT] aynı antrenör/sahip/eküri grubunun en güçlü atı (bilgi etiketi)
//   e) KGS: 0-7 gün yıpranma (tek yasak), 60-150 gün + iyi galop dinçlik +1.5, 180+ gün tek yasak
//   f) 1400 m ve altı: St 1-3 +1.5, St 12+ -1.5, DS takısı tek yasak
//   g) +1.50/+2.00 jokey fazla kilosu ve (Satılık) ibaresi tek yasak
//   h) (Koşmaz) atların tam izolasyonu (savunma katmanı)
//
// Veri yoksa sinyal YOKTUR. Saf modül: DOM / ağ / depolama / rastgelelik / saat YOKTUR.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshTrackside = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'trackside-micro';
  const VERSION = 'v330.0';
  const CAP = 4;
  const TACK_CODES = new Set(['KG', 'K', 'DB', 'SK', 'GKR', 'ÖG', 'GO', 'BB', 'KB']);
  const SHORT_DISTANCE = 1400;
  const TARGET_TACK = new Set(['KG', 'K', 'DB', 'SK', 'GKR', 'ÖG']);
  const analyses = new WeakMap();

  function number(value) { return common.num(value); }

  function groupKey(value) {
    return String(value ?? '').toLocaleUpperCase('tr-TR').normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]/g, '');
  }

  function raceGroups(race, ranked) {
    const list = Array.isArray(ranked) ? ranked : [];
    const cacheKey = list.length ? list : race;
    if (cacheKey && analyses.has(cacheKey)) return analyses.get(cacheKey);
    const groups = new Map();
    const add = (key, horse) => {
      if (!key) return;
      const bucket = groups.get(key) || [];
      bucket.push(horse);
      groups.set(key, bucket);
    };
    for (const horse of list) {
      add(`trainer:${groupKey(horse?.trainer)}`, horse);
      add(`owner:${groupKey(horse?.owner)}`, horse);
      add(`couple:${groupKey(horse?.couplingGroup)}`, horse);
    }
    const targets = new Set();
    for (const bucket of groups.values()) {
      if (bucket.length < 2) continue;
      const strongest = bucket.slice().sort((a, b) => {
        const scoreDiff = common.scoreOf(b) - common.scoreOf(a);
        if (scoreDiff) return scoreDiff;
        return common.agfOf(b) - common.agfOf(a);
      })[0];
      if (strongest) targets.add(Number(strongest.number ?? strongest.no));
    }
    const result = { targets };
    if (cacheKey) analyses.set(cacheKey, result);
    return result;
  }

  function isShortRace(race) {
    const distance = number(race?.distance);
    return distance !== null && distance <= SHORT_DISTANCE;
  }

  function hasWorkout(horse) {
    const fit = common.workoutFitOf(horse);
    if (fit !== null && fit >= 60) return true;
    const workout = common.workoutOf(horse);
    return Boolean(workout && workout.speed > 0);
  }

  function tackChanged(horse) {
    const current = new Set(common.tackCodes(horse));
    const previousRaw = horse?.previousTack ?? horse?.lastTack ?? horse?.tackPrevious;
    if (horse?.tackChanged === true) return true;
    if (previousRaw === undefined || previousRaw === null) return false;
    const previous = new Set(common.tackCodes({ tack: previousRaw }));
    let added = false;
    for (const code of current) {
      if (!previous.has(code) && TARGET_TACK.has(code)) added = true;
    }
    return added;
  }

  // v330 — GERÇEK zamanlı AGF hareketi. `agfValues` (1./2. Altılı havuz payı) ve
  // `agfPrevious` (aynı satırdaki üst AGF) HAREKET DEĞİLDİR; ikisi de okunmaz.
  // Yalnız iki ayrı okuma anı (marketMovement / agfBefore+agfAfter) karşılaştırılır.
  function agfRise(horse) {
    const movement = horse?.marketMovement && typeof horse.marketMovement === 'object' ? horse.marketMovement : null;
    const before = number(movement?.agfBefore ?? horse?.agfBefore ?? horse?.agfSnapshotBefore);
    const after = number(movement?.agfAfter ?? horse?.agfAfter ?? horse?.agfSnapshotAfter);
    if (before !== null && after !== null && before > 0) {
      return after >= before + 1 || after / before >= 1.05;
    }
    return false;
  }

  function jockeyUpgrade(horse) {
    if (horse?.jockeyUpgrade === true) return true;
    const previous = String(horse?.previousJockey ?? horse?.lastJockey ?? '');
    if (!previous) return false;
    return /\bAP\b|apranti|apr\./i.test(previous) && !common.jockeyIsApprentice(horse);
  }

  function adjust(horse, race, ctx = {}) {
    if (common.isScratched(horse)) {
      return { delta: 0, labels: ['KOŞMAZ · havuz dışı'], preventSingle: true, scratched: true };
    }
    const labels = [];
    let delta = 0;
    let preventSingle = false;

    if (agfRise(horse)) { delta += 1.5; labels.push('AGF_YÜKSELİŞİ'); }
    if (tackChanged(horse)) { delta += 1.5; labels.push('TAKI_DEĞİŞİKLİĞİ'); }
    if (jockeyUpgrade(horse)) { delta += 2.0; labels.push('HEDEF_YARIŞ'); }

    const groups = raceGroups(race, ctx?.ranked);
    if (groups.targets.has(Number(horse?.number ?? horse?.no))) {
      labels.push('EKÜRİ_HEDEF_AT');
    }

    const kgs = number(horse?.daysSinceLastRace ?? horse?.kgs);
    if (kgs !== null) {
      if (kgs >= 0 && kgs <= 7) {
        delta -= 1.0;
        preventSingle = true;
        labels.push('SIK_KOŞU_YIPRANMASI');
      } else if (kgs >= 60 && kgs <= 150 && hasWorkout(horse)) {
        delta += 1.5;
        labels.push('DİNÇ_SINIF_ATI');
      } else if (kgs >= 180) {
        preventSingle = true;
        labels.push('UZUN_ARA_180');
      }
    }

    if (isShortRace(race)) {
      const stall = number(horse?.startStall ?? horse?.stall ?? horse?.gate);
      if (stall !== null && stall >= 1 && stall <= 3) { delta += 1.5; labels.push('İÇ_KULVAR_AVANTAJI'); }
      if (stall !== null && stall >= 12) { delta -= 1.5; labels.push('DIŞ_KULVAR_CEZASI'); }
    }
    if (common.tackCodes(horse).includes('DS')) {
      preventSingle = true;
      labels.push('DIŞ_START_DS');
    }

    const extra = number(horse?.weightExtra);
    if (extra !== null && extra >= 1.5) {
      preventSingle = true;
      labels.push('JOKEY_FAZLA_KİLOSU');
    }
    if (horse?.sold === true || /\(\s*satilik\s*\)/.test(common.fold(horse?.name || ''))) {
      preventSingle = true;
      labels.push('SATILIK_AT');
    }

    const bounded = common.clamp(delta, -CAP, CAP);
    const advisory = !bounded && labels.length > 0;
    if (!bounded && !labels.length) return { delta: 0, labels: [] };
    return {
      delta: bounded,
      labels,
      ...(preventSingle ? { preventSingle: true } : {}),
      ...(advisory ? { advisory: true } : {})
    };
  }

  return { id: ID, version: VERSION, CAP, TACK_CODES, adjust };
});
