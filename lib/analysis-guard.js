// ============================================================================
// MODÜL 2 — ALT ANALİZ ROBOTLARI YEREL KALKANI (window.RaceAnalysisGuard)
// ----------------------------------------------------------------------------
// Puanlama çıktısını üst katmana göndermeden önce kendi içinde denetler:
//   1) Dinamik ağırlık: eksik (N/A) kriterlerin ağırlığını o koşudaki AKTİF kriterlere
//      orantılı dağıtır; toplam ağırlık her zaman %100'dür.
//   2) Eksik veri "0 puan" değildir: HP=0/boş, boş idman, ilk start tayda Son 6/Derece
//      yoksa alan "N/A" olarak işaretlenir.
//   3) Skor 0-100 dışındaysa (NaN, null, negatif, sonsuz) normalize edilir; modelShare
//      toplamı 1 değilse yeniden normalize edilir. Hatalı veri üst katmana gitmez.
//   4) Sınırlı form/KGS mantığı: maiden yıpranma cezası, taze tabela bonusu, KGS > 60
//      kademeli ceza, KGS >= 120 + AGF < %25 skor tavanı ve "Uzun Ara Riskli" etiketi,
//      handikap/şartlıda yükselen/düşen form.
// Saf modül: DOM, ağ, depolama ve Math.random YOKTUR.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../scoring'), require('./form-parser'));
  } else {
    root.RaceAnalysisGuard = factory(root.RaceScoring, root.RaceFormParser);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (scoring, formParser) {
  const VERSION = 'analysis-guard-1.0.0';
  const NA = 'N/A';
  const SIGNAL_PASS = 'LOCAL_GUARD_PASS';
  const SIGNAL_FAIL = 'LOCAL_GUARD_FAIL';
  const MAX_SIDE_DELTA = 4;
  const KGS_CEILING = 55;
  const KGS_CEILING_AGF = 25;

  function finite(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function round1(value) {
    return Math.round(Number(value) * 10) / 10;
  }

  function fold(value) {
    return String(value ?? '')
      .replace(/İ/g, 'i')
      .replace(/I/g, 'i')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ş/g, 's')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c');
  }

  function raceText(race) {
    return fold([race?.raceTypeCategory, race?.raceType?.label, race?.raceType?.key, race?.raceType, race?.title, race?.type]
      .filter((value) => typeof value === 'string')
      .join(' '));
  }

  function isMaidenRace(race) {
    return /maiden|bakire/.test(raceText(race));
  }

  function isHandicapOrSartli(race) {
    return /handikap|handicap|sartli|şartlı/.test(raceText(race));
  }

  // v346 — FORM TEK KAYNAK: ham haneler (0 = koşmadı, start sayımı için korunur).
  function formDigits(horse) {
    const value = horse?.form ?? horse?.last6 ?? horse?.lastSix ?? '';
    if (formParser?.rawDigits) return formParser.rawDigits(value);
    const raw = String(value).replace(/[^0-9]/g, '');
    return raw.split('').map(Number);
  }

  function startsOf(horse) {
    for (const key of ['startStarts', 'historicalStarts', 'careerStarts', 'starts', 'startCount']) {
      const value = finite(horse?.[key]);
      if (value !== null && value >= 0) return value;
    }
    const digits = formDigits(horse);
    const finishes = digits.filter((place) => place >= 1 && place <= 9);
    // TJK "Son 6" altı haneye kadar basar; altı hane "6+" demektir (0 = koşmadı).
    if (digits.length >= 6 && finishes.length > 0) return 6;
    return finishes.length;
  }

  function winsOf(horse) {
    return formDigits(horse).filter((place) => place === 1).length;
  }

  function agfOf(horse) {
    const value = finite(horse?.agf ?? horse?.agfPercent ?? horse?.features?.marketAgf);
    return value !== null && value > 0 ? value : null;
  }

  function kgsOf(horse, race) {
    for (const value of [horse?.daysSinceLastRace, horse?.kgs, race?.kgs, race?.daysSinceLastRace]) {
      const number = finite(value);
      if (number !== null && number >= 0) return number;
    }
    return null;
  }

  function featureValue(horse, key) {
    const direct = finite(horse?.features?.[key]);
    if (direct !== null) return direct;
    if (key === 'rating') return finite(horse?.handicapPoints ?? horse?.hp);
    if (key === 'form') return String(horse?.form || '').trim() ? finite(horse?.features?.form) : null;
    return null;
  }

  // Eksik veri işaretleme: 0 puan değil, N/A. Yalnız gerçekten veri yoksa işaretlenir.
  // v329 — ARŞİV KAYNAKLI ÖLÇÜTLER DE SAYILIR. Önce yalnız bülten alanları (HP/İdman/Son 6/
  // Derece/Pedigri) denetleniyordu; arşiv geçmişi olmayan taze kartta `timeFit`, `classHistory`,
  // `distanceFit`, `trackFit`, `jockeyFit`, `jockeyPairFit` null kalıyor ve 100 ağırlık puanının
  // 41,5'i sessizce ölüyordu, kart ise "veri OK" diyordu (ölçüm: 22.12.2026 Adana kartında
  // kapsam %58,5). Artık bu ölçütler de N/A olarak raporlanır.
  const CONTEXT_MISSING_LABELS = [
    ['timeFit', 'Geçmiş derece'],
    ['classHistory', 'Sınıf geçmişi'],
    ['distanceFit', 'Geçmiş mesafe'],
    ['trackFit', 'Pist geçmişi'],
    ['jockeyFit', 'Jokey/antrenör geçmişi'],
    ['jockeyPairFit', 'At-jokey uyumu']
  ];
  function missingData(horse, race) {
    const missing = [];
    const hp = finite(horse?.handicapPoints ?? horse?.hp ?? horse?.features?.rating);
    if (hp === null || hp === 0) missing.push('HP');
    const workout = finite(horse?.workoutFit ?? horse?.features?.workoutFit);
    const workoutTime = String(horse?.workoutTime ?? '').trim();
    const speed = finite(horse?.speed ?? horse?.features?.speed);
    if (workout === null && !workoutTime && speed === null) missing.push('İdman');
    const formText = String(horse?.form ?? horse?.last6 ?? '').trim();
    const starts = startsOf(horse);
    if (!formText && starts <= 2) missing.push('Son 6 Yarış');
    const bestTime = String(horse?.bestTime ?? '').trim();
    if (!bestTime) missing.push('Derece');
    const pedigree = finite(horse?.features?.pedigree) ?? finite(horse?.pedigreeScore);
    if (pedigree === null && !String(horse?.sire || '').trim() && !String(horse?.dam || '').trim()) missing.push('Pedigri');
    for (const [key, label] of CONTEXT_MISSING_LABELS) {
      if (finite(horse?.features?.[key]) === null) missing.push(label);
    }
    return missing;
  }

  // Dinamik ağırlık denetimi: aktif kriterlerin ağırlığı 1'e normalize edilir (toplam %100).
  function dynamicWeights(races, options = {}) {
    const list = Array.isArray(races) ? races : [];
    const weights = options.weights && typeof options.weights === 'object' ? options.weights : scoring.BASE_WEIGHTS;
    const keys = Object.keys(weights).filter((key) => Number(weights[key]) > 0);
    const active = [];
    const inactive = [];
    for (const key of keys) {
      const hasData = list.some((race) => (Array.isArray(race?.horses) ? race.horses : []).some((horse) => featureValue(horse, key) !== null));
      if (hasData) active.push(key);
      else inactive.push(key);
    }
    const rawTotal = active.reduce((sum, key) => sum + Number(weights[key]), 0);
    const normalized = {};
    for (const key of active) normalized[key] = rawTotal > 0 ? Number(weights[key]) / rawTotal : 0;
    const total = Object.values(normalized).reduce((sum, value) => sum + value, 0);
    return {
      active,
      inactive,
      rawTotal,
      total: Math.round(total * 1e9) / 1e9,
      normalized,
      ok: active.length > 0 && Math.abs(total - 1) < 1e-9
    };
  }

  function clampScore(value) {
    return Math.max(0, Math.min(100, value));
  }

  // ==========================================================================
  // v313 — PUANLAMA KALİBRASYONU (izole, deterministik; DOM/ağ/rastgelelik yok)
  // --------------------------------------------------------------------------
  // 1) MAIDEN OLASILIK TAVANI: tek kanıtlı atın "Model %" değeri v309 softmax
  //    doyumu + γ=1,3 ile %98'e çıkabiliyordu. Dağılım sıcaklıkla (α) yumuşatılır,
  //    lider en fazla %45'e çekilir. "Model %" ve Harville "İkili %" aynı vektörden
  //    üretildiği için iki sütun çelişmez.
  // 2) İLK START GALOP ÖDÜLÜ: Son 6 ve KGS boş (hiç start almamış) tayda mesafeye
  //    uygun (800/1000 m) hızlı galop + iyi kulvar (St <= 5) → +3 puan.
  // 3) FORM_SURGE: Son 6 kötü giden ama son 1-2 yarışında tabela (1-2-3) yapan ve
  //    KGS <= 21 olan at → +3 puan.
  // 4) KAÇAK VETO YUMUŞATMA: <=1600 m kum/sentetik, St <= 7 ve hızlı sprinti olan
  //    VETO'lu atın puanı %2-5 bandına ezilmez → +4 puan.
  // At başına toplam v313 deltası en fazla +9 puandır. Hiçbir kural tetiklenmezse
  // girdi AYNI referansla döner (bayt-eşit davranış, altın/Cranbourne yolu değişmez).
  // ==========================================================================
  const V313 = {
    VERSION: 'v313.1.0',
    MAIDEN_CAP: 0.45,
    DEBUT_GALLOP_POINTS: 3,
    FORM_SURGE_POINTS: 4,
    VETO_RELIEF_POINTS: 5,
    MAX_TOTAL_DELTA: 9,
    TEMPO_SCALE: 7,
    CALIBRATION_EXPONENT: 1.3,
    DEBUT_MIN_SPEED: 15,
    DEBUT_MAX_STALL: 5,
    VETO_MIN_SPEED: 14,
    VETO_MAX_STALL: 7,
    VETO_MAX_DISTANCE: 1600,
    FORM_SURGE_MAX_KGS: 21,
    FORM_SURGE_MAX_OLDER_AVG: 6
  };

  function workoutSpeedOf(horse) {
    const distance = finite(horse?.workoutDistance ?? horse?.workoutDetail?.bestDistance);
    const raw = String(horse?.workoutTime ?? horse?.workoutDetail?.bestTime ?? '').trim();
    if (!(distance > 0) || !/^\d+[.:]\d{2}([.:]\d{2})?$/.test(raw)) return null;
    const parts = raw.split(/[.:]/).map(Number);
    const seconds = parts.length === 3 ? parts[0] * 60 + parts[1] + parts[2] / 100 : parts[0] + parts[1] / 100;
    return seconds > 0 ? distance / seconds : null;
  }

  function isDebutHorse(horse) {
    return formDigits(horse).filter((place) => place >= 1 && place <= 9).length === 0
      && finite(horse?.daysSinceLastRace ?? horse?.kgs) === null;
  }

  function debutGallopRule(horse) {
    if (!isDebutHorse(horse)) return { points: 0, labels: [] };
    const distance = finite(horse?.workoutDistance ?? horse?.workoutDetail?.bestDistance);
    if (distance !== null && distance !== 800 && distance !== 1000) return { points: 0, labels: [] };
    const speed = workoutSpeedOf(horse);
    const fit = finite(horse?.workoutFit ?? horse?.features?.workoutFit);
    if (speed === null ? !(fit !== null && fit >= 60) : speed < V313.DEBUT_MIN_SPEED) return { points: 0, labels: [] };
    const stall = finite(horse?.startStall ?? horse?.programStartNumber);
    if (stall !== null && stall > V313.DEBUT_MAX_STALL) return { points: 0, labels: [] };
    return { points: V313.DEBUT_GALLOP_POINTS, labels: ['İlk start galop ödülü'] };
  }

  // "Son 6" metni katmanlar arasında `form`/`last6` alanında taşınır; v309 sonrası
  // `form` sayısal özelliğe dönüşebildiği için yalnız rakam taşıyan metin kaynakları denenir.
  function formTextOf(horse) {
    for (const value of [horse?.form, horse?.last6, horse?.lastSix, horse?.formText, horse?.recentForm, horse?.v309?.form]) {
      const text = typeof value === 'string' ? value.trim() : '';
      if (text.replace(/[^0-9]/g, '').length >= 3) return text;
    }
    return '';
  }

  function formSurgeRule(horse) {
    const digits = formTextOf(horse).replace(/[^0-9]/g, '').split('').map(Number);
    if (digits.length < 4) return { points: 0, labels: [] };
    // TJK "Son 6" sağdan sola yenilenir: en sağdaki hane en son koşudur.
    const recent = digits.slice(-2);
    const older = digits.slice(0, -2);
    if (!recent.some((place) => place >= 1 && place <= 3)) return { points: 0, labels: [] };
    const olderAverage = older.length ? older.reduce((sum, place) => sum + place, 0) / older.length : null;
    if (olderAverage === null || olderAverage < V313.FORM_SURGE_MAX_OLDER_AVG) return { points: 0, labels: [] };
    const kgs = finite(horse?.daysSinceLastRace ?? horse?.kgs);
    if (kgs === null || kgs > V313.FORM_SURGE_MAX_KGS) return { points: 0, labels: [] };
    return { points: V313.FORM_SURGE_POINTS, labels: ['FORM_SURGE ivme bonusu'] };
  }

  function vetoReliefRule(race, horse) {
    const flags = Array.isArray(horse?.v309?.flags) ? horse.v309.flags : [];
    if (!flags.includes('VETO')) return { points: 0, labels: [] };
    const distance = finite(race?.distance);
    if (distance !== null && distance > V313.VETO_MAX_DISTANCE) return { points: 0, labels: [] };
    const surface = fold(race?.surface ?? race?.trackType ?? '');
    if (!/kum|sentetik|tapeta/.test(surface)) return { points: 0, labels: [] };
    const stall = finite(horse?.startStall ?? horse?.programStartNumber);
    if (stall !== null && stall > V313.VETO_MAX_STALL) return { points: 0, labels: [] };
    const speed = workoutSpeedOf(horse);
    const fit = finite(horse?.workoutFit ?? horse?.features?.workoutFit);
    if (speed === null ? !(fit !== null && fit >= 60) : speed < V313.VETO_MIN_SPEED) return { points: 0, labels: [] };
    return { points: V313.VETO_RELIEF_POINTS, labels: ['Kaçak VETO yumuşatma'] };
  }

  function normalizeVector(values) {
    const total = values.reduce((sum, value) => sum + value, 0);
    if (!(total > 0)) return values.map(() => 1 / Math.max(1, values.length));
    return values.map((value) => value / total);
  }

  // Lider payı `cap`ı aşarsa dağılımı p^α ile yumuşat (α'yı ikili aramayla bul).
  // Sıralama korunur, yalnız aşırı güven törpülenir.
  function softenToCap(probabilities, cap) {
    const base = normalizeVector(probabilities.map((value) => Math.max(1e-9, Number(value) || 0)));
    if (base.length < 2) return base;
    if (Math.max(...base) <= cap) return base;
    const softness = (alpha) => normalizeVector(base.map((value) => Math.pow(value, alpha)));
    if (Math.max(...softness(0)) > cap) return base.map(() => 1 / base.length);
    let low = 0;
    let high = 1;
    for (let step = 0; step < 48; step += 1) {
      const mid = (low + high) / 2;
      // α büyüdükçe dağılım keskinleşir; lider `cap`ı aşıyorsa α'yı KÜÇÜLT.
      if (Math.max(...softness(mid)) > cap) high = mid;
      else low = mid;
    }
    return softness(low);
  }

  // Görünen "Model %" γ=1,3 ile keskinleştirildiği için (lib/probability-calibration.js),
  // hedef vektörün γ-inversini yazıyoruz: calibrate(raw) tam olarak hedefi verir.
  function inverseCalibration(probabilities, gamma) {
    const exponent = 1 / (Number(gamma) > 0 ? Number(gamma) : 1);
    return normalizeVector(probabilities.map((value) => Math.pow(Math.max(1e-6, Number(value) || 0), exponent)));
  }

  function isDomesticRace(race) {
    const code = String(race?.countryCode || '').trim().toUpperCase();
    if (code) return code === 'TR';
    const country = fold(String(race?.country || ''));
    if (country) return country.includes('turkiye') || country.includes('turkey');
    return race?.foreign !== true && race?.currency !== '$' && race?.currency !== '£' && race?.currency !== '€';
  }

  function calibrateV313(race, ranked, options = {}) {
    const list = Array.isArray(ranked) ? ranked : [];
    const enabled = options.v313 !== false && isDomesticRace(race);
    if (!enabled || list.length < 2) return { ranked, report: { version: V313.VERSION, applied: false, deltas: [], cap: null } };
    const weights = options.weights && typeof options.weights === 'object' ? options.weights : scoring.BASE_WEIGHTS;
    // v309 ve kalkan katmanları yeni at nesneleri üretirken bülten alanlarını (Son 6, KGS,
    // idman mesafesi/süresi, St) taşımayabilir. Kurallar bu yüzden parse edilmiş koşudaki
    // ham atla eşleştirilerek çalıştırılır; v309 bayrakları sıralanmış attan alınır.
    const bulletinByNumber = new Map();
    for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
      const number = Number(horse?.number ?? horse?.no);
      if (Number.isSafeInteger(number)) bulletinByNumber.set(number, horse);
    }
    const sourceOf = (horse) => {
      const bulletin = bulletinByNumber.get(Number(horse?.number ?? horse?.no)) || {};
      return { ...horse, ...bulletin, v309: horse?.v309, workoutDistance: bulletin.workoutDistance ?? horse?.workoutDistance, workoutTime: bulletin.workoutTime ?? horse?.workoutTime, workoutFit: bulletin.workoutFit ?? horse?.workoutFit, startStall: bulletin.startStall ?? bulletin.programStartNumber ?? horse?.startStall };
    };
    const deltas = [];
    const adjusted = list.map((horse) => {
      if (!horse || horse.scratched === true) return horse;
      const base = finite(horse?.score);
      if (base === null) return horse;
      const source = sourceOf(horse);
      const rules = [debutGallopRule(source), formSurgeRule(source), vetoReliefRule(race, source)];
      const points = Math.min(V313.MAX_TOTAL_DELTA, rules.reduce((sum, rule) => sum + rule.points, 0));
      if (!(points > 0)) return horse;
      const labels = rules.flatMap((rule) => rule.labels);
      const score = round1(clampScore(base + points));
      deltas.push({ number: Number(horse?.number ?? horse?.no), name: horse?.name || '', delta: round1(score - base), labels });
      return { ...horse, score, adjustedScore: score, v313: { delta: round1(score - base), labels } };
    });
    const maiden = isMaidenRace(race);
    const incoming = list.map((horse) => {
      const value = finite(horse?.theoreticalProbability ?? horse?.modelShare);
      return value !== null && value >= 0 ? value : 0;
    });
    if (!deltas.length && !(maiden && Math.max(...incoming) > V313.MAIDEN_CAP)) {
      return { ranked, report: { version: V313.VERSION, applied: false, deltas: [], cap: null } };
    }
    // v313 bir kural tetiklediğinde olasılık vektörü, gösterilen PUAN ile aynı kaynaktan
    // üretilir (normal integral). Böylece "PUAN ↓" ile "Model % ↓" çelişmez; sıralama,
    // pay ve Harville "İkili %" tek vektörden gelir. Kural tetiklenmezse bu blok çalışmaz.
    const scored = adjusted.map((horse) => {
      const score = finite(horse?.score);
      return score === null ? horse : { ...horse, adjustedScore: score };
    });
    const probabilities = scoring.theoreticalWinProbabilities(scored, weights);
    const capped = maiden ? softenToCap(probabilities, V313.MAIDEN_CAP) : normalizeVector(probabilities.map((value) => Math.max(1e-9, Number(value) || 0)));
    const normalized = probabilities;
    const raw = inverseCalibration(capped, V313.CALIBRATION_EXPONENT);
    const next = scored.map((horse, index) => ({
      ...horse,
      modelShare: capped[index],
      theoreticalProbability: raw[index]
    }));
    next.sort((a, b) => Number(b.modelShare) - Number(a.modelShare)
      || Number(b.score) - Number(a.score)
      || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR')
      || (Number(a.number) || 0) - (Number(b.number) || 0));
    return {
      ranked: next,
      report: {
        version: V313.VERSION,
        applied: true,
        deltas,
        cap: maiden && Math.max(...normalized) > V313.MAIDEN_CAP ? V313.MAIDEN_CAP : null
      }
    };
  }

  // Sınırlı form/KGS mantığı. `coreScores` verilmezse girdi puanları çekirdek kabul edilir.
  // Yan sinyal deltaları en fazla ±4 puandır; KGS >= 120 + AGF < %25 tavanı ayrı bir
  // "kondisyon filtresi"dir (kullanıcı isteği) ve `enforceKgsCeiling:false` ile kapatılabilir.
  function protectRanking(race, ranked, options = {}) {
    const units = Array.isArray(ranked) ? ranked : [];
    if (!units.length) return { ranked, changes: [], labels: [] };
    const coreList = Array.isArray(options.coreScores) ? options.coreScores : units;
    const coreMap = new Map();
    for (const unit of coreList) {
      const number = Number(unit?.number ?? unit?.no ?? unit?.horseNumber);
      if (Number.isSafeInteger(number) && Number.isFinite(Number(unit?.score))) coreMap.set(number, Number(unit.score));
    }
    const maiden = isMaidenRace(race);
    const handicap = isHandicapOrSartli(race);
    const enforceCeiling = options.enforceKgsCeiling !== false;
    const changes = [];
    const labels = [];
    let changed = false;
    const adjusted = units.map((unit) => {
      const number = Number(unit?.number ?? unit?.no ?? unit?.horseNumber);
      const core = coreMap.has(number) ? coreMap.get(number) : Number(unit?.score);
      if (!Number.isFinite(core)) return unit;
      const starts = startsOf(unit);
      const wins = winsOf(unit);
      const agf = agfOf(unit);
      const kgs = kgsOf(unit, race);
      const digits = formDigits(unit);
      let delta = 0;
      const unitLabels = [];
      if (maiden && starts >= 6 && wins === 0 && agf !== null && agf >= 25) {
        delta -= 3;
        unitLabels.push('Maiden yıpranma cezası');
      }
      if (starts >= 1 && starts <= 3 && digits.some((place) => place === 1 || place === 2 || place === 3)) {
        delta += 2;
        unitLabels.push('Taze tabela bonusu');
      }
      if (kgs !== null && kgs > 60) {
        if (kgs >= 120) delta -= 3;
        else if (kgs >= 91) delta -= 2;
        else delta -= 1;
        unitLabels.push(`KGS ${Math.round(kgs)} gün kondisyon cezası`);
      }
      // v346 FORM YÖNÜ: "Son 6" dizisinde SAĞDAKİ hane en son koşudur. Eski kod soldaki
      // iki haneyi "en yeni" sayıp formu İYİLEŞEN ata ceza, KÖTÜLEŞEN ata bonus veriyordu.
      // Yön tek kaynaktan (lib/form-parser.js) okunur: en son 1-2 koşu, daha eskilere göre.
      if (handicap && digits.length >= 3) {
        const direction = formParser?.trend
          ? formParser.trend(unit?.form ?? unit?.last6 ?? unit?.lastSix)
          : (() => {
            const finishes = digits.filter((place) => place >= 1 && place <= 9);
            if (finishes.length < 3) return null;
            const newestFirst = finishes.slice().reverse();
            const recentAverage = newestFirst.slice(0, 2).reduce((sum, place) => sum + place, 0) / 2;
            const older = newestFirst.slice(2, 4);
            const olderAverage = older.reduce((sum, place) => sum + place, 0) / older.length;
            if (recentAverage <= olderAverage - 0.75) return 'up';
            if (recentAverage >= olderAverage + 0.75) return 'down';
            return 'flat';
          })();
        if (direction === 'up') {
          delta += 1.5;
          unitLabels.push('Yükselen form');
        } else if (direction === 'down') {
          delta -= 1.5;
          unitLabels.push('Düşen form');
        }
      }
      delta = Math.max(-MAX_SIDE_DELTA, Math.min(MAX_SIDE_DELTA, delta));
      let score = clampScore(core + delta);
      let ceilingApplied = false;
      if (enforceCeiling && kgs !== null && kgs >= 120 && agf !== null && agf < KGS_CEILING_AGF && score > KGS_CEILING) {
        score = KGS_CEILING;
        ceilingApplied = true;
        unitLabels.push('Uzun Ara Riskli');
      }
      if (delta === 0 && !ceilingApplied) return unit;
      changed = true;
      const entry = {
        number: Number.isSafeInteger(number) ? number : null,
        name: unit?.name || '',
        core: round1(core),
        score: round1(score),
        delta: round1(score - core),
        labels: unitLabels
      };
      changes.push(entry);
      labels.push(...unitLabels);
      return {
        ...unit,
        score: round1(score),
        // Olasılık hesabı `adjustedScore` varsa onu kullanır; güncellenmezse eski puan
        // olasılığa sızardı. Skorla birlikte güncellenir.
        adjustedScore: round1(score),
        analysisGuard: { delta: round1(score - core), labels: unitLabels, coreScore: round1(core) }
      };
    });
    if (!changed) return { ranked, changes: [], labels: [] };
    const weights = options.weights && typeof options.weights === 'object' ? options.weights : scoring.BASE_WEIGHTS;
    const probabilities = scoring.theoreticalWinProbabilities(adjusted, weights);
    const next = adjusted.map((unit, index) => ({ ...unit, modelShare: probabilities[index] }));
    next.sort((a, b) => Number(b.modelShare) - Number(a.modelShare)
      || Number(b.score) - Number(a.score)
      || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR')
      || (Number(a.number) || 0) - (Number(b.number) || 0));
    return { ranked: next, changes, labels: [...new Set(labels)] };
  }

  // Skor ve olasılık normalizasyonu: hatalı veri üst katmana gitmez.
  function validateRanked(ranked, options = {}) {
    const units = Array.isArray(ranked) ? ranked : [];
    const repairs = [];
    const annotated = units.map((unit) => {
      let score = finite(unit?.score);
      if (score === null) {
        repairs.push(`${unit?.number ?? '?'} ${unit?.name || 'at'}: geçersiz skor 50'ye çekildi.`);
        score = 50;
      }
      const clamped = clampScore(score);
      if (clamped !== score) repairs.push(`${unit?.number ?? '?'} ${unit?.name || 'at'}: skor 0-100 aralığına çekildi.`);
      const missing = options.annotate === false ? null : missingData(unit, options.race);
      return {
        ...unit,
        score: clamped,
        ...(Number.isFinite(Number(unit?.adjustedScore)) ? { adjustedScore: clamped } : {}),
        ...(missing ? { missingData: missing, naFields: missing, dataStatus: missing.length ? NA : 'OK' } : {})
      };
    });
    let shares = annotated.map((unit) => {
      const value = finite(unit?.modelShare);
      return value !== null && value >= 0 ? value : 0;
    });
    const sum = shares.reduce((total, value) => total + value, 0);
    if (sum <= 0) {
      const uniform = annotated.length ? 1 / annotated.length : 0;
      shares = annotated.map(() => uniform);
      if (annotated.length) repairs.push('modelShare toplamı 0; eşit dağıtıldı.');
    } else if (Math.abs(sum - 1) > 1e-6) {
      shares = shares.map((value) => value / sum);
      repairs.push(`modelShare toplamı ${sum.toFixed(6)}; 1'e normalize edildi.`);
    }
    const hasTheoretical = annotated.some((unit) => finite(unit?.theoreticalProbability) !== null);
    let theoretical = null;
    if (hasTheoretical) {
      theoretical = annotated.map((unit) => {
        const value = finite(unit?.theoreticalProbability);
        return value !== null && value >= 0 ? value : 0;
      });
      const total = theoretical.reduce((acc, value) => acc + value, 0);
      if (total > 0 && Math.abs(total - 1) > 1e-6) theoretical = theoretical.map((value) => value / total);
    }
    const next = annotated.map((unit, index) => ({
      ...unit,
      modelShare: shares[index],
      ...(theoretical ? { theoreticalProbability: theoretical[index] } : {})
    }));
    return { ranked: next, repairs };
  }

  function guardRanking(race, ranked, options = {}) {
    const units = Array.isArray(ranked) ? ranked : [];
    const errors = [];
    if (!units.length) errors.push('Puanlanacak koşabilir at yok.');
    const weights = dynamicWeights([{ horses: units }], options);
    if (!weights.ok) errors.push('Dinamik ağırlık toplamı %100 değil veya aktif kriter yok.');
    const protectedResult = protectRanking(race, units, options);
    const validated = validateRanked(protectedResult.ranked, { ...options, race });
    // v313 kalibrasyon katmanı: maiden olasılık tavanı, ilk start galop ödülü,
    // FORM_SURGE ve kaçak VETO yumuşatma. Hiçbir kural tetiklenmezse `validated.ranked`
    // AYNI referansla döner; sıralama, pay ve olasılık bayt-eşit kalır.
    const calibration = calibrateV313(race, validated.ranked, options);
    const finalRanked = calibration.ranked;
    const missing = {};
    for (const unit of finalRanked) {
      const number = Number(unit?.number ?? unit?.no);
      if (Number.isSafeInteger(number)) missing[number] = unit.missingData || [];
    }
    const ok = errors.length === 0;
    const report = {
      version: VERSION,
      ok,
      signal: ok ? SIGNAL_PASS : SIGNAL_FAIL,
      code: ok ? 'ANALYSIS_OK' : (errors[0] || 'ANALYSIS_FAIL'),
      errors,
      repairs: [...protectedResult.changes.map((change) => `${change.number} ${change.name}: ${change.labels.join(', ')} (${change.delta > 0 ? '+' : ''}${change.delta})`), ...validated.repairs, ...calibration.report.deltas.map((entry) => `${entry.number} ${entry.name}: ${entry.labels.join(', ')} (${entry.delta > 0 ? '+' : ''}${entry.delta})`)],
      changes: protectedResult.changes,
      labels: [...new Set([...protectedResult.labels, ...calibration.report.deltas.flatMap((entry) => entry.labels)])],
      weights: {
        active: weights.active,
        inactive: weights.inactive,
        total: weights.total,
        normalized: weights.normalized
      },
      missing,
      v313: calibration.report,
      stats: { horses: finalRanked.length, adjusted: protectedResult.changes.length, calibrated: calibration.report.deltas.length }
    };
    return { ranked: finalRanked, report };
  }

  // Birden çok koşu için toplu denetim (test ve rapor yolu).
  function guard(races, options = {}) {
    const list = Array.isArray(races) ? races : [];
    const errors = [];
    const repairs = [];
    const weights = dynamicWeights(list, options);
    if (!weights.ok) errors.push('Dinamik ağırlık toplamı %100 değil veya aktif kriter yok.');
    const perRace = list.map((race) => {
      const result = guardRanking(race, race?.horses || [], options);
      errors.push(...result.report.errors);
      repairs.push(...result.report.repairs);
      return result.report;
    });
    const ok = errors.length === 0;
    return {
      ok,
      signal: ok ? SIGNAL_PASS : SIGNAL_FAIL,
      code: ok ? 'ANALYSIS_OK' : (errors[0] || 'ANALYSIS_FAIL'),
      errors,
      repairs,
      weights,
      races: perRace,
      report: { version: VERSION, ok, signal: ok ? SIGNAL_PASS : SIGNAL_FAIL, errors, repairs, weights, races: perRace }
    };
  }

  return {
    VERSION,
    NA,
    SIGNAL_PASS,
    SIGNAL_FAIL,
    MAX_SIDE_DELTA,
    KGS_CEILING,
    missingData,
    startsOf,
    winsOf,
    dynamicWeights,
    protectRanking,
    validateRanked,
    guardRanking,
    guard,
    V313,
    calibrateV313,
    debutGallopRule,
    formSurgeRule,
    vetoReliefRule,
    workoutSpeedOf
  };
});
