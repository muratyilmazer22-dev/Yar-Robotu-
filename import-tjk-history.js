// TJK'nın resmî günlük CSV dosyalarından yarış arşivini günceller.
//   sonuç   : GunlukYarisSonuclari (bitiş sırası, derece, ganyan, AGF)
//   program : GunlukYarisProgrami  (gerçek at numarası, Son 6, KGS, s20, En İyi D., takı)
//   Son 800 : GunlukYarisSonuclari PDF'i (CSV yazmaz; lib/tjk-pdf.js). Okunamazsa koşu onsuz yazılır, sonraki gün yeniden denenir.
// Sonuç dosyasındaki "At No" bitiş sırasıdır; gerçek numara programdan isimle alınır. Programı
// bulunamayan koşunun numarası doğrulanamaz ve arşive yazılmaz. Kayıtlar Supabase'e işlenir.
//
// Kullanım: npm run import:tjk -- [--from=YYYY-MM-DD] [--to=YYYY-MM-DD] [--dry-run]
const { parseTjkCsv, normalizeName, mergeProgramData } = require('./lib/tjk-csv');
const parser = require('./parser');
const { assessRaceQuality } = require('./lib/archive-quality');
const { normalizeArchiveRows, TURKISH_COURSE_NAMES } = require('./lib/archive-normalization');
const { mergeArchiveRecord, partitionRecordsForUpsert, raceKey } = require('./lib/archive-enrichment');
const programFields = require('./lib/program-fields');
const { loadArchive, saveRaces } = require('./lib/archive-store');
const { createCloudStore } = require('./lib/cloud-store');
const { shiftDate, todayInTurkey } = require('./lib/race-dates');
const { readLast800 } = require('./lib/tjk-pdf');

const CDN = 'https://medya-cdn.tjk.org/raporftp/TJKPDF';
const REQUEST_TIMEOUT_MS = 20_000;
const REQUEST_ATTEMPTS = 3;
const PARALLEL = 5;

function csvUrl(kind, date, city) {
  const [year, month, day] = date.split('-');
  return `${CDN}/${year}/${date}/CSV/${kind}/${day}.${month}.${year}-${encodeURIComponent(city)}-${kind}-TR.csv`;
}

const pdfUrl = (date, city) => csvUrl('GunlukYarisSonuclari', date, city).replace('/CSV/', '/PDF/').replace(/csv$/, 'pdf');

// Dosya yoksa (o gün o pistte yarış yok) null; geçici hatada yeniden dener.
const fetchCsv = (url, options = {}) => fetchFile(url, { ...options, read: (response) => response.text() });
const fetchPdf = (url, options = {}) => fetchFile(url, { ...options, accept: 'application/pdf,*/*', read: (response) => response.arrayBuffer() });
async function fetchFile(url, { read, accept = 'text/csv,*/*', attempts = REQUEST_ATTEMPTS, timeoutMs = REQUEST_TIMEOUT_MS, retryDelayMs = 500, fetchImpl = fetch } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, { headers: { Accept: accept }, signal: AbortSignal.timeout(timeoutMs) });
      if (response.status === 404) return null;
      if (response.ok) return await read(response);
      lastError = new Error(`HTTP ${response.status}`);
      if (response.status < 500 && response.status !== 429) throw Object.assign(lastError, { permanent: true });
    } catch (error) {
      lastError = error;
      if (error.permanent) break;
    }
    if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
  }
  throw lastError;
}

// Program yabancı doğumlu atı "HEYBETLİ (IRE)" yazar, sonuç dosyası ülke ekini basmaz.
const horseKey = (name) => normalizeName(String(name || '').replace(/\s*\([A-Z]{2,3}\)\s*$/, ''));

function numbersByName(programRaces) {
  return Object.fromEntries(programRaces.map((race) => [race.no, {
    byName: Object.fromEntries(race.horses.map((horse) => [horseKey(horse.name), Number(horse.horseNumber ?? horse.no)]))
  }]));
}

// Tek toplantı: sonuç + program (+ koşu no → Son 800) → arşiv kayıtları. `accept`: çağıranın bilerek kabul ettiği kalite
// uyarıları (yalnız uzun geçmiş eğitimi kullanır, scripts/domestic-meetings.js readHistory); arşive yazan görev hiçbirini kabul etmez.
function buildMeeting({ resultCsv, programCsv, last800 = {}, date, city, warnings = [], accept = [] }) {
  const programRaces = programCsv ? parser.parseRacesDetailed(programCsv).races : [];
  if (!programRaces.length) {
    warnings.push(`${date} ${city}: program CSV'si yok; at numaraları doğrulanamadığı için yazılmadı.`);
    return [];
  }
  const url = csvUrl('GunlukYarisSonuclari', date, city);
  const numbers = numbersByName(programRaces);
  const races = parseTjkCsv(resultCsv, { raceDate: date, city, sourceUrl: url, csvUrl: url, horseNumbers: numbers });
  for (const { raceNo, unreadableRows } of races.rejectedRaces) {
    warnings.push(`${date} ${city} ${raceNo}. koşu: ${unreadableRows} at satırı okunamadı; bitiş sırası kayacağı için koşu yazılmadı.`);
  }
  mergeProgramData(races, programRaces);
  for (const race of races) if (last800[race.raceNo]?.length) race.results = { ...race.results, last800: last800[race.raceNo] };
  return normalizeArchiveRows(races).filter((race) => {
    const unknown = race.program.runners.filter((runner) => numbers[race.raceNo]?.byName[horseKey(runner.name)] !== runner.horseNumber);
    if (unknown.length) {
      warnings.push(`${date} ${city} ${race.raceNo}. koşu: ${unknown[0].name} programda bulunamadı.`);
      return false;
    }
    const quality = assessRaceQuality(race);
    if (quality.status === 'complete' || quality.issues.every((issue) => accept.includes(issue))) return true;
    warnings.push(`${date} ${city} ${race.raceNo}. koşu: ${quality.issues.join(', ')}`);
    return false;
  });
}

// Günlük dosyalar kısrak babasını yazmaz. Aynı annenin arşivdeki kısrak babası tekse o yazılır;
// iki farklı kayıt varsa (aynı adlı iki kısrak) alan boş kalır.
function fillDamSires(records, archiveRows) {
  const known = new Map();
  for (const row of archiveRows) {
    for (const { dam, damSire } of row.program?.runners || []) {
      const key = damSire ? normalizeName(dam) : '';
      if (key) known.set(key, known.has(key) && known.get(key) !== damSire ? '' : damSire);
    }
  }
  for (const record of records) {
    for (const runner of record.program.runners) {
      if (!runner.damSire) runner.damSire = known.get(normalizeName(runner.dam)) || '';
    }
  }
  return records;
}

async function importArchive({ now = new Date(), startDate = null, endDate = null, dryRun = false, store = createCloudStore(), fetchText = fetchCsv, fetchBytes = fetchPdf, cities = TURKISH_COURSE_NAMES } = {}) {
  const to = endDate || todayInTurkey(now);
  const from = startDate || shiftDate(to, -3);
  if (from > to) throw new Error('Başlangıç tarihi bitişten sonra olamaz.');
  const jobs = [];
  for (let date = from; date <= to; date = shiftDate(date, 1)) for (const city of cities) jobs.push({ date, city });

  const records = [];
  const warnings = [];
  const meetingCount = jobs.length;
  let failedMeetings = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { date, city } = job;
      try {
        const resultCsv = await fetchText(csvUrl('GunlukYarisSonuclari', date, city));
        if (!resultCsv) continue;
        const programCsv = await fetchText(csvUrl('GunlukYarisProgrami', date, city));
        let last800 = {};
        try {
          const pdf = await fetchBytes(pdfUrl(date, city));
          if (pdf) last800 = readLast800(pdf);
        } catch (error) { warnings.push(`${date} ${city}: Son 800 okunamadı (${error?.message || 'PDF'}).`); }
        records.push(...buildMeeting({ resultCsv, programCsv, last800, date, city, warnings }));
      } catch (error) {
        failedMeetings += 1;
        warnings.push(`${date} ${city}: ${error?.message || 'okunamadı'}`);
      }
    }
  }));

  // Yarış olmayan gün 404 ile null döner. Hiçbir istek yanıt alamadıysa bu "yarış yok" değil,
  // TJK'ya ulaşılamadı demektir; 0 koşuyla başarı bildirilmez.
  if (meetingCount && failedMeetings === meetingCount) {
    throw Object.assign(new Error(`TJK sonuç dosyalarına ulaşılamadı (${failedMeetings} istek): ${warnings[0]}`), { code: 'TJK_UNREACHABLE' });
  }

  const archive = await loadArchive({ store, maxAgeMs: 0 });
  fillDamSires(records, archive.rows);
  const existing = archive.rows.filter((row) => row.raceDate >= from && row.raceDate <= to);
  const existingByKey = new Map(existing.map((row) => [raceKey(row), row]));
  const { inserts, updates, skipped } = partitionRecordsForUpsert(records, existing);
  const toWrite = [...inserts, ...updates.map((record) => mergeArchiveRecord(record, existingByKey.get(raceKey(record))))];
  const writtenRaces = dryRun ? 0 : await saveRaces(toWrite, { store });
  return {
    from,
    to,
    fetchedCompleteRaces: records.length,
    insertedRaces: inserts.length,
    updatedRaces: updates.length,
    existingRacesSkipped: skipped.length,
    writtenRaces,
    programFieldCoverage: programFields.coverageOf(records),
    failedMeetings,
    warningCount: warnings.length,
    warningSamples: warnings.slice(0, 10)
  };
}

if (require.main === module) {
  const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) || null;
  importArchive({ startDate: option('from'), endDate: option('to'), dryRun: process.argv.includes('--dry-run') })
    .then((summary) => console.log(JSON.stringify(summary, null, 2)))
    .catch((error) => {
      console.error('[import] Arşiv güncellenemedi:', error?.code || error?.message || 'UNKNOWN_ERROR');
      process.exitCode = 1;
    });
}

module.exports = { csvUrl, pdfUrl, fetchCsv, buildMeeting, fillDamSires, importArchive };
