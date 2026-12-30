// YARIŞ BİLGİ TABANI (v364) — arşivden sayılmış yarış dinamikleri. Motorun ve Usta Strateji Özeti'nin ortak hafızası.
//
// Bir "bulgu" yorum değil sayımdır: kaç koşu ya da at, kaç kazanan, AGF'nin beklediği kazanan ve sapmanın z değeri.
//   zones   : koşunun koşulu (hipodrom+pist, pist, mesafe, koşu türü, saha, tempo) → favori ve ilk 3 dışı kazananlar
//   signals : atın dinamiği (kilo, takı, sınıf, ara, mesafe, pist dönüşü, form) → kazananlar
// Yön ancak |z| ≥ 2 ise söylenir ("eğilim"); "kanıtlı" için |z| ≥ 3,7 gerekir (kapsam başına yaklaşık 250 sayacın
// birlikte hata payı). Aradaki her şey "eğilim"dir: şansla da oluşabilir.
//
// Sayılar lib/race-knowledge-data.js dosyasında yayınlanır (npm run model:train yazar). KAPALI DEVRE: o dosyanın son
// gününden sonra gelen her sonuç (Sonuç sekmesi, resmî arşiv) `learn` ile aynı sayaçlara eklenir. Motor da aynı yerden
// öğrenir: hipodrom+pist katsayısı ve jokey/antrenör/sahip oranları. `at(scope, gün)` yalnız o günden ÖNCEKİ sonuçları
// verir; bir koşu iki kez sayılmaz, çünkü sayaç kayıttan yeniden kurulur, üstüne eklenmez.
// Saf modül: DOM / ağ / depolama / saat / rastgelelik yok; girdi değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceKnowledge = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'race-knowledge-1.0.0';
  const TREND = 2;
  const PROVEN = 3.7;
  const SURFACES = Object.freeze({ K: 'Kum', 'Ç': 'Çim', S: 'Sentetik' });
  // Atın dinamikleri. `layer`: olasılık motorunun bilgi katmanına da giren üçü.
  const SIGNALS = Object.freeze({
    weightDrop: { label: 'önceki koşusundan en az 3 kg hafif', layer: true },
    newTack: { label: 'yeni takı', layer: true },
    classDrop: { label: 'sınıf düşüşü', layer: true },
    weightRise: { label: 'önceki koşusundan en az 3 kg ağır' },
    layoff: { label: '60 gün ve üstü ara' },
    longer: { label: 'mesafe en az 300 m uzadı' },
    shorter: { label: 'mesafe en az 300 m kısaldı' },
    ownSurface: { label: 'son koşusu başka pistte kötü, bugün derece yaptığı pistte' },
    badLast: { label: 'son koşusu kötü, öncesinde en az iki kez ilk 3' },
    formLeap: { label: 'son koşuda form sıçraması' },
    newKG: { label: 'ilk kez KG' },
    newDB: { label: 'ilk kez DB' },
    newSKG: { label: 'ilk kez SKG' },
    loneFast: { label: 'sahanın tek hızlı atı' }
  });
  const LAYER = Object.freeze(Object.keys(SIGNALS).filter((key) => SIGNALS[key].layer));
  // Hipodrom+pist katsayısı az koşuda sıfıra çekilir.
  const ZONE_PRIOR = 15;

  const text = (value) => String(value ?? '').trim();
  const upper = (value) => text(value).toLocaleUpperCase('tr-TR');
  const nameKey = (value) => text(value).replace(/\s*\([^)]*\)/g, '').trim().toUpperCase();
  const fold = (value) => upper(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]/g, '');
  const dayOf = (value) => text(value).slice(0, 10);
  const numberOf = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
  const average = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;

  function surfaceOf(value) {
    const folded = upper(value);
    return /SENTET|TAPETA|POLY|SYNTH/.test(folded) ? 'Sentetik' : /ÇİM|ÇIM|CIM|TURF/.test(folded) ? 'Çim' : /KUM|DIRT|SAND/.test(folded) ? 'Kum' : '';
  }

  // Koşunun sınıf seviyesi; yalnız aynı atın iki koşusunu kıyaslamak içindir. Tanınmayan tür null.
  function classLevel(type) {
    const value = upper(type);
    if (!value) return null;
    if (/MA[İI]DEN/.test(value)) return 1;
    let match = value.match(/ŞARTLI\s*(\d+)/);
    if (match) return 1 + Number(match[1]);
    if (/SATI/.test(value)) return 1.5;
    match = value.match(/HAND[İI]KAP\s*(\d+)/);
    if (match) return Number(match[1]) / 4;
    if (/KV/.test(value)) return 7;
    return /\bG\s*\d|GRUP|GROUP|L[İI]STED/.test(value) ? 9 : null;
  }

  const startOf = (race, horse, date = '') => ({
    date, weight: numberOf(horse.weight), distance: numberOf(race.distance), level: classLevel(race.raceType || race.type || race.title), tack: Array.isArray(horse.tack) ? horse.tack : []
  });

  // Arşiv satırları → atın eski koşuları (tarih sırasıyla).
  function createStarts(rows) {
    const index = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
      const date = dayOf(row?.race_date);
      if (!date || row.resultOnly) continue;
      for (const horse of row.program?.runners || []) {
        const key = nameKey(horse?.name);
        if (!key || horse.scratched === true) continue;
        if (!index.has(key)) index.set(key, []);
        index.get(key).push(startOf(row.program, horse, date));
      }
    }
    for (const list of index.values()) list.sort((a, b) => a.date.localeCompare(b.date));
    return index;
  }
  // Koşu gününden ÖNCEKİ son koşu; yoksa null.
  const lastStart = (index, name, date) => (date && index?.get(nameKey(name))?.findLast((start) => start.date < date)) || null;

  // Son 6: yerli hane koşunun pistini de yazar ("K8Ç1S6"); en sağdaki son koşudur, 0 = 10. ve gerisi.
  function formOf(horse) {
    const raw = upper(horse.form || horse.last6);
    const marked = [...raw.matchAll(/([KÇS])(\d)/g)].map((match) => ({ surface: SURFACES[match[1]], place: Number(match[2]) || 10 }));
    return { marked, places: raw.replace(/\D/g, '').split('').map((digit) => Number(digit) || 10) };
  }

  // Atın dinamikleri: true / false; kaynağı olmayan bilgi null.
  function signalsOf(race, horse, last = null, tempo = null) {
    const { marked, places } = formOf(horse);
    const today = surfaceOf(race.surface);
    const now = startOf(race, horse);
    const delta = (field) => (last && last[field] !== null && now[field] !== null ? now[field] - last[field] : null);
    const at = (value, test) => (value === null ? null : test(value));
    const added = last ? now.tack.filter((code) => !last.tack.includes(code)) : null;
    const rest = numberOf(horse.daysSinceLastRace);
    const older = places.slice(0, -1);
    const ending = places.at(-1);
    return {
      weightDrop: at(delta('weight'), (value) => value <= -3),
      weightRise: at(delta('weight'), (value) => value >= 3),
      classDrop: at(delta('level'), (value) => value <= -1),
      longer: at(delta('distance'), (value) => value >= 300),
      shorter: at(delta('distance'), (value) => value <= -300),
      newTack: added && added.length > 0,
      newKG: added && added.includes('KG'),
      newDB: added && added.includes('DB'),
      newSKG: added && added.includes('SKG'),
      layoff: at(rest, (value) => value >= 60),
      ownSurface: marked.length > 1 && today
        ? marked.at(-1).surface !== today && marked.at(-1).place >= 6 && marked.some((item) => item.surface === today && item.place <= 3) : null,
      badLast: places.length >= 3 ? ending >= 6 && older.filter((place) => place <= 3).length >= 2 : null,
      formLeap: places.length >= 3 ? ending <= 3 && average(older) >= 6 : null,
      loneFast: tempo ? tempo.scenario === 'tek-kacak' && tempo.fast.includes(numberOf(horse.number ?? horse.horseNumber ?? horse.no)) : null
    };
  }

  // Tempo vekili: geçmiş derecesi sahanın en hızlı üçte birinde olan atlar (lib/race-dynamics-engine.js). Koşu içi
  // konum hiçbir bültende yazmaz; bu yüzden "kaçak" denmez, "hızlı at" denir. Derecesi bilinmeyen sahada null.
  function tempoOf(report) {
    if (!report || !report.scenario || report.scenario === 'veri-yetersiz') return null;
    return { scenario: report.scenario, fast: (report.roles || []).filter((entry) => entry.role === 'front').map((entry) => entry.number) };
  }

  const SPRINT = 1300;
  const LONG = 1800;
  function typeOf(race) {
    const value = upper(race.raceType || race.type || race.title);
    return /MA[İI]DEN/.test(value) ? 'Maiden' : /HAND[İI]KAP/.test(value) ? 'Handikap' : /ŞARTLI/.test(value) ? 'Şartlı' : /SATI/.test(value) ? 'Satış' : value ? 'KV/Grup' : '';
  }

  // Koşunun bölgeleri: bilgi tabanındaki anahtarlar. Okunamayan koşul yazılmaz.
  function zonesOf(race, size, tempo = null) {
    const surface = surfaceOf(race.surface);
    const venue = text(race.city || race.venue);
    const distance = numberOf(race.distance);
    const type = typeOf(race);
    return [
      venue && surface && `track:${fold(venue)}|${surface}`,
      surface && `surface:${surface}`,
      type && `type:${type}`,
      distance > 0 && `distance:${distance <= SPRINT ? 'kısa' : distance < LONG ? 'orta' : 'uzun'}`,
      surface && distance > 0 && `course:${surface}|${distance <= SPRINT ? 'kısa' : distance < LONG ? 'orta' : 'uzun'}`,
      size > 0 && `field:${size <= 7 ? '7 ve altı' : size <= 10 ? '8-10' : size <= 13 ? '11-13' : '14 ve üstü'}`,
      tempo && `tempo:${tempo.scenario}`
    ].filter(Boolean);
  }
  const LENGTHS = { kısa: `${SPRINT} m ve altı`, orta: `${SPRINT}-${LONG} m arası`, uzun: `${LONG} m ve üstü` };
  const TEMPOS = { 'yuksek-tempo': 'üç ve daha çok hızlı atlı koşu', 'tek-kacak': 'tek hızlı atlı koşu', dengeli: 'iki hızlı atlı koşu', 'olu-tempo': 'hızlı atı olmayan koşu' };
  // Hipodrom anahtarı katlanmış yazılır; ekrana koşunun kendi hipodrom adı basılır.
  function zoneLabel(key, venue = '') {
    const [kind, value] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    const [first, second] = value.split('|');
    if (kind === 'track') return `${venue || first} ${second}`;
    if (kind === 'surface') return `${value} pist`;
    if (kind === 'type') return `${value} koşusu`;
    if (kind === 'distance') return LENGTHS[value];
    if (kind === 'course') return `${first} ${LENGTHS[second]}`;
    if (kind === 'field') return `${value} atlı saha`;
    return TEMPOS[value] || value;
  }

  // ---------------------------------------------------------------- sayım
  const emptyFacts = () => ({ races: 0, zones: {}, signals: {} });
  function add(table, key, values) {
    const row = table[key] || (table[key] = values.map(() => 0));
    values.forEach((value, index) => { row[index] += value; });
  }

  // entry: { race, horses, winners, shares (kalibre AGF payı), signals: [at başına signalsOf], tempo }
  //   zones[k]   = [koşu, kazanan favori, beklenen, varyans, ilk 3 dışı kazanan, beklenen, varyans]
  //   signals[k] = [at, kazanan, beklenen, varyans]; pist kırılımı "k@Kum"
  function observe(facts, { race, horses, winners, shares, signals, tempo = null }) {
    const won = horses.map((horse) => Number(winners.includes(Number(horse.number ?? horse.horseNumber ?? horse.no))));
    if (!won.some(Boolean)) return facts;
    const order = shares.map((share, index) => index).sort((a, b) => shares[b] - shares[a]);
    const top = shares[order[0]];
    const outside = Math.max(0, 1 - order.slice(0, 3).reduce((sum, index) => sum + shares[index], 0));
    const row = [1, won[order[0]], top, top * (1 - top), Number(!order.slice(0, 3).some((index) => won[index])), outside, outside * (1 - outside)];
    facts.races += 1;
    for (const key of ['all', ...zonesOf(race, horses.length, tempo)]) add(facts.zones, key, row);
    const surface = surfaceOf(race.surface);
    horses.forEach((horse, index) => {
      const values = [1, won[index], shares[index], shares[index] * (1 - shares[index])];
      for (const [key, on] of Object.entries(signals[index] || {})) {
        if (on !== true) continue;
        add(facts.signals, key, values);
        if (surface) add(facts.signals, `${key}@${surface}`, values);
      }
    });
    return facts;
  }

  function merge(base, extra) {
    if (!base || !extra?.races) return base || null;
    const sum = (left = {}, right = {}) => {
      const out = { ...left };
      for (const [key, row] of Object.entries(right)) out[key] = out[key] ? out[key].map((value, index) => value + row[index]) : row.slice();
      return out;
    };
    return { ...base, races: base.races + extra.races, added: extra.races, zones: sum(base.zones, extra.zones), signals: sum(base.signals, extra.signals) };
  }

  const isForeign = (row) => { const code = upper(row.countryCode || row.program?.countryCode); return Boolean(code && code !== 'TR'); };

  // Kapalı devre. rows: kişisel ve resmî arşiv satırları; base: yayınlanan sayım; win: lib/win-probability.js.
  // Dönen `at(scope, gün)`: { facts, zones, rates, races, to } — yalnız `gün`den önceki sonuçlar. Gün yoksa hepsi.
  function learn(rows, base, win) {
    const list = (Array.isArray(rows) ? rows : []).filter((row) => row?.program?.runners?.length && dayOf(row.race_date));
    const starts = createStarts(list);
    const fresh = { domestic: [], foreign: [] };
    const seen = new Set();
    for (const row of list) {
      const scope = isForeign(row) ? 'foreign' : 'domestic';
      const known = base?.[scope];
      const date = dayOf(row.race_date);
      const key = `${date}|${fold(row.city)}|${Number(row.race_no)}`;
      // Yalnız sonucu yazılı bülten atı eklenir: programı olmayan sonuçta AGF yoktur, sayım yapılamaz.
      if (!known || !(date > known.to) || row.resultOnly || !fold(row.city) || seen.has(key)) continue;
      const horses = row.program.runners.filter((horse) => horse.scratched !== true).map((horse) => ({ ...horse, number: Number(horse.horseNumber ?? horse.no) }));
      const winners = (row.results?.runners || []).filter((horse) => Number(horse.finishPosition) === 1).map((horse) => Number(horse.horseNumber ?? horse.no));
      const market = win.marketShares(horses);
      if (!market || !horses.some((horse) => winners.includes(horse.number))) continue;
      seen.add(key);
      const race = { ...row.program, city: row.city };
      fresh[scope].push({ date, race, horses, winners, market, shares: win.calibratedShares(horses, known.exponent), signals: horses.map((horse) => signalsOf(race, horse, lastStart(starts, horse.name, date))) });
    }
    for (const entries of Object.values(fresh)) entries.sort((a, b) => a.date.localeCompare(b.date));
    const cache = new Map();
    function at(scope, day = '') {
      const entries = fresh[scope].filter((entry) => !day || entry.date < day);
      const key = `${scope}|${entries.length}`;
      if (!cache.has(key)) {
        const extra = emptyFacts();
        const rates = new Map();
        for (const entry of entries) {
          observe(extra, entry);
          win.observe(rates, entry.horses, entry.winners, entry.market);
        }
        cache.set(key, { facts: merge(base?.[scope], extra), zones: trackZones(extra), rates, races: entries.length, to: entries.at(-1)?.date || base?.[scope]?.to || '' });
      }
      return cache.get(key);
    }
    return { starts, at };
  }

  // Motorun okuduğu sayaç: hipodrom|pist → [koşu, kazanan favori, beklenen].
  function trackZones(facts) {
    return Object.fromEntries(Object.entries(facts?.zones || {}).filter(([key]) => key.startsWith('track:')).map(([key, row]) => [key.slice(6), row.slice(0, 3)]));
  }

  // ---------------------------------------------------------------- bilgi katmanı (olasılık motoru)
  // Satır: [3+ kg hafif, yeni takı, sınıf düşüşü, hipodrom+pist favori gücü × ln(AGF payı)]. Bilinmeyen dinamik 0'dır.
  function favouriteStrength(race, ...tables) {
    const key = `${fold(race?.city || race?.venue)}|${surfaceOf(race?.surface)}`;
    const [, wins, expected] = tables.reduce((sum, table) => (table?.[key] ? sum.map((value, index) => value + table[key][index]) : sum), [0, 0, 0]);
    return (wins - expected) / (expected + ZONE_PRIOR);
  }
  const layerRow = (signals, strength, logShare) => [...LAYER.map((key) => Number(signals?.[key] === true)), strength * logShare];

  // ---------------------------------------------------------------- okuma
  function verdict(count, wins, expected, variance) {
    const z = variance > 0 ? (wins - expected) / Math.sqrt(variance) : 0;
    return { count, wins, expected, z, level: Math.abs(z) >= PROVEN ? 'kanıtlı' : Math.abs(z) >= TREND ? 'eğilim' : '' };
  }
  function zoneFact(facts, key, venue = '') {
    const row = facts?.zones?.[key];
    return row?.[0] > 0 ? { key, label: zoneLabel(key, venue), races: row[0], favourite: verdict(row[0], row[1], row[2], row[3]), outside: verdict(row[0], row[4], row[5], row[6]) } : null;
  }
  function signalFact(facts, key) {
    const row = facts?.signals?.[key];
    return row?.[0] > 0 && SIGNALS[key.split('@')[0]] ? { key, label: SIGNALS[key.split('@')[0]].label, ...verdict(...row) } : null;
  }

  return {
    VERSION, SIGNALS, LAYER, TREND, PROVEN, nameKey, surfaceOf, classLevel, startOf, createStarts, lastStart, signalsOf, tempoOf, zonesOf, zoneLabel,
    emptyFacts, observe, merge, learn, trackZones, favouriteStrength, layerRow, zoneFact, signalFact
  };
});
