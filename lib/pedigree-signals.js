// v306 — Arşivden sızdırmaz soy sinyalleri (izole, çekirdek dışı).
//
// Nick: aynı baba × kısrak babası kombinasyonunun pist/mesafe başarısı.
// Anne hattı: anne'nin diğer yavrularının arşivdeki kazanma/tabela başarısı.
// Sıcak aygır: aynı programda aynı babanın 2+ atı olması.
// Tüm arşiv sorguları `date < race.date` ile süzülür; veri yoksa null döner.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./pedigree-history'));
  else root.RacePedigreeSignals = factory(root.RacePedigreeHistory);
})(typeof globalThis === 'undefined' ? this : globalThis, function (pedigreeHistory) {
  const VERSION = 'v306.0';
  const MIN_NICK_STARTS = 2;
  const MIN_DAM_STARTS = 2;
  const NICK_CAP = 3;
  const DAM_CAP = 3;
  const SIRE_HEAT_CAP = 1;

  function normalize(value) {
    return pedigreeHistory?.normalize ? pedigreeHistory.normalize(value) : String(value || '').trim().toUpperCase();
  }
  function normalizeSurface(value) {
    return pedigreeHistory?.normalizeSurface ? pedigreeHistory.normalizeSurface(value) : String(value || '').trim().toLowerCase();
  }
  function distanceBand(value) {
    return pedigreeHistory?.distanceBand ? pedigreeHistory.distanceBand(value) : '';
  }
  function number(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  function round1(value) {
    return Math.round(value * 10) / 10;
  }
  function ancestorNames(horse) {
    const parts = String(horse?.origin || '').split(/\s*[-–—]\s*/);
    const damParts = (parts.slice(1).join(' - ').split(/\s*\/\s*/) || []);
    return {
      sire: String(horse?.sire || parts[0] || '').trim(),
      dam: String(horse?.dam || damParts[0] || '').trim(),
      damSire: String(horse?.damSire || damParts.slice(1).join(' / ') || '').trim()
    };
  }
  function resultScore(place, fieldSize) {
    if (!Number.isInteger(place) || place < 1) return null;
    if (fieldSize > 1) return Math.max(0, Math.min(100, (fieldSize - place) / (fieldSize - 1) * 100));
    return 50;
  }

  function createIndex(archive) {
    const nick = new Map();
    const dam = new Map();
    for (const row of Array.isArray(archive) ? archive : []) {
      const date = String(row?.race_date || row?.raceDate || '').slice(0, 10);
      const surface = normalizeSurface(row?.program?.surface);
      const band = distanceBand(row?.program?.distance);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !surface || !band || band === 'belirsiz') continue;
      const runners = Array.isArray(row?.program?.runners) ? row.program.runners : [];
      const results = new Map((Array.isArray(row?.results?.runners) ? row.results.runners : [])
        .map((result) => [Number(result.horseNumber ?? result.no), result]));
      const finished = runners.filter((runner) => {
        if (!runner || runner.scratched) return false;
        const result = results.get(Number(runner.horseNumber ?? runner.no));
        return result && Number.isInteger(Number(result.finishPosition));
      });
      const fieldSize = finished.length;
      for (const runner of finished) {
        const names = ancestorNames(runner);
        const result = results.get(Number(runner.horseNumber ?? runner.no));
        const place = Number(result?.finishPosition);
        const score = resultScore(place, fieldSize);
        if (score === null) continue;
        const horseName = normalize(runner.name);
        const sire = normalize(names.sire);
        const damSire = normalize(names.damSire);
        const damName = normalize(names.dam);
        const entry = {
          date,
          surface,
          band,
          horse: horseName,
          place,
          fieldSize,
          score,
          sire: names.sire,
          damSire: names.damSire,
          dam: names.dam,
          hp: number(runner.handicapPoints ?? runner.hp),
          raceType: row?.program?.raceType || row?.program?.raceCategory || row?.program?.title || ''
        };
        if (sire && damSire) {
          const key = `${sire}|${damSire}`;
          const list = nick.get(key) || [];
          list.push(entry);
          nick.set(key, list);
        }
        if (damName) {
          const list = dam.get(damName) || [];
          list.push(entry);
          dam.set(damName, list);
        }
      }
    }
    for (const list of nick.values()) list.sort((a, b) => b.date.localeCompare(a.date));
    for (const list of dam.values()) list.sort((a, b) => b.date.localeCompare(a.date));
    return { nick, dam };
  }

  function nickStats(index, horse, context = {}, cutoff = '') {
    if (!(index?.nick instanceof Map)) return null;
    const names = ancestorNames(horse);
    const sire = normalize(names.sire);
    const damSire = normalize(names.damSire);
    if (!sire || !damSire) return null;
    const surface = normalizeSurface(context.surface);
    const band = distanceBand(context.distance);
    if (!surface || !band || band === 'belirsiz') return null;
    const date = String(cutoff || context.date || '').slice(0, 10);
    const prior = (index.nick.get(`${sire}|${damSire}`) || []).filter((entry) => !date || entry.date < date);
    const exact = prior.filter((entry) => entry.surface === surface && entry.band === band);
    // Üç aylık arşivde aynı baba × kısrak babası çiftinin aynı pist/mesafede 2 startı çoğu
    // zaman yok. Bu durumda genel kariyer örneklemi kullanılır ve kapsam "genel" yazılır;
    // pist/mesafe iddiası yalnız exact örneklemde kurulur.
    const starts = exact.length >= MIN_NICK_STARTS ? exact : prior;
    const scope = exact.length >= MIN_NICK_STARTS ? 'pist-mesafe' : 'genel';
    if (starts.length < MIN_NICK_STARTS) return null;
    const horses = new Set(starts.map((entry) => entry.horse)).size;
    if (horses < 2) return null;
    const average = starts.reduce((sum, entry) => sum + entry.score, 0) / starts.length;
    const confidence = starts.length / (starts.length + 6);
    return {
      sire: names.sire,
      damSire: names.damSire,
      surface: scope === 'pist-mesafe' ? surface : null,
      band: scope === 'pist-mesafe' ? band : null,
      scope,
      starts: starts.length,
      horses,
      wins: starts.filter((entry) => entry.place === 1).length,
      top3: starts.filter((entry) => entry.place <= 3).length,
      score: round1(50 + (average - 50) * confidence)
    };
  }

  function damStats(index, horse, cutoff = '') {
    if (!(index?.dam instanceof Map)) return null;
    const names = ancestorNames(horse);
    const dam = normalize(names.dam);
    if (!dam) return null;
    const self = normalize(horse?.name);
    const date = String(cutoff || '').slice(0, 10);
    const starts = (index.dam.get(dam) || []).filter((entry) => (!date || entry.date < date) && entry.horse !== self);
    if (starts.length < MIN_DAM_STARTS) return null;
    const horses = new Set(starts.map((entry) => entry.horse)).size;
    if (horses < 2) return null;
    const wins = starts.filter((entry) => entry.place === 1).length;
    const top3 = starts.filter((entry) => entry.place <= 3).length;
    const bestHp = starts.reduce((best, entry) => entry.hp !== null && (best === null || entry.hp > best) ? entry.hp : best, null);
    return {
      dam: names.dam,
      starts: starts.length,
      horses,
      wins,
      top3,
      winRate: wins / starts.length,
      top3Rate: top3 / starts.length,
      bestHp,
      proven: (bestHp !== null && bestHp >= 65) || starts.some((entry) => /grup|listed|kv\s*[- ]?[6-9]/i.test(String(entry.raceType || '')) && entry.place <= 3)
    };
  }

  function sireHeat(race, horse) {
    const names = ancestorNames(horse);
    const sire = normalize(names.sire);
    if (!sire) return null;
    const runners = (Array.isArray(race?.horses) ? race.horses : []).filter((runner) => runner && !runner.scratched);
    const same = runners.filter((runner) => normalize(ancestorNames(runner).sire) === sire);
    if (same.length < 2) return null;
    return {
      sire: names.sire,
      count: same.length,
      numbers: same.map((runner) => Number(runner.number ?? runner.horseNumber ?? runner.no)).filter(Number.isSafeInteger)
    };
  }

  function emptySignals() {
    return { version: VERSION, nick: null, dam: null, hotSire: null, points: 0, labels: [] };
  }

  function signalsFor(race, horse, options = {}) {
    // Yabancı bültede yerli arşiv soy örneklemi kullanılmaz: aynı adlı at eşleşmesi
    // yabancı karta yanlış yerli kanıt taşımasın. Yabancı için hiçbir ceza/puan üretilmez.
    const countryCode = String(race?.countryCode || '').trim().toUpperCase();
    const country = String(race?.country || '').trim().toLocaleLowerCase('tr-TR');
    if ((countryCode && !['TR', 'TURKIYE', 'TURKEY'].includes(countryCode))
      || (country && !/türkiye|turkiye|turkey/.test(country))) return emptySignals();
    const index = options.index;
    const cutoff = String(options.cutoff || race?.date || race?.raceDate || '').slice(0, 10);
    const context = { surface: race?.surface, distance: race?.distance, date: cutoff };
    const nick = nickStats(index, horse, context, cutoff);
    const dam = damStats(index, horse, cutoff);
    const heat = sireHeat(race, horse);
    let points = 0;
    const labels = [];
    if (nick && nick.score >= 55) {
      const value = nick.score >= 70 ? NICK_CAP : nick.score >= 62 ? 2 : 1;
      points += value;
      labels.push(`Nick ${nick.sire} × ${nick.damSire} (${nick.starts} start)`);
    }
    if (dam) {
      // Kanıtlanmış anne hattı zaten maiden-protection içinde +5 alıyor; aynı veriyi
      // ikinci kez puanlamamak için burada yalnız kanıtlanmamış hattı sınırlı puanla.
      const value = dam.proven ? 0 : dam.wins > 0 ? Math.min(DAM_CAP, 2 + Math.min(1, dam.wins)) : dam.top3 > 0 ? 1 : 0;
      points += value;
      if (value) labels.push(`Anne hattı ${dam.dam} (${dam.starts} start)`);
    }
    if (heat) {
      points += SIRE_HEAT_CAP;
      labels.push(`Sıcak aygır ${heat.sire} (${heat.count} at)`);
    }
    return {
      version: VERSION,
      nick,
      dam,
      hotSire: heat,
      points: Math.min(6, round1(points)),
      labels
    };
  }

  return {
    VERSION,
    MIN_NICK_STARTS,
    MIN_DAM_STARTS,
    NICK_CAP,
    DAM_CAP,
    SIRE_HEAT_CAP,
    createIndex,
    nickStats,
    damStats,
    sireHeat,
    signalsFor,
    ancestorNames
  };
});
