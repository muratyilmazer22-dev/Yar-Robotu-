const TJK_SOURCE_URLS = { tjk: 'https://www.tjk.org/' };

function groupRaces(rows) {
  const races = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const key = String(row.race_id);
    if (!races.has(key)) races.set(key, { race: row, runners: [] });
    races.get(key).runners.push(row);
  }
  return [...races.values()];
}

function convertTjkRace({ race, runners }) {
  const raceType = String(race.condition || race.race_title || race.age_group || '');
  const program = {
    raceType,
    raceCategory: raceType,
    title: String(race.race_title || ''),
    distance: race.distance == null ? null : Number(race.distance),
    surface: String(race.surface || ''),
    country: 'tr',
    runners: runners.map((runner) => ({
      horseNumber: runner.saddle_or_row_no == null ? null : Number(runner.saddle_or_row_no),
      name: String(runner.horse_name || ''),
      handicapPoints: runner.hp == null ? null : Number(runner.hp),
      agf: runner.agf == null ? null : Number(runner.agf),
      form: '',
      sire: String(runner.sire || ''),
      dam: String(runner.dam || ''),
      damSire: '',
      origin: '',
      jockey: String(runner.jockey || ''),
      tack: Array.isArray(runner.equipments_json) ? runner.equipments_json.map(String) : [],
      scratched: Boolean(runner.is_scratched)
    }))
  };
  const results = {
    runners: runners
      .filter((runner) => !runner.is_scratched)
      .map((runner) => ({
        horseNumber: runner.saddle_or_row_no == null ? null : Number(runner.saddle_or_row_no),
        finishPosition: runner.finish_position == null ? null : Number(runner.finish_position)
      }))
  };
  return {
    city: String(race.hipodrom || ''),
    raceDate: String(race.race_date || '').slice(0, 10),
    raceNo: Number(race.race_no),
    program,
    results,
    sourceUrls: TJK_SOURCE_URLS
  };
}

function tjkRowsToArchiveRaces(rows) {
  return groupRaces(rows).map(convertTjkRace);
}

function mergeArchiveRaces(primary, secondary) {
  const seen = new Set(primary.map((race) => `${race.raceDate}|${race.city.toLocaleLowerCase('tr-TR')}|${race.raceNo}`));
  const additions = secondary.filter((race) => !seen.has(`${race.raceDate}|${race.city.toLocaleLowerCase('tr-TR')}|${race.raceNo}`));
  return [...primary, ...additions];
}

module.exports = { tjkRowsToArchiveRaces, mergeArchiveRaces };
