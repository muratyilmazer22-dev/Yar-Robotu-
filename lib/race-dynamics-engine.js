// ============================================================================
// v328.0 — YARIŞ DİNAMİĞİ, TEMPO SENARYOSU VE TAKTİK ÖZET
// (window.RaceDynamicsEngine)
// ----------------------------------------------------------------------------
// Yalnız bültendeki gerçek alanları kullanır: mesafe, geçmiş derece/timePace,
// kulvar/start, kilo, sınıf yönü, takı, KGS, jokey uyumu ve varsa runningStyle.
// Veri yoksa rol/senaryo "veri yetersiz" kalır; uydurma stil veya süre yazılmaz.
//
// KIRMIZI ÇİZGİ: puanlama ağırlığı, KURAL A bütçe dağıtımı, kupon matematiği ve
// arşiv şeması değişmez. Yalnız okur, sınıflandırır ve teşhis üretir.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.RaceDynamicsEngine = factory(root);
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'race-dynamics-engine-1.0.0';
  const MIN_SAMPLES = 3;

  const ROLE_LABELS = Object.freeze({
    front: 'Tempo Belirleyici / Kaçak',
    tactical: 'Taktik Takipçi',
    closer: 'Son Düzlük Sprintçisi',
    unknown: 'Rol Belirsiz'
  });

  const SCENARIO_LABELS = Object.freeze({
    'olu-tempo': 'Ölü Tempo / Tek Kaçak Avantajı',
    'tek-kacak': 'Tek Kaçak Avantajı',
    dengeli: 'Dengeli Tempo',
    'yuksek-tempo': 'Yüksek Tempo / Sprint Savaşı',
    'veri-yetersiz': 'Veri Yetersiz'
  });

  function num(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function round(value, digits = 3) {
    const factor = 10 ** digits;
    return Math.round(Number(value) * factor) / factor;
  }

  function fold(value) {
    return String(value ?? '')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function isForeignRace(race = {}) {
    const code = String(race.countryCode || '').toLocaleUpperCase('tr-TR');
    if (race.foreign === true || race.isForeign === true) return true;
    if (code && code !== 'TR') return true;
    return /yabanci|foreign|abd|usa|gb|ire|aus|arg|chl|zaf|fra|uae/i.test(String(race.country || ''));
  }

  function percentile(values, ratio) {
    if (!values.length) return null;
    const sorted = values.slice().sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * ratio)))];
  }

  function paceOf(horse) {
    const direct = num(horse?.timePace);
    return direct !== null && direct > 0 ? direct : null;
  }

  function styleRole(horse) {
    const style = fold(horse?.runningStyle || horse?.style || horse?.paceStyle || '');
    if (!style) return null;
    if (/front|onde|lider|kacak|pace|leading/.test(style)) return 'front';
    if (/closer|sprinter|geriden|bekleyen|kapanis/.test(style)) return 'closer';
    if (/stalker|taktik|takip|presser|on-grup/.test(style)) return 'tactical';
    return null;
  }

  function roleForHorse(horse, context) {
    const explicit = styleRole(horse);
    if (explicit) return { role: explicit, source: 'runningStyle', proxy: false };
    const pace = paceOf(horse);
    if (pace === null || context.paceLow === null || context.paceHigh === null) {
      return { role: 'unknown', source: 'veri-yok', proxy: true };
    }
    const start = num(horse?.startStall ?? horse?.programStartNumber);
    const form = num(horse?.features?.form);
    if (pace <= context.paceLow && (start === null || start <= 8)) {
      return { role: 'front', source: 'timePace+start (vekil)', proxy: true };
    }
    if (pace >= context.paceHigh && (form === null || form >= 45)) {
      return { role: 'closer', source: 'timePace+form (vekil)', proxy: true };
    }
    return { role: 'tactical', source: 'timePace (vekil)', proxy: true };
  }

  function tacticalSignals(horse, context) {
    const features = horse?.features || {};
    const weight = num(horse?.weight);
    const signals = [];
    if (horse?.classMovement?.direction === 'düşüş' || horse?.classMovement?.direction === 'dusus') signals.push('sınıf düşüşü');
    if (weight !== null && context.meanWeight !== null && weight <= context.meanWeight - 1.5) signals.push('kilo avantajı');
    else if ((num(features.weightFit) ?? 0) >= 65) signals.push('kilo avantajı');
    if (num(horse?.tackStarts) === 0 || (num(features.tackFit) !== null && num(features.tackFit) < 40)) signals.push('takı değişikliği');
    const kgs = num(horse?.daysSinceLastRace);
    if (kgs !== null && kgs >= 14 && kgs <= 60 && (num(features.restFit) ?? 0) >= 50) signals.push('ideal KGS');
    if ((num(features.jockeyFit) ?? 0) >= 60) signals.push('jokey uyumu');
    return signals;
  }

  function summarizeRace(race = {}, rankedInput = []) {
    const ranked = Array.isArray(rankedInput) ? rankedInput : [];
    if (ranked.length < 3) {
      return {
        version: VERSION,
        scenario: 'veri-yetersiz',
        label: SCENARIO_LABELS['veri-yetersiz'],
        note: 'Tempo senaryosu için en az 3 atın gerçek tempo/derece verisi gerekir.',
        roles: [],
        tactical: [],
        foreign: isForeignRace(race),
        proxy: true
      };
    }
    const paces = ranked.map(paceOf).filter((value) => value !== null);
    const context = {
      paceLow: percentile(paces, 0.33),
      paceHigh: percentile(paces, 0.67),
      meanWeight: (() => {
        const weights = ranked.map((horse) => num(horse?.weight)).filter((value) => value !== null);
        return weights.length ? round(weights.reduce((sum, value) => sum + value, 0) / weights.length, 2) : null;
      })()
    };
    const roles = ranked.map((horse) => {
      const role = roleForHorse(horse, context);
      return { number: Number(horse?.number) || null, name: String(horse?.name || ''), ...role };
    });
    const known = roles.filter((entry) => entry.role !== 'unknown');
    if (known.length < MIN_SAMPLES) {
      return {
        version: VERSION,
        scenario: 'veri-yetersiz',
        label: SCENARIO_LABELS['veri-yetersiz'],
        note: `Yalnız ${known.length} atın rolü gerçek veriden belirlenebildi; uydurma stil yazılmadı.`,
        roles,
        tactical: [],
        foreign: isForeignRace(race),
        proxy: true
      };
    }
    const front = known.filter((entry) => entry.role === 'front').length;
    const closer = known.filter((entry) => entry.role === 'closer').length;
    const spread = paces.length > 1 ? round((Math.max(...paces) - Math.min(...paces)) / Math.max(...paces), 4) : 0;
    let scenario = 'dengeli';
    if (front === 0) scenario = 'olu-tempo';
    else if (front === 1) scenario = 'tek-kacak';
    else if (front >= 3 || (front >= 2 && spread >= 0.08)) scenario = 'yuksek-tempo';
    const tactical = ranked.map((horse) => ({
      number: Number(horse?.number) || null,
      name: String(horse?.name || ''),
      signals: tacticalSignals(horse, context)
    })).filter((entry) => entry.signals.length);
    const note = scenario === 'yuksek-tempo'
      ? `${front} kaçak/ön grup at; sert tempo bekleniyor. Kapanışçı ve sprintçi rolündeki atlar taktik uyum sinyali alır.`
      : scenario === 'tek-kacak'
        ? 'Tek kaçak/ön grup at; ölü tempo ve kaçak avantajı senaryosu izlenir.'
        : scenario === 'olu-tempo'
          ? 'Kaçak rolü belirlenemedi; tempo ölü olabilir, taktik takipçiler öne çıkabilir.'
          : `${front} kaçak/ön grup at; dengeli tempo bekleniyor.`;
    return {
      version: VERSION,
      scenario,
      label: SCENARIO_LABELS[scenario],
      note,
      front,
      closer,
      spread,
      roles,
      tactical,
      foreign: isForeignRace(race),
      proxy: roles.some((entry) => entry.proxy)
    };
  }

  function scenarioMatched(scenario, winnerRole) {
    if (!scenario || scenario === 'veri-yetersiz' || !winnerRole || winnerRole === 'unknown') return null;
    if (scenario === 'tek-kacak' || scenario === 'olu-tempo') return winnerRole === 'front' || winnerRole === 'tactical';
    if (scenario === 'yuksek-tempo') return winnerRole === 'closer' || winnerRole === 'tactical';
    return true;
  }

  function auditOutcome({ race, ranked, winner, scenario } = {}) {
    const summary = scenario || summarizeRace(race, ranked);
    const winnerNumber = Number(winner?.number ?? winner);
    const winnerEntry = (summary.roles || []).find((entry) => Number(entry.number) === winnerNumber) || null;
    const matched = scenarioMatched(summary.scenario, winnerEntry?.role);
    return {
      scenario: summary.scenario,
      label: summary.label,
      winnerRole: winnerEntry?.role || 'unknown',
      winnerNumber: Number.isSafeInteger(winnerNumber) ? winnerNumber : null,
      matched,
      note: matched === null ? 'Senaryo veya kazanan rolü doğrulanamadı; öğrenmeye yazılmadı.' : (matched ? 'Senaryo kazanan rolüyle uyumlu.' : 'Senaryo kazanan rolüyle uyumsuz; taktik ağırlığı sorgulanır.')
    };
  }

  function postRaceAudit({ entries, outcomes, scope } = {}) {
    const outcomeIndex = new Map();
    for (const outcome of Array.isArray(outcomes) ? outcomes : []) {
      const winner = Number(outcome?.winner);
      if (!Number.isSafeInteger(winner)) continue;
      outcomeIndex.set(`${outcome.date || ''}|${fold(outcome.city)}|${Number(outcome.raceNo)}`, winner);
    }
    const buckets = { domestic: { samples: 0, matched: 0 }, foreign: { samples: 0, matched: 0 } };
    for (const entry of Array.isArray(entries) ? entries : []) {
      const foreign = entry.foreign === true || isForeignRace({ countryCode: entry.countryCode, country: entry.country, foreign: entry.foreign });
      if (scope && (scope === 'foreign') !== foreign) continue;
      const winner = outcomeIndex.get(`${entry.date || ''}|${fold(entry.city)}|${Number(entry.raceNo)}`);
      if (!Number.isSafeInteger(winner)) continue;
      const audit = entry.dynamics ? auditOutcome({ race: entry, ranked: entry.horses, winner, scenario: entry.dynamics }) : null;
      if (!audit || audit.matched === null) continue;
      const bucket = buckets[foreign ? 'foreign' : 'domestic'];
      bucket.samples += 1;
      if (audit.matched) bucket.matched += 1;
    }
    return {
      domestic: { ...buckets.domestic, rate: buckets.domestic.samples ? round(buckets.domestic.matched / buckets.domestic.samples, 4) : null },
      foreign: { ...buckets.foreign, rate: buckets.foreign.samples ? round(buckets.foreign.matched / buckets.foreign.samples, 4) : null }
    };
  }

  return {
    VERSION,
    ROLE_LABELS,
    SCENARIO_LABELS,
    isForeignRace,
    summarizeRace,
    scenarioMatched,
    auditOutcome,
    postRaceAudit,
    tacticalSignals
  };
});
