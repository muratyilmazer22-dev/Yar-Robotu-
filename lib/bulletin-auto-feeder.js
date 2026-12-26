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
  const MAX_FULL_BYTES = 500_000;
  const MAX_TOTAL_BYTES = 900_000;

  function byteLength(value) {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  }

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

  // Bulut ucu öğrenme kaydının tamamını 1,5 MB ile sınırlar. En yeni kayıtlar tam tutulur;
  // bütçe aşılınca eskilerin ağır alanları (koşu özeti, robot dökümü) bırakılır, sonuç
  // eşleşmesi için gereken at numarası ve adı kalır.
  function slimRecord(row) {
    return {
      ...row,
      races: [],
      telemetry: null,
      analysis: (row.analysis || []).map((race) => ({
        ...race,
        horses: (race.horses || []).map((horse) => ({ number: horse.number, name: horse.name }))
      }))
    };
  }

  function pruneBulletins(list) {
    const rows = (Array.isArray(list) ? list : [])
      .filter((row) => row && typeof row === 'object' && row.id && row.text)
      .sort((a, b) => String(b.updatedAt || b.savedAt || '').localeCompare(String(a.updatedAt || a.savedAt || '')));
    const kept = [];
    let chars = 0;
    let bytes = 0;
    for (const row of rows) {
      const textChars = String(row.text || '').length;
      if (kept.length >= MAX_BULLETINS) break;
      if (kept.length && chars + textChars > MAX_TOTAL_TEXT_CHARS) break;
      let next = row;
      let size = byteLength(next);
      if (kept.length && bytes + size > MAX_FULL_BYTES) {
        next = slimRecord(row);
        size = byteLength(next);
        if (bytes + size > MAX_TOTAL_BYTES) break;
      }
      kept.push(next);
      chars += textChars;
      bytes += size;
    }
    return kept;
  }

  // Kutu biriktirerek büyüdüğünde aynı kart yeni kayıt açmaz: aynı tarih ve hipodromda eski
  // metnin satırlarının en az %80'i yeni metinde duruyorsa eski kaydın kimliği korunur.
  function grownRecord(bulletins, { date, city, text }) {
    const lines = (value) => String(value || '').split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const fresh = new Set(lines(text));
    return (Array.isArray(bulletins) ? bulletins : []).find((row) => {
      if (row.date !== String(date || '').slice(0, 10) || fold(row.city) !== fold(city)) return false;
      const old = lines(row.text);
      return old.length >= 3 && old.filter((line) => fresh.has(line)).length >= old.length * 0.8;
    }) || null;
  }

  function recordBulletin({ bulletins, text, date, city, countryCode, foreign, parsedRaces, analysis, ledger, runId, now } = {}) {
    const raw = String(text || '');
    if (!raw.trim()) return { bulletins: pruneBulletins(bulletins), record: null, created: false };
    const textId = fingerprint({ date, city, text: raw });
    const timestamp = typeof now === 'string' ? now : null;
    const existing = (Array.isArray(bulletins) ? bulletins : []).find((row) => row.id === textId)
      || grownRecord(bulletins, { date, city, text: raw });
    const id = existing?.id || textId;
    const record = {
      id,
      fingerprint: textId,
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

  function outcomeDate(outcome) {
    return String(outcome?.date || outcome?.at || '').slice(0, 10);
  }

  // Sonuç yalnız AYNI koşunun kaydına bağlanır: koşu numarası + kazananın numarası tutmalı, iki
  // tarafta da isim varsa isim de tutmalıdır. (Önceden kazanan numarası herhangi bir koşudaki
  // herhangi bir atla eşleşince kayıt "sonuç bağlı" sayılıyordu.)
  function outcomeMatchesRecord(outcome, record) {
    if (!outcome || !record) return false;
    const date = outcomeDate(outcome);
    if (record.date && date && String(record.date).slice(0, 10) !== date) return false;
    if (record.city && outcome.city && fold(record.city) !== fold(outcome.city)) return false;
    const winner = Number(outcome.winner);
    if (!Number.isSafeInteger(winner)) return false;
    const raceNo = Number(outcome.raceNo);
    const race = (record.analysis || []).find((entry) => Number(entry?.no ?? entry?.raceNo) === raceNo);
    const horse = (race?.horses || []).find((entry) => Number(entry?.number) === winner);
    if (!horse) return false;
    if (!outcome.winnerName || !horse.name) return true;
    const left = fold(outcome.winnerName);
    const right = fold(horse.name);
    return left.startsWith(right) || right.startsWith(left);
  }

  function feedResults({ bulletins, outcomes, now } = {}) {
    const timestamp = typeof now === 'string' ? now : null;
    const rows = Array.isArray(bulletins) ? bulletins.map((row) => ({ ...row })) : [];
    const matched = [];
    for (const outcome of Array.isArray(outcomes) ? outcomes : []) {
      const record = rows.find((row) => outcomeMatchesRecord(outcome, row)) || null;
      if (!record) continue;
      const result = record.result && typeof record.result === 'object' ? { ...record.result } : { outcomes: [] };
      const date = outcomeDate(outcome);
      const key = `${date}|${fold(outcome.city)}|${Number(outcome.raceNo)}|${Number(outcome.winner)}`;
      const known = Array.isArray(result.outcomes) ? result.outcomes : [];
      // Bir koşunun tek sonucu olur: düzeltilen sonuç eskisinin yerine geçer.
      const outcomesList = known.some((entry) => entry.key === key)
        ? known.slice()
        : known.filter((entry) => Number(entry.raceNo) !== Number(outcome.raceNo));
      if (!outcomesList.some((entry) => entry.key === key)) {
        outcomesList.push({
          key,
          date,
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
    pruneBulletins,
    outcomeMatchesRecord,
    summary
  };
});
