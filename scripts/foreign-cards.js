// Yabancı kartların resmî dosyaları (TJK CDN) → kör testin kart biçimi { date, venue, program, winners, payouts }.
// fixtures/blind/foreign-cards.json.gz ile aynı kaynak ve aynı biçim. Yalnız okur: dosyaya, buluta yazmaz.
//   program : GunlukYarisProgrami   (metin olduğu gibi; TJK'nın adsız bıraktığı son sütuna "KGS" başlığı eklenir)
//   sonuç   : GunlukYarisSonuclari  (kazanan "GANYAN(6)" satırından; "At No" sütunu bitiş sırasıdır, okunmaz)
const { csvUrl, fetchCsv } = require('../import-tjk-history');
const { shiftDate } = require('../lib/race-dates');

const PARALLEL = 8;
// Dosya adında hipodrom boşluksuz yazılır: "Tampa Bay Downs ABD" → "TampaBayDownsABD".
const cardUrl = (kind, date, venue) => csvUrl(kind, date, venue.replace(/\s+/g, ''));
const programText = (csv) => csv.replace(/^\ufeff|\r/g, '').replace(/(;Son 6 Yarış)[ \t]*$/gm, '$1;KGS');
const amount = (text) => Number(text.replace(/\./g, '').replace(',', '.'));

function parseResults(csv) {
  const winners = {};
  const payouts = {};
  let race = 0;
  for (const line of String(csv).split(/\r?\n/)) {
    race = Number(line.match(/^\s*(\d{1,2})\.\s*Ko[sş]u\b/i)?.[1]) || race;
    if (!race) continue;
    // "6'LI GANYAN(…)" ve "ÇİFTE GANYAN" değil, yalnız düz ganyan. İki at başa baş geldiyse iki ayrı satır olur.
    for (const [, number] of line.matchAll(/(?:^|[,.\]]\s*)GANYAN\((\d{1,2})\)/g)) {
      winners[race] = [...new Set([...(winners[race] || []), Number(number)])];
    }
    // "Bilen çıkmamıştır, … devretmiştir" ödeme değildir: ikramiye boş kalır.
    const six = line.match(/6'LI GANYAN\([^)]*\)\s*:\s*(\d[\d.]*,\d{2})\s*TL/);
    if (six) payouts[race] = amount(six[1]);
  }
  return { winners, payouts };
}

// Kart yoksa 404 gelir. Okunamayan dosya "kart yok" sayılmaz, `failed` içinde bildirilir.
async function loadForeignCards({ from, to, venues, fetchText = fetchCsv }) {
  const jobs = [];
  for (let date = from; date <= to; date = shiftDate(date, 1)) for (const venue of venues) jobs.push({ date, venue });
  const cards = [];
  const failed = [];
  const waiting = [];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { date, venue } = job;
      try {
        const program = await fetchText(cardUrl('GunlukYarisProgrami', date, venue));
        if (!program) continue;
        const { winners, payouts } = parseResults(await fetchText(cardUrl('GunlukYarisSonuclari', date, venue)) || '');
        if (Object.keys(winners).length) cards.push({ date, venue, program: programText(program), winners, payouts });
        else waiting.push(`${date} ${venue}`);
      } catch (error) { failed.push(`${date} ${venue}: ${error.message}`); }
    }
  }));
  const order = (a, b) => `${a.date}|${a.venue}`.localeCompare(`${b.date}|${b.venue}`);
  return { cards: cards.sort(order), failed: failed.sort(), waiting: waiting.sort() };
}

module.exports = { parseResults, programText, loadForeignCards };
