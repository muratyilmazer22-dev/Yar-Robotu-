// v290 kilit ve zeka katmani (izole, deterministik, agsiz).
//
// Tek sorumlulugu v290 sartnamesindeki dort kurali saf fonksiyonlarla uygulamak:
//   1) BANKO GUVEN ESIGI: bir ayaga tek at ("Banko ayak") yazmak icin dort sartin TAMAMI
//      gerekir (puan farki >= 12, maiden/sartli-1/14+ handikap DEGIL, sahte favori riski YOK).
//   2) ETIKET <-> AT SAYISI KILIDI: etiket ile yazilan at sayisi asla celismez. "Banko"=1,
//      "Daha net"=2-3, "Zorlu"=3-4, "Kaos">=4. Bir ayak 4'ten az at tasiyorsa "Kaos" ETIKETI
//      alamaz (Zorlu/Daha net'e dusurulur); boylece kart ile kupon celismez.
//   3) DEGER (VALUE) VE SAHTE FAVORI: Value = modelOlasiligi / AGFOlasiligi. AGF 2-5. siradaki
//      atlardan form/pist/mesafe/kilo avantaji olanlara (Value > 1.15) sinirli +6..+10 bonus;
//      AGF 1 olan atta 2+ risk varsa (KGS>=40, +3.5 kg, pist/mesafede sifir basari, 3+ kacak)
//      -8 ceza.
//   4) TEMPO CAKISMASI: 3+ kacak/on grup stili varsa onde gidenlere -4, kapaniscilara +6.
//
// Puan katmani `protectRanking` cekirdek puanlari DEGISTIRMEZ; yalnizca tetiklenen kural kadar
// delta uygular ve modelShare'i yeniden hesaplar. Hicbir kural tetiklenmezse girdi bayt-esit
// doner (altin kart, smoke). `enabled:false` eski davranisi birebir korur.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../scoring'));
  } else {
    root.RaceV290Locks = factory(root.RaceScoring);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (scoring) {
  const VERSION = 'v290.1';

  // v346 — TEK BANKO EŞİĞİ: 12/12.5/15/25 çelişkisi kaldırıldı. Eşik ve "Eşit Rakip"
  // bandı tek kaynaktan (lib/banko-decision.js CONFIG) okunur.
  const BANKO_DECISION = (() => {
    if (typeof require === 'function') {
      try { return require('./banko-decision'); } catch { /* tarayıcı */ }
    }
    return typeof globalThis !== 'undefined' ? globalThis.RaceBankoDecision : null;
  })();
  const BANKO_GAP = BANKO_DECISION?.CONFIG?.SINGLE_GAP ?? 12;      // Adim 1: 1. ile 2. arasinda en az +12 puan.
  const NEAR_TIE = BANKO_DECISION?.CONFIG?.NEAR_TIE ?? 6;
  const BANKO_LONG_REST = 45;      // Adim 1: 45+ gun ara (sahte favori riski).
  const WEIGHT_JUMP = 3.5;         // +3.5 kg ve uzeri kilo artisi.
  // v330 — ACIK DOMINANT FAVORI: Maiden/Sartli-1 gibi siniflar normalde tek ata inmez; ancak
  // AGF >= %70 ve cekirdek puan farki >= 15 ise ayak tek at kalabilir (bahis gercegi).
  const DOMINANT_AGF = BANKO_DECISION?.CONFIG?.DOMINANT_AGF ?? 70;
  const DOMINANT_GAP = BANKO_DECISION?.CONFIG?.DOMINANT_GAP ?? 12;
  const FAKE_LONG_REST = 40;       // Adim 3: KGS >= 40 gun.
  const VALUE_THRESHOLD = 1.15;    // Value > 1.15 ise deger adayi.
  const VALUE_BONUS_MIN = 6;       // Deger bonusu alt siniri.
  const VALUE_BONUS_MAX = 10;      // Deger bonusu ust siniri.
  const FAKE_FAVORITE_PENALTY = -8;
  const TEMPO_FRONT_PENALTY = -4;
  const TEMPO_CLOSER_BONUS = 6;
  const TEMPO_FRONT_THRESHOLD = 3; // 3+ kacak/on grup = yuksek tempo.

  function num(value) {
    // Number(null) === 0 tuzagi kapali: eksik veri 0 degil null kabul edilir.
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
  function clamp(value, lo, hi) {
    return Math.max(lo, Math.min(hi, value));
  }
  function round1(value) {
    return Math.round(value * 10) / 10;
  }
  function text(value) {
    return typeof value === 'string' ? value : '';
  }
  function lower(value) {
    return text(value).toLocaleLowerCase('tr-TR');
  }
  // Cikti / Kosmaz atlar: hicbir kuralda puanlanmaz, bonus/ceza almaz, banko olamaz.
  function isScratched(horse) {
    return Boolean(horse) && horse.scratched === true;
  }

  // ---- Kosu turu yardimcilari (Adim 1) ----
  function raceTypeText(race) {
    return [
      race?.raceTypeCategory,
      race?.raceType?.label,
      race?.raceType?.key,
      typeof race?.raceType === 'string' ? race.raceType : '',
      race?.title,
      race?.type
    ].filter((value) => typeof value === 'string').join(' ');
  }
  function isMaidenRace(race) {
    return /maiden|bakire/i.test(raceTypeText(race));
  }
  function isSartliOne(race) {
    const value = raceTypeText(race);
    return /şartlı\s*[-]?\s*1\b|sartli\s*[-]?\s*1\b/i.test(value);
  }
  function isHandicapRace(race) {
    return /handikap|handicap/i.test(raceTypeText(race));
  }
  function isCrowdedHandicap(race, fieldSize) {
    return isHandicapRace(race) && Number(fieldSize) >= 14;
  }

  // ---- Stil yardimcilari (Adim 4) ----
  function styleText(horse) {
    return lower(horse?.runningStyle ?? horse?.style ?? horse?.paceRole ?? horse?.pace ?? '');
  }
  function isFrontRunner(horse) {
    return /front|leader|kaçak|kacak|önde|onde|ön grup|on grup|erken/.test(styleText(horse));
  }
  function isCloser(horse) {
    return /closer|sprinter|bekleyen|geriden|kapanış|kapanis|son 400/.test(styleText(horse));
  }

  // ---- Adim 3: Value ----
  function agfMass(field) {
    return (Array.isArray(field) ? field : []).filter((horse) => !isScratched(horse)).reduce((sum, horse) => sum + Math.max(0, num(horse?.agf) || 0), 0);
  }
  function agfProbability(agf, mass) {
    const value = num(agf);
    if (value === null || value <= 0 || !(mass > 0)) return null;
    return value / mass;
  }
  function valueRatio(modelShare, agfProb) {
    const model = num(modelShare);
    if (model === null || model < 0 || !(agfProb > 0)) return null;
    return model / agfProb;
  }

  // Bir ozellikte saha icinde USTUNLUK: deger en iyi iki attan biri olmali VE saha duz olmamali.
  // (Tum atlar esitse ustunluk yoktur; bu, esit dagilan bultenlerde yanlis bonusu engeller.)
  function featureAdvantageKeys(horse, field) {
    const features = horse?.features || {};
    const advantages = [];
    for (const key of ['form', 'distanceFit', 'trackFit', 'weightFit']) {
      const own = num(features[key]);
      if (own === null) continue;
      const values = (Array.isArray(field) ? field : [])
        .filter((entry) => !isScratched(entry))
        .map((entry) => num(entry?.features?.[key]))
        .filter((value) => value !== null)
        .sort((a, b) => b - a);
      if (values.length < 2) continue;
      const top = values[0];
      const second = values[1];
      if (top > second && own >= second) advantages.push(key);
    }
    return advantages;
  }

  function valueBonus(horse, agfRank, field) {
    const rank = Number(agfRank);
    if (!(rank >= 2 && rank <= 5)) return { bonus: 0, value: null, advantage: [] };
    const mass = agfMass(field);
    const agfProb = agfProbability(horse?.agf, mass);
    const value = valueRatio(horse?.modelShare, agfProb);
    if (value === null || value <= VALUE_THRESHOLD) return { bonus: 0, value: value === null ? null : round1(value), advantage: [] };
    const advantage = featureAdvantageKeys(horse, field);
    if (!advantage.length) return { bonus: 0, value: round1(value), advantage: [] };
    const bonus = round1(clamp(VALUE_BONUS_MIN + (value - VALUE_THRESHOLD) * 10, VALUE_BONUS_MIN, VALUE_BONUS_MAX));
    return { bonus, value: round1(value), advantage };
  }

  // ---- Adim 3: sahte favori ----
  function fakeFavoriteRisks(horse, field) {
    const risks = [];
    const kgs = num(horse?.daysSinceLastRace ?? horse?.restDays ?? horse?.kgs);
    if (kgs !== null && kgs >= FAKE_LONG_REST) risks.push('longRest');
    const weightExtra = num(horse?.weightExtra);
    if (weightExtra !== null && weightExtra >= WEIGHT_JUMP) risks.push('weightJump');
    const track = num(horse?.features?.trackFit);
    const distance = num(horse?.features?.distanceFit);
    if (track === null && distance === null) risks.push('noTrackDistance');
    const fronts = (Array.isArray(field) ? field : []).filter((entry) => !isScratched(entry) && isFrontRunner(entry)).length;
    if (fronts >= TEMPO_FRONT_THRESHOLD) risks.push('frontCrowd');
    return risks;
  }
  function fakeFavoritePenalty(horse, agfRank, field) {
    if (isScratched(horse) || Number(agfRank) !== 1) return { penalty: 0, risks: [] };
    const risks = fakeFavoriteRisks(horse, field);
    return { penalty: risks.length >= 2 ? FAKE_FAVORITE_PENALTY : 0, risks };
  }

  // ---- Adim 4: tempo cakismasi ----
  function tempoClash(field) {
    const list = (Array.isArray(field) ? field : []).filter((entry) => !isScratched(entry));
    const fronts = list.filter(isFrontRunner).length;
    const closers = list.filter(isCloser).length;
    return { active: fronts >= TEMPO_FRONT_THRESHOLD, fronts, closers };
  }

  // ---- Adim 1: banko guven esigi ----
  function bankoConditions(race, pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    if (ranked.length <= 1) return { ok: true, reasons: ['tek kosabilir at'], gap: null };
    const gap = (num(ranked[0]?.score) ?? 0) - (num(ranked[1]?.score) ?? 0);
    const reasons = [];
    if (isScratched(ranked[0])) reasons.push('scratchedLeader');
    if (!(gap >= BANKO_GAP)) reasons.push('gap');
    const leaderAgf = num(ranked[0]?.agf);
    const dominantFavorite = leaderAgf !== null && leaderAgf >= DOMINANT_AGF && gap >= DOMINANT_GAP;
    if ((isMaidenRace(race) || isSartliOne(race)) && !dominantFavorite) reasons.push('raceType');
    if (isCrowdedHandicap(race, ranked.length)) reasons.push('crowdedHandicap');
    const leader = ranked[0];
    const risks = [];
    const kgs = num(leader?.daysSinceLastRace ?? leader?.restDays ?? leader?.kgs);
    if (kgs !== null && kgs >= BANKO_LONG_REST) risks.push('longRest');
    const weightExtra = num(leader?.weightExtra);
    if (weightExtra !== null && weightExtra >= WEIGHT_JUMP) risks.push('weightJump');
    const starts = num(leader?.historicalStarts);
    const track = num(leader?.features?.trackFit);
    const distance = num(leader?.features?.distanceFit);
    const firstTrackChange = leader?.firstTimeTrack === true
      || (track === null && distance === null && starts !== null && starts > 0);
    if (firstTrackChange) risks.push('trackChange');
    if (risks.length) reasons.push(`risk:${risks.join(',')}`);
    // v346 — "Eşit Rakip": fark sıfır/negatif ya da NEAR_TIE bandındaysa lider net değildir.
    const equalRival = !(gap > NEAR_TIE);
    return {
      ok: reasons.length === 0 && !equalRival,
      reasons: equalRival ? [...reasons, 'equalRival'] : reasons,
      gap: round1(gap),
      equalRival,
      label: equalRival ? 'Eşit Rakip' : reasons.length === 0 ? 'Banko' : 'Daha net',
      risks
    };
  }

  // ---- Adim 2: etiket <-> at sayisi kilidi ----
  // Etiket yalnizca yazilan at sayisindan turetilir; boylece kart ile kupon asla celismez.
  function labelForCount(count, options = {}) {
    const value = Number(count);
    const chaos = options.chaos === true;
    const shapeKey = options.shape?.key || '';
    if (value <= 1) {
      // Tek atlı ayağın nedeni etikete yazılır: doğrulanmış banko, bütçe zorlaması veya
      // sahadaki tek at. Üçü de aynı şey değildir; "Banko ayak" yalnızca doğrulanmış olanda yazılır.
      if (options.onlyOneHorse === true) return { key: 'banko', label: 'Tek at (sahada tek)' };
      if (options.validated === false) return { key: 'banko', label: 'Tek at (bütçe)' };
      return { key: 'banko', label: 'Banko ayak (tek at)' };
    }
    if (value === 2) return { key: 'easy', label: 'Daha net ayak' };
    if (value === 3) {
      if (shapeKey === 'easy') return { key: 'easy', label: 'Daha net ayak' };
      return { key: 'hard', label: 'Zorlu ayak' };
    }
    // v330 — TEK AT YASAK AYRI ETİKET: Satış/Handikap/Maiden ayaklarındaki "tek at yasak"
    // kuralı artık "Kaos ayak" adıyla gösterilmez. Kaos yalnız GERÇEK piyasa dağınıklığıdır;
    // yasaklı ayak kendi adını taşır, böylece kart kendi kuponuyla çelişmez.
    const singleBanned = options.singleBanned === true;
    if (value === 4) {
      if (chaos) return { key: 'chaos', label: 'Kaos ayak' };
      if (singleBanned) return { key: 'banned', label: 'Tek at yasak · geniş tarama' };
      return { key: 'hard', label: 'Zorlu ayak' };
    }
    // 5+ at: "Kaos" YALNIZ havuz-göreli kaos bayrağı varsa yazılır. Önce her 5+ atlı ayak
    // koşulsuz "Kaos ayak" etiketi alıyordu; geniş bütçede neredeyse her ayak "Kaos" görünüp
    // kart kendi kuponuyla çelişiyordu. Bayrak yoksa ayak geniş bir tarama ayağıdır.
    if (chaos) return { key: 'chaos', label: 'Kaos ayak' };
    if (singleBanned) return { key: 'banned', label: 'Tek at yasak · geniş tarama' };
    return { key: 'wide', label: 'Geniş tarama (5+ at)' };
  }

  // ---- Arayuz rozetleri (kisa, sade etiketler) ----
  // Bir atin (veya ekuri biriminin) v290 kararlarini kisa rozetlere cevirir. Saf fonksiyon;
  // kart tasarimini bozmamak icin yalniz kisa etiket + ton dondurur.
  const BADGE_LABELS = Object.freeze({
    value: { label: 'Değer Bonusu', tone: 'good' },
    fakeFavorite: { label: 'Sahte Favori', tone: 'warn' },
    tempoFront: { label: 'Yüksek Tempo', tone: 'warn' },
    tempoCloser: { label: 'Tempo +', tone: 'good' }
  });
  function signalBadges(horse) {
    const meta = horse?.v290
      || (Array.isArray(horse?.members) ? horse.members.map((member) => member?.v290).find(Boolean) : null);
    const notes = Array.isArray(meta?.notes) ? meta.notes : [];
    const badges = [];
    for (const key of ['value', 'fakeFavorite', 'tempoFront', 'tempoCloser']) {
      if (notes.includes(key)) badges.push({ key, ...BADGE_LABELS[key] });
    }
    return badges;
  }
  // Kosu duzeyinde tempo: 3+ kacak/on grup varsa "Yuksek Tempo" aktif.
  function raceTempo(ranked) {
    const horses = (Array.isArray(ranked) ? ranked : [])
      .flatMap((unit) => (Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit]))
      .filter((horse) => !isScratched(horse));
    const fronts = horses.filter(isFrontRunner).length;
    return { active: fronts >= TEMPO_FRONT_THRESHOLD, fronts, closers: horses.filter(isCloser).length };
  }

  // Puan katmani: deger bonusu + sahte favori cezasi + tempo cakismasi.
  function protectRanking(race, ranked, options = {}) {
    const list = Array.isArray(ranked) ? ranked : [];
    if (options.enabled === false || !list.length) return ranked;
    const weights = options.weights && typeof options.weights === 'object' ? options.weights : scoring.BASE_WEIGHTS;

    const agfOrder = list.filter((horse) => !isScratched(horse)).map((horse, index) => ({ horse, index }))
      .sort((a, b) => (num(b.horse?.agf) ?? -1) - (num(a.horse?.agf) ?? -1) || a.index - b.index);
    const agfRankByHorse = new Map();
    agfOrder.forEach((entry, index) => agfRankByHorse.set(entry.horse, index + 1));
    const tempo = tempoClash(list);

    let changed = false;
    const adjusted = list.map((horse) => {
      if (isScratched(horse)) return horse;
      const base = num(horse?.score) ?? 50;
      const agfRank = agfRankByHorse.get(horse);
      let delta = 0;
      const notes = [];
      const fake = fakeFavoritePenalty(horse, agfRank, list);
      if (fake.penalty) { delta += fake.penalty; notes.push('fakeFavorite'); }
      const value = valueBonus(horse, agfRank, list);
      if (value.bonus) { delta += value.bonus; notes.push('value'); }
      if (tempo.active) {
        if (isFrontRunner(horse)) { delta += TEMPO_FRONT_PENALTY; notes.push('tempoFront'); }
        else if (isCloser(horse)) { delta += TEMPO_CLOSER_BONUS; notes.push('tempoCloser'); }
      }
      if (!delta) return horse;
      changed = true;
      const score = round1(clamp(base + delta, 0, 100));
      return {
        ...horse,
        score,
        adjustedScore: score,
        v290: {
          delta: round1(delta),
          notes,
          value: value.value,
          advantage: value.advantage,
          fakeFavoriteRisks: fake.risks
        }
      };
    });

    if (!changed) return list;

    // Olasilik yalnizca AKTIF atlar uzerinden hesaplanir; cikti/kosmaz atlar sona eklenir ve
    // hicbir zaman secime girmez (buildLeg de ayrica suzer).
    const activeAdjusted = adjusted.filter((horse) => !isScratched(horse));
    const scratchedHorses = adjusted.filter((horse) => isScratched(horse));
    const probabilities = scoring.theoreticalWinProbabilities(activeAdjusted, weights);
    const withShares = activeAdjusted.map((horse, index) => ({ ...horse, modelShare: probabilities[index] }));
    withShares.sort((a, b) => (num(b.score) ?? 0) - (num(a.score) ?? 0)
      || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR')
      || (num(a.number) ?? 0) - (num(b.number) ?? 0));
    const result = scratchedHorses.length ? [...withShares, ...scratchedHorses] : withShares;
    result.v290 = { version: VERSION, tempo, adjusted: activeAdjusted.filter((horse) => horse.v290).length };
    return result;
  }

  return {
    VERSION,
    BANKO_GAP,
    VALUE_THRESHOLD,
    FAKE_FAVORITE_PENALTY,
    TEMPO_FRONT_THRESHOLD,
    isMaidenRace,
    isSartliOne,
    isCrowdedHandicap,
    isFrontRunner,
    isCloser,
    isScratched,
    valueRatio,
    valueBonus,
    fakeFavoriteRisks,
    fakeFavoritePenalty,
    tempoClash,
    bankoConditions,
    labelForCount,
    signalBadges,
    raceTempo,
    BADGE_LABELS,
    protectRanking
  };
});
