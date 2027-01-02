// Yerli yarış günlerinin resmî dosyaları (TJK CDN) → kör testin veri biçimi { rows, payouts, apprentices }.
// fixtures/blind/domestic-rows.json.gz ve apprentices.json.gz ile aynı kaynak ve aynı biçim. Yalnız okur.
// Koşuları günlük arşiv görevinin okuyucusu kurar (`buildMeeting`): at numarası programdan isimle doğrulanır.
const parser = require('../parser');
const { csvUrl, fetchCsv, buildMeeting } = require('../import-tjk-history');
const { TURKISH_COURSE_NAMES } = require('../lib/archive-normalization');
const { shiftDate } = require('../lib/race-dates');
const { parseResults } = require('./foreign-cards');

const PARALLEL = 8;

const rowOf = (race, date, city) => ({ city, race_date: date, race_no: Number(race.raceNo), program: race.program, results: race.results });

// Uzun geçmişin eğitimi (v380): toplantının okunabilen HER koşusu. Berabere bitiş geçmiştir; "numara şüphesi" burada yersizdir,
// çünkü numara zaten programdan isimle doğrulandı. Okunamayan koşu tek başına düşer, günün öteki koşuları kalır. Ağustos ve Ekim
// 2023'te iki günün program dosyasında form sütununa karışan `<font>` etiketi atılır: ayrıştırıcı o atları atlıyordu.
const HISTORY_ACCEPTS = Object.freeze(['winner_count_invalid', 'finish_order_numbering_suspected']);
function readHistory({ programCsv, resultCsv, last800, date, city }) {
  return buildMeeting({ programCsv: programCsv.replace(/<[^<>]*>/g, ''), resultCsv, last800, date, city, accept: HISTORY_ACCEPTS })
    .filter((race) => race.results.runners.some((horse) => Number(horse.finishPosition) === 1))
    .map((race) => rowOf(race, date, city));
}

// Kupon ölçümü: bir koşusu eksik toplantı hiç alınmaz; altılının ayakları kayar, başka bir altılı ölçülürdü.
function readMeeting({ programCsv, resultCsv, last800, date, city }) {
  const program = parser.parseRacesDetailed(programCsv).races;
  const races = buildMeeting({ programCsv, resultCsv, last800, date, city });
  if (!program.length || races.length !== program.length) return null;
  const key = `${date}|${city}`;
  return {
    rows: races.map((race) => rowOf(race, date, city)),
    payouts: Object.fromEntries(Object.entries(parseResults(resultCsv).payouts).map(([last, payout]) => [`${key}|${last}`, payout])),
    apprentices: { [key]: Object.fromEntries(program.map((race) => [race.no, race.horses.filter((horse) => / AP$/.test(String(horse.jockey).trim())).map((horse) => Number(horse.number ?? horse.no))])) }
  };
}

// Yarış yoksa 404 gelir. Okunamayan dosya "yarış yok" sayılmaz, `failed` içinde bildirilir.
async function loadDomesticMeetings({ from, to, cities = TURKISH_COURSE_NAMES, fetchText = fetchCsv }) {
  const jobs = [];
  for (let date = from; date <= to; date = shiftDate(date, 1)) for (const city of cities) jobs.push({ date, city });
  const data = { rows: [], payouts: {}, apprentices: {} };
  const failed = [];
  const waiting = [];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { date, city } = job;
      try {
        const programCsv = await fetchText(csvUrl('GunlukYarisProgrami', date, city));
        if (!programCsv) continue;
        const resultCsv = await fetchText(csvUrl('GunlukYarisSonuclari', date, city));
        const meeting = resultCsv ? readMeeting({ programCsv, resultCsv, date, city }) : null;
        if (!meeting) { waiting.push(`${date} ${city}`); continue; }
        data.rows.push(...meeting.rows);
        Object.assign(data.payouts, meeting.payouts);
        Object.assign(data.apprentices, meeting.apprentices);
      } catch (error) { failed.push(`${date} ${city}: ${error.message}`); }
    }
  }));
  const order = (row) => `${row.race_date}|${row.city}|${String(row.race_no).padStart(2, '0')}`;
  data.rows.sort((a, b) => order(a).localeCompare(order(b)));
  return { data, failed: failed.sort(), waiting: waiting.sort() };
}

module.exports = { readMeeting, readHistory, loadDomesticMeetings };
