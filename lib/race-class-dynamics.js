// v304 — Koşu sınıfı dinamikleri (izole, deterministik, çekirdek dışı).
//
// Dört sınıf: Maiden/Şartlı 1 · Handikap · Şartlı 2-5 · Kısa Vade/Açık/Grup.
// Bu modül yalnız idman-jokey uyumu olan kartlarda devreye girer; idman verisi yoksa
// `profileFor` sınıf bilgisini döndürür ama hiçbir puan/kolon bayrağı üretmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceClassDynamics = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'v304.0';
  const PROFILES = Object.freeze({
    maiden: {
      key: 'maiden',
      label: 'Maiden / Şartlı 1',
      strategy: 'Maiden/Şartlı 1: taze galop ve idman-jokey uyumu öncelikli; açık favori yoksa bu ayağa ek kolon ayrılır.',
      jockeyWorkoutCap: 4,
      mode: 'wide'
    },
    handicap: {
      key: 'handicap',
      label: 'Handikap',
      strategy: 'Handikap: hafif sıklet, grup içi en iyi derece ve idman-jokey uyumu sigorta havuzuna alınır; tek bırakma eşiği yüksektir.',
      jockeyWorkoutCap: 3,
      mode: 'insurance'
    },
    conditional: {
      key: 'conditional',
      label: 'Şartlı 2-5',
      strategy: 'Şartlı 2-5: Son 6 istikrarı, HP üstünlüğü ve 7-35 gün ritmi öne çıkar; idman-jokey uyumu kontrollü önlemdir.',
      jockeyWorkoutCap: 2,
      mode: 'balanced'
    },
    open: {
      key: 'open',
      label: 'Kısa Vade / Açık / Grup',
      strategy: 'Kısa Vade/Açık/Grup: sınıf tecrübesi, HP ve derece öne çıkar; idman-jokey uyumu yakın rakipler arasında sigortadır.',
      jockeyWorkoutCap: 1.5,
      mode: 'narrow'
    }
  });

  function text(value) {
    return String(value ?? '').trim();
  }
  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(String(value).replace('%', '').replace(',', '.'));
    return Number.isFinite(number) ? number : null;
  }
  function fold(value) {
    return text(value)
      .toLocaleLowerCase('tr-TR')
      .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
      .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c')
      .replace(/\s+/g, ' ');
  }
  function round1(value) {
    return Math.round(value * 10) / 10;
  }
  function raceText(race) {
    return fold([
      race?.raceTypeCategory,
      race?.raceType?.label,
      race?.raceType?.key,
      typeof race?.raceType === 'string' ? race.raceType : '',
      race?.title,
      race?.type,
      race?.name
    ].filter(Boolean).join(' '));
  }
  function classifyRace(race) {
    const value = raceText(race);
    if (/maiden|bakire/.test(value) || /sartli\s*[-]?\s*1\b/.test(value)) return 'maiden';
    if (/handikap|handicap/.test(value)) return 'handicap';
    if (/sartli\s*[-]?\s*[2-5]\b/.test(value) || /sartli/.test(value)) return 'conditional';
    return 'open';
  }
  function weightOf(horse) {
    const base = num(horse?.weight);
    if (base === null) return null;
    return base + (num(horse?.weightExtra) || 0);
  }
  function fieldMedian(values) {
    const clean = values.filter((value) => value !== null).sort((a, b) => a - b);
    if (!clean.length) return null;
    const middle = Math.floor(clean.length / 2);
    return clean.length % 2 ? clean[middle] : (clean[middle - 1] + clean[middle]) / 2;
  }
  function topAgfShare(list) {
    const values = list.map((horse) => num(horse?.agf)).filter((value) => value !== null && value > 0).sort((a, b) => b - a);
    const mass = values.reduce((sum, value) => sum + value, 0);
    return {
      top: values[0] ?? null,
      topTwoShare: values.length >= 2 && mass > 0 ? (values.slice(0, 2).reduce((sum, value) => sum + value, 0) / mass) * 100 : null
    };
  }
  function hasTackChange(horse) {
    if (horse?.tackChanged === true || horse?.tackNew === true) return true;
    const starts = num(horse?.tackStarts);
    return starts !== null && starts === 0 && Array.isArray(horse?.tack) && horse.tack.length > 0;
  }
  function profileFor(race, ranked) {
    const key = classifyRace(race);
    const base = PROFILES[key];
    const list = Array.isArray(ranked) ? ranked : (Array.isArray(race?.horses) ? race.horses : []);
    const matched = list.filter((horse) => horse?.jockeyWorkoutMatch === true);
    const hasMatch = matched.length > 0;
    const { top, topTwoShare } = topAgfShare(list);
    const weights = list.map(weightOf);
    const median = fieldMedian(weights);
    const favourite = list.reduce((best, horse) => {
      const agf = num(horse?.agf);
      return agf !== null && (best.agf === null || agf > best.agf) ? { horse, agf } : best;
    }, { horse: null, agf: null });
    const referenceWeight = weightOf(favourite.horse) ?? median;
    const light = matched.some((horse) => {
      const weight = weightOf(horse);
      return weight !== null && referenceWeight !== null && weight <= referenceWeight - 3;
    });
    const longBreak = matched.some((horse) => (num(horse?.daysSinceLastRace ?? horse?.kgs) ?? 0) >= 60);
    const tackChange = matched.some(hasTackChange);
    const strong = (top !== null && top >= 35) || (topTwoShare !== null && topTwoShare >= 60);
    const lowFavourite = top !== null && top < 25;
    let riskLeg = false;
    let bankoCandidate = false;
    let reason = '';
    if (hasMatch) {
      if (key === 'maiden') {
        riskLeg = lowFavourite;
        reason = lowFavourite ? 'Maiden/Şartlı 1 açık favori; idman-jokey uyumuna ek kolon' : 'Maiden/Şartlı 1 idman-jokey sinyali';
      } else if (key === 'handicap') {
        riskLeg = lowFavourite || light || longBreak || tackChange;
        reason = riskLeg ? 'Handikap sigorta: hafif sıklet/uzun ara/takı/idman-jokey' : 'Handikap idman-jokey önlemi';
      } else if (key === 'conditional') {
        bankoCandidate = strong;
        riskLeg = !strong && lowFavourite;
        reason = strong ? 'Şartlı 2-5 güçlü lider; kontrollü banko adayı' : 'Şartlı 2-5 kontrollü idman-jokey önlemi';
      } else {
        bankoCandidate = strong;
        reason = strong ? 'Kısa Vade/Açık/Grup güçlü lider; dar geçiş' : 'Kısa Vade/Açık/Grup idman-jokey sigortası';
      }
    }
    return {
      ...base,
      topAgf: top,
      topTwoShare,
      hasJockeyWorkout: hasMatch,
      jockeyWorkoutCount: matched.length,
      allocation: {
        riskLeg,
        bankoCandidate,
        noSingle: hasMatch,
        reason
      }
    };
  }

  // Sınırlı idman-jokey puanı. Sınıf tavanı: Maiden/Şartlı 1 = 4, Handikap = 3,
  // Şartlı 2-5 = 2, Kısa Vade/Açık/Grup = 1,5. Tazelik ve sprint çarpanı korunur.
  function jockeyWorkoutBonus(race, horse) {
    if (!horse || horse.jockeyWorkoutMatch !== true) return null;
    const type = fold(horse.workoutType || horse.jockeyWorkoutType || '');
    if (!/galop|gallop|sprint/.test(type)) return null;
    const profile = profileFor(race, [horse]);
    const age = num(horse.workoutRecencyDays);
    const recency = age === null ? 0.8 : age <= 14 ? 1 : age <= 30 ? 0.85 : age <= 60 ? 0.7 : 0.55;
    const typeFactor = /sprint/.test(type) ? 0.9 : 1;
    const points = round1(profile.jockeyWorkoutCap * recency * typeFactor);
    return {
      points,
      profile: profile.key,
      label: profile.label,
      jockey: text(horse.jockey) || text(horse.workoutJockey),
      workoutJockey: text(horse.workoutJockey),
      type: text(horse.workoutType || horse.jockeyWorkoutType),
      distance: num(horse.workoutDistance),
      time: text(horse.workoutTime),
      date: text(horse.workoutDate),
      recencyDays: age
    };
  }

  return {
    VERSION,
    PROFILES,
    classifyRace,
    profileFor,
    jockeyWorkoutBonus,
    topAgfShare,
    hasTackChange
  };
});
