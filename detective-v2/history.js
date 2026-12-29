// DEDEKTİF ROBOT v2 — GEÇMİŞ (window.RaceDetectiveV2History)
//
// v1'in geçmişi (isim, ekip, soy) aynen kullanılır; yanına at başına ayrıntılı koşu kaydı eklenir:
// bitiriş, kilo, takı, pist, pist durumu, mesafe, derece. Satırlar gün sırasıyla eklenir ve kart yalnız
// kendi gününden ÖNCEKİ satırları görür. Yazılmamış değer null kalır.
// Saf modül: DOM, ağ, depolama ve saat yoktur.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../lib/intelligence/detective-bot'));
  else root.RaceDetectiveV2History = factory(root.RaceDetectiveBot);
})(typeof globalThis === 'undefined' ? this : globalThis, function (v1) {
  const DAY_MS = 86400000;
  // "DS" dıştan start işaretidir, takı değildir.
  const NOT_TACK = new Set(['DS']);
  const list = (value) => (Array.isArray(value) ? value : []);
  const fold = (value) => String(value ?? '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]+/g, ' ').trim();
  const day = (value) => (/^\d{4}-\d{2}-\d{2}/.test(String(value || '')) ? String(value).slice(0, 10) : '');
  const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
  const num = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
  const positive = (value) => (num(value) > 0 ? num(value) : null);
  const horseKey = (name) => fold(String(name || '').replace(/\s*\([A-Z]{2,3}\)\s*$/, ''));
  const personKey = (name) => fold(name).replace(/( (AP|APR|APRANTI|APAPRANTI|CIRAK))+$/, '');
  const isApprentice = (name) => fold(name) !== personKey(name);
  const tackOf = (horse) => list(horse?.tack).map((item) => String(item).trim().toLocaleUpperCase('tr-TR')).filter((item) => item && !NOT_TACK.has(item));

  // "1:17.88", "1.17.88" → saniye. Okunamazsa null.
  function seconds(value) {
    const match = String(value ?? '').trim().match(/^(\d{1,2})[:.](\d{2})[.,](\d{1,2})$/);
    if (!match) return null;
    const total = Number(match[1]) * 60 + Number(match[2]) + Number(match[3].padEnd(2, '0')) / 100;
    return total > 0 ? total : null;
  }

  // "Son 6": en soldaki en eski, en sağdaki SON koşu; 0 = 10. ve gerisi. Harf pisti söyler (K, Ç, S).
  const SURFACE = { K: 'KUM', Ç: 'CIM', C: 'CIM', S: 'SENTETIK' };
  function formOf(value) {
    return [...String(value ?? '').toLocaleUpperCase('tr-TR').matchAll(/([KÇCS])?(\d)/g)].slice(-6)
      .map(([, letter, digit]) => ({ surface: SURFACE[letter] || null, place: digit === '0' ? 10 : Number(digit) }));
  }
  const WET = /ISLAK|AGIR|SULU|YUMUSAK|COK YUMUSAK/;
  const goingOf = (value) => { const text = fold(value); return text ? (WET.test(text) ? 'ISLAK' : 'KURU') : null; };

  function create() {
    return { base: v1.createHistory(), starts: new Map(), logs: { trainer: new Map(), owner: new Map() }, rows: 0 };
  }

  function addRow(history, row) {
    v1.addRow(history.base, row);
    const date = day(row?.race_date || row?.raceDate);
    const program = row?.program || {};
    const places = new Map(list(row?.results?.runners).map((runner) => [horseKey(runner.name), positive(runner.finishPosition)]));
    const runners = list(program.runners).filter((horse) => horse && horse.scratched !== true);
    if (!date || !runners.length || ![...places.values()].includes(1)) return;
    const tackKnown = runners.some((horse) => tackOf(horse).length);
    history.rows += 1;
    for (const horse of runners) {
      const key = horseKey(horse.name);
      if (!key) continue;
      const place = places.get(key) ?? null;
      if (!history.starts.has(key)) history.starts.set(key, []);
      history.starts.get(key).push({
        date, city: fold(row.city), surface: fold(program.surface), distance: positive(program.distance), going: goingOf(program.trackCondition),
        place, field: runners.length, weight: positive(horse.weight), tack: tackKnown ? tackOf(horse) : null, jockey: personKey(horse.jockey), seconds: seconds(horse.time)
      });
      for (const role of ['trainer', 'owner']) {
        const person = personKey(horse[role]);
        if (!person) continue;
        if (!history.logs[role].has(person)) history.logs[role].set(person, []);
        history.logs[role].get(person).push({ date, win: place === 1 });
      }
    }
  }

  // `cutoff` günü ve sonrası alınmaz.
  function build(rows, cutoff) {
    const history = create();
    v1.historyRows(rows, cutoff).forEach((row) => addRow(history, row));
    return history;
  }

  const startsOf = (history, name) => history.starts.get(horseKey(name)) || [];
  const recentLog = (history, role, name, date, days) => list(history.logs[role].get(personKey(name))).filter((start) => start.date < date && daysBetween(start.date, date) <= days);

  return { create, addRow, build, startsOf, recentLog, formOf, goingOf, seconds, tackOf, horseKey, personKey, isApprentice, fold, day, daysBetween, num, positive };
});
