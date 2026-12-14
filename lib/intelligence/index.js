(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory({
      support: require('./support'),
      start: require('./start-class'),
      surprise: require('./surprise'),
      bloodline: require('./bloodline'),
      coupling: require('./coupling'),
      connections: require('./connections'),
      draw: require('./draw'),
      drawWeight: require('./drawWeightAnalyzer'),
      foreign: require('./foreignRaceAnalyzer'),
      domestic: require('./domesticRaceAnalyzer'),
      pedigreeHistory: require('../pedigree-history')
    });
  } else {
    root.RaceIntel = factory({
      support: root.RaceIntelSupport,
      start: root.RaceIntelStart,
      surprise: root.RaceIntelSurprise,
      bloodline: root.RaceIntelBloodline,
      coupling: root.RaceIntelCoupling,
      connections: root.RaceIntelConnections,
      draw: root.RaceIntelDraw,
      drawWeight: root.RaceDrawWeight,
      foreign: root.RaceForeignRace,
      domestic: root.RaceDomesticRace,
      pedigreeHistory: root.RacePedigreeHistory
    });
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (deps) {
  const VERSION = '1.0.0';

  function number(value) {
    const parsed = Number(value?.horseNumber ?? value?.number ?? value?.no);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  function analyzeRace(race, options) {
    const settings = options || {};
    const horses = Array.isArray(race?.horses) ? race.horses.filter((horse) => horse && !horse.scratched) : [];
    const fieldSize = Number(settings.fieldSize) || horses.length;
    const distance = Number(settings.distance) || Number(race?.distance) || 0;
    const surface = settings.surface || race?.surface || '';
    const date = String(settings.date || race?.date || '').slice(0, 10);
    const stats = deps.support.safe(() => deps.support.createArchiveStats(settings.archive), null);
    const draws = deps.support.safe(() => horses.map((horse) => deps.draw.analyzeDraw(horse, { fieldSize, distance })), []);
    const drawWeight = deps.support.safe(() => deps.drawWeight?.analyzeRace?.(race, { fieldSize, distance }), null);
    const foreign = deps.support.safe(() => deps.foreign?.analyzeRace?.(race, {
      text: settings.text || '',
      allRaces: settings.allRaces || []
    }), null);
    const domestic = deps.support.safe(() => deps.domestic?.analyzeRace?.(race, {
      text: settings.text || '',
      activeTrack: settings.activeTrack,
      countryCode: settings.countryCode,
      city: settings.city || race?.city,
      venues: settings.venues,
      distance,
      surface
    }), null);
    const coupling = deps.support.safe(() => deps.coupling.hiddenCouplings(race), []);
    const connections = deps.support.safe(() => deps.connections.teamMatches(race), []);
    const teamByNumber = new Map();
    for (const match of connections) {
      const key = match.horse?.number;
      if (key) teamByNumber.set(key, 65);
    }
    const pedigreeByNumber = new Map();
    const newTackByNumber = new Map();
    const jockeyScores = new Map();
    const trainerScores = new Map();
    const ownerScores = new Map();
    const bloodline = [];
    const starts = [];
    for (const horse of horses) {
      const key = number(horse);
      const lineage = deps.support.safe(() => deps.bloodline.ancestorStats(horse, {
        index: settings.pedigreeIndex,
        date,
        distance,
        surface
      }, deps.pedigreeHistory), null);
      if (lineage) {
        bloodline.push(lineage);
        const lineageScore = deps.support.numeric(lineage.combined) ?? deps.support.numeric(lineage.feature);
        if (Number.isFinite(Number(lineageScore))) pedigreeByNumber.set(key, Number(lineageScore));
      }
      const latest = stats ? deps.support.latestTack(stats, horse?.name, date) : null;
      const current = deps.support.tackCodes(horse?.tack);
      if (latest && latest.length && current.length) {
        const fresh = current.filter((code) => !latest.includes(code));
        if (fresh.length) newTackByNumber.set(key, fresh);
      }
      const jockeyScore = stats ? deps.support.qualityScore(stats.jockeyStats.get(deps.support.normalize(horse?.jockey))) : null;
      const trainerScore = stats ? deps.support.qualityScore(stats.trainerStats.get(deps.support.normalize(horse?.trainer))) : null;
      const ownerScore = stats ? deps.support.qualityScore(stats.ownerStats.get(deps.support.normalize(horse?.owner))) : null;
      if (jockeyScore !== null) jockeyScores.set(key, jockeyScore);
      if (trainerScore !== null) trainerScores.set(key, trainerScore);
      if (ownerScore !== null) ownerScores.set(key, ownerScore);
      const draw = draws.find((entry) => entry.number === key);
      const marketScore = deps.support.numeric(settings.ranked?.find?.((unit) => number(unit) === key)?.marketScore);
      starts.push(deps.support.safe(() => deps.start.classify(horse, {
        hasFormColumn: settings.hasFormColumn,
        marketScore,
        pedigreeScore: pedigreeByNumber.get(key),
        jockeyScore,
        trainerScore,
        ownerScore,
        teamScore: teamByNumber.get(key),
        drawScore: draw?.score,
        s20Field: deps.support.fieldValueStats(horses, 's20')
      }), null));
    }
    const surprise = deps.support.safe(() => deps.surprise.candidates(race, settings.ranked, {
      fieldSize,
      distance,
      coupling,
      draws,
      pedigreeByNumber,
      newTackByNumber,
      jockeyScores,
      trainerScores
    }), []);
    return {
      no: race?.no ?? null,
      fieldSize,
      hasFormColumn: settings.hasFormColumn !== false,
      starts: starts.filter(Boolean),
      lowStarts: starts.filter((entry) => entry && entry.low),
      surprise,
      coupling,
      connections,
      draws,
      drawWeight,
      foreign,
      domestic,
      bloodline
    };
  }

  function analyzeBulletin(races, options) {
    const settings = options || {};
    const list = Array.isArray(races) ? races : [];
    const siblings = deps.support.safe(() => deps.bloodline.siblings(list), []);
    const jockeyPairs = deps.support.safe(() => deps.connections.bulletinSurnamePairs(list), []);
    const rankedByRace = settings.rankedByRace || {};
    const perRace = list.map((race) => deps.support.safe(() => analyzeRace(race, {
      ...settings,
      ranked: rankedByRace[race?.no] || settings.ranked
    }), { no: race?.no ?? null, starts: [], lowStarts: [], surprise: [], coupling: [], connections: [], draws: [], domestic: null, bloodline: [] }));
    const summary = {
      races: perRace.length,
      lowStarts: perRace.reduce((total, race) => total + race.lowStarts.length, 0),
      debut: perRace.reduce((total, race) => total + race.lowStarts.filter((entry) => entry.key === 'debut').length, 0),
      surprise: perRace.reduce((total, race) => total + race.surprise.length, 0),
      hiddenCouplings: perRace.reduce((total, race) => total + race.coupling.length, 0),
      teamMatches: perRace.reduce((total, race) => total + race.connections.length, 0),
      siblingGroups: siblings.length,
      jockeySurnamePairs: jockeyPairs.length,
      drawNotes: perRace.reduce((total, race) => total + race.draws.filter((entry) => entry.note).length, 0),
      weightDrawNotes: perRace.reduce((total, race) => total + (race.drawWeight?.horses || []).filter((entry) => entry.badges.length).length, 0),
      foreignScratched: perRace.reduce((total, race) => total + (race.foreign?.scratched?.length || 0), 0),
      foreignSignals: perRace.reduce((total, race) => total + (race.foreign?.signals || []).reduce((sum, entry) => sum + entry.signals.length, 0), 0),
      domesticRaces: perRace.filter((race) => race.domestic?.isDomestic).length,
      domesticSignals: perRace.reduce((total, race) => total + (race.domestic?.signals?.length || 0), 0),
      domesticChaos: perRace.filter((race) => race.domestic?.chaos).length,
      domesticBanko: perRace.reduce((total, race) => total + (race.domestic?.bankoCandidates?.length || 0), 0)
    };
    return { version: VERSION, races: perRace, siblings, jockeyPairs, summary };
  }

  return {
    version: VERSION,
    analyzeRace,
    analyzeBulletin,
    siblings: deps.bloodline.siblings,
    careerStarts: deps.start.careerStarts,
    parseStart: deps.draw.parseStart,
    modules: {
      start: deps.start,
      surprise: deps.surprise,
      bloodline: deps.bloodline,
      coupling: deps.coupling,
      connections: deps.connections,
      draw: deps.draw,
      drawWeight: deps.drawWeight,
      foreign: deps.foreign,
      domestic: deps.domestic
    }
  };
});
