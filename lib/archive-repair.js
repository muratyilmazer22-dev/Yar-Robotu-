const { assessRaceQuality } = require('./archive-quality');

function normalizeName(value) {
  return String(value || '')
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanHorseName(value) {
  let text = String(value || '').replace(/\(Koşmaz\)/gi, ' ');
  text = text.replace(/\s+t\d[\d.,]*\s*TL\b[\s\S]*$/i, ' ');
  text = text
    .replace(/(?:KG|DB|SKG|SK|ÖG|K)?\s*Kapalı gözlük takılacağını ifade eder\.?/gi, ' ')
    .replace(/(?:KG|DB|SKG|SK|ÖG|K)?\s*Kulaklık takılacağını ifade eder\.?/gi, ' ')
    .replace(/(?:KG|DB|SKG|SK|ÖG|K)?\s*Dilinin bağlanacağını ifade eder\.?/gi, ' ')
    .replace(/(?:KG|DB|SKG|SK|ÖG|K)?\s*Ring mahalinden starta kadar kapalı gözlük ile geleceğini ifade eder\.?/gi, ' ')
    .replace(/(?:KG|DB|SKG|SK|ÖG|K)?\s*Ring mahalinden starta kadar kulaklık ile geleceğini ifade eder\.?/gi, ' ')
    .replace(/(?:KG|DB|SKG|SK|ÖG|K)?\s*Start makinasına önden giriş yapacağını ifade eder\.?/gi, ' ');
  text = text.replace(/\s+(?:KG|K|DB|SKG|SK|GKR|DS|KB|BB|GÖ|G)\b[\s\S]*$/i, ' ');
  return text.replace(/\s+/g, ' ').trim();
}

function matchKey(value) {
  return normalizeName(cleanHorseName(value));
}

function runnerNumber(runner) {
  const value = Number(runner?.horseNumber ?? runner?.no);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function repairRaceNumbers(record) {
  const program = Array.isArray(record?.program?.runners) ? record.program.runners : [];
  const results = Array.isArray(record?.results?.runners) ? record.results.runners : [];
  const quality = assessRaceQuality(record);
  if (program.length < 2 || !results.length || quality.issues.includes('finish_order_numbering_suspected')) {
    return { record, changed: false, repaired: false, quality };
  }

  const resultByKey = new Map();
  for (const runner of results) {
    const key = matchKey(runner?.name);
    if (!key || key.length < 2 || resultByKey.has(key)) continue;
    resultByKey.set(key, runner);
  }

  const usedNumbers = new Set();
  const repairedProgram = program.map((runner) => {
    const key = matchKey(runner?.name);
    const match = key && key.length >= 2 ? resultByKey.get(key) : null;
    const resultNumber = match ? runnerNumber(match) : null;
    if (resultNumber && !usedNumbers.has(resultNumber)) {
      usedNumbers.add(resultNumber);
      return { ...runner, name: cleanHorseName(match.name), horseNumber: resultNumber, no: resultNumber };
    }
    const existing = runnerNumber(runner);
    if (existing) usedNumbers.add(existing);
    const cleaned = cleanHorseName(runner?.name);
    return cleaned && cleaned !== runner?.name ? { ...runner, name: cleaned } : runner;
  });

  const repairedRecord = { ...record, program: { ...record.program, runners: repairedProgram } };
  const repairedQuality = assessRaceQuality(repairedRecord);
  const changed = JSON.stringify(repairedProgram) !== JSON.stringify(program);
  return {
    record: repairedQuality.status === 'complete' ? repairedRecord : record,
    changed,
    repaired: changed && repairedQuality.status === 'complete',
    quality: repairedQuality
  };
}

function repairArchiveRecords(records) {
  const repaired = [];
  const unresolved = [];
  for (const record of Array.isArray(records) ? records : []) {
    if (assessRaceQuality(record).status === 'complete') continue;
    const result = repairRaceNumbers(record);
    if (result.repaired) repaired.push(result.record);
    else unresolved.push({ record, quality: result.quality });
  }
  return { repaired, unresolved };
}

module.exports = { cleanHorseName, matchKey, repairRaceNumbers, repairArchiveRecords };
