// ============================================================================
// Yerli & yabancı yarış kenar koruması (izole, çekirdek dışı).
//
// AMAÇ: Bültende eksik veri (yabancı pist, boş HP/Derece/İdman) veya kısa geçmiş
// nedeniyle piyasa favorisinin kupondan düşmesini önleyen SINIRLI, deterministik
// katsayılar. Çekirdek puanlama (scoring.js), kupon dağıtımı ve 6/6 matematiği
// DEĞİŞMEZ; bu katman yalnızca nihai sıralamaya ve ayak tabanına dokunur.
//
// KURALLAR (hepsi sınırlı):
//   1. Yabancı yarış puanlama modu: pist yurt dışı ise veya atların yarısından
//      fazlasında HP/Derece/İdman boşsa HP, derece ve galop ağırlıkları sıfırlanır;
//      puan Erken Bahis (Gny), AGF, kilo ve Son 6'ya dağıtılır. En düşük Gny'li
//      iki at modelin ilk iki sırasına çekilir ve ayak tek ata indirilemez.
//   2. Eküri birleşik gücü: aynı `couplingGroup` içindeki atların AGF'si toplanır;
//      birleşik AGF'ye göre sınırlı ek güç uygulanır (her iki üyeye).
//   3. Kazanma alışkanlığı: Son 6 içinde en az iki `1` olan ata sınırlı bonus;
//      bu at ayakta ilk iki sıradaysa ayak tek ata indirilemez.
//   4. Tek yarışlı ağır favori freni: 1-2 startlı (Son 6'da 1-2 rakam) ama
//      AGF >= %35 olan atın ayağı TEK geçilmez; en az 3 seçim tabanı istenir.
//   5. Maiden/KGS pedigri koruması: Maiden/2 yaş + KGS >= 100 veya az startlı
//      tayda ağır dinlenme cezası kaldırılır ve güçlü pedigri sınırlı bonus alır.
//   7. İdman jokeyi = yarış jokeyi: Galop/Sprint idmanını bizzat yarış jokeyi yaptıysa
//      sınırlı bonus (Maiden/Şartlı 1'de 4, diğerlerinde 2-3 puan).
//
// KURAL 2 (depo) uyumu: `enabled:false` iken çıktı girdiyle bayt-eşittir. Hata
// durumunda çağıran `RaceErrorBoundary.guard` ile girdiyi aynen kullanır.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../scoring'), require('./start-experience'), require('./ekuri'), require('./data-fallback'), require('./race-class-dynamics'));
  } else {
    root.RaceEdgeProtection = factory(root.RaceScoring, root.RaceStartExperience, root.RaceEkuri, root.RaceDataFallback, root.RaceClassDynamics);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (scoring, startExperience, ekuri, dataFallback, classDynamics) {
  const PROTECTION_VERSION = 'race-edge-1.3.0';

  const TR_COUNTRY = /^(?:tr|turkiye|turkey)$/;
  // v292: yabancı kartta "40 maddelik motor"un tamamı BYPASS edilir. Yalnız kanıtlanmış dört
  // sinyal kalır: AGF + Ganyan (market), Son 6 (form), jokey/antrenör (jockeyFit) — artı her
  // kartta bulunan somut sıklet (weightFit) ve varsa s20. Pedigri/dozaj/sınıf/pist/mesafe/rakip/
  // hava/takı/dinlenme/kulvar/at-jokey ağırlıkları sıfırlanır (o kartlarda veri de yok).
  const FOREIGN_REMOVED_WEIGHTS = [
    'rating', 'timeFit', 'workoutFit', 'speed', 'pedigree', 'dosageDistanceFit', 'groupFit',
    'classHistory', 'venueFit', 'trackFit', 'distanceFit', 'rivalFit', 'weatherFit', 'restFit',
    'tackFit', 'drawFit', 'jockeyPairFit', 'marketMovementFit'
  ];
  const FOREIGN_REDISTRIBUTION = [['market', 0.5], ['form', 0.22], ['jockeyFit', 0.18], ['weightFit', 0.1], ['s20Fit', 0.1]];
  // Yerli maiden/şartlı ve HP+derece boş: ağırlık galop (idman) + pedigri/orijin + AGF'ye kayar.
  const MAIDEN_REDISTRIBUTION = [['market', 0.4], ['form', 0.15], ['workoutFit', 0.2], ['pedigree', 0.15], ['jockeyFit', 0.1]];
  const FOREIGN_MARKET_FLOOR = 2;
  const THIN_DATA_SHARE = 0.5;
  const MIN_FIELD_FOR_MODE = 3;
  const EKU_COMBINED_AGF_TIERS = [[25, 3.5], [20, 2.5], [15, 1.5]];
  // Birleşik AGF'si %15 ve üzeri olan resmî eküri, kupon koruma havuzuna alınır: model #1'in
  // hemen arkasına taşınır (YD morning-line ile aynı mekanizma), böylece 2 atlık tabanda
  // bile kapsanır. Bu, "toplam gücün kupona girmesi" şartının tek sözleşmesidir.
  const EKU_MUST_INCLUDE_AGF = 15;
  const WIN_HABIT_MIN = 2;
  const WIN_HABIT_TIERS = [[3, 3.5], [2, 2.5]];
  const HEAVY_FAV_AGF = 35;
  const HEAVY_FAV_MAX_STARTS = 2;
  const HEAVY_FAV_MIN_PICKS = 3;
  const MAIDEN_KGS_DAYS = 100;
  const MAIDEN_THIN_STARTS = 2;
  const PEDIGREE_BONUS_MAX = 3;
  // YAN SİNYAL TAVANI (v307): çekirdek sıralama 1.349 gerçek yarışta kalibre edildi. Yan
  // sinyaller (eküri birleşik AGF, kazanma alışkanlığı, idman-jokey uyumu, Nick/anne hattı,
  // maiden pedigri) bir atın puanını toplamda en fazla ±4,0 puan oynatabilir. Aksi hâlde
  // bonuslar çekirdek sıralamayı ezebiliyordu (eski tavan 8 puandı).
  const MAX_SIDE_DELTA = 4;
  const MAX_BONUS = MAX_SIDE_DELTA;
  // İdman jokeyi = yarış jokeyi eşleşmesi: Maiden/Şartlı 1'de ana sinyal, diğerlerinde destek.
  const JOCKEY_WORKOUT_CAP = Object.freeze({ primary: 4, secondary: 3, default: 2 });

  // v318 — 10 uzman robotluk otonom ordu. Yalnız bayrak açıkken ve modül yüklüyken devreye
  // girer; aksi hâlde v314 davranışı (yalnız ±4 çekirdek yan sinyal) aynen korunur.
  function raceBotsMaster() {
    if (typeof globalThis === 'undefined' || globalThis.RACE_BOTS_ENABLED !== true) return null;
    if (globalThis.RaceAutonomousMesh) return globalThis.RaceAutonomousMesh;
    if (typeof require === 'function') {
      try { return require('./autonomous-mesh/orchestrator'); } catch { return null; }
    }
    return null;
  }

  function fold(value) {
    return String(value ?? '')
      .toLocaleLowerCase('tr-TR')
      .replace(/ı/g, 'i')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ş/g, 's')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c');
  }

  function number(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(String(value).replace('%', '').replace(',', '.').trim());
    return Number.isFinite(parsed) ? parsed : null;
  }

  // Bülten yaşı "3y a e" / "2y" gibi metin de olabilir; yalnızca ilk sayı okunur.
  function ageOf(horse) {
    const direct = number(horse?.age);
    if (direct !== null) return direct;
    const match = String(horse?.age ?? '').match(/\d{1,2}/);
    return match ? Number(match[0]) : null;
  }

  function text(value) {
    return String(value ?? '').trim();
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function formOf(horse) {
    return text(horse?.form ?? horse?.last6);
  }

  function startsOf(horse) {
    const career = startExperience?.careerStarts?.(formOf(horse));
    if (career && career.known) return career.starts;
    return null;
  }

  function winCount(horse) {
    return (formOf(horse).match(/1/g) || []).length;
  }

  function hasHp(horse) {
    const hp = number(horse?.hp ?? horse?.handicapPoints);
    return hp !== null && hp > 0;
  }

  function hasTimedData(horse) {
    if (text(horse?.bestTime)) return true;
    if (text(horse?.workoutTime)) return true;
    const pace = number(horse?.timePace);
    if (pace !== null && pace > 0) return true;
    const workout = number(horse?.workoutFit ?? horse?.speed ?? horse?.basicSpeed ?? horse?.speedRating);
    return workout !== null;
  }

  function isDataThin(horse) {
    return !hasHp(horse) && !hasTimedData(horse);
  }

  function isForeignRace(race) {
    const code = text(race?.countryCode || race?.country);
    if (!code) return false;
    return !TR_COUNTRY.test(fold(code).replace(/[^a-z]/g, ''));
  }

  function hasMarketData(ranked) {
    return ranked.some((horse) => (number(horse?.odds) ?? 0) > 0 || (number(horse?.agf) ?? 0) > 0);
  }

  // Kural 1: yabancı pist, yabancı para birimi ya da alanın yarısından fazlasında
  // HP/Derece/İdman yok. v291: para birimi ($/£/€) de yabancı sayılır, çünkü pist satırı
  // kopyalanmamış yabancı kartlarda ülke kodu boş kalabiliyor ve HP dolu olsa bile derece/
  // idman eksikliği modeli sıfır puan üzerinden eleme yapmaya zorluyordu.
  function isForeignScoringMode(race, ranked, options = {}) {
    const list = Array.isArray(ranked) ? ranked : [];
    if (!list.length) return false;
    if (!hasMarketData(list)) return false;
    if (options.foreign === true) return true;
    if (dataFallback && typeof dataFallback.isThinRace === 'function') {
      return dataFallback.isThinRace(race, list);
    }
    if (isForeignRace(race)) return true;
    if (list.length < MIN_FIELD_FOR_MODE) return false;
    const thin = list.filter(isDataThin).length;
    return thin / list.length >= THIN_DATA_SHARE;
  }

  // HP/derece/galop ağırlıklarını sıfırlar, kütleyi AGF+Ganyan (market), Son 6 (form),
  // jokey/antrenör (jockeyFit) ve kilo/s20'ye dağıtır. s20 bültende yoksa payı diğer
  // alıcılara oransal olarak aktarılır. Kaynak ağırlık toplamı korunur.
  function foreignWeights(weights, options = {}) {
    const source = weights && typeof weights === 'object' ? weights : scoring.BASE_WEIGHTS;
    const next = { ...source };
    let mass = 0;
    for (const key of FOREIGN_REMOVED_WEIGHTS) {
      const value = Math.max(0, Number(next[key]) || 0);
      mass += value;
      next[key] = 0;
    }
    if (mass <= 0) return next;
    const hasS20 = options.hasS20 !== false;
    const recipe = options.profile === 'maiden' ? MAIDEN_REDISTRIBUTION : FOREIGN_REDISTRIBUTION;
    const recipients = recipe
      .filter(([key]) => Number.isFinite(Number(next[key])))
      .filter(([key]) => hasS20 || key !== 's20Fit');
    if (!recipients.length) {
      next.market = Math.max(Number(next.market) || 0, mass);
      return next;
    }
    const recipientMass = recipients.reduce((sum, [, share]) => sum + share, 0) || 1;
    for (const [key, share] of recipients) {
      next[key] = (Number(next[key]) || 0) + mass * (share / recipientMass);
    }
    return next;
  }

  function scoreWith(features, weights, marketAgreement) {
    return scoring.weightedFeatureScore(features, weights, weights, marketAgreement).score;
  }

  function ekuriGroups(list) {
    const groups = new Map();
    for (const horse of list) {
      const key = text(horse?.couplingGroup).toLocaleUpperCase('tr-TR').replace(/[^A-Z0-9]/g, '');
      if (!key) continue;
      const members = groups.get(key) || [];
      members.push(horse);
      groups.set(key, members);
    }
    return groups;
  }

  function ekuriBonus(combinedAgf) {
    for (const [threshold, bonus] of EKU_COMBINED_AGF_TIERS) {
      if (combinedAgf >= threshold) return bonus;
    }
    return 0;
  }

  function winHabitBonus(wins) {
    for (const [threshold, bonus] of WIN_HABIT_TIERS) {
      if (wins >= threshold) return bonus;
    }
    return 0;
  }

  function horseKey(horse) {
    const number = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
    const name = fold(horse?.name || '');
    return Number.isSafeInteger(number) && number > 0 ? `no:${number}|${name}` : `name:${name}`;
  }

  function rawHorseMap(race) {
    const map = new Map();
    for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
      map.set(horseKey(horse), horse);
      const name = fold(horse?.name || '');
      if (name) map.set(`name:${name}`, horse);
    }
    return map;
  }

  function jockeyWorkoutBonus(race, raw) {
    if (!raw || raw.jockeyWorkoutMatch !== true) return null;
    if (classDynamics && typeof classDynamics.jockeyWorkoutBonus === 'function') {
      const result = classDynamics.jockeyWorkoutBonus(race, raw);
      if (result) return result;
    }
    const type = fold(raw.workoutType || raw.jockeyWorkoutType || '');
    if (!/galop|gallop|sprint/.test(type)) return null;
    const profile = isMaidenOrYoung(race, raw) ? 'primary' : String(raw.bestTime ?? '').trim() ? 'default' : 'secondary';
    const age = number(raw.workoutRecencyDays);
    const recency = age === null ? 0.8 : age <= 14 ? 1 : age <= 30 ? 0.85 : age <= 60 ? 0.7 : 0.55;
    const typeFactor = /sprint/.test(type) ? 0.9 : 1;
    const points = round1(JOCKEY_WORKOUT_CAP[profile] * recency * typeFactor);
    return {
      points,
      profile,
      jockey: text(raw.jockey) || text(raw.workoutJockey),
      workoutJockey: text(raw.workoutJockey),
      type: text(raw.workoutType || raw.jockeyWorkoutType),
      distance: number(raw.workoutDistance),
      time: text(raw.workoutTime),
      date: text(raw.workoutDate),
      recencyDays: age
    };
  }

  function raceText(race) {
    return [
      race?.type,
      race?.raceType,
      race?.raceType?.label,
      race?.raceType?.key,
      race?.raceTypeCategory,
      race?.raceCategory,
      race?.title,
      race?.name
    ].filter((value) => typeof value === 'string').join(' ');
  }

  function isMaidenOrYoung(race, horse) {
    const folded = fold(raceText(race));
    if (/maiden|bakire/.test(folded) || /\bsartli\s*1\b/.test(folded)) return true;
    return ageOf(horse) === 2;
  }

  function compareHorses(a, b) {
    const share = (Number(b?.modelShare) || 0) - (Number(a?.modelShare) || 0);
    if (Math.abs(share) > 1e-12) return share;
    const agf = (Number(b?.agf) || 0) - (Number(a?.agf) || 0);
    if (agf) return agf;
    const name = String(a?.name || '').localeCompare(String(b?.name || ''), 'tr-TR');
    if (name) return name;
    return Number(a?.number || Number.MAX_SAFE_INTEGER) - Number(b?.number || Number.MAX_SAFE_INTEGER);
  }

  // Ana giriş: at sıralamasını sınırlı kenar katsayılarıyla yeniden puanlar.
  // Girdi dizisi DEĞİŞTİRİLMEZ; yeni dizi döner. `enabled:false` → aynı dizi.
  // v307 — TOPLAM YAN SİNYAL TAVANI. Çekirdek sıralama 1.349 gerçek yarışta kalibre edildi.
  // Yan katmanlar (maiden koruması, kenar koruması, v290 değer/sahte favori/tempo, soy sinyalleri,
  // idman-jokey uyumu) tek tek sınırlı olsa da ÜST ÜSTE binince çekirdeği ezebiliyordu. Bu fonksiyon
  // her atın puanını ÇEKİRDEK puana göre en fazla ±MAX_SIDE_DELTA'ya çeker ve modelShare'i aynı
  // olasılık fonksiyonuyla yeniden hesaplar. `coreScores` verilmezse girdi aynen döner (no-op).
  function capSideSignals(ranked, coreScores, options = {}) {
    const list = Array.isArray(ranked) ? ranked : [];
    if (!list.length || !coreScores) return ranked;
    const map = new Map();
    if (Array.isArray(coreScores)) {
      coreScores.forEach((entry) => {
        if (!entry || typeof entry !== 'object') return;
        const no = Number(entry.number ?? entry.no);
        const score = Number(entry.score);
        if (Number.isFinite(no) && Number.isFinite(score)) map.set(no, score);
      });
    } else if (typeof coreScores === 'object') {
      Object.entries(coreScores).forEach(([key, value]) => {
        const no = Number(key);
        const score = Number(value);
        if (Number.isFinite(no) && Number.isFinite(score)) map.set(no, score);
      });
    }
    if (!map.size) return ranked;
    let changed = false;
    const adjusted = list.map((horse) => {
      const core = map.get(Number(horse?.number));
      if (!Number.isFinite(core)) return horse;
      const score = Number(horse?.score);
      if (!Number.isFinite(score)) return horse;
      // v322.0: botCap > 4 istisnası KALDIRILDI. Tüm yan sinyaller (mesh dahil) gerçek
      // ±MAX_SIDE_DELTA kırmızı çizgisine kilitlidir; istenen tavan yalnız rapora yazılır.
      const botCap = Number(horse?.botSideCap);
      const requested = Number.isFinite(botCap) ? botCap : MAX_SIDE_DELTA;
      const limit = MAX_SIDE_DELTA;
      // v330 — VERİ EKSİK (yabancı) MODU bir YAN SİNYAL değil, o koşunun MODELİDİR: ağırlıklar
      // AGF/Ganyan/Son 6/jokey/sıklet/s20'ye kaydırılmıştır. ±4 tavanı bu profili kırpınca PUAN
      // 55.3 kalırken pay 0.215 oluyordu (kart kendi puanıyla çelişiyor) ve piyasa favorisi
      // kupon sırasında düşüyordu. Yabancı modda çekirdek referansı uygulanmaz; PUAN ve pay
      // aynı tek kaynaktan gelir. Çapa puanı yine korunur.
      const isModelProfile = horse?.foreignScoringMode === true;
      const delta = isModelProfile ? 0 : Math.max(-limit, Math.min(limit, score - core));
      let capped = Math.max(0, Math.min(100, round1(isModelProfile ? score : core + delta)));
      // v330 — AGF İLK-2 ÇAPASI bir yan sinyal DEĞİLDİR: ±4 tavanı onu silerse piyasa favorisi
      // hem PUAN'da hem kupon sırasında düşer (Tampa 96 TL vakası). Çapa puanı korunur; büyüklüğü
      // zaten sahanın en yüksek puanı + 0.2 ile sınırlıdır, deterministiktir.
      const protection = horse?.edgeProtection || {};
      const anchorScore = protection.agfAnchor === true ? Number(protection.finalScore) : NaN;
      if (Number.isFinite(anchorScore)) capped = Math.max(capped, Math.max(0, Math.min(100, round1(anchorScore))));
      if (isModelProfile) protection.modelProfile = true;
      const sideDelta = round1(capped - core);
      if (Math.abs(capped - score) > 1e-9) changed = true;
      return {
        ...horse,
        score: capped,
        edgeProtection: { ...protection, coreScore: round1(core), sideDelta, requestedSideCap: requested, cappedAt: limit }
      };
    });
    if (!changed) return ranked;
    const weights = options.weights && typeof options.weights === 'object' ? options.weights : scoring.BASE_WEIGHTS;
    const probabilities = scoring.theoreticalWinProbabilities(adjusted, weights);
    const next = adjusted.map((horse, index) => ({ ...horse, modelShare: probabilities[index] }));
    next.sort(compareHorses);
    return next;
  }

  function protectRanking(race, ranked, options = {}) {
    const list = Array.isArray(ranked) ? ranked : [];
    if (options.enabled === false || !list.length) return ranked;
    const weights = options.weights && typeof options.weights === 'object' ? options.weights : scoring.BASE_WEIGHTS;
    const foreignMode = isForeignScoringMode(race, list, options);
    const thinData = foreignMode;
    const dataCoverage = dataFallback && typeof dataFallback.coverage === 'function'
      ? dataFallback.coverage(race, list)
      : null;
    // 'maiden' = yerli maiden/şartlı + HP/derece boş → galop + pedigri + AGF profili.
    // 'foreign' = yabancı/veri eksik kart → yalnız dört temel sinyal.
    const thinProfile = foreignMode
      ? (dataFallback && typeof dataFallback.profileFor === 'function' ? dataFallback.profileFor(race, list) : 'foreign')
      : 'none';
    const scoringWeights = foreignMode
      ? foreignWeights(weights, {
        hasS20: !dataCoverage || dataCoverage.missingShares.s20 < 1,
        profile: thinProfile === 'maiden' ? 'maiden' : 'foreign'
      })
      : weights;
    const groups = ekuriGroups(list);
    const combinedAgfByGroup = new Map();
    for (const [key, members] of groups) {
      if (members.length < 2) continue;
      const total = members.reduce((sum, horse) => sum + (number(horse?.agf) ?? 0), 0);
      combinedAgfByGroup.set(key, total);
    }
    const info = {
      foreignMode,
      thinData,
      thinProfile,
      anchoredAgf: 0,
      foreignFloor: 0,
      ekuriBonus: 0,
      ekuriMustInclude: 0,
      winHabit: 0,
      maidenGuard: 0,
      jockeyWorkout: 0,
      pedigreeSignals: 0,
      heavyFavouriteBrake: false
    };

    const rawByKey = rawHorseMap(race);
    let changed = false;
    let adjusted = list.map((horse, index) => {
      const features = horse?.features && typeof horse.features === 'object' ? horse.features : {};
      const originalScore = number(horse?.score) ?? 50;
      const protection = { applied: [] };
      let score = originalScore;
      let bonus = 0;

      // Kural 1: eksik veri varsa çekirdek ağırlıklar yerine Gny/AGF/kilo/form ağırlığı.
      if (foreignMode) {
        const reweighted = scoreWith(features, scoringWeights, horse?.marketAgreement);
        if (Number.isFinite(reweighted)) {
          score = reweighted;
          protection.foreignScore = round1(reweighted);
          protection.applied.push('foreignMode');
        }
      }

      // Kural 2: eküri birleşik AGF gücü.
      const groupKey = text(horse?.couplingGroup).toLocaleUpperCase('tr-TR').replace(/[^A-Z0-9]/g, '');
      const combinedAgf = groupKey ? combinedAgfByGroup.get(groupKey) : null;
      if (combinedAgf !== undefined && combinedAgf !== null) {
        const bonusValue = ekuriBonus(combinedAgf);
        if (bonusValue > 0) {
          bonus += bonusValue;
          protection.combinedAgf = round1(combinedAgf);
          protection.ekuriBonus = bonusValue;
          protection.applied.push('ekuriCombinedAgf');
          info.ekuriBonus += 1;
          if (combinedAgf >= EKU_MUST_INCLUDE_AGF) {
            protection.ekuriMustInclude = true;
            info.ekuriMustInclude += 1;
          }
        }
      }

      // Kural 3: kazanma alışkanlığı.
      const wins = winCount(horse);
      if (wins > 0) protection.winHabitWins = wins;
      const habitBonus = winHabitBonus(wins);
      if (habitBonus > 0) {
        bonus += habitBonus;
        protection.winHabitBonus = habitBonus;
        protection.label = protection.label || 'Kazanma Alışkanlığı';
        protection.applied.push('winHabit');
        info.winHabit += 1;
      }

      // Kural 7 (v304): İdman jokeyi = yarış jokeyi. Yalnız Galop/Sprint idmanında ve
      // eşleşme kesinleştiğinde sınırlı katkı; Maiden/Şartlı 1'de tavan 4, diğerlerinde 2-3.
      const raw = rawByKey.get(horseKey(horse)) || rawByKey.get(`name:${fold(horse?.name || '')}`);
      const jockeyWorkout = jockeyWorkoutBonus(race, raw);
      if (jockeyWorkout) {
        bonus += jockeyWorkout.points;
        protection.jockeyWorkoutBonus = jockeyWorkout.points;
        protection.jockeyWorkoutMatch = true;
        protection.workoutJockey = jockeyWorkout.workoutJockey;
        protection.workoutType = jockeyWorkout.type;
        protection.workoutDistance = jockeyWorkout.distance;
        protection.workoutTime = jockeyWorkout.time;
        protection.workoutDate = jockeyWorkout.date;
        protection.label = protection.label || 'İdman-Jokey Uyumu';
        protection.applied.push('jockeyWorkout');
        info.jockeyWorkout += 1;
      }

      // v305: arşivden sızdırmaz Nick / anne hattı / sıcak aygır sinyalleri. Puan yalnız
      // gerçek örneklem varsa eklenir; hiçbir bayrak tek atı zorlamaz (yapay banko yok).
      const pedigreeSignals = horse?.pedigreeSignals;
      if (pedigreeSignals && Number(pedigreeSignals.points) > 0) {
        bonus += Number(pedigreeSignals.points);
        protection.pedigreeSignals = pedigreeSignals;
        protection.label = protection.label || 'Soy Hattı Sinyali';
        protection.applied.push('pedigreeSignals');
        info.pedigreeSignals += 1;
      }

      // Kural 5: Maiden/2 yaş + uzun ara veya az start → dinlenme cezasını kaldır,
      // güçlü pedigriyi sınırlı ödüllendir. Arşiv Nick/anne kanıtı varsa aynı pedigri
      // bilgisini ikinci kez puanlamamak için bu kol atlanır.
      const hasArchivePedigree = Boolean(pedigreeSignals?.nick || pedigreeSignals?.dam);
      if (!hasArchivePedigree && isMaidenOrYoung(race, horse)) {
        const days = number(horse?.daysSinceLastRace ?? horse?.restDays ?? horse?.kgs);
        const starts = startsOf(horse);
        const thin = starts === null || starts <= MAIDEN_THIN_STARTS;
        const longRest = days !== null && days >= MAIDEN_KGS_DAYS;
        // v292: dinlenme cezasını silme kolu kaldırıldı (restFit ağırlığı 0; hazır at ceza almıyor).
        // Bu ayakta korunan tek maiden etkisi sınırlı pedigri bonusu.
        if (thin || longRest) {
          const pedigree = number(features.pedigree);
          if (pedigree !== null) {
            const pedigreeBonus = Math.max(0, Math.min(1, (pedigree - 50) / 25)) * PEDIGREE_BONUS_MAX;
            if (pedigreeBonus > 0.5) {
              bonus += pedigreeBonus;
              protection.pedigreeBonus = round1(pedigreeBonus);
              protection.applied.push('maidenPedigree');
              info.maidenGuard += 1;
            }
          }
        }
      }

      if (bonus > 0) {
        const applied = Math.min(MAX_SIDE_DELTA, bonus);
        score += applied;
        protection.bonus = round1(applied);
        protection.sideDelta = round1(applied);
      } else if (bonus < 0) {
        const applied = Math.max(-MAX_SIDE_DELTA, bonus);
        score += applied;
        protection.bonus = round1(applied);
        protection.sideDelta = round1(applied);
      }
      // Yabancı/veri eksik modda puan çekirdek ağırlıklarla değil mod ağırlıklarıyla yeniden
      // hesaplanır; bu bir "yan sinyal" değil ayrı bir moddur. Yerli kartta toplam yan etki
      // yukarıdaki ±4,0 tavanını asla aşmaz.
      if (!foreignMode) {
        const delta = Math.max(-MAX_SIDE_DELTA, Math.min(MAX_SIDE_DELTA, score - originalScore));
        score = originalScore + delta;
        protection.sideDelta = round1(delta);
      }

      const finalScore = Math.max(0, Math.min(100, round1(score)));
      if (Math.abs(finalScore - originalScore) > 1e-9) changed = true;
      protection.originalScore = round1(originalScore);
      protection.finalScore = finalScore;
      protection.originalRank = index + 1;
      return {
        ...horse,
        score: finalScore,
        adjustedScore: finalScore,
        edgeProtection: protection,
        edgeProtectionLabel: protection.label || null,
        pedigreeSignals: pedigreeSignals || horse?.pedigreeSignals || null,
        ...(jockeyWorkout ? {
          jockeyWorkoutMatch: true,
          workoutJockey: jockeyWorkout.workoutJockey,
          workoutType: jockeyWorkout.type,
          workoutDistance: jockeyWorkout.distance,
          workoutTime: jockeyWorkout.time,
          workoutDate: jockeyWorkout.date,
          workoutRecencyDays: jockeyWorkout.recencyDays,
          workoutFit: raw?.workoutFit ?? null,
          workoutSpeedIndex: raw?.workoutSpeedIndex ?? null,
          workoutBestSpeed: raw?.workoutBestSpeed ?? null,
          workoutComparable: raw?.workoutComparable === true,
          workoutSource: raw?.workoutSource || '',
          workoutDetail: raw?.workoutDetail || null
        } : {}),
        ...(protection.ekuriMustInclude === true || horse?.mustInclude === true ? { mustInclude: true } : {}),
        foreignScoringMode: foreignMode || horse?.foreignScoringMode === true
      };
    });

    // Kural 1 taban (v291): AGF ilk 2 atı modelin ilk iki sırasına çekilir. Yalnızca gerçekten
    // ilk iki dışında kalmışlar uygulanır; aksi hâlde sıralama korunur. Böylece derece/idman
    // eksikliği yüzünden düşük puan alan piyasa favorileri (ör. AGF %26 ve %25) kupona girer.
    if (foreignMode) {
      const anchored = dataFallback && typeof dataFallback.anchorAgfTop === 'function'
        ? dataFallback.anchorAgfTop(adjusted, FOREIGN_MARKET_FLOOR)
        : { ranked: adjusted, anchored: [] };
      if (anchored.anchored.length) {
        adjusted = anchored.ranked;
        anchored.anchored.forEach((horseNumber) => {
          const entry = adjusted.find((candidate) => Number(candidate?.number) === Number(horseNumber));
          if (!entry) return;
          entry.edgeProtection = { ...entry.edgeProtection, marketFloor: entry.score, agfAnchor: true };
          entry.edgeProtection.applied = [...(entry.edgeProtection.applied || []), 'agfTopAnchor'];
          entry.edgeProtectionLabel = entry.edgeProtectionLabel || 'AGF ilk-2 koruması';
        });
        info.anchoredAgf = anchored.anchored.length;
        info.foreignFloor = anchored.anchored.length;
        changed = true;
      }
    }

    const scored = changed
      ? (() => {
        const probabilities = scoring.theoreticalWinProbabilities(adjusted, scoringWeights);
        let next = adjusted.map((horse, index) => ({ ...horse, modelShare: probabilities[index] }));
        // AGF çapası paylara da yansır: çapalanan atların olasılığı ilk-2 payının hemen üstüne
        // çekilir (kalan paylar oransal küçülür). Böylece hem kart sırası hem kupon sırası aynı.
        if (info.anchoredAgf && dataFallback && typeof dataFallback.anchorShares === 'function') {
          const anchoredNumbers = next.filter((horse) => horse.edgeProtection?.agfAnchor).map((horse) => horse.number);
          next = dataFallback.anchorShares(next, anchoredNumbers);
        }
        next.sort(compareHorses);
        return next;
      })()
      : adjusted.slice();
    scored.edgeProtection = {
      version: PROTECTION_VERSION,
      foreignMode,
      thinData: info.thinData,
      anchoredAgf: info.anchoredAgf,
      foreignFloor: info.foreignFloor,
      ekuriBonus: info.ekuriBonus,
      ekuriMustInclude: info.ekuriMustInclude,
      winHabit: info.winHabit,
      maidenGuard: info.maidenGuard,
      jockeyWorkout: info.jockeyWorkout,
      pedigreeSignals: info.pedigreeSignals,
      labels: describe(info)
    };
    // v316 — Uzman alt-robot katmanı. try/catch orkestratörün içindedir; hata hâlinde
    // girdiyi AYNI referansla döndürür, yani çekirdek scoring.js sıralaması korunur.
    const master = raceBotsMaster();
    if (master && typeof master.apply === 'function') {
      const botRanked = master.apply(race, scored, { weights: scoringWeights, omni: Boolean(globalThis.RACE_OMNI_PASTE_ACTIVE) });
      if (Array.isArray(botRanked)) {
        botRanked.edgeProtection = scored.edgeProtection;
        return botRanked;
      }
    }
    return scored;
  }

  function describe(info) {
    const labels = [];
    if (info.thinData && info.thinProfile === 'maiden') {
      labels.push('Maiden veri koruması: HP/derece boş, puan galop + pedigri + AGF ağırlıklı');
    } else if (info.thinData) {
      labels.push('Veri eksik modu: yalnız AGF + Ganyan + Son 6 + jokey/antrenör + sıklet (diğer ölçütler kapatıldı)');
    } else if (info.foreignMode) labels.push('Yabancı yarış puanlama modu (Gny/AGF/kilo/form)');
    if (info.anchoredAgf) labels.push(`AGF ilk ${info.anchoredAgf} atı model sıralamasının ilk basamaklarına çekildi (veri eksikliği elemesi engellendi)`);
    if (info.ekuriBonus) labels.push(`${info.ekuriBonus} at birleşik eküri AGF bonusu`);
    if (info.ekuriMustInclude) labels.push(`${info.ekuriMustInclude} eküri kupon koruma havuzunda`);
    if (info.winHabit) labels.push(`${info.winHabit} at kazanma alışkanlığı bonusu`);
    if (info.maidenGuard) labels.push(`${info.maidenGuard} tay pedigri/dinlenme koruması`);
    if (info.jockeyWorkout) labels.push(`${info.jockeyWorkout} at idman-jokey uyumu bonusu`);
    if (info.pedigreeSignals) labels.push(`${info.pedigreeSignals} at Nick / anne hattı / sıcak aygır sinyali`);
    return labels;
  }

  function isHeavyInexperiencedFavourite(unit) {
    const agf = number(unit?.agf);
    if (agf === null || agf < HEAVY_FAV_AGF) return false;
    const starts = startsOf(unit);
    return starts !== null && starts >= 1 && starts <= HEAVY_FAV_MAX_STARTS;
  }

  // Kural 6: eküri tekilleştirme. Bir ayakta aynı eküri grubundan yalnızca en yüksek
  // puanlı birim kupona girer; gruptaki diğer birim(ler) atlanır ve yerlerine sıradaki
  // farklı at(lar) geçer. `selectionUnits` resmî eküriyi zaten tek birime indirir; bu
  // kilit, birim birleştirmesinin atlandığı her yolda (ham at listesi, yeni çağıran,
  // gelecekteki regresyon) kuralı garanti eder.
  function groupKeyOf(unit) {
    const normalize = typeof ekuri?.normalizeGroup === 'function'
      ? ekuri.normalizeGroup
      : (value) => String(value || '').toLocaleUpperCase('tr-TR').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]/g, '');
    const candidates = [unit?.couplingGroup];
    if (Array.isArray(unit?.members)) {
      for (const member of unit.members) candidates.push(member?.couplingGroup);
    }
    for (const value of candidates) {
      const key = normalize(value);
      if (key) return key;
    }
    return '';
  }

  // `(Koşmaz)` at kupona giremez: ne grubun temsilcisi olur ne de tek başına seçilir.
  function isScratched(unit) {
    return unit?.scratched === true || unit?.runs === false;
  }

  // Eküri biriminin koşan temsilcisi: birleşik birimde en güçlü at `(Koşmaz)` ise
  // grubun koşan en yüksek puanlı üyesi temsilci olur (puan/pay yeniden hesaplanır).
  function activeRepresentative(unit) {
    const members = Array.isArray(unit?.members) && unit.members.length ? unit.members : null;
    if (!members) return isScratched(unit) ? null : unit;
    const active = members.filter((member) => !isScratched(member));
    if (!active.length) return null;
    if (active.length === members.length && !isScratched(unit)) return unit;
    const ordered = [...active].sort((a, b) => (Number(b?.score) || 0) - (Number(a?.score) || 0)
      || (Number(b?.modelShare) || 0) - (Number(a?.modelShare) || 0));
    const strongest = ordered[0];
    const modelShare = ordered.reduce((total, member) => total + (Number(member?.modelShare) || 0), 0);
    const weightedScore = modelShare
      ? ordered.reduce((total, member) => total + (Number(member?.score) || 0) * (Number(member?.modelShare) || 0), 0) / modelShare
      : Number(strongest?.score) || 0;
    return {
      ...unit,
      ...strongest,
      score: weightedScore,
      modelShare,
      members: ordered,
      isCoupled: ordered.length > 1,
      scratched: false,
      ekuriScratchedMembers: members.filter(isScratched).map((member) => Number(member?.number) || null)
    };
  }

  function dedupeUnits(units, options = {}) {
    const list = Array.isArray(units) ? units : [];
    if (options.enabled === false) return { units: list, skipped: [], groups: 0 };
    const seen = new Set();
    const kept = [];
    const skipped = [];
    for (const unit of list) {
      const key = groupKeyOf(unit);
      if (!key) {
        kept.push(unit);
        continue;
      }
      if (seen.has(key)) {
        skipped.push({ ...unit, dedupeReason: isScratched(unit) ? 'scratched' : 'duplicate-group' });
        continue;
      }
      const representative = activeRepresentative(unit);
      if (!representative) {
        skipped.push({ ...unit, dedupeReason: 'scratched' });
        continue;
      }
      if (representative !== unit) {
        skipped.push({ ...unit, dedupeReason: 'scratched-representative' });
      }
      seen.add(key);
      kept.push(representative);
    }
    return { units: kept, skipped, groups: seen.size };
  }

  function describeDedupe(dedupe) {
    if (!dedupe?.skipped?.length) return null;
    return {
      active: true,
      groups: dedupe.groups,
      skipped: dedupe.skipped.map((unit) => ({
        number: Number(unit?.number) || null,
        name: unit?.name || '',
        group: unit?.couplingGroup || '',
        reason: unit?.dedupeReason || 'duplicate-group'
      }))
    };
  }

  // Kupon ayağı: Kural 1 (yabancı modda banko yok), Kural 3 (ilk iki sıradaki
  // kazanma alışkanlığı atı korunur), Kural 4 (1-2 startlı ağır favoride
  // en az 3 seçim tabanı) ve Kural 6 (eküri tekilleştirme) uygulanır.
  function protectLeg(race, leg, options = {}) {
    if (options.enabled === false) return leg;
    if (!leg || typeof leg !== 'object') return leg;
    const baseRanked = Array.isArray(leg.ranked) ? leg.ranked : [];
    if (!baseRanked.length) return leg;
    const dedupe = dedupeUnits(baseRanked, options);
    const ranked = dedupe.units;
    const dedupeInfo = describeDedupe(dedupe);
    const foreignMode = isForeignScoringMode(race || leg.race || {}, ranked, options)
      || ranked.some((unit) => unit?.foreignScoringMode === true);
    const thinData = foreignMode;
    const heavyIndex = ranked.findIndex(isHeavyInexperiencedFavourite);
    const habitUnit = ranked.slice(0, 2).find((unit) => winCount(unit) >= WIN_HABIT_MIN) || null;
    const profile = thinData && dataFallback && typeof dataFallback.legProfile === 'function'
      ? dataFallback.legProfile(race || leg.race || {}, ranked)
      : { bankoCandidate: false, riskLeg: false, reason: '' };
    const flags = {};
    if (foreignMode) {
      flags.foreignScoringMode = true;
      flags.noSingle = true;
    }
    if (thinData) {
      flags.thinDataMode = true;
      flags.noSingle = true;
      const thinProfile = dataFallback && typeof dataFallback.profileFor === 'function'
        ? dataFallback.profileFor(race || leg.race || {}, ranked)
        : 'foreign';
      if (thinProfile && thinProfile !== 'none') flags.thinProfile = thinProfile;
    }
    // v291 bütçe dağıtımı: AGF lideri >= %45 ise "Banko Adayı" (fazla at yazılmaz), satış/
    // handikap veya ilk-4 AGF %12-26 bandındaysa "Yüksek Riskli Ayak" (ekstra at buraya).
    if (profile.bankoCandidate) {
      flags.bankoCandidate = true;
      flags.bankoCandidateShare = profile.topAgf;
      flags.bankoCandidateReason = profile.reason;
    } else if (profile.riskLeg) {
      flags.riskLeg = true;
      flags.riskLegReason = profile.reason;
    }
    // v304 koşu sınıfı dinamikleri: yalnız idman-jokey eşleşmesi olan ayağa uygulanır.
    // Yapay banko yasağı (`noSingle`) ve sınıfa göre sigorta/geniş kolon yönü burada üretilir.
    const classProfile = classDynamics && typeof classDynamics.profileFor === 'function'
      ? classDynamics.profileFor(race || leg.race || {}, ranked)
      : null;
    if (classProfile?.hasJockeyWorkout) {
      flags.raceClass = classProfile.key;
      flags.raceClassLabel = classProfile.label;
      flags.raceClassReason = classProfile.allocation?.reason || '';
      if (classProfile.allocation?.riskLeg) {
        flags.riskLeg = true;
        flags.riskLegReason = classProfile.allocation.reason || 'Koşu sınıfı sigortası';
      }
      if (classProfile.allocation?.bankoCandidate) {
        flags.bankoCandidate = true;
        flags.bankoCandidateReason = classProfile.allocation.reason || 'Koşu sınıfı banko adayı';
      }
      if (classProfile.allocation?.noSingle) flags.noSingle = true;
    }
    if (habitUnit) {
      flags.winHabitProtected = {
        number: Number(habitUnit?.number) || null,
        name: habitUnit?.name || '',
        wins: winCount(habitUnit)
      };
      flags.noSingle = true;
    }
    if (heavyIndex >= 0) {
      const unit = ranked[heavyIndex];
      flags.heavyFavouriteBrake = {
        number: Number(unit?.number) || null,
        name: unit?.name || '',
        agf: number(unit?.agf),
        starts: startsOf(unit)
      };
      flags.noSingle = true;
      flags.minPicks = Math.min(HEAVY_FAV_MIN_PICKS, ranked.length);
    }
    if (!Object.keys(flags).length && !dedupeInfo) return leg;
    return {
      ...leg,
      ...(dedupeInfo ? { ranked, ekuriDedupe: dedupeInfo } : {}),
      ...flags,
      minPicks: flags.minPicks || leg.minPicks,
      noSingle: Boolean(flags.noSingle || leg.noSingle)
    };
  }

  // Kupon seçimleri: ayak bayrakları planlayıcının okuduğu alanlara taşınır.
  function applyToPicks(legs, picks) {
    const legList = Array.isArray(legs) ? legs : [];
    const pickList = Array.isArray(picks) ? picks : [];
    return pickList.map((pick, index) => {
      const leg = legList[index];
      if (!leg) return pick;
      const next = { ...pick };
      if (leg.foreignScoringMode) next.foreignScoringMode = true;
      if (leg.thinDataMode) next.thinDataMode = true;
      if (leg.thinProfile) next.thinProfile = leg.thinProfile;
      if (leg.bankoCandidate) {
        next.bankoCandidate = true;
        next.bankoCandidateShare = leg.bankoCandidateShare;
        if (leg.bankoCandidateReason) next.bankoCandidateReason = leg.bankoCandidateReason;
      }
      if (leg.riskLeg) {
        next.riskLeg = true;
        next.riskLegReason = leg.riskLegReason;
      }
      if (leg.raceClass) next.raceClass = leg.raceClass;
      if (leg.raceClassLabel) next.raceClassLabel = leg.raceClassLabel;
      if (leg.raceClassReason) next.raceClassReason = leg.raceClassReason;
      if (leg.winHabitProtected) next.winHabitProtected = leg.winHabitProtected;
      if (leg.heavyFavouriteBrake) next.heavyFavouriteBrake = leg.heavyFavouriteBrake;
      if (leg.noSingle) next.noSingle = true;
      if (Number(leg.minPicks) > 1) next.minPicks = Math.max(Number(next.minPicks) || 1, Number(leg.minPicks));
      if (leg.ekuriDedupe?.active) next.ekuriDedupe = leg.ekuriDedupe;
      return next;
    });
  }

  return {
    PROTECTION_VERSION,
    TR_COUNTRY,
    FOREIGN_REMOVED_WEIGHTS,
    FOREIGN_REDISTRIBUTION,
    MAIDEN_REDISTRIBUTION,
    FOREIGN_MARKET_FLOOR,
    THIN_DATA_SHARE,
    EKU_COMBINED_AGF_TIERS,
    EKU_MUST_INCLUDE_AGF,
    WIN_HABIT_TIERS,
    HEAVY_FAV_AGF,
    HEAVY_FAV_MAX_STARTS,
    HEAVY_FAV_MIN_PICKS,
    MAIDEN_KGS_DAYS,
    MAX_BONUS,
    MAX_SIDE_DELTA,
    capSideSignals,
    fold,
    isForeignRace,
    isForeignScoringMode,
    foreignWeights,
    isDataThin,
    startsOf,
    winCount,
    groupKeyOf,
    isScratched,
    activeRepresentative,
    dedupeUnits,
    protectRanking,
    protectLeg,
    applyToPicks
  };
});

// v318 — 10 uzman robot modülünü tarayıcıda yükle. index.html'e script etiketi eklemeden
// (UI dosyalarına dokunmadan) aynı kaynak dosyaları kullanır. Modüller gelene kadar puanlama
// v314 çekirdek davranışıyla çalışır; yüklendikten sonra orkestratör devreye girer.
(function loadAutonomousMesh() {
  if (typeof document === "undefined" || typeof globalThis === "undefined") return;
  if (globalThis.RaceAutonomousMesh) return;
  globalThis.RACE_BOTS_ENABLED = true;
  const files = [
    "common", "mesh-kernel", "noise-cleaner-bot", "price-classifier-bot", "scratch-filter-bot",
    "workout-linker-bot", "form-momentum-bot", "equipment-pedigree-bot", "track-weather-bot",
    "jockey-apprentice-bot", "maiden-bot", "handicap-bot", "conditional-bot", "stakes-group-bot",
    "sales-apprentice-bot", "value-hunter-bot", "budget-balancer-bot", "slot-repair-bot",
    "circuit-guardian-bot", "blind-trainer-bot", "timing-bot", "domestic-weight-bot",
    "bulletin-drift-bot", "class-delta-bot", "last6-context-bot", "trackside-micro-signal-bot",
    "pace-style-bot", "apprentice-weight-bot", "market-liquidity-bot", "gallop-quality-bot", "pedigree-track-bot",
    "calibration", "orchestrator"
  ];
  for (const name of files) {
    if (document.querySelector(`script[data-mesh-bot="${name}"]`)) continue;
    const script = document.createElement("script");
    script.src = `/lib/autonomous-mesh/${name}.js`;
    script.async = false;
    script.dataset.meshBot = name;
    document.head.appendChild(script);
  }
})();
