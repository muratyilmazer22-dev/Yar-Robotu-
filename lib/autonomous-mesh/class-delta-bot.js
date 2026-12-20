// v324.0 — R19 · SINIF VE GRUP GEÇİŞ ROBOTU (ClassDeltaBot).
//
// • SERT_GRUPTAN_GELİYOR: Önceki yarışında daha üst sınıfta veya bugünkü saha HP
//   ortalamasının +15 puan üzerinde rakiplerle koşup bugün alt gruba (Şartlı 3-5 / H14-16)
//   inen ata +4.0. Şartlı (3-5) veya KV-6/7 hedefte ve kilo cezası yoksa 1. derece banko adayı.
// • SINIF_ATLAMA_TUZAĞI: Son 2 yarışını düşük kaliteli grupta (Maiden / Şartlı 19 / Satış /
//   H13-14) kazanıp doğrudan KV-7/8/9 veya Grup koşusuna çıkan ve HP'si sahadan 10+ düşük
//   ata −3.5 ve tek at yasağı.
//
// Kanıt yoksa sinyal YOKTUR: önceki sınıf/HP alanı bulunamazsa uydurma yapılmaz.
// Saf modül: DOM / ağ / depolama / rastgelelik / saat YOKTUR.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshClassDelta = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'class-delta';
  const VERSION = 'v324.0';
  const CAP = 4;
  const HARD_DROP_BONUS = 4;
  const CLASS_JUMP_PENALTY = -3.5;
  const DROP_HP_GAP = 15;
  const JUMP_HP_GAP = 10;
  const analyses = new WeakMap();

  function number(value) { return common.num(value); }

  function tierOf(text) {
    const folded = common.fold(text);
    if (/grup\s*[123]/.test(folded)) return 6;
    if (/\bkv\s*[-–]?\s*\d/.test(folded)) return 5;
    if (/sartli/.test(folded)) return 4;
    if (/handikap/.test(folded)) return 3;
    if (/satis|claiming|yamak/.test(folded)) return 2;
    if (/maiden|bakire|dhow/.test(folded)) return 1;
    return 0;
  }

  function isDropTarget(race) {
    const text = common.fold([race?.type, race?.raceType, race?.title, race?.raceClassLabel].filter((v) => typeof v === 'string').join(' '));
    const conditional = text.match(/sartli\s*(\d{1,2})/);
    if (conditional) {
      const no = Number(conditional[1]);
      return no >= 3 && no <= 5;
    }
    const handicap = text.match(/handikap\s*(\d{1,2})/);
    if (handicap) {
      const no = Number(handicap[1]);
      return no >= 14 && no <= 16;
    }
    return false;
  }

  function isBankoTarget(race) {
    const text = common.fold([race?.type, race?.raceType, race?.title, race?.raceClassLabel].filter((v) => typeof v === 'string').join(' '));
    const conditional = text.match(/sartli\s*(\d{1,2})/);
    if (conditional) {
      const no = Number(conditional[1]);
      return no >= 3 && no <= 5;
    }
    const kv = text.match(/\bkv\s*[-–]?\s*(\d{1,2})/);
    if (kv) {
      const no = Number(kv[1]);
      return no === 6 || no === 7;
    }
    return false;
  }

  function isLowGrade(text) {
    const folded = common.fold(text);
    return /maiden|bakire|dhow/.test(folded)
      || /sartli\s*19/.test(folded)
      || /satis|claiming|yamak/.test(folded)
      || /handikap\s*1[34]/.test(folded);
  }

  function isHighGrade(race) {
    const text = common.fold([race?.type, race?.raceType, race?.title, race?.raceClassLabel].filter((v) => typeof v === 'string').join(' '));
    return /grup\s*[123]/.test(text) || /\bkv\s*[-–]?\s*[789]/.test(text);
  }

  function recentRacesOf(horse) {
    for (const value of [horse?.recentRaces, horse?.previousRaces, horse?.history, horse?.startsHistory]) {
      if (Array.isArray(value) && value.length) {
        const dated = value.filter((row) => row && typeof row === 'object');
        return dated.slice().sort((a, b) => String(b?.date || '').localeCompare(String(a?.date || '')));
      }
    }
    return null;
  }

  function previousClassOf(horse) {
    const explicitType = horse?.previousRaceType ?? horse?.lastRaceType ?? horse?.previousClass ?? horse?.lastClass ?? null;
    const explicitHp = number(horse?.previousFieldHp ?? horse?.lastRaceFieldHp ?? horse?.previousRaceHp
      ?? horse?.previousRivalsHp ?? horse?.lastHpAverage ?? horse?.previousHpAverage);
    if (explicitType || explicitHp !== null) return { type: explicitType, hpAverage: explicitHp };
    const races = recentRacesOf(horse);
    if (races && races.length) {
      const last = races[0];
      return {
        type: last?.raceType ?? last?.type ?? last?.class ?? null,
        hpAverage: number(last?.fieldHp ?? last?.hpAverage ?? last?.handicapPoints ?? last?.hp)
      };
    }
    return null;
  }

  function hpOf(horse) {
    return number(horse?.handicapPoints ?? horse?.hp ?? horse?.rating ?? horse?.features?.rating);
  }

  function raceAnalysis(race, ranked) {
    const list = Array.isArray(ranked) ? ranked : [];
    const cacheKey = list.length ? list : race;
    if (cacheKey && analyses.has(cacheKey)) return analyses.get(cacheKey);
    const values = list.map(hpOf).filter((value) => value !== null);
    const hpAverage = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    const result = { hpAverage };
    if (cacheKey) analyses.set(cacheKey, result);
    return result;
  }

  function wonLastTwo(horse) {
    const races = recentRacesOf(horse);
    if (races && races.length >= 2) {
      const place = (row) => number(row?.finish ?? row?.place ?? row?.position);
      return place(races[0]) === 1 && place(races[1]) === 1;
    }
    const places = common.rawFormPlaces(horse).filter((value) => value !== null);
    return places.length >= 2 && places[places.length - 1] === 1 && places[places.length - 2] === 1;
  }

  function weightPenalty(horse) {
    if (horse?.weightPenalty === true) return true;
    const extra = number(horse?.weightExtra);
    if (extra !== null && extra > 0) return true;
    const previous = number(horse?.previousWeight ?? horse?.lastWeight);
    const current = common.weightOf(horse);
    return previous !== null && current !== null && current > previous;
  }

  function adjust(horse, race, ctx = {}) {
    const ranked = Array.isArray(ctx?.ranked) ? ctx.ranked : [];
    const analysis = raceAnalysis(race, ranked);
    const hp = hpOf(horse);
    const previous = previousClassOf(horse);
    const labels = [];
    let delta = 0;
    let preventSingle = false;
    let bankoCandidate = false;

    if (previous && hp !== null && analysis.hpAverage !== null) {
      const previousHp = previous.hpAverage;
      const previousTier = previous.type ? tierOf(previous.type) : 0;
      const currentTier = tierOf([race?.type, race?.raceType, race?.title].filter((v) => typeof v === 'string').join(' '));
      const hpHard = previousHp !== null && previousHp >= analysis.hpAverage + DROP_HP_GAP;
      const tierHard = previousTier > currentTier && previousHp !== null && previousHp >= analysis.hpAverage + 8;
      if ((hpHard || tierHard) && isDropTarget(race)) {
        delta += HARD_DROP_BONUS;
        labels.push('SERT_GRUPTAN_GELİYOR');
        if (isBankoTarget(race) && !weightPenalty(horse)) {
          bankoCandidate = true;
          labels.push('1. DERECE BANKO ADAYI');
        }
      }
    }

    const previousLow = previous?.type ? isLowGrade(previous.type) : horse?.previousLowGradeWin === true;
    if (previousLow && isHighGrade(race) && wonLastTwo(horse)
      && hp !== null && analysis.hpAverage !== null && hp <= analysis.hpAverage - JUMP_HP_GAP) {
      delta += CLASS_JUMP_PENALTY;
      preventSingle = true;
      labels.push('SINIF_ATLAMA_TUZAĞI');
    }

    const bounded = common.clamp(delta, -CAP, CAP);
    if (!bounded && !labels.length) return { delta: 0, labels: [] };
    return {
      delta: bounded,
      labels,
      ...(preventSingle ? { preventSingle: true } : {}),
      ...(bankoCandidate ? { bankoCandidate: true } : {})
    };
  }

  function raceReport(race, ranked) {
    const analysis = raceAnalysis(race, ranked);
    return { id: ID, version: VERSION, hpAverage: analysis.hpAverage === null ? null : Math.round(analysis.hpAverage * 10) / 10 };
  }

  return { id: ID, version: VERSION, CAP, tierOf, previousClassOf, adjust, raceReport };
});
