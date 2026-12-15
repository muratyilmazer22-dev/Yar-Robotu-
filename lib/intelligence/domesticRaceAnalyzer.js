// Turkish (TJK) race intelligence: race-type policy (Grup/KV, Şartlı, Handikap, Maiden,
// Satış) plus the six domestic dynamics (track character, Arabian vs English, apprentice
// allowance and extra weight, rest window and tack readiness, official eküri support, wet
// track lineage). It is strictly domestic-only: a foreign card (Zia Park / YD) never reaches
// these rules. It only reads printed bulletin data and never changes the core score.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    let activeTrack = null;
    try {
      activeTrack = require('../active-track');
    } catch {
      activeTrack = null;
    }
    module.exports = factory({ activeTrack });
  } else {
    root.RaceDomesticRace = factory({ activeTrack: root.RaceActiveTrack });
  }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  const DOMESTIC_COURSES = ['Adana', 'Ankara', 'Antalya', 'Bursa', 'Diyarbakır', 'Elazığ', 'İstanbul', 'İzmir', 'Kocaeli', 'Şanlıurfa'];
  const SHORT_TRACKS = ['Bursa', 'Şanlıurfa', 'Kocaeli', 'Elazığ'];
  const LONG_TRACKS = ['İstanbul', 'Ankara', 'İzmir', 'Adana'];
  const ARABIAN_SIRES = ['TURBO', 'AYABAKAN', 'GUMBURGUMBUR', 'KAIZBERT', 'GELIBOLU', 'OZGUNHAN', 'UCANBEY'];
  const WET_LINES = ['TOROK', 'DAREDEVIL', 'NATIVE KHAN', 'KAIZBERT', 'TURBO', 'UCANBEY', 'AYABAKAN'];
  const TACK_CODES = ['KG', 'DB', 'SK', 'GKR'];
  const WET_CONDITIONS = /(?:ISLAK|NEMLI|SULU|AGIR|COK AGIR|YAGISLI|YAGMURLU|SAGANAK)/;

  function numeric(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(String(value).replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : null;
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

  function horseNumber(horse) {
    const value = Number(horse?.horseNumber ?? horse?.number ?? horse?.no);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  function horseName(horse) {
    return String(horse?.name || '');
  }

  function isScratched(horse) {
    return horse?.scratched === true || /kosmaz/i.test(fold(horse?.name));
  }

  function isTurkishCode(value) {
    return /^(?:TR|TURKIYE|TURKEY)$/i.test(String(value || '').trim());
  }

  function cityIsDomestic(city) {
    const folded = fold(city);
    if (!folded) return false;
    return DOMESTIC_COURSES.some((course) => folded.includes(fold(course)));
  }

  // Positive domestic evidence only. A foreign code, a non-TJK city, an unresolved card or a
  // missing venue all return false, so a Zia Park (YD) card can never pick up Turkish rules.
  function isDomesticRace(race, options = {}) {
    const codes = [
      options.activeTrack?.countryCode,
      options.countryCode,
      race?.countryCode,
      race?.country
    ].map((value) => String(value || '').trim()).filter(Boolean);
    if (codes.length) return isTurkishCode(codes[0]);
    const city = options.city || options.activeTrack?.city || race?.city || '';
    if (city) return cityIsDomestic(city);
    const text = options.text;
    if (text && deps.activeTrack?.resolve) {
      const resolved = deps.activeTrack.resolve(text, { venues: options.venues });
      if (resolved?.countryCode) return isTurkishCode(resolved.countryCode);
      if (resolved?.city) return cityIsDomestic(resolved.city);
    }
    return false;
  }

  function raceTypeOf(race) {
    // The printed title carries the real grade ("Handikap 17"); the category is a bucket
    // ("Handikap 16-17"), so it is only a fallback for the label and for key detection.
    const primary = fold([race?.raceType, race?.title, race?.type].filter(Boolean).join(' '));
    const category = fold(race?.raceTypeCategory);
    const text = `${primary} ${category}`.trim();
    const numbered = (pattern) => {
      const match = primary.match(pattern) || text.match(pattern);
      return match ? Number(match[1]) : null;
    };
    const restrictions = [];
    if (/\b(?:DHOW|DHT|ARAP|ARABIAN)\b/.test(text)) restrictions.push('Arap');
    if (/\b(?:DISI|FEMALE|KISRAK)\b/.test(text)) restrictions.push('Dişi');
    const restrictionLabel = restrictions.length ? ` · ${restrictions.join(' · ')}` : '';
    const restrictionNote = restrictions.length ? ` Kısıt: ${restrictions.join(' · ')}.` : '';
    if (/satis|claiming/i.test(text)) {
      const grade = numbered(/\bSATIS\s*(\d{1,2})\b/);
      return {
        key: 'claiming',
        family: 'claiming',
        label: `${grade ? `Satış ${grade}` : 'Satış Koşusu'}${restrictionLabel}`,
        chaos: false,
        allowSingle: false,
        emphasis: ['HP', 'derece', 'kilo', ...restrictions],
        note: `Yerli satış koşusu — ABD claiming çarpanı uygulanmaz, HP/derece/kilo dengesiyle normal değerlendirilir.${restrictionNote}`
      };
    }
    if (/maiden|bakire/i.test(text)) {
      const arabian = /\b(?:DHOW|DHT)\b/.test(text);
      return {
        key: 'maiden',
        family: 'maiden',
        label: `${arabian ? 'Maiden (Arap · DHÖW/DHT)' : 'Maiden'}${restrictions.includes('Dişi') ? ' · Dişi' : ''}`,
        chaos: false,
        allowSingle: false,
        emphasis: ['Orijin (baba/kısrak babası)', 's20 idman puanı', 'takı değişikliği', ...restrictions],
        note: `Yerli maiden — satış maiden kaos çarpanı yok; orijin, s20 ve takı değişikliği ağırlığı öne çıkar.${restrictionNote}`
      };
    }
    if (/handikap|handicap/i.test(text)) {
      const grade = numbered(/\bHANDIKAP\s*(\d{1,2})\b/);
      return {
        key: 'handicap',
        family: 'handicap',
        label: grade ? `Handikap ${grade}` : 'Handikap',
        chaos: false,
        allowSingle: false,
        emphasis: ['hafif kilo (46-53 kg)', 'iç kulvar (St 1-4)'],
        note: 'Denge ve sürpriz koşusu — 46-53 kg ve St 1-4 avantajı; 13+ atlı handikap kaos/yayma ayağıdır.'
      };
    }
    if (/sartli|conditional/i.test(text)) {
      const grade = numbered(/\bSARTLI\s*(\d{1,2})\b/);
      return {
        key: 'conditional',
        family: 'conditional',
        label: `${grade ? `Şartlı ${grade}` : 'Şartlı'}${restrictionLabel}`,
        chaos: false,
        allowSingle: true,
        emphasis: ['HP', 'mesafe derecesi', ...restrictions],
        note: `Sınıf & hedef yarış — kilo farkı dar, yüksek HP ve mesafe derecesi olan at öne çıkar.${restrictionNote}`
      };
    }
    if (/grup|\bG[123]\b|listed/i.test(text)) {
      const grade = text.match(/(?:\bGRUP\s*([123])\b)|(?:\b(G[123])\b)/);
      const gradeLabel = grade ? (grade[1] || grade[2]) : null;
      return {
        key: 'group',
        family: 'quality',
        label: gradeLabel ? `Grup G${String(gradeLabel).replace(/^G/i, '')}` : 'Grup/Listed',
        chaos: false,
        allowSingle: true,
        emphasis: ['HP', 'En İyi Derece', 'birinci sınıf jokey'],
        note: 'Kalite & sınıf koşusu — kaos ayağı sayılmaz; HP, En İyi Derece ve birinci sınıf jokey korunur.'
      };
    }
    if (/\bKV\s*[- ]?\s*([6-9])\b|kisa vade/i.test(text)) {
      const grade = numbered(/\bKV\s*[- ]?\s*([6-9])\b/);
      return {
        key: 'shortVacation',
        family: 'quality',
        label: grade ? `KV-${grade}` : 'Kısa Vade',
        chaos: false,
        allowSingle: true,
        emphasis: ['HP', 'En İyi Derece', 'birinci sınıf jokey'],
        note: 'Kısa vade kalite koşusu — kaos ayağı sayılmaz; sınıf ve derece üstünlüğü korunur.'
      };
    }
    return {
      key: 'open',
      family: 'open',
      label: 'Açık Koşu',
      chaos: false,
      allowSingle: false,
      emphasis: [],
      note: 'Özel koşu türü tanınmadı; genel denge kuralları geçerli.'
    };
  }

  function trackCharacter(city) {
    const folded = fold(city);
    if (SHORT_TRACKS.some((track) => folded.includes(fold(track)))) {
      return { key: 'short', label: 'Kısa düzlük / keskin viraj', city: String(city || '') };
    }
    if (LONG_TRACKS.some((track) => folded.includes(fold(track)))) {
      return { key: 'long', label: 'Uzun düzlük', city: String(city || '') };
    }
    return { key: 'unknown', label: 'Pist karakteri tanınmadı', city: String(city || '') };
  }

  function parseBestTime(value) {
    const text = String(value || '').trim();
    if (!text) return null;
    const colon = text.match(/^(\d+):(\d+(?:[.,]\d+)?)$/);
    if (colon) return Number(colon[1]) * 60 + Number(colon[2].replace(',', '.'));
    const parts = text.split('.').map((part) => Number(part));
    if (parts.some((part) => !Number.isFinite(part))) return null;
    if (parts.length === 3) return parts[0] * 60 + parts[1] + parts[2] / 100;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] ?? null;
  }

  function totalWeight(horse) {
    const base = numeric(horse?.weight);
    const extra = numeric(horse?.weightExtra) ?? 0;
    if (base === null) return { base: null, extra, total: null };
    return { base, extra, total: round(base + extra, 2) };
  }

  function startOf(horse) {
    const start = numeric(horse?.programStartNumber ?? horse?.startStall);
    const tack = (Array.isArray(horse?.tack) ? horse.tack : []).map((code) => String(code).toUpperCase());
    return { start, isDisStart: tack.includes('DS') };
  }

  function isApprentice(horse) {
    const folded = fold(horse?.jockey);
    return /\bAP\b|APRANTI/.test(folded);
  }

  function tackCodes(horse) {
    return (Array.isArray(horse?.tack) ? horse.tack : []).map((code) => String(code).toUpperCase()).filter(Boolean);
  }

  function isArabian(race) {
    const text = fold([race?.breed, race?.raceTypeCategory, race?.raceType, race?.title, race?.type].filter(Boolean).join(' '));
    return /\b(?:DHOW|DHT|ARAP|ARABIAN)\b/.test(text);
  }

  function wetTrack(race) {
    const folded = fold([race?.trackCondition, race?.surfaceChange, race?.raceType, race?.title].filter(Boolean).join(' '));
    return WET_CONDITIONS.test(folded);
  }

  function lineageMatches(horse, list) {
    const names = [horse?.sire, horse?.damSire, horse?.dam].map(fold);
    return list.find((line) => names.some((name) => name && name.includes(fold(line)))) || null;
  }

  function push(list, signal) {
    if (!signal) return;
    if (signal.type && list.some((entry) => entry.type === signal.type)) return;
    list.push(signal);
  }

  function analyzeRace(race, options = {}) {
    if (!race) {
      return { raceNo: null, isDomestic: false, raceType: null, horses: [], bankoCandidates: [], ekuriGroups: [], signals: [] };
    }
    if (!isDomesticRace(race, options)) {
      return {
        raceNo: race?.no ?? null,
        isDomestic: false,
        raceType: null,
        track: null,
        breed: null,
        wetTrack: false,
        fieldSize: Array.isArray(race?.horses) ? race.horses.length : 0,
        ekuriGroups: [],
        bankoCandidates: [],
        horses: [],
        signals: []
      };
    }

    const horses = (Array.isArray(race?.horses) ? race.horses : []).filter((horse) => horse && !isScratched(horse));
    const fieldSize = horses.length;
    const distance = Number(options.distance) || Number(race?.distance) || 0;
    const active = options.activeTrack || (options.text && deps.activeTrack?.resolve
      ? deps.activeTrack.resolve(options.text, { venues: options.venues })
      : null);
    const city = options.city || active?.city || race?.city || '';
    const type = raceTypeOf(race);
    const track = trackCharacter(city);
    const arabian = isArabian(race);
    const wet = wetTrack(race);
    const weights = horses.map((horse) => totalWeight(horse).total).filter(Number.isFinite);
    const weightMedian = median(weights);
    const hpValues = horses.map((horse) => numeric(horse?.handicapPoints ?? horse?.hp)).filter(Number.isFinite);
    const hpMedian = median(hpValues);
    const times = horses.map((horse) => parseBestTime(horse?.bestTime)).filter(Number.isFinite);
    const timeMedian = median(times);

    const ekuriByGroup = new Map();
    for (const horse of horses) {
      const group = String(horse?.couplingGroup || '').trim();
      if (!group) continue;
      if (!ekuriByGroup.has(group)) ekuriByGroup.set(group, []);
      ekuriByGroup.get(group).push(horse);
    }
    const ekuriGroups = [];
    for (const [group, members] of ekuriByGroup) {
      if (members.length < 2) continue;
      ekuriGroups.push({
        group,
        horses: members.map((horse) => ({ number: horseNumber(horse), name: horseName(horse) })),
        points: 3,
        note: `Resmi eküri: ${members.map((horse) => `#${horseNumber(horse) ?? '?'} ${horseName(horse)}`).join(' + ')}`
      });
    }
    const ekuriMembers = new Set(ekuriGroups.flatMap((entry) => entry.horses.map((horse) => horse.number)));

    const perHorse = horses.map((horse) => {
      const number = horseNumber(horse);
      const name = horseName(horse);
      const weight = totalWeight(horse);
      const start = startOf(horse);
      const kgs = numeric(horse?.daysSinceLastRace ?? horse?.kgs);
      const s20 = numeric(horse?.s20);
      const hp = numeric(horse?.handicapPoints ?? horse?.hp);
      const bestTime = parseBestTime(horse?.bestTime);
      const apprentice = isApprentice(horse);
      const signals = [];

      // 1) Track character: short straight/sharp turns punish outside draws, long straights
      // soften the outside penalty and let light weights use the run-in.
      if (track.key === 'short' && distance >= 1200 && distance <= 1500) {
        if (start.start >= 1 && start.start <= 4) {
          push(signals, { type: 'short-inside', label: 'Kısa pist · İç Kulvar Avantajı', points: 4, tone: 'good', note: `St ${start.start} · ${distance} m` });
        } else if (start.start >= 10 || start.isDisStart) {
          push(signals, { type: 'short-outside', label: 'Kısa pist · Dış Kulvar Cezası', points: -4, tone: 'warn', note: `St ${start.start ?? '?'}${start.isDisStart ? ' DS' : ''}` });
        }
      }
      if (track.key === 'long') {
        if (start.start >= 10 || start.isDisStart) {
          push(signals, { type: 'long-outside', label: 'Uzun düzlük · Dış Kulvar Toleransı', points: -2, tone: 'warn', note: `St ${start.start ?? '?'}${start.isDisStart ? ' DS' : ''} · ceza yumuşatıldı` });
        }
        if (type.key !== 'handicap' && distance >= 1400 && weight.total !== null && (weight.total <= 53 || (weightMedian !== null && weight.total <= weightMedian - 0.5))) {
          push(signals, { type: 'long-light', label: 'Uzun düzlük · Hafif Sıklet Sprinti', points: 3, tone: 'good', note: `${weight.total} kg` });
        }
      }
      if (type.key === 'handicap' && weight.total !== null
        && (weight.total <= 53 || (weightMedian !== null && weight.total <= weightMedian - 1))) {
        push(signals, { type: 'handicap-light', label: 'Handikap · Hafif Sıklet Avantajı', points: 3, tone: 'good', note: `${weight.total} kg (46-53 kg veya saha medyanının 1 kg altı)` });
      }

      // 2) Arabian vs English: Arabian races lean on frequent-run stamina, s20 and proven
      // domestic sire lines; English races lean on the best-time gap and handicap points.
      if (arabian) {
        if (kgs !== null && kgs >= 7 && kgs <= 21) {
          push(signals, { type: 'arabian-stamina', label: 'Arap · Sık Koşu Dayanıklılığı', points: 3, tone: 'good', note: `KGS ${kgs} gün` });
        }
        if (s20 !== null && s20 >= 16) {
          push(signals, { type: 'arabian-s20', label: 'Arap · İdman Puanı', points: 2, tone: 'good', note: `s20 ${s20}` });
        }
        const arabianSire = lineageMatches(horse, ARABIAN_SIRES);
        if (arabianSire) {
          push(signals, { type: 'arabian-sire', label: 'Arap · Kanıtlanmış Aygır Hattı', points: 3, tone: 'good', note: arabianSire });
        }
      } else {
        if (bestTime !== null && timeMedian !== null && bestTime <= timeMedian - 0.5) {
          push(signals, { type: 'english-best-time', label: 'İngiliz · En İyi Derece Üstünlüğü', points: 3, tone: 'good', note: `${String(horse?.bestTime).trim()} (saha med. ${round(timeMedian, 2)} sn)` });
        }
        if (hp !== null && hpMedian !== null && hp >= hpMedian + 5) {
          push(signals, { type: 'english-hp', label: 'İngiliz · HP Farkı', points: 2, tone: 'good', note: `HP ${hp} (saha med. ${round(hpMedian, 1)})` });
        }
      }

      // 3) Apprentice allowance vs extra weight: the printed "52+2.00" is 54 kg total.
      if (apprentice && weight.total !== null && weight.total >= 46 && weight.total <= 52
        && (type.key === 'handicap' || distance >= 1600)) {
        push(signals, { type: 'apprentice-allowance', label: 'Apranti İndirimi · Sıklet Avantajı', points: 3, tone: 'good', note: `${weight.total} kg · AP` });
      }
      if (weight.extra > 0) {
        const heavy = weight.extra >= 3 || (weight.total !== null && weight.total >= 59);
        push(signals, {
          type: 'extra-weight',
          label: heavy ? 'Fazla Kilo Riski' : 'Fazla Kilo Hesabı',
          points: heavy ? -3 : 0,
          tone: heavy ? 'warn' : 'info',
          note: `${weight.base}+${weight.extra} → ${weight.total} kg`
        });
      } else if (weight.total !== null && weight.total >= 59) {
        push(signals, { type: 'heavy-weight', label: 'Ağır Sıklet Riski', points: -3, tone: 'warn', note: `${weight.total} kg` });
      }

      // 4) Ideal rest window (14-35 days) and tack + s20 readiness.
      if (kgs !== null && kgs >= 14 && kgs <= 35) {
        push(signals, { type: 'ideal-rest', label: 'İdeal Dinlenme (14-35 gün)', points: 2, tone: 'good', note: `KGS ${kgs} gün` });
      } else if (kgs !== null && kgs > 90) {
        push(signals, { type: 'long-rest', label: 'Uzun Ara Riski', points: -3, tone: 'warn', note: `KGS ${kgs} gün` });
      }
      const codes = tackCodes(horse);
      const readyTack = codes.find((code) => TACK_CODES.includes(code));
      if (readyTack && s20 !== null && s20 >= 16) {
        push(signals, { type: 'tack-ready', label: 'Takı + İdman Hazırlığı', points: 3, tone: 'good', note: `${readyTack} · s20 ${s20}` });
      } else if (type.key === 'maiden' && s20 !== null && s20 >= 16) {
        push(signals, { type: 'maiden-s20', label: 'İdman Puanı (s20)', points: 2, tone: 'good', note: `s20 ${s20}` });
      }
      const origin = [horse?.sire, horse?.damSire].map((value) => String(value || '').trim()).filter(Boolean);
      if (type.key === 'maiden' && origin.length) {
        push(signals, { type: 'maiden-origin', label: 'Orijin Kayıtlı (baba/kısrak babası)', points: 2, tone: 'good', note: origin.join(' · ') });
      }

      // 5) Official eküri tactical support.
      if (number && ekuriMembers.has(number)) {
        push(signals, { type: 'ekuri-support', label: 'Resmi Eküri Taktik Desteği', points: 3, tone: 'good', note: 'Aynı eküri grubunda taktik destek' });
      }

      // 6) Wet / heavy track lineage fit.
      if (wet) {
        const wetLine = lineageMatches(horse, WET_LINES);
        if (wetLine) {
          push(signals, { type: 'wet-lineage', label: 'Islak Pist Uyumu (kan hattı)', points: 3, tone: 'good', note: wetLine });
        }
      }

      return {
        number,
        name,
        totalWeight: weight.total,
        baseWeight: weight.base,
        extraWeight: weight.extra,
        apprentice,
        start: start.start,
        isDisStart: start.isDisStart,
        kgs,
        s20,
        signals,
        points: signals.reduce((sum, signal) => sum + (Number(signal.points) || 0), 0)
      };
    });

    const bankoCandidates = [];
    if (type.allowSingle) {
      for (const horse of horses) {
        const number = horseNumber(horse);
        const hp = numeric(horse?.handicapPoints ?? horse?.hp);
        const bestTime = parseBestTime(horse?.bestTime);
        if (hp === null || hpMedian === null || hp < hpMedian + 5) continue;
        if (bestTime === null || timeMedian === null || bestTime > timeMedian) continue;
        bankoCandidates.push({
          number,
          name: horseName(horse),
          note: `HP ${hp} (saha med. ${round(hpMedian, 1)}) · En İyi D. ${String(horse?.bestTime).trim()}`
        });
      }
    }

    const chaos = type.key === 'handicap' && fieldSize >= 13;
    return {
      raceNo: race?.no ?? null,
      isDomestic: true,
      raceType: { ...type, chaos },
      track,
      breed: { key: arabian ? 'arabian' : 'english', label: arabian ? 'Arap (DHÖW/DHT)' : 'İngiliz' },
      wetTrack: wet,
      fieldSize,
      weightMedian: weightMedian === null ? null : round(weightMedian, 2),
      ekuriGroups,
      bankoCandidates,
      chaos,
      coverLeg: chaos,
      horses: perHorse,
      signals: perHorse.flatMap((entry) => entry.signals.map((signal) => ({ ...signal, number: entry.number, name: entry.name })))
    };
  }

  function analyzeBulletin(races, options = {}) {
    const list = Array.isArray(races) ? races : [];
    const perRace = list.map((race) => analyzeRace(race, options));
    const domestic = perRace.filter((race) => race.isDomestic);
    return {
      races: perRace,
      domesticRaces: domestic.length,
      raceTypes: domestic.map((race) => ({ raceNo: race.raceNo, key: race.raceType?.key, label: race.raceType?.label, chaos: race.chaos })),
      chaosLegs: domestic.filter((race) => race.chaos).map((race) => race.raceNo),
      bankoCandidates: domestic.flatMap((race) => race.bankoCandidates.map((entry) => ({ ...entry, raceNo: race.raceNo }))),
      ekuriGroups: domestic.flatMap((race) => race.ekuriGroups.map((entry) => ({ ...entry, raceNo: race.raceNo }))),
      signals: domestic.reduce((total, race) => total + race.signals.length, 0)
    };
  }

  return {
    isDomesticRace,
    raceTypeOf,
    trackCharacter,
    parseBestTime,
    totalWeight,
    isApprentice,
    isArabian,
    wetTrack,
    analyzeRace,
    analyzeBulletin,
    DOMESTIC_COURSES,
    ARABIAN_SIRES,
    WET_LINES
  };
});
