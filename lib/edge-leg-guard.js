// AYAK VE KUPON KORUMASI (window.RaceEdgeLegGuard) — race-edge-protection.js'ten ayrıldı.
//
// Sıralama (puan) işi race-edge-protection.js'te kalır; bu dosya yalnız sıralaması bitmiş ayağın risk
// işaretlerini üretir (eküri tekilleştirme, tek at yasağı, en az seçim tabanı) ve kupon satırına taşır.
// Puan hesaplamaz. Kod ayrılırken değişmedi; ölçüm bayt-eşittir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./ekuri'), require('./data-fallback'), require('./race-class-dynamics'));
  else root.RaceEdgeLegGuard = factory(root.RaceEkuri, root.RaceDataFallback, root.RaceClassDynamics);
})(typeof globalThis === 'undefined' ? this : globalThis, function (ekuri, dataFallback, classDynamics) {
  const WIN_HABIT_MIN = 2;
  const HEAVY_FAV_AGF = 35;
  const HEAVY_FAV_MAX_STARTS = 2;
  const HEAVY_FAV_MIN_PICKS = 3;

  // Ortak okuyucular (sayı, start, galibiyet, yabancı mod) tek kaynaktan, sıralama modülünden gelir.
  function create({ number, startsOf, winCount, isForeignScoringMode }) {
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

    return { isHeavyInexperiencedFavourite, groupKeyOf, isScratched, activeRepresentative, dedupeUnits, describeDedupe, protectLeg, applyToPicks };
  }

  return { WIN_HABIT_MIN, HEAVY_FAV_AGF, HEAVY_FAV_MAX_STARTS, HEAVY_FAV_MIN_PICKS, create };
});
