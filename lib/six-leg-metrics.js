const LEG_NUMBERS = Object.freeze([1, 2, 3, 4, 5, 6]);

function summarizeSixLegPools(races) {
  const grouped = new Map();
  for (const race of Array.isArray(races) ? races : []) {
    const date = String(race?.date || '').slice(0, 10);
    const city = String(race?.city || '').trim();
    const raceNo = Number(race?.raceNo);
    const winnerRank = Number(race?.winnerRank);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)
      || !city
      || !Number.isSafeInteger(raceNo)
      || raceNo < 1
      || !Number.isSafeInteger(winnerRank)
      || winnerRank < 1) continue;
    const key = `${date}|${city.toLocaleLowerCase('tr-TR')}`;
    const day = grouped.get(key) || { date, city, races: new Map() };
    const entries = day.races.get(raceNo) || [];
    entries.push(winnerRank);
    day.races.set(raceNo, entries);
    grouped.set(key, day);
  }

  const pools = [];
  let incompleteGroups = 0;
  for (const day of grouped.values()) {
    const hasAllLegs = LEG_NUMBERS.every((raceNo) => day.races.get(raceNo)?.length === 1);
    if (!hasAllLegs) {
      incompleteGroups += 1;
      continue;
    }
    const ranks = LEG_NUMBERS.map((raceNo) => day.races.get(raceNo)[0]);
    const leaderHits = ranks.filter((rank) => rank === 1).length;
    const topThreeHits = ranks.filter((rank) => rank <= 3).length;
    pools.push({
      date: day.date,
      city: day.city,
      ranks,
      leaderHits,
      topThreeHits,
      leaderMisses: LEG_NUMBERS.filter((_, index) => ranks[index] > 1).map((raceNo) => raceNo),
      topThreeMisses: LEG_NUMBERS.filter((_, index) => ranks[index] > 3).map((raceNo) => raceNo),
      allLeaders: leaderHits === LEG_NUMBERS.length,
      allTopThree: topThreeHits === LEG_NUMBERS.length
    });
  }

  const totalLegs = pools.length * LEG_NUMBERS.length;
  const perfectLeaderPools = pools.filter((pool) => pool.allLeaders).length;
  const perfectTopThreePools = pools.filter((pool) => pool.allTopThree).length;
  return {
    basis: 'Tarihsel resmi 6’lı başlangıç işareti arşivde bulunmadığından 1–6. koşular proxy olarak kullanılır. Lider ve ilk-3 puan sırası karşılaştırması gerçek bütçe/kupon optimizasyonu değildir.',
    legNumbers: LEG_NUMBERS,
    completePools: pools.length,
    incompleteGroups,
    totalLegs,
    leaderLegHitRate: totalLegs ? Number((pools.reduce((sum, pool) => sum + pool.leaderHits, 0) / totalLegs * 100).toFixed(1)) : null,
    topThreeLegHitRate: totalLegs ? Number((pools.reduce((sum, pool) => sum + pool.topThreeHits, 0) / totalLegs * 100).toFixed(1)) : null,
    perfectLeaderPools,
    perfectLeaderPoolRate: pools.length ? Number((perfectLeaderPools / pools.length * 100).toFixed(1)) : null,
    perfectTopThreePools,
    perfectTopThreePoolRate: pools.length ? Number((perfectTopThreePools / pools.length * 100).toFixed(1)) : null,
    pools
  };
}

module.exports = { LEG_NUMBERS, summarizeSixLegPools };
