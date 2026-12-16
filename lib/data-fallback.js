// Eksik veri (yurt dışı / derece-idman-s20-HP boş) güvenlik kilidi ve akıllı ayak profili.
//
// Tek sorumluluğu iki sözleşmeyi saf fonksiyonlarla uygulamak:
//   1) VERİ EKSİĞİ MODU: pist yurt dışıysa (country/countryCode) VEYA bülten para birimi
//      TL değilse ($/£/€) VEYA alanın yarısından fazlasında HP ve zaman verisi yoksa, koşu
//      "piyasa odaklı" kabul edilir. Bu modda sıralama AGF + Ganyan + Son 6 + jokey/antrenör
//      ağırlığına kayar ve AGF ilk 2 atı asla model sıralamasının dışına düşmez.
//   2) AYAK PROFİLİ: AGF lideri >= %45 ise ayak "Banko Adayı" (fazla at yazılmaz), satış /
//      handikap / ilk-4 AGF'si %12-26 bandında sıkışmış ayak "Yüksek Riskli Ayak" (ekstra at
//      buraya) olur. Profil yalnızca veri eksik modunda üretilir; veri dolu yerli kartlarda
//      mevcut kolon dağıtımı birebir korunur.
//
// Deterministik ve ağsızdır; girdi dizisini değiştirmez. `enabled:false` çağıran katmanda
// (race-edge-protection) girdiyi bayt-eşit döndürür.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceDataFallback = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'data-fallback-1.0.0';
  const THIN_SHARE = 0.5;          // Alanın en az yarısı verisizse piyasa odaklı mod.
  const MIN_FIELD = 3;
  const AGF_TOP = 2;               // AGF ilk 2 atı korunur.
  const BANKO_AGF = 45;
  const BANKO_SCORE_GAP = 12;            // AGF lideri >= %45 ise "Banko Adayı".
  const RISK_BAND = [12, 26];      // İlk 4 AGF bu bandın içindeyse "Yüksek Riskli Ayak".
  const RISK_TOP = 4;
  const FOREIGN_CURRENCIES = ['$', '£', '€'];
  const TR_COUNTRY = /^(?:tr|turkiye|turkey)$/;

  function num(value) {
    // Number(null) === 0 tuzağı kapalı: eksik veri 0 değil null kabul edilir.
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(String(value).replace('%', '').replace(',', '.').trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  function text(value) {
    return typeof value === 'string' ? value : '';
  }
  function round1(value) {
    return Math.round(value * 10) / 10;
  }
  function fold(value) {
    return String(value ?? '')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
      .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c');
  }

  function membersOf(unit) {
    return Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit];
  }
  function activeUnits(list) {
    return (Array.isArray(list) ? list : []).filter((unit) => unit && unit.scratched !== true);
  }
  function horsesOf(list) {
    return activeUnits(list).flatMap(membersOf);
  }

  // ---- Veri varlığı ----
  function hasHp(horse) {
    const value = num(horse?.hp ?? horse?.handicapPoints);
    return value !== null && value > 0;
  }
  function hasTime(horse) {
    if (text(horse?.bestTime)) return true;
    const pace = num(horse?.timePace);
    return pace !== null && pace > 0;
  }
  function hasWorkout(horse) {
    if (text(horse?.workoutTime)) return true;
    const value = num(horse?.workoutFit ?? horse?.speed ?? horse?.basicSpeed ?? horse?.speedRating);
    return value !== null;
  }
  function hasS20(horse) {
    const value = num(horse?.s20);
    return value !== null && value > 0;
  }
  function missingSignals(horse) {
    const missing = [];
    if (!hasHp(horse)) missing.push('hp');
    if (!hasTime(horse)) missing.push('time');
    if (!hasWorkout(horse)) missing.push('workout');
    if (!hasS20(horse)) missing.push('s20');
    return missing;
  }
  // Bir at ancak HP'si de zaman verisi de yoksa "verisiz" sayılır (v279 tanımı korunur).
  function isDataThin(horse) {
    return !hasHp(horse) && !hasTime(horse) && !hasWorkout(horse);
  }

  function isForeignRace(race) {
    const code = text(race?.countryCode || race?.country);
    if (!code) return false;
    return !TR_COUNTRY.test(fold(code).replace(/[^a-z]/g, ''));
  }
  function isForeignCurrency(race) {
    if (race?.foreignCard === true) return true;
    return FOREIGN_CURRENCIES.includes(text(race?.currency).trim());
  }

  // Alanın veri kapsamı. `missingShares` 0-1 arası eksik oranıdır.
  function coverage(race, list) {
    const units = activeUnits(list);
    const horses = horsesOf(units);
    const field = horses.length;
    const missing = { hp: 0, time: 0, workout: 0, s20: 0 };
    let thinHorses = 0;
    for (const horse of horses) {
      for (const key of missingSignals(horse)) missing[key] += 1;
      if (isDataThin(horse)) thinHorses += 1;
    }
    const missingShares = {};
    for (const key of Object.keys(missing)) missingShares[key] = field ? missing[key] / field : 1;
    return { field, missingShares, thinShare: field ? thinHorses / field : 0 };
  }

  // Veri eksik modu: yurt dışı pist, yabancı para birimi veya alanın yarısından fazlası verisiz.
  function isThinRace(race, list) {
    if (isForeignRace(race) || isForeignCurrency(race)) return true;
    const units = activeUnits(list);
    const horses = horsesOf(units);
    if (horses.length < MIN_FIELD) return false;
    return coverage(race, units).thinShare >= THIN_SHARE;
  }

  // ---- AGF sıralaması ve ilk-2 koruması ----
  function agfValue(unit) {
    return membersOf(unit).reduce((sum, member) => sum + Math.max(0, num(member?.agf) ?? 0), 0);
  }
  function oddsValue(unit) {
    const values = membersOf(unit).map((member) => num(member?.odds)).filter((value) => value !== null && value > 0);
    return values.length ? Math.min(...values) : Infinity;
  }
  function compareUnits(a, b) {
    const score = (num(b?.score) ?? -Infinity) - (num(a?.score) ?? -Infinity);
    if (score) return score;
    const share = (num(b?.modelShare) ?? -Infinity) - (num(a?.modelShare) ?? -Infinity);
    if (share) return share;
    const agf = agfValue(b) - agfValue(a);
    if (agf) return agf;
    const name = String(a?.name || '').localeCompare(String(b?.name || ''), 'tr-TR');
    if (name) return name;
    return (num(a?.number) ?? Number.MAX_SAFE_INTEGER) - (num(b?.number) ?? Number.MAX_SAFE_INTEGER);
  }
  // AGF sırası: AGF azalan, eşitlikte oran artan (kısa oran önce), sonra ad ve numara.
  function agfOrder(list) {
    return activeUnits(list)
      .map((unit, index) => ({ unit, index }))
      .sort((a, b) => (agfValue(b.unit) - agfValue(a.unit))
        || (oddsValue(a.unit) - oddsValue(b.unit))
        || String(a.unit?.name || '').localeCompare(String(b.unit?.name || ''), 'tr-TR')
        || a.index - b.index)
      .map((entry) => entry.unit);
  }

  // İlk `count` AGF atını model sıralamasının ilk `count` basamağına çeker. Yalnızca gerçekten
  // dışarıda kalmışların puanı ikinci en iyi puanın çok az üstüne taşınır; diğer puanlar aynı
  // kalır, böylece model sırası korunur.
  function anchorAgfTop(list, count = AGF_TOP) {
    const units = activeUnits(list);
    const scratched = (Array.isArray(list) ? list : []).filter((unit) => unit && unit.scratched === true);
    const target = Math.max(1, Math.min(Number(count) || AGF_TOP, units.length));
    if (units.length <= target) return { ranked: Array.isArray(list) ? list.slice() : [], anchored: [] };
    const byScore = [...units].sort(compareUnits);
    const top = new Set(byScore.slice(0, target));
    const wanted = agfOrder(units).slice(0, target);
    const outside = wanted.filter((unit) => !top.has(unit));
    if (!outside.length) return { ranked: Array.isArray(list) ? list.slice() : [], anchored: [] };
    // Çapalanan atlar ilk `target` basamağa girmeli: eşik, listenin EN YÜKSEK puanıdır. İkinci
    // en iyi puan kullanılırsa at yalnızca #2 olur ve ikinci favori #3'te kalırdı.
    const threshold = num(byScore[0]?.score) ?? 50;
    const raised = new Map();
    outside.forEach((unit, index) => {
      const score = round1(Math.min(100, threshold + 0.2 - index * 0.1));
      raised.set(unit, score);
    });
    const adjusted = units.map((unit) => (raised.has(unit)
      ? { ...unit, score: raised.get(unit), adjustedScore: raised.get(unit), dataFallback: 'agf-top' }
      : unit));
    adjusted.sort(compareUnits);
    return {
      ranked: scratched.length ? [...adjusted, ...scratched] : adjusted,
      anchored: outside.map((unit) => Number(unit?.number) || null)
    };
  }

  // Çapalanan atların olasılık payını da ilk-2 payının hemen üstüne çeker; kalan paylar
  // oransal olarak küçültülür, böylece toplam 1 kalır ve sıralama (pay sırası) çapayla uyumludur.
  function anchorShares(list, anchoredNumbers) {
    const units = Array.isArray(list) ? list : [];
    const wanted = new Set((Array.isArray(anchoredNumbers) ? anchoredNumbers : [])
      .map((number) => Number(number))
      .filter((number) => Number.isFinite(number)));
    if (!wanted.size || units.length <= wanted.size) return units;
    const sorted = [...units].sort((a, b) => (Number(b?.modelShare) || 0) - (Number(a?.modelShare) || 0));
    const target = (Number(sorted[0]?.modelShare) || 0) + 0.002;
    const anchored = units.filter((unit) => wanted.has(Number(unit?.number)));
    const rest = units.filter((unit) => !wanted.has(Number(unit?.number)));
    const anchoredSum = target * anchored.length;
    const restSum = rest.reduce((sum, unit) => sum + (Number(unit?.modelShare) || 0), 0);
    const scale = restSum > 0 ? Math.max(0, 1 - anchoredSum) / restSum : 0;
    return units.map((unit) => {
      if (wanted.has(Number(unit?.number))) return { ...unit, modelShare: target };
      return { ...unit, modelShare: (Number(unit?.modelShare) || 0) * scale };
    });
  }

  // ---- Ayak profili (bütçe dağıtımı) ----
  function raceText(race) {
    return [
      race?.raceTypeCategory,
      race?.raceType?.label,
      race?.raceType?.key,
      typeof race?.raceType === 'string' ? race.raceType : '',
      race?.title,
      race?.type,
      race?.name
    ].filter((value) => typeof value === 'string').join(' ');
  }
  function isClaimingRace(race) {
    if (race?.foreignClaiming?.isClaiming === true || race?.claiming?.isClaiming === true) return true;
    return /sat[ıi]ş|satis|claiming/i.test(raceText(race));
  }
  function isHandicapRace(race) {
    return /handikap|handicap/i.test(raceText(race));
  }
  // Yerli maiden / şartlı / tay koşusu: HP ve derece boşken ağırlık galop + pedigri + AGF'ye kayar.
  function isMaidenRace(race) {
    const text = raceText(race);
    if (/maiden|maden/i.test(text)) return true;
    if (/şartlı\s*1|sartli\s*1/i.test(text)) return true;
    if (/\b(2|3)\s*yaş|\b(2|3)yas/i.test(text) && /tay|maiden/i.test(text)) return true;
    return false;
  }

  function isForeignSignal(race, list) {
    if (isForeignRace(race)) return true;
    const code = String(race?.countryCode || '').trim().toUpperCase();
    if (code && !TR_COUNTRY.test(fold(code).replace(/[^a-z]/g, ''))) return true;
    const currency = String(race?.currency || '').trim();
    if (currency && currency !== 'TL') return true;
    if (race?.foreignCard === true) return true;
    return false;
  }

  // Hangi veri eksik profili uygulanacak: yerli maiden → 'maiden', diğer veri eksik → 'foreign'.
  function profileFor(race, list) {
    if (!isThinRace(race, list)) return 'none';
    return isMaidenRace(race) && !isForeignRace(race) && !isForeignSignal(race) ? 'maiden' : 'foreign';
  }

  // AGF lideri >= %45 → Banko Adayı (en fazla 3 at). Aksi hâlde satış/handikap veya ilk-4 AGF
  // %12-26 bandı → Yüksek Riskli Ayak (ekstra at hakları buraya aktarılır). Eşikler bültenin
  // bastığı AGF yüzdesiyle karşılaştırılır (TJK AGF zaten havuz payıdır, %100'e tamamlanmasa da).
  function legProfile(race, list) {
    const values = activeUnits(list).map(agfValue);
    const top = values.length ? values[0] : null;
    const top4 = values.slice(0, RISK_TOP);
    const tightBand = top4.length >= RISK_TOP
      && top4.every((value) => value >= RISK_BAND[0] && value <= RISK_BAND[1]);
    const claiming = isClaimingRace(race);
    const handicap = isHandicapRace(race);
    // Banko adayı: AGF lideri >= %45 VEYA liderin puanda açık ara farkı (>= 12). Satış/handikap/
    // band ayaklarında fark olsa bile banko yazılmaz (kaos ayağı korunur).
    const scores = activeUnits(list).map((unit) => num(unit?.score)).filter((value) => value !== null);
    const gap = scores.length >= 2 ? scores[0] - scores[1] : 0;
    const clearGap = gap >= BANKO_SCORE_GAP && !claiming && !handicap && !tightBand;
    const bankoCandidate = (top !== null && top >= BANKO_AGF) || clearGap;
    const riskLeg = !bankoCandidate && (claiming || handicap || tightBand);
    const reasons = [];
    if (bankoCandidate) {
      reasons.push(top !== null && top >= BANKO_AGF
        ? `AGF lideri %${round1(top)} (>= %${BANKO_AGF})`
        : `lider puanda ${round1(gap)} fark attı (>= ${BANKO_SCORE_GAP})`);
    }
    if (riskLeg) {
      if (claiming) reasons.push('satış/claiming koşusu');
      if (handicap) reasons.push('handikap');
      if (tightBand) reasons.push(`ilk 4 AGF %${top4.map(round1).join('/')} bandında`);
    }
    return {
      bankoCandidate,
      riskLeg,
      topAgf: top === null ? null : round1(top),
      tightBand,
      claiming,
      handicap,
      reason: reasons.join(' · ')
    };
  }

  return {
    VERSION,
    THIN_SHARE,
    MIN_FIELD,
    AGF_TOP,
    BANKO_AGF,
    BANKO_SCORE_GAP,
    RISK_BAND,
    RISK_TOP,
    FOREIGN_CURRENCIES,
    hasHp,
    hasTime,
    hasWorkout,
    hasS20,
    missingSignals,
    isDataThin,
    isForeignRace,
    isForeignCurrency,
    coverage,
    isThinRace,
    profileFor,
    isMaidenRace,
    isForeignSignal,
    agfValue,
    agfOrder,
    compareUnits,
    anchorAgfTop,
    anchorShares,
    isClaimingRace,
    isHandicapRace,
    legProfile
  };
});
