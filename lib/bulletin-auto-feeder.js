// ============================================================================
// v328.0 — OTOMATİK HAM BÜLTEN HAFIZASI VE EĞİTİM BESLEME ROBOTU
// (window.RaceBulletinAutoFeeder)
// ----------------------------------------------------------------------------
// Normal analizde yapıştırılan ham bülteni, atların ham metriklerini, 29 robot +
// Baş Orkestratör kararlarını tek kayıtta saklar. Sonuç geldiğinde aynı kaydı
// sonuçla eşler; öğrenme motorunun güncellemesi mevcut `runLearningUpdate`
// yolunda yapılır. Bu modül yalnız kayıt/eşleme üretir.
//
// KIRMIZI ÇİZGİ: puanlama, KURAL A/B bütçe, kupon matematiği ve arşiv şeması
// değişmez. Saf UMD; DOM/ağ/Math.random/duvar saati yok (saat enjekte edilir).
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.RaceBulletinAutoFeeder = factory(root);
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'bulletin-auto-feeder-1.0.0';
  const MAX_BULLETINS = 20;
  const MAX_TEXT_CHARS = 400_000;
  const MAX_TOTAL_TEXT_CHARS = 1_200_000;

  function num(value) {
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
      .replace(/^-+|-+$/g, '') || 'genel';
  }

  function fnv1a(text) {
    let hash = 0x811c9dc5;
    const value = String(text ?? '');
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash >>> 0;
  }

  function isForeign(record = {}) {
    const code = String(record.countryCode || '').toLocaleUpperCase('tr-TR');
    if (record.foreign === true) return true;
    if (code && code !== 'TR') return true;
    return /yabanci|foreign|abd|usa|gb|ire|aus|arg|chl|zaf|fra|uae/i.test(String(record.country || ''));
  }

  function fingerprint({ date, city, text } = {}) {
    const body = String(text || '');
    return `${String(date || '').slice(0, 10)}|${fold(city)}|${fnv1a(body).toString(16).padStart(8, '0')}`;
  }

  function compactHorse(horse = {}) {
    const features = horse.features && typeof horse.features === 'object' ? { ...horse.features } : null;
    return {
      number: Number(horse.number ?? horse.no) || null,
      name: String(horse.name || ''),
      agf: num(horse.agf),
      odds: num(horse.odds ?? horse.ganyan),
      hp: num(horse.handicapPoints ?? horse.hp),
      form: String(horse.form ?? horse.last6 ?? ''),
      kgs: num(horse.daysSinceLastRace ?? horse.kgs),
      s20: num(horse.s20),
      bestTime: String(horse.bestTime ?? ''),
      weight: num(horse.weight),
      weightExtra: num(horse.weightExtra),
      jockey: String(horse.jockey || ''),
      trainer: String(horse.trainer || ''),
      sire: String(horse.sire || ''),
      dam: String(horse.dam || ''),
      damSire: String(horse.damSire || ''),
      startStall: num(horse.startStall ?? horse.programStartNumber),
      tack: Array.isArray(horse.tack) ? horse.tack.slice(0, 12) : horse.tack || null,
      timePace: num(horse.timePace),
      classMovement: horse.classMovement || null,
      score: num(horse.score),
      modelShare: num(horse.modelShare),
      features
    };
  }

  function compactRace(race = {}) {
    return {
      no: Number(race.no) || null,
      type: String(race.type || race.raceType || ''),
      surface: String(race.surface || ''),
      distance: num(race.distance),
      city: String(race.city || ''),
      countryCode: String(race.countryCode || ''),
      horses: (Array.isArray(race.horses) ? race.horses : []).map(compactHorse)
    };
  }

  function compactAnalysis(analysis = []) {
    return (Array.isArray(analysis) ? analysis : []).map((race) => ({
      no: Number(race.no) || null,
      date: String(race.date || ''),
      city: String(race.city || ''),
      type: String(race.type || ''),
      surface: String(race.surface || ''),
      runId: String(race.runId || ''),
      horses: (Array.isArray(race.horses) ? race.horses : []).map(compactHorse)
    }));
  }

  function compactTelemetry(ledger = null, runId = '') {
    if (!ledger || typeof ledger !== 'object') return null;
    const entries = (Array.isArray(ledger.entries) ? ledger.entries : [])
      .filter((entry) => !runId || entry.runId === runId)
      .slice(-12);
    return {
      runId: String(runId || ''),
      entries: entries.map((entry) => ({
        runId: String(entry.runId || ''),
        date: String(entry.date || ''),
        city: String(entry.city || ''),
        raceNo: Number(entry.raceNo) || null,
        master: entry.master || null,
        bots: entry.bots || {}
      })),
      coupons: (Array.isArray(ledger.coupons) ? ledger.coupons : []).filter((coupon) => !runId || coupon.runId === runId).slice(-4)
    };
  }

  function pruneBulletins(list) {
    const rows = (Array.isArray(list) ? list : [])
      .filter((row) => row && typeof row === 'object' && row.id && row.text)
      .sort((a, b) => String(b.updatedAt || b.savedAt || '').localeCompare(String(a.updatedAt || a.savedAt || '')));
    const kept = [];
    let chars = 0;
    for (const row of rows) {
      const textChars = String(row.text || '').length;
      if (kept.length >= MAX_BULLETINS) break;
      if (kept.length && chars + textChars > MAX_TOTAL_TEXT_CHARS) break;
      kept.push(row);
      chars += textChars;
    }
    return kept;
  }

  function recordBulletin({ bulletins, text, date, city, countryCode, foreign, parsedRaces, analysis, ledger, runId, now } = {}) {
    const raw = String(text || '');
    if (!raw.trim()) return { bulletins: pruneBulletins(bulletins), record: null, created: false };
    const id = fingerprint({ date, city, text: raw });
    const timestamp = typeof now === 'string' ? now : null;
    const existing = (Array.isArray(bulletins) ? bulletins : []).find((row) => row.id === id) || null;
    const record = {
      id,
      fingerprint: id,
      date: String(date || '').slice(0, 10),
      city: String(city || '').slice(0, 80),
      countryCode: String(countryCode || '').toLocaleUpperCase('tr-TR'),
      foreign: Boolean(foreign ?? isForeign({ countryCode, foreign })),
      text: raw.slice(0, MAX_TEXT_CHARS),
      textLength: raw.length,
      races: (Array.isArray(parsedRaces) ? parsedRaces : []).slice(0, 40).map(compactRace),
      analysis: compactAnalysis(analysis),
      telemetry: compactTelemetry(ledger, runId),
      result: existing?.result || null,
      resultLinked: Boolean(existing?.resultLinked),
      savedAt: existing?.savedAt || timestamp,
      updatedAt: timestamp || existing?.updatedAt || null
    };
    const next = [record, ...(Array.isArray(bulletins) ? bulletins : []).filter((row) => row.id !== id)];
    return { bulletins: pruneBulletins(next), record, created: !existing };
  }

  function outcomeMatchesRecord(outcome, record) {
    if (!outcome || !record) return false;
    const sameDate = !record.date || !outcome.date || String(record.date).slice(0, 10) === String(outcome.date).slice(0, 10);
    const sameCity = !record.city || !outcome.city || fold(record.city) === fold(outcome.city);
    if (!sameDate || !sameCity) return false;
    const winner = Number(outcome.winner);
    if (!Number.isSafeInteger(winner)) return false;
    const horses = (record.analysis || []).flatMap((race) => race.horses || []);
    const winnerHorse = horses.find((horse) => Number(horse.number) === winner) || null;
    if (winnerHorse) return true;
    const winnerName = fold(outcome.winnerName || '');
    return Boolean(winnerName && horses.some((horse) => fold(horse.name) === winnerName));
  }

  function feedResults({ bulletins, outcomes, now } = {}) {
    const timestamp = typeof now === 'string' ? now : null;
    const rows = Array.isArray(bulletins) ? bulletins.map((row) => ({ ...row })) : [];
    const matched = [];
    for (const outcome of Array.isArray(outcomes) ? outcomes : []) {
      const record = rows.find((row) => outcomeMatchesRecord(outcome, row)) || null;
      if (!record) continue;
      const result = record.result && typeof record.result === 'object' ? { ...record.result } : { outcomes: [] };
      const key = `${outcome.date || ''}|${fold(outcome.city)}|${Number(outcome.raceNo)}|${Number(outcome.winner)}`;
      const outcomesList = Array.isArray(result.outcomes) ? result.outcomes.slice() : [];
      if (!outcomesList.some((entry) => entry.key === key)) {
        outcomesList.push({
          key,
          date: String(outcome.date || ''),
          city: String(outcome.city || ''),
          raceNo: Number(outcome.raceNo) || null,
          winner: Number(outcome.winner) || null,
          winnerName: String(outcome.winnerName || ''),
          at: String(outcome.at || '')
        });
      }
      record.result = { ...result, outcomes: outcomesList, linkedAt: timestamp || result.linkedAt || null };
      record.resultLinked = true;
      record.updatedAt = timestamp || record.updatedAt || null;
      matched.push({ id: record.id, raceNo: Number(outcome.raceNo) || null, winner: Number(outcome.winner) || null });
    }
    return { bulletins: pruneBulletins(rows), linked: matched.length, matched };
  }

  function summary(bulletins) {
    const rows = Array.isArray(bulletins) ? bulletins : [];
    return {
      total: rows.length,
      linked: rows.filter((row) => row.resultLinked).length,
      domestic: rows.filter((row) => row.foreign !== true).length,
      foreign: rows.filter((row) => row.foreign === true).length,
      rawChars: rows.reduce((sum, row) => sum + Number(row.textLength || String(row.text || '').length || 0), 0)
    };
  }

  return {
    VERSION,
    MAX_BULLETINS,
    MAX_TEXT_CHARS,
    fingerprint,
    isForeign,
    recordBulletin,
    feedResults,
    outcomeMatchesRecord,
    summary
  };
});
