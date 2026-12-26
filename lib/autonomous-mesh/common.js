// v319 — 18 mikro-robot için ortak, saf yardımcılar.
// DOM/ağ/depolama/rastgelelik YOKTUR; scoring.js ağırlıklarına dokunmaz.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../tr-lower'));
  else root.RaceMeshCommon = factory(root.RaceTrLower);
})(typeof globalThis === 'undefined' ? this : globalThis, function (trLowerModule) {
  const VERSION = 'v319';
  // v340.0 — küçük harfe indirme tek kaynaktan (`lib/tr-lower.js`); çıktı birebir aynı,
  // ölçülen 3,06x daha hızlı (profilde fold 22 ms yiyordu).
  const trLowerText = trLowerModule?.trLowerText || ((value) => String(value ?? '').replace(/İ/g, 'i').replace(/I/g, 'i').toLocaleLowerCase('tr-TR'));

  function fold(value) {
    return trLowerText(value)
      .replace(/ı/g, 'i')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u')
      .replace(/ö/g, 'o').replace(/ç/g, 'c');
  }

  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function clamp(value, low, high) { return Math.max(low, Math.min(high, value)); }
  function round1(value) { return Math.round(Number(value) * 10) / 10; }

  function raceText(race) {
    const type = race?.raceType;
    return fold([
      race?.raceType, race?.raceTypeCategory, race?.type, race?.title,
      typeof type === 'object' ? type?.label : '',
      typeof type === 'object' ? type?.key : '',
      race?.raceClassLabel, race?.raceClass
    ].filter((value) => typeof value === 'string').join(' '));
  }

  function raceKind(race) {
    const text = raceText(race);
    if (/satis|claiming|yamak/.test(text)) return 'sales';
    if (/grup\s*[123]|\bkv\b|kisa vade|\ba[23]\b/.test(text)) return 'stakes';
    const handicap = text.match(/handikap\s*(\d{1,2})/);
    if (handicap && Number(handicap[1]) >= 14 && Number(handicap[1]) <= 22) return 'handicap';
    const conditional = text.match(/sartli\s*(\d)|şartlı\s*(\d)/);
    if (conditional && Number(conditional[1] || conditional[2]) >= 1 && Number(conditional[1] || conditional[2]) <= 5) return 'conditional';
    if (/maiden|bakire/.test(text)) return 'maiden';
    return 'unknown';
  }

  function formDigits(horse) {
    const raw = String(horse?.form ?? horse?.last6 ?? '').replace(/[^0-9]/g, '').slice(0, 6);
    return raw.split('').map(Number).filter((place) => place >= 1 && place <= 9);
  }

  // Ham form: "0" = 10. ve daha geri, "-" = yarış yok. Son haneler sağdadır.
  function rawFormPlaces(horse) {
    const raw = String(horse?.form ?? horse?.last6 ?? '').replace(/[^0-9-]/g, '').slice(0, 6);
    return raw.split('').map((char) => {
      if (char === '-') return null;
      const place = Number(char);
      return Number.isFinite(place) ? (place === 0 ? 10 : place) : null;
    });
  }

  function startsOf(horse) {
    for (const value of [horse?.startStarts, horse?.historicalStarts, horse?.careerStarts, horse?.starts, horse?.startCount]) {
      const number = num(value);
      if (number !== null && number >= 0) return number;
    }
    const raw = String(horse?.form ?? horse?.last6 ?? '').replace(/[^0-9]/g, '');
    const finishes = raw.split('').map(Number).filter((place) => place >= 1 && place <= 9);
    return raw.length >= 6 && finishes.length ? 6 : finishes.length;
  }

  function winsOf(horse) { return formDigits(horse).filter((place) => place === 1).length; }
  function lastPlace(horse) { const d = formDigits(horse); return d.length ? d[d.length - 1] : null; }
  function previousAverage(horse) {
    const d = formDigits(horse);
    if (d.length < 2) return null;
    return d.slice(0, -1).reduce((s, p) => s + p, 0) / (d.length - 1);
  }
  function risingTrend(horse) {
    const last = lastPlace(horse); const prev = previousAverage(horse);
    if (last === null || prev === null) return 0;
    return clamp((prev - last) / 9, 0, 1);
  }
  function isRising(horse) { return risingTrend(horse) >= 0.15; }

  // Son yarış %40, sondan bir önceki %25, kalanlar %35.
  function weightedFormScore(horse) {
    const places = rawFormPlaces(horse).filter((place) => place !== null);
    if (!places.length) return null;
    const last = places[places.length - 1];
    const second = places.length > 1 ? places[places.length - 2] : null;
    const rest = places.slice(0, Math.max(0, places.length - 2));
    let total = 0; let weight = 0;
    total += (10 - Math.min(10, last)) * 10 * 0.40; weight += 0.40;
    if (second !== null) { total += (10 - Math.min(10, second)) * 10 * 0.25; weight += 0.25; }
    if (rest.length) {
      const restScore = rest.reduce((sum, place) => sum + (10 - Math.min(10, place)) * 10, 0) / rest.length;
      total += restScore * 0.35; weight += 0.35;
    }
    return weight ? total / weight : null;
  }

  // "0.55.50" / "55.50" / "1.02.15" → saniye.
  function parseWorkoutTime(value) {
    if (value === null || value === undefined || value === '') return null;
    const text = String(value).trim().replace(',', '.');
    const parts = text.split('.').map(Number).filter((part) => Number.isFinite(part));
    if (!parts.length) return null;
    if (parts.length === 1) return parts[0];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] * 60 + parts[1] + parts[2] / 100;
  }

  function workoutOf(horse) {
    const time = parseWorkoutTime(horse?.workoutTime ?? horse?.workout?.time ?? horse?.idmanTime);
    const distance = num(horse?.workoutDistance ?? horse?.workout?.distance ?? horse?.idmanDistance);
    if (time === null || distance === null || time <= 0 || distance <= 0) return null;
    return { time, distance, speed: distance / time };
  }

  function workoutFitOf(horse) {
    for (const value of [horse?.workoutFit, horse?.features?.workoutFit, horse?.trainingFit, horse?.idmanScore]) {
      const number = num(value);
      if (number !== null) return clamp(number, 0, 100);
    }
    return null;
  }

  function weightOf(horse) {
    const base = num(horse?.weight ?? horse?.assignedWeight);
    if (base === null) return null;
    return base + (num(horse?.weightExtra) ?? 0);
  }

  function fieldMedian(values) {
    const clean = (Array.isArray(values) ? values : []).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
    if (!clean.length) return null;
    const middle = Math.floor(clean.length / 2);
    return clean.length % 2 ? clean[middle] : (clean[middle - 1] + clean[middle]) / 2;
  }

  function tableInLast2(horse) {
    return formDigits(horse).slice(-2).some((place) => place >= 1 && place <= 3);
  }

  function agfOf(horse) {
    const value = num(horse?.agf);
    return value !== null && value > 0 ? value : 0;
  }

  function marketScoreOf(horse, maxAgf) {
    const agf = agfOf(horse);
    const maximum = num(maxAgf);
    return agf > 0 && maximum !== null && maximum > 0 ? agf / maximum * 100 : null;
  }

  function featureOf(horse, key) {
    const value = num(horse?.features?.[key]);
    return value === null ? null : clamp(value, 0, 100);
  }

  function formFeatureOf(horse) {
    const stored = num(horse?.features?.form);
    if (stored !== null) return clamp(stored, 0, 100);
    const digits = formDigits(horse);
    if (!digits.length) return null;
    return digits.reduce((sum, place) => sum + (10 - place), 0) / digits.length * 10;
  }

  function tackCodes(horse) {
    const value = horse?.tack;
    if (Array.isArray(value)) return value.map((code) => String(code).toUpperCase());
    return String(value ?? '').toUpperCase().split(/[^A-ZĞÜŞİÖÇ]+/).filter(Boolean);
  }

  function jockeyName(horse) {
    return String(horse?.jockey ?? '').replace(/\bAPApranti\b|\bAP\b|apranti|apr\./gi, '').replace(/\s+/g, ' ').trim();
  }

  function jockeyIsApprentice(horse) {
    return /\bAP\b|apranti|apr\./i.test(String(horse?.jockey ?? ''));
  }

  function scoreOf(horse) { return num(horse?.score) ?? 50; }

  function isScratched(horse) {
    return horse?.scratched === true
      || /\(\s*kosmaz\s*\)|kosmaz|scratched|\bSCR\b/.test(fold(horse?.name ?? ''));
  }

  function cleanHorseName(name) {
    return String(name ?? '')
      .replace(/^\s*\d+\s*[-.)]\s*/, '')
      .replace(/\(\s*kosmaz\s*\)/gi, '')
      .replace(/\b(DB|SKG|SGKR|GKR|SK|KG|YPK|YP|K|BB|KB|GÖ|GO|ÖG|DS)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function valueScore(horse) {
    const form = weightedFormScore(horse) ?? formFeatureOf(horse);
    const fit = workoutFitOf(horse);
    const pedigree = featureOf(horse, 'pedigree');
    const places = rawFormPlaces(horse).filter((place) => place !== null);
    const momentum = places.length >= 2
      ? clamp((places.slice(0, -1).reduce((s, p) => s + p, 0) / (places.length - 1) - places[places.length - 1]) / 9, -1, 1)
      : 0;
    const momentumScore = 50 + momentum * 50;
    const parts = [[form, 0.35], [fit, 0.25], [pedigree, 0.20], [momentumScore, 0.20]].filter(([value]) => value !== null);
    if (!parts.length) return null;
    const total = parts.reduce((sum, [, weight]) => sum + weight, 0);
    return parts.reduce((sum, [value, weight]) => sum + value * weight, 0) / total;
  }

  function isValue(horse) {
    const agf = agfOf(horse);
    const value = valueScore(horse);
    return agf > 0 && agf <= 10 && value !== null && value >= 50;
  }

  // 3. slot terfisi: model sırası 4+ olan adaylardan en yüksek bot puanlıyı 3. sıraya taşır.
  function promoteThirdSlot(ranked, scoreFn, minAgf) {
    const list = Array.isArray(ranked) ? ranked : [];
    if (list.length <= 3) return list;
    const threshold = num(minAgf) ?? 10;
    const candidates = list.slice(3)
      .map((horse, offset) => ({ horse, offset, score: scoreFn(horse) }))
      .filter((entry) => entry.score !== null && agfOf(entry.horse) >= threshold);
    if (!candidates.length) return list;
    candidates.sort((a, b) => b.score - a.score || a.offset - b.offset);
    const best = candidates[0];
    const thirdScore = scoreFn(list[2]);
    if (thirdScore !== null && thirdScore >= best.score) return list;
    const next = list.slice();
    const index = 3 + best.offset;
    [next[2], next[index]] = [next[index], next[2]];
    return next;
  }

  return {
    VERSION, fold, num, clamp, round1, raceText, raceKind, formDigits, rawFormPlaces,
    startsOf, winsOf, lastPlace, previousAverage, risingTrend, isRising, weightedFormScore,
    parseWorkoutTime, workoutOf, workoutFitOf, weightOf, fieldMedian, tableInLast2, agfOf,
    featureOf, marketScoreOf, formFeatureOf, tackCodes, jockeyName, jockeyIsApprentice, scoreOf, isScratched,
    cleanHorseName, valueScore, isValue, promoteThirdSlot
  };
});
