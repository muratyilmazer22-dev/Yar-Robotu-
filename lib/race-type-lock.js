// v324.0 — KOŞU TÜRÜ KİLİDİ (RACE_TYPE_LOCK) · izole, salt-okur middleware.
//
// Tek (banko) hakkı YALNIZCA Grup 1-3, Açık, KV 6-9 ve Şartlı 2-5 koşularından seçilir.
// Handikap 13-17, Satış 1-4, Şartlı 19 ve Maiden koşularında tek at yasaktır (Maiden'da
// yalnız AGF >= %55 + açık ara fark istisnası). Ayrıca AGF >= %35 favorisi için sigorta
// raporu üretir.
//
// Uygulama şekli: bu modül çekirdeğe dokunmaz; yalnız `annotateLegs` ile yasaklı ayakların
// birimlerine `preventSingle: true` yazar. `lib/coupon-protection.js` bu bayrağı zaten
// `noSingle` olarak okuyup tabanı 2'ye çıkarır (KURAL A: taban bütçeden bağımsızdır).
// Hata/eksik veri hâlinde hiçbir şey değiştirilmez (fail-safe).
// Saf modül: DOM / ağ / depolama / rastgelelik / saat YOKTUR.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceTypeLock = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'v324.0';
  const SINGLE_ALLOWED_TYPES = Object.freeze(['grup', 'acik', 'kv', 'sartli']);
  const AGF_SHIELD_MIN = 35;
  const MAIDEN_EXCEPTION_AGF = 55;
  const MAIDEN_EXCEPTION_GAP = 12;
  const MAIDEN_EXCEPTION_TIME = 0.5;

  function fold(value) {
    return String(value ?? '')
      .replace(/İ/g, 'i').replace(/I/g, 'i')
      .toLocaleLowerCase('tr-TR')
      .replace(/ı/g, 'i')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u')
      .replace(/ö/g, 'o').replace(/ç/g, 'c');
  }

  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function textOf(race) {
    const parts = [
      race?.type, race?.raceType, race?.title, race?.raceTypeCategory,
      race?.raceClass, race?.raceClassLabel, race?.classLabel,
      typeof race?.raceType === 'object' ? race.raceType?.label : '',
      typeof race?.raceType === 'object' ? race.raceType?.key : ''
    ].filter((value) => typeof value === 'string');
    return fold(parts.join(' '));
  }

  function classify(race) {
    const text = textOf(race);
    // /DHÖW, /Dişi, /Y1 gibi ekler katılım şartıdır; koşuyu Maiden yapmaz.
    if (/maiden|bakire/.test(text)) {
      return { key: 'maiden', label: 'Maiden', known: true, allowed: false, number: null };
    }
    const sales = text.match(/satis\s*(\d{1,2})/);
    if (sales) {
      return { key: 'satis', label: `Satış ${Number(sales[1])}`, known: true, allowed: false, number: Number(sales[1]) };
    }
    if (/\bsatis\b|claiming|yamak/.test(text)) {
      return { key: 'satis', label: 'Satış', known: true, allowed: false, number: null };
    }
    const handicap = text.match(/handikap\s*(\d{1,2})/);
    if (handicap) {
      const number = Number(handicap[1]);
      return { key: 'handikap', label: `Handikap ${number}`, known: true, allowed: false, number };
    }
    const conditional = text.match(/sartli\s*(\d{1,2})/);
    if (conditional) {
      const number = Number(conditional[1]);
      return { key: 'sartli', label: `Şartlı ${number}`, known: true, allowed: number >= 2 && number <= 5, number };
    }
    const kv = text.match(/\bkv\s*[-–]?\s*(\d{1,2})/);
    if (kv) {
      const number = Number(kv[1]);
      return { key: 'kv', label: `KV-${number}`, known: true, allowed: number >= 6 && number <= 9, number };
    }
    const group = text.match(/\bgrup\s*(\d)/);
    if (group) {
      const number = Number(group[1]);
      return { key: 'grup', label: `Grup ${number}`, known: true, allowed: number >= 1 && number <= 3, number };
    }
    if (/\bacik\b/.test(text)) {
      return { key: 'acik', label: 'Açık', known: true, allowed: true, number: null };
    }
    return { key: 'unknown', label: 'Tür bilinmiyor', known: false, allowed: true, number: null };
  }

  function unitsOf(leg) {
    const ranked = Array.isArray(leg?.ranked) ? leg.ranked : [];
    return ranked.flatMap((unit) => (Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit]));
  }

  function hpOf(unit) {
    return num(unit?.handicapPoints ?? unit?.hp ?? unit?.rating ?? unit?.features?.rating);
  }

  function hpAverageOf(leg) {
    const values = unitsOf(leg).map(hpOf).filter((value) => value !== null);
    if (!values.length) return null;
    return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 10) / 10;
  }

  function parseTime(value) {
    const text = String(value ?? '').trim().replace(',', '.');
    if (!text) return null;
    // TJK sayfası "1.17.88", resmî CSV "1:17.88" yazar. Okunamayan parça atlanmaz, derece yok sayılır.
    const parts = text.split(/[.:]/).map(Number);
    if (parts.some((part) => !Number.isFinite(part))) return null;
    if (parts.length === 1) return parts[0];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] * 60 + parts[1] + parts[2] / 100;
  }

  function bestTimeGap(ranked) {
    const times = (Array.isArray(ranked) ? ranked : [])
      .map((unit) => parseTime(unit?.bestTime ?? unit?.bestTimeRaw))
      .filter((value) => value !== null)
      .sort((a, b) => a - b);
    if (times.length < 2) return null;
    return times[1] - times[0];
  }

  function agfShieldOf(ranked) {
    const list = Array.isArray(ranked) ? ranked : [];
    let best = null;
    for (const unit of list) {
      const agf = num(unit?.agf);
      if (agf === null || agf < AGF_SHIELD_MIN) continue;
      if (!best || agf > best.agf) best = { number: Number(unit?.number ?? unit?.no), name: unit?.name || '', agf };
    }
    return best;
  }

  function maidenException(ranked) {
    const list = Array.isArray(ranked) ? ranked : [];
    const top = list[0];
    const agf = num(top?.agf);
    if (agf === null || agf < MAIDEN_EXCEPTION_AGF) return false;
    const gap = num(top?.score) !== null && num(list[1]?.score) !== null
      ? Number(top.score) - Number(list[1].score)
      : 0;
    const timeGap = bestTimeGap(list);
    return gap >= MAIDEN_EXCEPTION_GAP || (timeGap !== null && timeGap >= MAIDEN_EXCEPTION_TIME);
  }

  function lockForRace(race, ranked) {
    const type = classify(race);
    const hpAverage = (() => {
      const values = (Array.isArray(ranked) ? ranked : [])
        .flatMap((unit) => (Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit]))
        .map(hpOf).filter((value) => value !== null);
      if (!values.length) return null;
      return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 10) / 10;
    })();
    let singleAllowed = type.allowed;
    let reason = type.allowed
      ? `${type.label} banko havuzunda`
      : `${type.label} → kesin banko yasağı`;
    if (type.key === 'maiden') {
      singleAllowed = maidenException(ranked);
      reason = singleAllowed
        ? 'Maiden istisnası: AGF ≥ %55 + açık ara fark'
        : 'Maiden → kesin banko yasağı';
    }
    return {
      version: VERSION,
      type,
      hpAverage,
      singleAllowed,
      bankoBanned: !singleAllowed,
      reason,
      agfShield: agfShieldOf(ranked)
    };
  }

  // AGF_SHIELD: AGF >= %35 favorisi cezalarla 2-pick tabanının dışına düşemez.
  // Model lideri asla yerinden edilmez; favori model lideri değilse 2. sıraya alınır ve
  // `mustInclude` işaretlenir (coupon-protection promoteRequired bunu korur). Sayaç/kolon
  // değişmez; yalnız seçim sırası korunur, KURAL A etkilenmez.
  function agfOf(unit) { return num(unit?.agf) ?? -1; }

  function applyAgfShield(leg) {
    const ranked = Array.isArray(leg?.ranked) ? leg.ranked : [];
    if (ranked.length < 3) return leg;
    const favorite = ranked.reduce((best, unit) => (agfOf(unit) > agfOf(best) ? unit : best), ranked[0]);
    const agf = agfOf(favorite);
    if (agf < AGF_SHIELD_MIN || favorite === ranked[0] || ranked.indexOf(favorite) <= 1) return leg;
    const rest = ranked.filter((unit) => unit !== favorite);
    const shielded = { ...favorite, mustInclude: true, agfShield: true };
    return {
      ...leg,
      ranked: [rest[0], shielded, ...rest.slice(1)],
      agfShield: { number: Number(favorite?.number ?? favorite?.no), agf }
    };
  }

  // Yasaklı ayakların her birimine `preventSingle` yazar. Girdi DEĞİŞTİRİLMEZ.
  function annotateLegs(openLegs) {
    return (Array.isArray(openLegs) ? openLegs : []).map((leg) => {
      const shielded = applyAgfShield(leg);
      const ranked = Array.isArray(shielded?.ranked) ? shielded.ranked : [];
      const lock = lockForRace(shielded?.race || shielded, ranked);
      if (lock.singleAllowed) return { ...shielded, raceTypeLock: lock };
      return {
        ...shielded,
        ranked: ranked.map((unit) => (unit && unit.preventSingle === true ? unit : { ...unit, preventSingle: true })),
        raceTypeLock: lock
      };
    });
  }

  function report(leg) {
    const ranked = Array.isArray(leg?.ranked) ? leg.ranked : [];
    const lock = leg?.raceTypeLock || lockForRace(leg?.race || leg, ranked);
    const shield = lock.agfShield;
    const shieldText = shield
      ? `AGF %${Number(shield.agf).toFixed(1)} favorisi #${shield.number} ${shield.name} sigortalanır (en az yanına 1 at).`
      : 'AGF %35+ favori yok.';
    return {
      ...lock,
      label: `${lock.type.label} · Ort. HP ${lock.hpAverage === null ? '—' : lock.hpAverage} · ${lock.singleAllowed ? 'Tek (banko) serbest' : 'Tek (banko) yasak'}`,
      detail: `${lock.reason}. ${shieldText}`
    };
  }

  return {
    VERSION,
    SINGLE_ALLOWED_TYPES,
    AGF_SHIELD_MIN,
    MAIDEN_EXCEPTION_AGF,
    fold,
    classify,
    lockForRace,
    annotateLegs,
    report,
    agfShieldOf,
    hpAverageOf
  };
});
