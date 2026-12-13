const { db, pool } = require('./lib/db');
const { raceHistory } = require('./lib/db/schema');
const { createQualityAuditRows, assessRaceQuality } = require('./lib/archive-quality');
const { raceHistoryAudit } = require('./lib/db/schema');
const { refreshAutomaticModel } = require('./lib/automatic-learning');
const { and, gte, lte, sql } = require('drizzle-orm');
const { parseTjkCsv, parseCsvLink, parseMeetingConditions, parseMargin, normalizeName, mergeProgramData } = require('./lib/tjk-csv');
const parser = require('./parser');
const { loadProgramCsv } = require('./lib/program-snapshot');
const { mergeArchiveRecord, partitionRecordsForUpsert, raceKey } = require('./lib/archive-enrichment');
const { summarizeNumbering, countNumberingRepairs } = require('./lib/archive-numbering-report');
const { normalizeArchiveRows } = require('./lib/archive-normalization');
const programFields = require('./lib/program-fields');
const { enrichRaces, fetchWorkoutRows } = require('./lib/workout');
const { shiftDate, todayInTurkey } = require('./lib/race-dates');

const ORIGIN = 'https://www.tjk.org';
const TURKEY_CITY_IDS = new Set(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
const REQUEST_DELAY_MS = 400;
const PROGRAM_WINDOW_DAYS = 3;
const REQUEST_TIMEOUT_MS = 30000;
const REQUEST_ATTEMPTS = 3;
const REQUEST_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function decodeEntities(value) {
  return String(value || '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number(number)))
    .replace(/&#x([\da-f]+);/gi, (_, number) => String.fromCodePoint(parseInt(number, 16)));
}

function textFromHtml(value) {
  return decodeEntities(String(value || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' '))
    .replace(/[\u00a0\s]+/g, ' ').trim();
}

function numeric(value) {
  const match = String(value || '').replace(/\s/g, '').replace(',', '.').match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}

function dateToTjk(isoDate) {
  const [year, month, day] = isoDate.split('-');
  return `${day}%2F${month}%2F${year}`;
}

function threeMonthsAgo(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const targetMonthIndex = year * 12 + month - 1 - 3;
  const targetYear = Math.floor(targetMonthIndex / 12);
  const targetMonth = targetMonthIndex % 12 + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

async function getPage(url, accept = 'text/html', { attempts = REQUEST_ATTEMPTS, timeoutMs = REQUEST_TIMEOUT_MS, retryDelayMs = 1500 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': REQUEST_USER_AGENT, Accept: accept },
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) {
        const error = new Error(`TJK returned HTTP ${response.status} for ${new URL(url).pathname}`);
        if (response.status !== 429 && response.status < 500) error.retryable = false;
        throw error;
      }
      return response.text();
    } catch (error) {
      lastError = error;
      if (error.retryable === false || attempt === attempts) break;
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
    }
  }
  throw lastError;
}

// The result CSV has no form, KGS, s20, best time or extra kilos; those live in the program CSV
// of the same meeting. TJK keeps that page only on race day, so a result run reads the capture
// stored earlier and, when the page is still live, stores it for the next run.
async function attachProgramData(races, date, cityId, { query = null, warnings = [] } = {}) {
  if (!Array.isArray(races) || !races.length || !cityId) return 0;
  const city = races[0]?.city || '';
  const url = `${ORIGIN}/TR/YarisSever/Info/Page/GunlukYarisProgrami?QueryParameter_Tarih=${dateToTjk(date)}&QueryParameter_SehirId=${cityId}`;
  const loaded = await loadProgramCsv({ fetchText: getPage, parseCsvLink, query, warnings }, { date, city, cityId, url });
  if (!loaded) {
    warnings.push(`${date} ${city}: no program CSV (TJK publishes it only on race day and no snapshot was captured).`);
    return 0;
  }
  const parsed = parser.parseRacesDetailed(loaded.csv);
  if (!parsed.races.length) {
    warnings.push(`${date} ${city}: ${loaded.source} program CSV contained no races.`);
    return 0;
  }
  const { matched } = mergeProgramData(races, parsed.races);
  if (!matched) warnings.push(`${date} ${city}: ${loaded.source} program CSV parsed but no horse matched.`);
  return matched;
}

async function parseCityResultPage(html, raceDate, city, sourceUrl, warnings = []) {
  const htmlRaces = parseRacePage(html, raceDate, city, sourceUrl);
  if (htmlRaces.length) return htmlRaces;
  warnings.push(`${raceDate} ${city}: HTML result page contained no complete races; TJK CSV fallback used.`);
  const csvUrl = parseCsvLink(html);
  if (csvUrl) {
    try {
      const csv = await getPage(csvUrl, 'text/csv,text/plain,*/*');
      const conditions = parseMeetingConditions(html);
      const races = parseTjkCsv(csv, {
        raceDate,
        city,
        sourceUrl: csvUrl,
        csvUrl,
        weather: conditions.weather,
        trackConditions: conditions.tracks,
        horseNumbers: buildHorseNumberMap(htmlRaces)
      });
      if (races.length) return races;
      warnings.push(`${raceDate} ${city}: TJK CSV contained no complete races.`);
    } catch (error) {
      warnings.push(`${raceDate} ${city}: TJK CSV failed (${error.message}).`);
    }
  }
  return [];
}

function parseCityLinks(indexHtml) {
  const links = [];
  const pattern = /<a\b([^>]*\bdata-sehir-id="(\d+)"[^>]*)>([\s\S]*?)<\/a>/gi;
  for (const match of indexHtml.matchAll(pattern)) {
    const [, attributes, cityId, labelHtml] = match;
    if (!TURKEY_CITY_IDS.has(cityId)) continue;
    const href = attributes.match(/\bhref="([^"]+)"/i)?.[1];
    if (!href) continue;
    links.push({ cityId, city: textFromHtml(labelHtml).replace(/\s*\([^)]*\)\s*$/, ''), url: `${ORIGIN}${decodeEntities(href)}` });
  }
  return links;
}

function parseAgfCell(value) {
  const text = String(value || '');
  const agf = numeric(text);
  const rank = text.match(/\((\d{1,3})\)/)?.[1];
  return { agf, agfRank: rank ? Number(rank) : null };
}

function buildHorseNumberMap(races) {
  const map = {};
  for (const race of Array.isArray(races) ? races : []) {
    const byName = {};
    const byFinish = {};
    for (const runner of race.program?.runners || []) {
      const key = normalizeName(runner.name);
      if (key && Number.isSafeInteger(Number(runner.horseNumber))) byName[key] = Number(runner.horseNumber);
    }
    for (const runner of race.results?.runners || []) {
      if (Number.isSafeInteger(Number(runner.finishPosition)) && Number.isSafeInteger(Number(runner.horseNumber))) {
        byFinish[Number(runner.finishPosition)] = Number(runner.horseNumber);
      }
    }
    map[race.raceNo] = { byName, byFinish };
  }
  return map;
}

function parseRacePage(html, raceDate, city, sourceUrl) {
  const races = [];
  const sections = /<div\b[^>]*\bid="(\d+)"[^>]*\bsehir="([^"]+)"[^>]*>([\s\S]*?)(?=<div\b[^>]*\bid="\d+"[^>]*\bsehir=|<\/div>\s*<\/div>\s*<\/div>\s*<\/div>)/gi;
  const sectionMatches = [...html.matchAll(sections)];
  const blocks = sectionMatches.length ? sectionMatches.map((match) => match[3]) : [html];

  for (const block of blocks) {
    const title = textFromHtml(block.match(/<h3\b[^>]*class="race-no"[^>]*>[\s\S]*?<a\b[^>]*>[\s\S]*?<\/a>[\s\S]*?<\/h3>/i)?.[0] || '');
    const number = Number(title.match(/(\d+)\s*\.\s*Koşu/i)?.[1]);
    if (!Number.isSafeInteger(number) || number < 1) continue;

    const config = textFromHtml(block.match(/<h3\b[^>]*class="race-config"[^>]*>[\s\S]*?<\/h3>/i)?.[0] || '');
    const raceType = config.split(',')[0]?.trim() || '';
    const distanceMatch = config.match(/\b(\d{3,4})\s*(Kum|Çim|Sentetik)\b/i);
    const table = block.match(/<table\b[^>]*summary="Kosular"[^>]*>([\s\S]*?)<\/table>/i)?.[1];
    if (!table) continue;

    const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
      [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => textFromHtml(cell[1]))
    ).filter((row) => row.length >= 12);
    if (!rows.length) continue;

    const runners = [];
    const resultRunners = [];
    for (const row of rows) {
      const finishPosition = numeric(row[1]);
      const nameCell = row[2] || '';
      const numberMatch = nameCell.match(/\((\d{1,2})\)/);
      const horseNumber = numberMatch ? Number(numberMatch[1]) : null;
      const name = nameCell.replace(/\(\d{1,2}\)/g, '').replace(/\s+(?:KG|K|DB|SKG|SK|GKR)\b.*$/i, '').replace(/\s+\(Koşmaz\).*$/i, '').trim();
      if (!Number.isSafeInteger(horseNumber) || horseNumber < 1 || !name || /\(Koşmaz\)/i.test(nameCell)) continue;
      const origin = row[4] || '';
      const pedigree = origin.split(/\s*[-–—]\s*/);
      const damLine = (pedigree.slice(1).join(' - ') || '').split(/\s*\/\s*/);
      const agf = parseAgfCell(row[11]);
      const runner = {
        horseNumber,
        no: horseNumber,
        name,
        age: row[3] || '',
        origin,
        sire: (pedigree[0] || '').trim(),
        dam: (damLine[0] || '').trim(),
        damSire: (damLine[1] || '').trim(),
        weight: numeric(row[5]),
        jockey: row[6] || '',
        owner: row[7] || '',
        trainer: row[8] || '',
        tack: [...new Set((nameCell.match(/\b(?:KG|K|DB|SKG|SK|GKR)\b/gi) || []).map((code) => code.toUpperCase()))],
        handicapPoints: numeric(row[15]),
        agf: agf.agf,
        agfRank: agf.agfRank,
        startStall: numeric(row[12]),
        time: row[9] || '',
        odds: numeric(row[10]),
        margin: row[13] || '',
        marginLengths: parseMargin(row[13]),
        form: '',
        scratched: false
      };
      runners.push(runner);
      if (Number.isSafeInteger(finishPosition) && finishPosition > 0) {
        resultRunners.push({
          horseNumber,
          no: horseNumber,
          name,
          jockey: row[6] || '',
          trainer: row[8] || '',
          finishPosition,
          odds: numeric(row[10]),
          time: row[9] || '',
          marginLengths: parseMargin(row[13])
        });
      }
    }
    if (runners.length < 2 || !resultRunners.some((runner) => runner.finishPosition === 1)) continue;
    runners.sort((a, b) => a.horseNumber - b.horseNumber);
    resultRunners.sort((a, b) => a.finishPosition - b.finishPosition);

    const surface = distanceMatch?.[2] || '';
    const record = {
      raceDate,
      city,
      raceNo: number,
      program: {
        title: raceType,
        raceType,
        distance: distanceMatch ? Number(distanceMatch[1]) : null,
        surface,
        runners
      },
      results: { runners: resultRunners },
      sourceUrls: { tjk: sourceUrl }
    };
    const quality = assessRaceQuality(record);
    if (quality.status === 'complete') races.push(record);
  }
  return races;
}

async function importArchive({ now = new Date(), startDate = null, endDate = null, refreshModel = true } = {}) {
  const to = endDate || todayInTurkey(now);
  const from = startDate || threeMonthsAgo(to);
  if (from > to) throw new Error('Start date must not be after end date.');

  const records = [];
  const warnings = [];
  let workoutAttached = 0;
  let programMatched = 0;
  const query = (sql, params) => pool.query(sql, params);
  for (let date = from; date <= to; date = shiftDate(date, 1)) {
    try {
      const indexUrl = `${ORIGIN}/TR/YarisSever/Info/Page/GunlukYarisSonuclari?QueryParameter_Tarih=${dateToTjk(date)}`;
      const indexHtml = await getPage(indexUrl);
      const cityLinks = parseCityLinks(indexHtml);
      for (const link of cityLinks) {
        await new Promise((resolve) => setTimeout(resolve, REQUEST_DELAY_MS));
        try {
          const html = await getPage(link.url);
          const cityRaces = await parseCityResultPage(html, date, link.city, link.url, warnings);
          if (cityRaces.length) {
            // The program page only exists on race day; older meetings cannot be recovered from
            // TJK, so do not spend a request per meeting on the whole three-month window.
            if (date >= shiftDate(to, -PROGRAM_WINDOW_DAYS)) {
              await new Promise((resolve) => setTimeout(resolve, REQUEST_DELAY_MS));
              programMatched += await attachProgramData(cityRaces, date, link.cityId, { query, warnings });
            }
            try {
              const workoutRows = await fetchWorkoutRows(date, link.city, { timeoutMs: 9000 });
              const attached = enrichRaces(cityRaces, workoutRows);
              workoutAttached += attached;
              if (workoutRows.length && !attached) {
                warnings.push(`${date} ${link.city}: TJK idman rows found but no horse names matched.`);
              }
            } catch (error) {
              warnings.push(`${date} ${link.city}: TJK idman unavailable (${error.message}).`);
            }
          }
          records.push(...cityRaces);
        } catch (error) {
          warnings.push(`${date} ${link.city}: ${error.message}`);
        }
      }
    } catch (error) {
      warnings.push(`${date}: ${error.message}`);
    }
    if ((new Date(`${date}T12:00:00.000Z`).getUTCDate() === 1) || date === to) {
      console.log(`[import] ${date}: parsed ${records.length} complete races so far`);
    }
    await new Promise((resolve) => setTimeout(resolve, REQUEST_DELAY_MS));
  }

  if (!records.length) {
    throw new Error(`No complete local TJK race results were fetched for ${from} through ${to}; nothing was written to the archive.`);
  }

  const existingRows = await db.select({
    raceDate: raceHistory.raceDate,
    city: raceHistory.city,
    raceNo: raceHistory.raceNo,
    program: raceHistory.program,
    results: raceHistory.results
  }).from(raceHistory).where(and(gte(raceHistory.raceDate, from), lte(raceHistory.raceDate, to)));
  const normalizedRecords = normalizeArchiveRows(records);
  const { inserts, updates, skipped } = partitionRecordsForUpsert(normalizedRecords, existingRows);
  const numberingBefore = summarizeNumbering(existingRows);
  const repairedNumberingRaces = countNumberingRepairs(updates, existingRows);
  const existingByKey = new Map(existingRows.map((row) => [raceKey(row), row]));
  const mergedUpdates = updates.map((record) => mergeArchiveRecord(record, existingByKey.get(raceKey(record))));
  const toWrite = [...inserts, ...mergedUpdates];
  const written = [];
  for (let offset = 0; offset < toWrite.length; offset += 100) {
    const batch = toWrite.slice(offset, offset + 100);
    const saved = await db.insert(raceHistory).values(batch)
      .onConflictDoUpdate({
        target: [raceHistory.raceDate, raceHistory.city, raceHistory.raceNo],
        set: {
          program: sql.raw('excluded.program'),
          results: sql.raw('excluded.results'),
          sourceUrls: sql.raw('excluded.source_urls'),
          importedAt: new Date()
        }
      })
      .returning({ raceDate: raceHistory.raceDate, city: raceHistory.city, raceNo: raceHistory.raceNo });
    written.push(...saved);
  }

  if (toWrite.length) {
    const audits = [
      ...inserts.flatMap((record) => createQualityAuditRows(
        record.raceDate,
        [record],
        warnings.filter((warning) => warning.startsWith(`${record.raceDate} `)),
        'tjk_official_historical_backfill'
      )),
      ...mergedUpdates.flatMap((record) => createQualityAuditRows(
        record.raceDate,
        [record],
        warnings.filter((warning) => warning.startsWith(`${record.raceDate} `)),
        'tjk_official_archive_enrichment'
      ))
    ];
    for (let offset = 0; offset < audits.length; offset += 100) {
      await db.insert(raceHistoryAudit).values(audits.slice(offset, offset + 100));
    }
  }

  const numberingAfter = toWrite.length
    ? summarizeNumbering(await db.select({
      raceDate: raceHistory.raceDate,
      city: raceHistory.city,
      raceNo: raceHistory.raceNo,
      program: raceHistory.program,
      results: raceHistory.results
    }).from(raceHistory).where(and(gte(raceHistory.raceDate, from), lte(raceHistory.raceDate, to))))
    : numberingBefore;

  const programFieldCoverage = programFields.coverageOf(written);
  const summary = {
    from,
    to,
    fetchedCompleteRaces: records.length,
    insertedRaces: inserts.length,
    updatedRaces: updates.length,
    existingRacesSkipped: skipped.length,
    writtenRaces: written.length,
    repairedNumberingRaces,
    numberingBefore,
    numberingAfter,
    workoutAttachedRunners: workoutAttached,
    programMatchedRunners: programMatched,
    kgsCoverage: programFieldCoverage.kgs,
    bestTimeCoverage: programFieldCoverage.bestTime,
    programFieldCoverage,
    needsReview: records.filter((row) => assessRaceQuality(row).status !== 'complete').length,
    warningCount: warnings.length,
    warningSamples: warnings.slice(0, 10)
  };
  console.log(JSON.stringify(summary, null, 2));

  if (toWrite.length && refreshModel) {
    const model = await refreshAutomaticModel({ database: db, now });
    const modelRefresh = { runId: model.runId, refreshedAt: model.refreshedAt, report: model.report };
    console.log(JSON.stringify({ modelRefresh }, null, 2));
    return { ...summary, modelRefresh };
  }
  if (toWrite.length) {
    const modelRefresh = 'Skipped; the scheduled model refresh will train on the enriched archive.';
    console.log(JSON.stringify({ modelRefresh }, null, 2));
    return { ...summary, modelRefresh };
  }
  const [count] = await db.select({ count: sql`count(*)::int` }).from(raceHistory);
  const modelRefresh = 'Skipped because no richer races were found';
  console.log(JSON.stringify({ modelRefresh, archiveRaceCount: count.count }, null, 2));
  return { ...summary, modelRefresh, archiveRaceCount: count.count };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) || null;
  const startDate = option('from');
  const endDate = option('to');
  const refreshModel = !args.includes('--no-refresh');
  importArchive({ startDate, endDate, refreshModel }).catch((error) => {
    console.error('[import] TJK backfill failed:', error?.code || error?.message || 'UNKNOWN_ERROR');
    process.exitCode = 1;
  }).finally(async () => {
    await pool.end().catch(() => {});
  });
}

module.exports = { decodeEntities, textFromHtml, dateToTjk, threeMonthsAgo, parseCityLinks, parseRacePage, parseCityResultPage, attachProgramData, buildHorseNumberMap, getPage, importArchive };
