// Foreign (YD) race intelligence: scratched horses, morning-line vs Turkish AGF, dual AGF rows,
// claiming-race class/prize and maiden/turn-of-foot filters. It reads only printed bulletin data.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../start-experience'));
  else root.RaceForeignRace = factory(root.RaceStartExperience);
})(typeof self !== 'undefined' ? self : this, function (startExperience) {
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
  // values for agfForPool(). v320.1: desen ve katlama TEK KAYNAKTA (lib/parser-guard.js).
  function parserGuard() {
    if (typeof module === 'object' && module.exports) {
      try { return require('../parser-guard.js'); } catch { return null; }
    }
    return (typeof globalThis === 'undefined' ? null : globalThis.RaceParserGuard) || null;
  }

  function mergeAgfContinuationLines(text) {
    const guard = parserGuard();
    if (typeof guard?.mergeAgfContinuationLines === 'function') return guard.mergeAgfContinuationLines(text);
    return String(text || '');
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

  // YD Kural A: the printed morning line (1)/(2) is a must-include coupon candidate even when
  // the Turkish AGF is low. The flag is consumed by the coupon leg builder.
  function markMorningLine(races) {
    let marked = 0;
    for (const race of Array.isArray(races) ? races : []) {
      if (!isForeignRace(race)) continue;
      for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
        const line = morningLine(horse);
        const agf = numeric(horse?.agf);
        if (line && (agf === null || agf < 10)) {
          horse.mustInclude = true;
          marked += 1;
        }
      }
    }
    return marked;
  }

  function agfForPool(horse, poolOrdinal) {
    const current = numeric(horse?.agf);
    const values = (Array.isArray(horse?.agfValues) ? horse.agfValues : []).map(numeric).filter(Number.isFinite);
    if (!values.length) return current;
    if (Number(poolOrdinal) === 1) return values[0];
    if (Number(poolOrdinal) >= 2) return values[values.length - 1];
    return current ?? values[values.length - 1];
  }

  // v350 — BOŞ HAVUZ SÜTUNU: resmî yabancı CSV her ata iki AGF basar ("%33.07(1)  %0(0)"). Koşu 2.
  // Altılı'da değilse ikinci sütun bütün atlarda 0'dır; bu gerçek %0 değil, "bu havuzda yok"tur.
  // Sondaki sütun boş, ilki doluysa at ilk değerini kullanır (gerçek kartlarda koşuların %33'ü).
  function settleEmptyPoolAgf(races) {
    let changed = 0;
    for (const race of Array.isArray(races) ? races : []) {
      const horses = (Array.isArray(race?.horses) ? race.horses : []).filter((horse) => Array.isArray(horse?.agfValues) && horse.agfValues.length > 1);
      const sum = (index) => horses.filter((horse) => horse.scratched !== true)
        .reduce((total, horse) => total + (numeric(horse.agfValues.at(index)) || 0), 0);
      if (!horses.length || sum(-1) > 0 || !(sum(0) > 0)) continue;
      for (const horse of horses) {
        horse.agf = numeric(horse.agfValues[0]);
        changed += 1;
      }
    }
    return changed;
  }

  function applyPoolAgf(races, poolOrdinal) {
    let changed = 0;
    if (!poolOrdinal) return 0;
    for (const race of Array.isArray(races) ? races : []) {
      for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
        // v320.0 STRICT POOL AGF: 8+ koşulu bültende orta ayaklarda iki AGF satırı bulunur
        // (üst = 1. Altılı, alt = 2. Altılı). 1. havuz yalnız ilk satırı, 2. havuz yalnız son
        // satırı kullanır. Tek AGF'li kartlarda (yerli dahil) değer değişmez.
        const values = (Array.isArray(horse?.agfValues) ? horse.agfValues : [])
          .map(Number)
          .filter((value) => Number.isFinite(value) && value >= 0 && value <= 100);
        if (values.length < 2) continue;
        if (values[0] === values[values.length - 1]) continue;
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

  // v330 — HAVUZ İMZASI: AGF havuz eşlemesi sonrası aynı koşunun v309/havuz önbellek anahtarı
  // değişmeli. Aksi hâlde 1. Altılı kuponu, 2. Altılı AGF'siyle hesaplanmış v309 çıktısını
  // kullanıyordu (memo anahtarı yalnız bülten + koşu numarasıydı). FNV-1a ile deterministik.
  function poolAgfSignature(units) {
    const list = Array.isArray(units) ? units : [];
    let hash = 0x811c9dc5;
    let count = 0;
    for (const unit of list) {
      const agf = Number(unit?.agf);
      const value = Number.isFinite(agf) ? Math.round(agf * 100) : -1;
      hash ^= value & 0xff; hash = Math.imul(hash, 0x01000193);
      hash ^= (value >> 8) & 0xff; hash = Math.imul(hash, 0x01000193);
      hash ^= (value >> 16) & 0xff; hash = Math.imul(hash, 0x01000193);
      count += 1;
    }
    return `${count}:${(hash >>> 0).toString(16)}`;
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

  function maidenClaimingInfo(race) {
    const text = fold([race?.raceTypeCategory, race?.raceType, race?.title, race?.type].filter(Boolean).join(' '));
    const maiden = /maiden|bakire/i.test(text);
    const claiming = /satis|claiming/i.test(text);
    const isMaidenClaiming = maiden && claiming;
    return {
      isMaidenClaiming,
      label: isMaidenClaiming ? 'MAIDEN SATIŞ KOŞUSU · çifte kaos' : '',
      avoidSingle: isMaidenClaiming
    };
  }

  // v300 TEK SAYAÇ: rakam sayımı `lib/start-experience.js` içindeki tek uygulamadan gelir.
  // Puan hattının start sayacı: "0" (10. ve gerisi) burada sayılmaz; gerekçe lib/form-parser.js.
  function careerStarts(form) {
    const shared = startExperience?.careerStarts?.(form);
    return shared && shared.known ? Number(shared.starts) || 0 : 0;
  }

  // 0-2 start horses move their missing-history weight to origin, s20, jockey and tack/apprentice.
  function jumpCandidateSignal(horse, race) {
    const starts = careerStarts(horse?.form ?? horse?.last6);
    if (starts > 2) return null;
    const reasons = [];
    const tack = (Array.isArray(horse?.tack) ? horse.tack : []).map((code) => String(code).toUpperCase());
    if (tack.some((code) => ['KG', 'DB', 'SK', 'SKG'].includes(code))) reasons.push(`takı ${tack.join('/')}`);
    if (/\bAP\b/i.test(String(horse?.jockey || ''))) reasons.push('apranti');
    const ideal = numeric(horse?.pedigreeDosage?.idealDistance ?? horse?.idealDistance);
    const distance = numeric(race?.distance);
    if (ideal !== null && distance !== null && Math.abs(ideal - distance) <= 300) reasons.push(`orijin mesafe ${ideal} m`);
    if (numeric(horse?.features?.dosageDistanceFit) !== null && numeric(horse?.features?.dosageDistanceFit) >= 55) reasons.push('dosaj mesafe uyumu');
    if (!reasons.length) return null;
    return {
      type: 'jump-candidate',
      label: 'Gelişim / Sıçrama Adayı',
      points: 4,
      note: reasons.join(' · ')
    };
  }

  function overbetRisk(horse, field) {
    const agf = numeric(horse?.agf);
    if (agf === null || agf < 20) return null;
    const days = numeric(horse?.daysSinceLastRace ?? horse?.kgs);
    const s20 = numeric(horse?.s20);
    const weight = numeric(horse?.weight);
    const hp = numeric(horse?.handicapPoints ?? horse?.hp);
    const medianHp = median((field || []).map((entry) => numeric(entry?.handicapPoints ?? entry?.hp)).filter(Number.isFinite));
    const longBreak = days !== null && days >= 90 && (s20 === null || s20 < 13);
    const heavy = weight !== null && weight >= 60;
    const weakHp = hp !== null && medianHp !== null && hp < medianHp;
    if (longBreak && (heavy || weakHp)) {
      return {
        risk: 'Yüksek',
        label: 'Overbet Favori · Uzun Ara + Ağır Sıklet',
        tone: 'warn',
        preventSingle: true,
        note: `${days} gün KGS · ${weight ?? '—'} kg · AGF %${agf}`
      };
    }
    if (longBreak || heavy || weakHp) {
      return {
        risk: 'İzle',
        label: 'Sahte Favori / Overbet İzle',
        tone: 'warn',
        preventSingle: false,
        note: `${days ?? '—'} gün KGS · ${weight ?? '—'} kg · AGF %${agf}`
      };
    }
    return null;
  }

  function oddsAgfDiscrepancySignal(horse, race) {
    const agf = numeric(horse?.agf);
    const odds = numeric(horse?.odds);
    if (agf === null || odds === null || odds <= 0 || agf >= 15) return null;
    const implied = 100 / odds;
    if (implied / agf < 1.5) return null;
    return {
      type: 'odds-agf-discrepancy',
      label: 'Ganyan/AGF Sapması - Gizli Şans',
      points: 5,
      note: `AGF %${agf} · ganyan ${odds} (ima %${round(implied, 1)})`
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

  // KGS >= 90 is not punished unconditionally: a high s20 or a clear HP edge is a ready return.
  // Only an unprepared long break (s20 missing or < 13) keeps the risk penalty.
  function longBreakSignal(horse, field) {
    const days = numeric(horse?.daysSinceLastRace ?? horse?.kgs);
    if (days === null || days < 90) return null;
    const s20 = numeric(horse?.s20);
    const hp = numeric(horse?.handicapPoints ?? horse?.hp);
    const medianHp = median((field || []).map((entry) => numeric(entry?.handicapPoints ?? entry?.hp)).filter(Number.isFinite));
    const ready = (s20 !== null && s20 >= 16)
      || (days <= 120 && hp !== null && medianHp !== null && hp >= medianHp + 5);
    if (ready) {
      return {
        type: 'fresh-return',
        label: 'Taze / Hazır Dönüş',
        points: 4,
        days,
        note: `${days} gün KGS · s20 ${s20 ?? '—'} · HP ${hp ?? '—'}`
      };
    }
    if (s20 === null || s20 < 13) {
      return {
        type: 'long-break-risk',
        label: 'Hazırlıksız / Uzun Ara Riski',
        points: -6,
        days,
        preventSingle: true,
        note: `${days} gün KGS · s20 ${s20 ?? 'boş'}`
      };
    }
    return {
      type: 'long-break-neutral',
      label: 'Uzun Ara (nötr)',
      points: 0,
      days,
      note: `${days} gün KGS · s20 ${s20}`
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
      const discrepancy = foreignRace ? oddsAgfDiscrepancySignal(horse, race) : null;
      if (discrepancy) list.push(discrepancy);
      const maiden = foreignRace ? maidenSurpriseSignal(race, horse, active) : null;
      if (maiden) list.push(maiden);
      const classDrop = foreignRace ? claimingClassSignal(race, horse, active) : null;
      if (classDrop) list.push(classDrop);
      const longBreak = longBreakSignal(horse, active);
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
      maidenClaiming: maidenClaimingInfo(race),
      scratched,
      jockeyChoices: choices,
      signals,
      jumpCandidates: active.map((horse) => {
        const signal = jumpCandidateSignal(horse, race);
        return signal ? {
          number: Number(horse?.horseNumber ?? horse?.number ?? horse?.no) || null,
          name: String(horse?.name || ''),
          signal
        } : null;
      }).filter(Boolean),
      overbets: active.map((horse) => {
        const risk = overbetRisk(horse, active);
        return risk ? {
          number: Number(horse?.horseNumber ?? horse?.number ?? horse?.no) || null,
          name: String(horse?.name || ''),
          risk
        } : null;
      }).filter(Boolean),
      earlyFavorites: signals.filter((entry) => entry.signals.some((signal) => signal.type === 'foreign-early-favorite')),
      longBreaks: signals.filter((entry) => entry.signals.some((signal) => signal.type === 'long-break-risk')),
      freshReturns: signals.filter((entry) => entry.signals.some((signal) => signal.type === 'fresh-return')),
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
      maidenClaimingRaces: perRace.filter((race) => race.maidenClaiming?.isMaidenClaiming).map((race) => ({ raceNo: race.raceNo, label: race.maidenClaiming.label })),
      earlyFavorites: perRace.flatMap((race) => race.earlyFavorites.map((entry) => ({ ...entry, raceNo: race.raceNo }))),
      longBreaks: perRace.flatMap((race) => race.longBreaks.map((entry) => ({ ...entry, raceNo: race.raceNo }))),
      freshReturns: perRace.flatMap((race) => race.freshReturns.map((entry) => ({ ...entry, raceNo: race.raceNo }))),
      jumpCandidates: perRace.flatMap((race) => race.jumpCandidates.map((entry) => ({ ...entry, raceNo: race.raceNo }))),
      overbets: perRace.flatMap((race) => race.overbets.map((entry) => ({ ...entry, raceNo: race.raceNo }))),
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
    markMorningLine,
    agfForPool,
    applyPoolAgf,
    settleEmptyPoolAgf,
    poolAgfSignature,
    detectPrize,
    claimingInfo,
    maidenClaimingInfo,
    jumpCandidateSignal,
    careerStarts,
    overbetRisk,
    oddsAgfDiscrepancySignal,
    earlyFavoriteSignal,
    longBreakSignal,
    maidenSurpriseSignal,
    claimingClassSignal,
    jockeyChoices,
    analyzeRace,
    analyzeBulletin
  };
});
