// AI YARIŞ BEYNİ — AYAK PAKETİ (window.AiStrategistPacket)
//
// Modelin gördüğü TEK girdi budur. Canlı ekran ve kör test aynı paketi kurar. Pakete yalnız aşağıdaki
// beyaz listedeki yarış öncesi alanlar girer: at, jokey, antrenör ve sahip adı, tarih, hipodrom, sonuç,
// derece ve ganyan YOKTUR. Yazılmamış değer null kalır.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../detective-v2/history'), require('../detective-v2/sensors'));
  else root.AiStrategistPacket = factory(root.RaceDetectiveV2History, root.RaceDetectiveV2);
})(typeof globalThis === 'undefined' ? this : globalThis, function (past, v2) {
  const VERSION = 'packet-1';
  const MAX_HORSES = 26;
  const list = (value) => (Array.isArray(value) ? value : []);
  const { num, positive } = past;
  const fixed = (value, digits) => (num(value) === null ? null : Math.round(Number(value) * 10 ** digits) / 10 ** digits);
  // Notlar yalnız sensörlerin yazdığı kısa metindir; işaretler süzülür ki metne komut sızmasın.
  const words = (value, length = 60) => String(value ?? '').replace(/[^\p{L}\d %.,+→−\-()'/]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, length).trim();
  const oneOf = (value, allowed) => (allowed.includes(value) ? value : null);
  const SURFACES = ['KUM', 'CIM', 'SENTETIK'];
  const GOINGS = ['ISLAK', 'KURU'];
  const ROLES = ['front', 'tactical', 'closer', 'unknown'];
  const FIELDS = Object.freeze(['score', 'agf', 'agfRank', 'agfMove', 'weight', 'last6', 'restDays', 'bestTime', 'stall', 'handicap', 's20', 'age', 'role', 'gallop', 'runs']);

  // Geçmiş ölçümün modele verilen özeti: yalnız sayılar.
  function memoryFrom(report) {
    if (!report?.winners46?.races) return null;
    const { races, bands, traits } = report.winners46;
    return {
      races, top3: bands.top3, mid: bands.mid, far: bands.far,
      types: Object.fromEntries((traits.find((trait) => trait.key === 'type')?.groups || []).map((group) => [group.name, [group.races, group.mid]])),
      signals: Object.fromEntries(list(report.signals).filter((row) => row.mid.priced > 0).map((row) => [row.id, [row.mid.priced, row.mid.pricedWins, row.mid.expected]]))
    };
  }

  // Beyaz liste. Sunucu, istemciden gelen paketi de buradan geçirir; bilinmeyen her alan düşer.
  function clean(input) {
    const catalog = new Map(v2.catalog().map((item) => [item.id, item]));
    const leg = input?.leg || {};
    const horses = list(input?.horses).slice(0, MAX_HORSES).map((horse) => ({
      number: positive(horse?.number), rank: positive(horse?.rank), score: fixed(horse?.score, 1), agf: fixed(horse?.agf, 2), agfRank: positive(horse?.agfRank), agfMove: fixed(horse?.agfMove, 2),
      weight: positive(horse?.weight), last6: words(horse?.last6, 14) || null, restDays: num(horse?.restDays), bestTime: positive(horse?.bestTime), stall: positive(horse?.stall),
      handicap: num(horse?.handicap), s20: num(horse?.s20), age: words(horse?.age, 12) || null, role: oneOf(horse?.role, ROLES), gallop: fixed(horse?.gallop, 2),
      signals: list(horse?.signals).filter((signal) => catalog.has(signal?.id)).map((signal) => ({ id: signal.id, tone: catalog.get(signal.id).tone, label: catalog.get(signal.id).label, note: words(signal.note) })),
      runs: list(horse?.runs).slice(-4).map((run) => ({ daysAgo: positive(run?.daysAgo), surface: oneOf(run?.surface, SURFACES), distance: positive(run?.distance), going: oneOf(run?.going, GOINGS), place: positive(run?.place), field: positive(run?.field) }))
    })).filter((horse) => Number.isInteger(horse.number) && Number.isInteger(horse.rank)).sort((a, b) => a.rank - b.rank);
    const present = new Set(horses.flatMap((horse) => horse.signals.map((signal) => signal.id)));
    const memory = input?.memory;
    const triple = (value) => list(value).slice(0, 3).map(num);
    return {
      version: VERSION,
      leg: { surface: oneOf(leg.surface, SURFACES), distance: positive(leg.distance), going: oneOf(leg.going, GOINGS), type: words(leg.type, 30) || null, field: horses.length, pace: leg.pace ? { label: words(leg.pace.label), front: num(leg.pace.front), closer: num(leg.pace.closer) } : null },
      horses,
      memory: memory ? {
        races: num(memory.races), top3: num(memory.top3), mid: num(memory.mid), far: num(memory.far),
        type: memory.type ? triple(memory.type).slice(0, 2) : null,
        signals: Object.fromEntries(Object.entries(memory.signals || {}).filter(([id]) => present.has(id)).map(([id, row]) => [id, triple(row)]))
      } : null
    };
  }

  // race: canlı/kör puan sırasındaki atlar · record: Dedektif v2 kaydı · startsOf(at) → geçmiş koşular
  function build({ race, record, startsOf = () => [], memory = null }) {
    const rows = new Map(record.h.map((row) => [row[0], row]));
    const updated = Boolean(record.t0 && record.t1 && record.t0 < record.t1);
    const horses = list(race.horses).filter((horse) => rows.has(Number(horse.number))).map((horse) => {
      const [number, , agfFirst, agf, rank] = rows.get(Number(horse.number));
      return {
        number, rank, score: horse.score, agf, agfRank: agf === null ? null : record.h.filter((row) => row[3] !== null && row[3] > agf).length + 1,
        agfMove: updated && agf !== null && agfFirst !== null ? agf - agfFirst : null,
        weight: horse.weight, last6: horse.form ?? horse.last6, restDays: horse.daysSinceLastRace ?? horse.kgs, bestTime: past.seconds(horse.bestTime), stall: horse.startStall,
        handicap: horse.handicapPoints, s20: horse.s20, age: horse.age, role: record.p?.roles?.[number] ?? null, gallop: horse.features?.workoutFit ?? horse.workoutFit,
        signals: v2.signalsFor(record, number),
        runs: list(startsOf(horse)).slice(-4).map((run) => ({ ...run, daysAgo: past.daysBetween(run.date, record.d) }))
      };
    });
    return clean({
      leg: { surface: record.q?.surface, distance: record.q?.distance, going: record.q?.going, type: record.q?.type, pace: record.p }, horses,
      memory: memory && { ...memory, type: memory.types?.[record.q?.type] || null }
    });
  }

  // Modelin dayanak gösterebileceği anahtarlar: yazılı alanlar ve o attaki sinyaller.
  const evidenceOf = (horse) => new Set([...FIELDS.filter((field) => (Array.isArray(horse[field]) ? horse[field].length : horse[field] !== null)), ...horse.signals.map((signal) => signal.id)]);

  return { VERSION, FIELDS, build, clean, memoryFrom, evidenceOf };
});
