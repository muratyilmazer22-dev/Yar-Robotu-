// Foreign (YD) race intelligence: scratched horses, morning-line vs Turkish AGF, dual AGF rows,
// claiming-race class/prize and maiden/turn-of-foot filters. It reads only printed bulletin data.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceForeignRace = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function numeric(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(String(value).replace(',', '.'));
    return Number.isFinite(number) ? number : null;
  }

  function fold(value) {
    return String(value || '')
      .toLocaleUpperCase('tr-TR')
      .replace(/İ/g, 'I')
      .replace(/Ş/g, 'S')
      .replace(/Ğ/g, 'G')
      .replace(/Ü/g, 'U')
      .replace(/Ö/g, 'O')
      .replace(/Ç/g, 'C')
      .replace(/[^A-Z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function round(value, digits = 1) {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  }

  function median(values) {
    const list = (values || []).filter(Number.isFinite).sort((a, b) => a - b);
    if (!list.length) return null;
    const middle = Math.floor(list.length / 2);
    return list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2;
  }


  // Foreign cards sometimes print the two Altılı AGF values on two lines. The parser joins the
  // second line as an extra cell, which makes the row wider than the header and blocks the
  // bulletin. Folding it into the previous AGF cell keeps the column count and preserves both
  // values for agfForPool().
  function mergeAgfContinuationLines(text) {
    const lines = String(text || '').replace(/\u00a0/g, ' ').split(/\r?\n/);
    const out = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (/^%\s*\d+(?:[.,]\d+)?(?:\s*\(\d+\))?$/.test(trimmed) && out.length) {
        const previous = out[out.length - 1];
        const replaced = previous.replace(/(%\s*\d+(?:[.,]\d+)?(?:\s*\(\d+\))?)(?=[^%]*$)/, `$1 ${trimmed}`);
        if (replaced !== previous) {
          out[out.length - 1] = replaced;
          continue;
        }
      }
      out.push(line);
    }
    return out.join('\n');
  }

  function isScratched(horse) {
    if (!horse) return false;
    if (horse.scratched === true) return true;
    return /kosmaz/i.test(fold(horse.name));
  }

  // Removes (Koşmaz) runners from the analysis/coupon input. The parser already flags them,
  // this makes the removal explicit and records what was dropped for the UI.
  function applyScratches(races) {
    const removed = [];
    for (const race of Array.isArray(races) ? races : []) {
      const kept = [];
      for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
        if (!isScratched(horse)) {
          kept.push(horse);
          continue;
        }
        removed.push({
          raceNo: race?.no ?? null,
          number: Number(horse?.horseNumber ?? horse?.number ?? horse?.no) || null,
          name: String(horse?.name || '')
        });
      }
      if (kept.length !== (race?.horses?.length || 0)) {
        race.horses = kept;
        race.scratchedRemoved = removed.filter((entry) => entry.raceNo === (race?.no ?? null));
      }
    }
    return { removed, races };
  }

  // Foreign cards print the overseas morning line in parentheses after the country:
  // "KISS FOR LULU (USA)(1)". The parser stores it as parentheticalHorseNumber and keeps the
  // St column in programStartNumber, so a different value is the morning line, not the gate.
  function morningLine(horse) {
    const parenthetical = numeric(horse?.parentheticalHorseNumber);
    const start = numeric(horse?.programStartNumber ?? horse?.startStall);
    if (!parenthetical || parenthetical < 1 || parenthetical > 3) return null;
    if (start === null || parenthetical === start) return null;
    return parenthetical;
  }

  function agfForPool(horse, poolOrdinal) {
    const current = numeric(horse?.agf);
    const values = (Array.isArray(horse?.agfValues) ? horse.agfValues : []).map(numeric).filter(Number.isFinite);
    if (!values.length) return current;
    if (Number(poolOrdinal) === 1) return values[0];
    if (Number(poolOrdinal) >= 2) return values[values.length - 1];
    return current ?? values[values.length - 1];
  }

  function applyPoolAgf(races, poolOrdinal) {
    let changed = 0;
    for (const race of Array.isArray(races) ? races : []) {
      const country = String(race?.countryCode || race?.country || '').trim();
      // Domestic cards keep their single AGF value; only a foreign card may carry the two
      // Altılı AGF rows. This guard keeps domestic coupons byte-identical.
      if (!country || /^(?:TR|TÜRKİYE|TURKIYE|TURKEY)$/i.test(country)) continue;
      for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
        const values = Array.isArray(horse?.agfValues) ? horse.agfValues : [];
        if (values.length < 2 || !poolOrdinal) continue;
        const value = agfForPool(horse, poolOrdinal);
        if (Number.isFinite(value) && value !== numeric(horse.agf)) {
          horse.agf = value;
          horse.agfPool = Number(poolOrdinal);
          changed += 1;
        }
      }
    }
    return changed;
  }

  function parseAmount(value) {
    const raw = String(value || '').replace(/[^\d.,]/g, '');
    if (!raw) return null;
    if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(raw)) return numeric(raw.replace(/\./g, '').replace(',', '.'));
    if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(raw)) return numeric(raw.replace(/,/g, ''));
    return numeric(raw.replace(/\./g, '').replace(',', '.')) ?? numeric(raw.replace(',', '.'));
  }

  function raceBlockLines(text, raceNo) {
    const lines = String(text || '').replace(/\u00a0/g, ' ').split(/\r?\n/);
    const heading = new RegExp(`^\\s*${Number(raceNo) || 1}\\.\\s*(?:Koşu|Kosu|Race)\\b`, 'i');
    const start = lines.findIndex((line) => heading.test(line));
    if (start < 0) return [];
    const next = lines.slice(start + 1).findIndex((line) => /^\s*\d{1,2}\.\s*(?:Koşu|Kosu|Race)\b/i.test(line));
    return lines.slice(start, next < 0 ? lines.length : start + 1 + next);
  }

  function detectPrize(text, raceNo) {
    const block = raceBlockLines(text, raceNo);
    const source = block.length ? block : String(text || '').split(/\r?\n/);
    for (const line of source) {
      if (!/(?:ikramiye|odul|prize)/i.test(fold(line)) && !/[$£€]/.test(line)) continue;
      const match = line.match(/([$£€]|₺|\bTL\b|\d[\d.,]*\s*t\b)/i);
      const amountMatch = line.match(/\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d+)?/);
      const amount = amountMatch ? parseAmount(amountMatch[0]) : null;
      if (!Number.isFinite(amount)) continue;
      const currency = /\$/.test(line) ? '$'
        : /£/.test(line) ? '£'
          : /€/.test(line) ? '€'
            : /(?:₺|\bTL\b)/i.test(line) ? 'TL'
              : /\d[\d.,]*\s*t\b/i.test(line) ? 'TL' : '';
      return { amount, currency, line: line.trim(), matched: Boolean(match) };
    }
    return { amount: null, currency: '', line: '', matched: false };
  }

  function raceTypeOf(race) {
    const text = fold([race?.raceTypeCategory, race?.raceType, race?.title, race?.type].filter(Boolean).join(' '));
    if (/satis|claiming/i.test(text)) return { key: 'claiming', label: 'Satış Koşusu' };
    if (/maiden|bakire/i.test(text)) return { key: 'maiden', label: 'Maiden' };
    if (/handikap|handicap/i.test(text)) return { key: 'handicap', label: 'Handikap' };
    if (/grup|listed|\bg[123]\b/i.test(text)) return { key: 'group', label: 'Grup/Listed' };
    if (/sartli|conditional/i.test(text)) return { key: 'conditional', label: 'Şartlı' };
    return { key: 'open', label: 'Açık' };
  }

  function claimingInfo(race, text) {
    const type = raceTypeOf(race);
    const prize = detectPrize(text, race?.no);
    return {
      isClaiming: type.key === 'claiming',
      label: type.key === 'claiming' ? 'Satış Koşusu' : '',
      prize,
      // A claiming race is the classic surprise leg; keep coverage instead of a sharp single.
      avoidSingle: type.key === 'claiming'
    };
  }

  function earlyFavoriteSignal(horse) {
    const line = morningLine(horse);
    const agf = numeric(horse?.agf);
    if (!line || agf === null || agf >= 10) return null;
    return {
      type: 'foreign-early-favorite',
      label: 'YD Erken Favori / TR AGF Sürprizi',
      points: 6,
      note: `YD sıralaması (${line}) · TR AGF %${agf}`
    };
  }

  function longBreakSignal(horse) {
    const days = numeric(horse?.daysSinceLastRace ?? horse?.kgs);
    if (days === null || days < 180) return null;
    return {
      type: 'long-break-risk',
      label: 'Uzun Ara Riski',
      points: -6,
      days,
      preventSingle: true,
      note: `${days} gün KGS`
    };
  }

  function maidenSurpriseSignal(race, horse, field) {
    if (raceTypeOf(race).key !== 'maiden') return null;
    const hp = numeric(horse?.handicapPoints ?? horse?.hp);
    const agf = numeric(horse?.agf);
    const form = String(horse?.form ?? horse?.last6 ?? '');
    if (hp === null || hp < 60 || agf === null || agf >= 10) return null;
    if (!/[23]/.test(form)) return null;
    return {
      type: 'maiden-high-hp',
      label: 'Maiden HP + Tabela Sürprizi',
      points: 5,
      note: `HP ${hp} · son form ${form} · AGF %${agf}`
    };
  }

  function claimingClassSignal(race, horse, field) {
    if (raceTypeOf(race).key !== 'claiming') return null;
    const hp = numeric(horse?.handicapPoints ?? horse?.hp);
    const medianHp = median((field || []).map((entry) => numeric(entry?.handicapPoints ?? entry?.hp)).filter(Number.isFinite));
    if (hp === null || medianHp === null || hp < medianHp + 5) return null;
    return {
      type: 'claiming-class-drop',
      label: 'Satış Koşusu / Sınıf Düşüşü Avantajı',
      points: 4,
      note: `HP ${hp} (saha ort. ${round(medianHp, 1)})`
    };
  }

  function jockeyChoices(race) {
    const horses = Array.isArray(race?.horses) ? race.horses.filter((horse) => !isScratched(horse)) : [];
    const byTrainer = new Map();
    for (const horse of horses) {
      const trainer = fold(horse?.trainer);
      if (!trainer) continue;
      if (!byTrainer.has(trainer)) byTrainer.set(trainer, []);
      byTrainer.get(trainer).push(horse);
    }
    const choices = [];
    for (const [trainer, list] of byTrainer) {
      if (list.length < 2) continue;
      const chosen = [...list].sort((a, b) => (numeric(b.handicapPoints ?? b.hp) ?? -1) - (numeric(a.handicapPoints ?? a.hp) ?? -1)
        || (numeric(a.agf) ?? 999) - (numeric(b.agf) ?? 999))[0];
      choices.push({
        horse: chosen,
        trainer,
        stablemates: list.map((horse) => Number(horse?.horseNumber ?? horse?.number ?? horse?.no) || null),
        label: 'Jokey / Ahır Tercihi',
        note: `Aynı ahırda ${list.length} at · HP ${numeric(chosen?.handicapPoints ?? chosen?.hp) ?? '—'}`
      });
    }
    return choices;
  }

  function isForeignRace(race) {
    const country = String(race?.countryCode || race?.country || '').trim();
    return Boolean(country) && !/^(?:TR|TÜRKİYE|TURKIYE|TURKEY)$/i.test(country);
  }

  function analyzeRace(race, options = {}) {
    const all = Array.isArray(race?.horses) ? race.horses : [];
    const foreignRace = isForeignRace(race);
    const active = all.filter((horse) => !isScratched(horse));
    const scratched = all.filter((horse) => isScratched(horse)).map((horse) => ({
      number: Number(horse?.horseNumber ?? horse?.number ?? horse?.no) || null,
      name: String(horse?.name || '')
    }));
    const choices = jockeyChoices(race);
    const choiceNumbers = new Set(choices.map((choice) => Number(choice.horse?.horseNumber ?? choice.horse?.number ?? choice.horse?.no)));
    // Claiming / sales and maiden-surprise rules are overseas (YD) rules. A domestic TJK card
    // keeps its own race-type policy in domesticRaceAnalyzer, so these never fire there.
    const claiming = foreignRace
      ? claimingInfo(race, options.text || '')
      : { isClaiming: false, label: '', prize: { amount: null, currency: '', line: '', matched: false }, avoidSingle: false };
    const signals = active.map((horse) => {
      const list = [];
      const early = foreignRace ? earlyFavoriteSignal(horse) : null;
      if (early) list.push(early);
      const maiden = foreignRace ? maidenSurpriseSignal(race, horse, active) : null;
      if (maiden) list.push(maiden);
      const classDrop = foreignRace ? claimingClassSignal(race, horse, active) : null;
      if (classDrop) list.push(classDrop);
      const longBreak = longBreakSignal(horse);
      if (longBreak) list.push(longBreak);
      if (choiceNumbers.has(Number(horse?.horseNumber ?? horse?.number ?? horse?.no))) {
        list.push({ type: 'jockey-choice', label: 'Jokey / Ahır Tercihi', points: 3, note: 'Aynı ahırın tercih edilen atı' });
      }
      return {
        number: Number(horse?.horseNumber ?? horse?.number ?? horse?.no) || null,
        name: String(horse?.name || ''),
        morningLine: morningLine(horse),
        agf: numeric(horse?.agf),
        agfValues: (Array.isArray(horse?.agfValues) ? horse.agfValues : []).map(numeric).filter(Number.isFinite),
        signals: list
      };
    });
    return {
      raceNo: race?.no ?? null,
      raceType: raceTypeOf(race),
      claiming,
      scratched,
      jockeyChoices: choices,
      signals,
      earlyFavorites: signals.filter((entry) => entry.signals.some((signal) => signal.type === 'foreign-early-favorite')),
      longBreaks: signals.filter((entry) => entry.signals.some((signal) => signal.type === 'long-break-risk')),
      maidenSurprises: signals.filter((entry) => entry.signals.some((signal) => signal.type === 'maiden-high-hp'))
    };
  }

  function analyzeBulletin(races, text) {
    const list = Array.isArray(races) ? races : [];
    const perRace = list.map((race) => analyzeRace(race, { text }));
    return {
      races: perRace,
      scratched: perRace.flatMap((race) => race.scratched.map((entry) => ({ ...entry, raceNo: race.raceNo }))),
      claimingRaces: perRace.filter((race) => race.claiming.isClaiming).map((race) => ({ raceNo: race.raceNo, prize: race.claiming.prize })),
      earlyFavorites: perRace.flatMap((race) => race.earlyFavorites.map((entry) => ({ ...entry, raceNo: race.raceNo }))),
      longBreaks: perRace.flatMap((race) => race.longBreaks.map((entry) => ({ ...entry, raceNo: race.raceNo }))),
      maidenSurprises: perRace.flatMap((race) => race.maidenSurprises.map((entry) => ({ ...entry, raceNo: race.raceNo }))),
      jockeyChoices: perRace.flatMap((race) => race.jockeyChoices.map((entry) => ({ ...entry, raceNo: race.raceNo })))
    };
  }

  return {
    isScratched,
    isForeignRace,
    mergeAgfContinuationLines,
    applyScratches,
    morningLine,
    agfForPool,
    applyPoolAgf,
    detectPrize,
    claimingInfo,
    earlyFavoriteSignal,
    longBreakSignal,
    maidenSurpriseSignal,
    claimingClassSignal,
    jockeyChoices,
    analyzeRace,
    analyzeBulletin
  };
});
