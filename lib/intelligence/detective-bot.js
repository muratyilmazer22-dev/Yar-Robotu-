// DEDEKTİF ROBOT (window.RaceDetectiveBot) — v357, GÖLGE MODU
//
// Kart okunduğunda her at için küçük sinyaller işaretler, sonuç gelince hangisinin kazananı AGF'den
// beklenenden sık bulduğunu sayar. Yalnız gözler: puan, sıra, tek kararı ve kupon bu modülü okumaz.
//
//   observe()  kart → koşu kayıtları (sinyaller sonuç bilinmeden yazılır)
//   merge()    aynı koşunun iki kaydı → AGF'nin ilk ve son değeri
//   evaluate() kayıtlar + kazananlar → sinyal, hipodrom ve kaçan kazanan sayıları
//   decide()   7 gün + yeterli koşu → karar özeti
//
// Yeni sinyal: register({ id, group, label, detect }). `detect` ölçemiyorsa null, ölçtü ama işaret yoksa []
// döner; bu ikisi karıştırılmaz, eksik veri "sinyal yok" sayılmaz.
// Saf modül: DOM, ağ, depolama, saat ve rastgelelik yoktur. Girdi değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceDetectiveBot = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'detective-bot-1.0.0';
  const WINDOW_DAYS = 7;
  const BUDGETS = Object.freeze([300, 1200]);
  const CAPACITY = 1000;
  const TOP = 3;
  const DAY_MS = 86400000;
  const TURKEY_OFFSET_MS = 3 * 3600 * 1000;
  // Eşikler sonuç görülmeden sabitlendi; sonuca bakıp değiştirilirse sayaç yeniden başlamalıdır.
  const RULES = Object.freeze({
    agfJump: 5, agfJumpRatio: 1.4, climbFrom: [3, 10], climbTo: 15, ignoredRank: 5,
    teamStarts: 3, teamRate: 0.25,
    tripDays: 60, tripStarts: 10, tripShare: 0.2, tripRides: 2, tripRaces: 5,
    lowRate: 0.08, riderStarts: 20, topRiders: 5, topDays: 90, stableRides: 5,
    kinPeople: 5, tack: ['KG', 'DB', 'SK', 'GKR'],
    sireStarts: 20, sireLift: 1.1, distanceShift: 400
  });
  // Karar eşikleri. Yaklaşık 20 sinyal birlikte sınandığı için tek sinyalin z ≥ 2 olması şansla da çıkar.
  const GATE = Object.freeze({ races: 100, horses: 30, z: 2.8, venueZ: 3.3, venueHorses: 15 });

  const list = (value) => (Array.isArray(value) ? value : []);
  const fold = (value) => String(value ?? '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]+/g, ' ').trim();
  const day = (value) => (/^\d{4}-\d{2}-\d{2}/.test(String(value || '')) ? String(value).slice(0, 10) : '');
  const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
  const numeric = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
  const numberOf = (horse) => Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
  // Program yabancı doğumlu atı "HEYBETLİ (IRE)" yazar, sonuç dosyası ülke ekini basmaz.
  const horseKey = (name) => fold(String(name || '').replace(/\s*\([A-Z]{2,3}\)\s*$/, ''));
  const raceKey = (date, city, no) => `${day(date)}|${fold(city).replace(/ /g, '')}|${Number(no)}`;
  const round = (value, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
  const bump = (map, key, won) => {
    if (!map.has(key)) map.set(key, { starts: 0, wins: 0 });
    const row = map.get(key);
    row.starts += 1;
    if (won) row.wins += 1;
  };
  const rateOf = (row, min) => (row && row.starts >= min ? row.wins / row.starts : null);

  // ---------------------------------------------------------------- isimler ve soyadı
  // "E.AKPINAR AP": AP çırak işaretidir, soyadı değildir.
  const STATUS = /( (AP|APR|APRANTI|APAPRANTI|CIRAK))+$/;
  const personKey = (name) => fold(name).replace(STATUS, '');
  const isApprentice = (name) => STATUS.test(fold(name));
  const COMPANY = /\b(LTD|STI|AS|A S|SAN|TIC|INSAAT|TARIM|HAYVANCILIK|CIFTLIGI|CIFTLIK|HARASI|HARA|EKURI|EKURISI|STUD|FARM|RACING|STABLE|STABLES|SYNDICATE|PARTNERS|BLOODSTOCK|ECURIE|HARAS|LLC|INC|TJK|KULUBU|VAKFI|BELEDIYESI|SAHIBI)\b/;
  const COMMON = new Set(['YILMAZ', 'KAYA', 'DEMIR', 'SAHIN', 'CELIK', 'YILDIZ', 'YILDIRIM', 'OZTURK', 'AYDIN', 'OZDEMIR', 'ARSLAN', 'ASLAN', 'DOGAN', 'KILIC', 'CETIN', 'KARA', 'KOC', 'KURT', 'OZKAN', 'SIMSEK']);
  // Bir hücrede birden çok kişi olabilir: "ALİ X / VELİ Y". Şirket ve ekürilerde soyadı aranmaz.
  function peopleOf(cell) {
    return String(cell || '').split(/[/&+,;]|\sVE\s/i).map(personKey).filter((name) => name && !COMPANY.test(name)).map((name) => {
      const tokens = name.split(' ');
      return { given: tokens.length > 1 ? tokens[0] : '', surname: tokens.at(-1) };
    }).filter((person) => person.given && person.surname.length >= 3);
  }
  // "A.ŞAHİN" ile "ALİ ŞAHİN" aynı kişi olabilir; akrabalık sayılmaz.
  const maybeSame = (a, b) => a.given.startsWith(b.given) || b.given.startsWith(a.given);
  function kinship(left, right, history) {
    let best = null;
    for (const a of peopleOf(left)) for (const b of peopleOf(right)) {
      if (a.surname !== b.surname || maybeSame(a, b)) continue;
      const people = Math.max(2, history.surnames.get(a.surname)?.size || 0);
      const confidence = COMMON.has(a.surname) ? Math.min(0.2, 2 / people) : Math.min(0.9, round(2 / people));
      if (!best || confidence > best.confidence) best = { surname: a.surname, confidence };
    }
    return best;
  }

  // ---------------------------------------------------------------- geçmiş
  // Satırlar gün sırasıyla eklenir. Kart, yalnız kendi gününden ÖNCE eklenen satırları görür.
  function createHistory() {
    return { rows: 0, horses: new Map(), jockeys: new Map(), trainers: new Map(), teams: new Map(), stables: new Map(), surnames: new Map(), lines: new Map(), all: { starts: 0, wins: 0 }, topCache: new Map() };
  }
  const winnersOf = (row) => list(row?.results?.runners).filter((runner) => Number(runner.finishPosition) === 1);
  const teamKey = (horse) => [horse.owner, horse.trainer, horse.jockey].map(personKey);
  const bandOf = (distance) => (distance < 1400 ? 'kısa' : distance < 1900 ? 'orta' : 'uzun');
  const lineKeys = (horse, kind, value) => [['baba', horse.sire], ['anne babası', horse.damSire]]
    .filter(([, name]) => horseKey(name)).map(([role, name]) => `${role}|${horseKey(name)}|${kind}|${value}`);

  function addRow(history, row) {
    const date = day(row.race_date || row.raceDate);
    const program = row.program || {};
    const runners = list(program.runners).filter((horse) => horse && horse.scratched !== true);
    const winners = winnersOf(row);
    if (!date || !runners.length || !winners.length) return;
    const won = new Set(winners.map((winner) => horseKey(winner.name)));
    const city = fold(row.city);
    // Bütün koşuda takı boşsa takı okunmamıştır; "takısız koştu" denemez.
    const tackKnown = runners.some((horse) => list(horse.tack).length);
    history.rows += 1;
    history.topCache.clear();
    for (const horse of runners) {
      const key = horseKey(horse.name);
      if (!key) continue;
      const win = won.has(key);
      const jockey = personKey(horse.jockey);
      const trainer = personKey(horse.trainer);
      const distance = numeric(program.distance);
      if (!history.horses.has(key)) history.horses.set(key, []);
      history.horses.get(key).push({ date, jockey, apprentice: isApprentice(horse.jockey), surface: fold(program.surface), distance, tack: tackKnown ? list(horse.tack) : null });
      for (const [map, person] of [[history.jockeys, jockey], [history.trainers, trainer]]) {
        if (!person) continue;
        if (!map.has(person)) map.set(person, { starts: 0, wins: 0, log: [] });
        const entry = map.get(person);
        entry.starts += 1;
        if (win) entry.wins += 1;
        entry.log.push({ date, city, win });
      }
      const team = teamKey(horse);
      if (team.every(Boolean)) bump(history.teams, team.join('|'), win);
      if (team[0] && jockey) {
        if (!history.stables.has(team[0])) history.stables.set(team[0], new Map());
        bump(history.stables.get(team[0]), jockey, win);
      }
      for (const cell of [horse.owner, horse.trainer, horse.jockey]) for (const person of peopleOf(cell)) {
        if (!history.surnames.has(person.surname)) history.surnames.set(person.surname, new Set());
        history.surnames.get(person.surname).add(person.given[0]);
      }
      history.all.starts += 1;
      if (win) history.all.wins += 1;
      if (program.surface) lineKeys(horse, 'pist', fold(program.surface)).forEach((name) => bump(history.lines, name, win));
      if (distance) lineKeys(horse, 'mesafe', bandOf(distance)).forEach((name) => bump(history.lines, name, win));
    }
  }
  const byDate = (a, b) => day(a.race_date).localeCompare(day(b.race_date));
  // `cutoff` günü ve sonrası alınmaz.
  function historyRows(rows, cutoff) {
    return list(rows).filter((row) => day(row.race_date) && day(row.race_date) < cutoff).sort(byDate);
  }
  function buildHistory(rows, cutoff) {
    const history = createHistory();
    historyRows(rows, cutoff).forEach((row) => addRow(history, row));
    return history;
  }
  const recent = (entry, date, days) => list(entry?.log).filter((start) => start.date < date && daysBetween(start.date, date) <= days);
  // Son 90 günde bu hipodromda en çok kazanan beş jokey.
  function topRiders(history, city, date) {
    const key = `${city}|${date}`;
    if (!history.topCache.has(key)) {
      const wins = [...history.jockeys].map(([name, entry]) => [name, recent(entry, date, RULES.topDays).filter((start) => start.win && start.city === city).length]).filter(([, count]) => count > 0);
      history.topCache.set(key, new Set(wins.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, RULES.topRiders).map(([name]) => name)));
    }
    return history.topCache.get(key);
  }
  function stableRider(history, owner) {
    const riders = [...(history.stables.get(personKey(owner)) || [])].filter(([, row]) => row.starts >= RULES.stableRides);
    return riders.sort((a, b) => b[1].starts - a[1].starts || (a[0] < b[0] ? -1 : 1))[0]?.[0] || '';
  }

  // ---------------------------------------------------------------- sinyal kayıt defteri
  const signals = [];
  function register(signal) {
    if (!signal?.id || !signal.label || typeof signal.detect !== 'function') throw new Error('Sinyal için id, label ve detect gerekir.');
    if (signals.some((item) => item.id === signal.id)) throw new Error(`Sinyal zaten kayıtlı: ${signal.id}`);
    signals.push(Object.freeze({ group: 'diğer', meta: false, ...signal }));
    return signal.id;
  }
  // Atların bir kısmı ölçülebiliyorsa sonuç dizi, hiçbiri ölçülemiyorsa null.
  function perHorse(context, test) {
    let known = false;
    const hits = [];
    for (const horse of context.horses) {
      const result = test(horse);
      if (result === null || result === undefined) continue;
      known = true;
      if (result) hits.push({ number: horse.number, ...(typeof result === 'object' ? result : {}) });
    }
    return known ? hits : null;
  }

  // A. AGF ve piyasa. İlk değer yoksa (tek okuma) fark uydurulmaz.
  const moved = (horse) => (horse.agfFirst === null || horse.agf === null || !horse.updated ? null : horse.agf - horse.agfFirst);
  register({ id: 'agf_jump', group: 'AGF', label: 'Geç AGF sıçraması', needs: 'Aynı kartın AGF değişince yeniden yapıştırılması',
    detect: (context) => perHorse(context, (horse) => (moved(horse) === null ? null : moved(horse) >= RULES.agfJump && horse.agf >= horse.agfFirst * RULES.agfJumpRatio)) });
  register({ id: 'agf_climb', group: 'AGF', label: 'Düşük başlayıp yükselen AGF', needs: 'Aynı kartın AGF değişince yeniden yapıştırılması',
    detect: (context) => perHorse(context, (horse) => (moved(horse) === null ? null : horse.agfFirst >= RULES.climbFrom[0] && horse.agfFirst <= RULES.climbFrom[1] && horse.agf >= RULES.climbTo)) });
  register({ id: 'agf_top_system_low', group: 'AGF', label: 'AGF ilk 2, sistem geride', needs: 'AGF',
    detect: (context) => perHorse(context, (horse) => (horse.agfRank === null || horse.systemRank === null ? null : horse.agfRank <= 2 && horse.systemRank > TOP)) });

  // B. Kadro, idman, ahır niyeti
  register({ id: 'proven_team', group: 'Kadro', label: 'Kazanan ekip (sahip + antrenör + jokey)', needs: 'Sahip, antrenör ve jokey adı',
    detect: (context) => perHorse(context, (horse) => {
      const team = teamKey(horse);
      if (!team.every(Boolean)) return null;
      const rate = rateOf(context.history.teams.get(team.join('|')), RULES.teamStarts);
      return rate !== null && rate >= RULES.teamRate;
    }) });
  // Ad iki kaynakta farklı kısaltılır ("GÖKH.GÖKÇE" / "GÖKHAN GÖKÇE"): soyadı aynı, öteki önek olmalı.
  function samePerson(left, right) {
    const [a] = peopleOf(left); const [b] = peopleOf(right);
    return Boolean(a && b) && a.surname === b.surname && maybeSame(a, b);
  }
  register({ id: 'gallop_rider', group: 'İdman', label: 'İdmanında yarış jokeyi bindi', needs: 'İdman tablosunun yapıştırılması',
    detect: (context) => perHorse(context, (horse) => (horse.workoutJockey && horse.jockey ? samePerson(horse.workoutJockey, horse.jockey) : null)) });
  const singleTrip = (role, map) => (context) => {
    if (context.card.races < RULES.tripRaces) return null;
    return perHorse(context, (horse) => {
      const person = personKey(horse[role]);
      const starts = person ? recent(context.history[map].get(person), context.date, RULES.tripDays) : [];
      if (starts.length < RULES.tripStarts) return null;
      const home = starts.filter((start) => start.city === context.city).length / starts.length;
      return home < RULES.tripShare && context.card[map].get(person) <= RULES.tripRides;
    });
  };
  register({ id: 'trip_jockey', group: 'Seyahat', label: 'Jokey 1-2 at için şehre geldi', needs: 'Son 60 günde en az 10 biniş', detect: singleTrip('jockey', 'jockeys') });
  register({ id: 'trip_trainer', group: 'Seyahat', label: 'Antrenör 1-2 at için şehre geldi', needs: 'Son 60 günde en az 10 koşu', detect: singleTrip('trainer', 'trainers') });
  register({ id: 'jockey_upgrade', group: 'Kadro', label: 'Jokey yükseltme', needs: 'Atın önceki koşusu',
    detect: (context) => perHorse(context, (horse) => {
      const last = context.history.horses.get(horseKey(horse.name))?.at(-1);
      const now = personKey(horse.jockey);
      if (!last?.jockey || !now) return null;
      if (now === last.jockey || isApprentice(horse.jockey)) return false;
      const before = rateOf(context.history.jockeys.get(last.jockey), RULES.riderStarts);
      if (!last.apprentice && before === null) return null;
      return (last.apprentice || before < RULES.lowRate) && (topRiders(context.history, context.city, context.date).has(now) || stableRider(context.history, horse.owner) === now);
    }) });

  // C. Soyadı. Güven, o soyadını taşıyan kişi sayısından gelir; yaygın soyadı işaret üretmez.
  const kin = (id, label, left, right, needs) => register({ id, group: 'Akrabalık', label, needs,
    detect: (context) => perHorse(context, (horse) => {
      if (!horse[left] || !horse[right]) return null;
      const match = kinship(horse[left], horse[right], context.history);
      return match && match.confidence >= 2 / RULES.kinPeople ? { confidence: match.confidence } : false;
    }) });
  kin('kin_owner_jockey', 'Soyadı aynı: sahip ve jokey', 'owner', 'jockey', 'Sahip ve jokey adı');
  kin('kin_trainer_jockey', 'Soyadı aynı: antrenör ve jokey', 'trainer', 'jockey', 'Antrenör ve jokey adı');
  kin('kin_trainer_owner', 'Soyadı aynı: antrenör ve sahip', 'trainer', 'owner', 'Antrenör ve sahip adı');
  kin('kin_gallop_jockey', 'Soyadı aynı: idman jokeyi ve jokey', 'workoutJockey', 'jockey', 'İdman tablosunun yapıştırılması');

  // D. Takı, orijin, aynı ahırın atları
  const startsOf = (context, horse) => context.history.horses.get(horseKey(horse.name)) || [];
  register({ id: 'tack_added', group: 'Takı', label: 'İlk kez takılan takı', needs: 'Takı ve atın önceki koşuları',
    detect: (context) => (!context.tackKnown ? null : perHorse(context, (horse) => {
      const past = startsOf(context, horse).filter((start) => start.tack);
      return past.length ? RULES.tack.some((item) => list(horse.tack).includes(item) && !past.some((start) => start.tack.includes(item))) : null;
    })) });
  register({ id: 'tack_removed', group: 'Takı', label: 'Çıkarılan takı', needs: 'Takı ve atın önceki koşusu',
    detect: (context) => (!context.tackKnown ? null : perHorse(context, (horse) => {
      const last = startsOf(context, horse).filter((start) => start.tack).at(-1);
      return last ? RULES.tack.some((item) => last.tack.includes(item) && !list(horse.tack).includes(item)) : null;
    })) });
  // Baba ya da anne babası hattı, bu pistte/mesafede arşiv ortalamasının en az 1,1 katı kazanıyorsa uygundur.
  function lineFits(history, horse, kind, value) {
    const base = history.all.starts ? history.all.wins / history.all.starts : 0;
    const rates = lineKeys(horse, kind, value).map((key) => rateOf(history.lines.get(key), RULES.sireStarts)).filter((rate) => rate !== null);
    return rates.length ? Math.max(...rates) >= base * RULES.sireLift : null;
  }
  register({ id: 'new_surface', group: 'Orijin', label: 'İlk kez bu pistte, orijini uygun', needs: 'Atın en az 2 koşusu ve soyunun 20 koşusu',
    detect: (context) => (!context.surface ? null : perHorse(context, (horse) => {
      const past = startsOf(context, horse).filter((start) => start.surface);
      if (past.length < 2) return null;
      return past.some((start) => start.surface === context.surface) ? false : lineFits(context.history, horse, 'pist', context.surface);
    })) });
  register({ id: 'distance_shift', group: 'Orijin', label: 'Mesafe 400+ m değişti, orijini uygun', needs: 'Atın önceki koşusu ve soyunun 20 koşusu',
    detect: (context) => (!context.distance ? null : perHorse(context, (horse) => {
      const last = startsOf(context, horse).at(-1);
      if (!last?.distance) return null;
      return Math.abs(context.distance - last.distance) < RULES.distanceShift ? false : lineFits(context.history, horse, 'mesafe', bandOf(context.distance));
    })) });
  // Aynı sahip ya da antrenörün atları içinde asıl hedef: AGF'si yükselen, yoksa kazanma oranı en yüksek jokeyli at.
  register({ id: 'stable_target', group: 'Ahır', label: 'Aynı ahırın asıl hedef atı', needs: 'Koşuda aynı sahip veya antrenörden 2+ at',
    detect: (context) => {
      const groups = new Map();
      for (const horse of context.horses) for (const role of ['owner', 'trainer']) {
        const name = personKey(horse[role]);
        if (!name) continue;
        const key = `${role}|${name}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(horse);
      }
      const targets = new Set();
      let known = false;
      for (const mates of groups.values()) {
        if (mates.length < 2) continue;
        const clear = (values) => {
          if (values.some((value) => value === null)) return null;
          const best = Math.max(...values);
          return values.filter((value) => value === best).length === 1 ? mates[values.indexOf(best)] : null;
        };
        const rising = mates.map(moved);
        const target = (Math.max(...rising.map((value) => value ?? 0)) >= RULES.agfJump ? clear(rising) : null)
          || clear(mates.map((horse) => rateOf(context.history.jockeys.get(personKey(horse.jockey)), RULES.riderStarts)));
        if (!target) continue;
        known = true;
        targets.add(target.number);
      }
      return known ? [...targets].map((number) => ({ number })) : null;
    } });
  // Piyasanın unuttuğu at: AGF'de 5. ve gerisi, ama en az iki başka sinyal taşıyor.
  register({ id: 'hidden_favourite', group: 'AGF', label: 'AGF unuttu, 2+ sinyal var', needs: 'AGF', meta: true,
    detect: (context) => perHorse(context, (horse) => (horse.agfRank === null ? null
      : horse.agfRank >= RULES.ignoredRank && Object.values(context.found).filter((hits) => hits.some((hit) => hit.number === horse.number)).length >= 2)) });

  // ---------------------------------------------------------------- gözlem
  // Orta ayaklarda iki AGF vardır (1. ve 2. altılı); fark hep aynı havuzdan hesaplansın diye ilki okunur.
  function agfOf(horse) {
    const values = list(horse?.agfValues).map(numeric).filter((value) => value !== null && value > 0);
    const value = values[0] ?? numeric(horse?.agf);
    return value !== null && value > 0 && value <= 100 ? value : null;
  }
  const turkeyDay = (at) => new Date(at + TURKEY_OFFSET_MS).toISOString().slice(0, 10);
  const minutesOf = (value) => { const match = String(value ?? '').match(/(\d{1,2})[.:](\d{2})/); return match ? Number(match[1]) * 60 + Number(match[2]) : null; };
  // Yarış başladıktan ya da yarış günü bittikten sonraki okuma kör değildir. Amerika kartı ertesi güne taşar.
  function isBlind(card, race) {
    const at = Date.parse(card.at || '');
    if (!Number.isFinite(at)) return false;
    const today = turkeyDay(at);
    if (card.foreign) return today <= turkeyDay(Date.parse(`${card.date}T12:00:00Z`) + DAY_MS);
    if (today !== card.date) return today < card.date;
    const start = minutesOf(race.time);
    const now = new Date(at + TURKEY_OFFSET_MS);
    return start === null || now.getUTCHours() * 60 + now.getUTCMinutes() < start;
  }

  function observeRace({ card, race, tally, history, order, coupons, previous }) {
    const runners = list(race.horses).filter((horse) => horse && horse.scratched !== true && horse.isScratched !== true && numberOf(horse) > 0);
    if (runners.length < 2) return null;
    const pools = Math.max(0, ...runners.map((horse) => list(horse.agfValues).length));
    // Havuz sayısı değiştiyse iki okuma karşılaştırılamaz; ilk değer yeniden alınır.
    const comparable = previous && previous.g === pools && previous.t0;
    const before = new Map(comparable ? previous.h.map((row) => [horseKey(row[1]), row[2]]) : []);
    const agf = runners.map(agfOf);
    const hasAgf = agf.some((value) => value !== null);
    const updated = Boolean(comparable && hasAgf && previous.t0 < card.at);
    const ranks = (index) => (agf[index] === null ? null : agf.filter((value) => value !== null && value > agf[index]).length + 1);
    const place = new Map(list(order).map((number, index) => [Number(number), index + 1]));
    const horses = runners.map((horse, index) => Object.freeze({
      number: numberOf(horse), name: String(horse.name || ''), owner: String(horse.owner || ''), trainer: String(horse.trainer || ''), jockey: String(horse.jockey || ''),
      workoutJockey: String(horse.workoutJockey || ''), sire: String(horse.sire || ''), damSire: String(horse.damSire || ''), tack: list(horse.tack).slice(),
      agf: agf[index], agfFirst: before.get(horseKey(horse.name)) ?? agf[index], agfRank: ranks(index), systemRank: place.get(numberOf(horse)) ?? null,
      updated: updated && (before.get(horseKey(horse.name)) ?? null) !== null
    }));
    const context = {
      date: card.date, city: fold(card.city), foreign: card.foreign === true, surface: fold(race.surface), distance: numeric(race.distance),
      horses, history, card: tally, tackKnown: horses.some((horse) => horse.tack.length), found: {}
    };
    const measured = [];
    for (const signal of [...signals.filter((item) => !item.meta), ...signals.filter((item) => item.meta)]) {
      let hits = null;
      // Bir sinyalin hatası ötekileri susturmaz; o koşuda ölçülmemiş sayılır.
      try { hits = signal.detect(context); } catch { hits = null; }
      if (hits === null) continue;
      measured.push(signal.id);
      if (hits.length) context.found[signal.id] = hits;
    }
    return {
      d: card.date, c: String(card.city || ''), n: Number(race.no), ...(card.foreign ? { f: 1 } : {}), v: VERSION,
      at: card.at, t0: hasAgf ? (comparable ? previous.t0 : card.at) : '', t1: hasAgf ? card.at : '', g: pools,
      h: horses.map((horse) => [horse.number, horse.name, horse.agfFirst, horse.agf, horse.systemRank]),
      m: measured,
      s: Object.fromEntries(Object.entries(context.found).map(([id, hits]) => [id, hits.map((hit) => (hit.confidence ? [hit.number, hit.confidence] : [hit.number]))])),
      k: Object.fromEntries(BUDGETS.filter((budget) => list(coupons?.[budget]).length).map((budget) => [budget, [...new Set(coupons[budget].map(Number))]]))
    };
  }

  // card: { date, city, foreign, at, races }. order: { koşu: [at numarası, sistem sırasıyla] }.
  // coupons: { koşu: { 300: [at…], 1200: [at…] } }. previous: aynı kartın eski kayıtları.
  function observe({ card, history, order = {}, coupons = {}, previous = [] }) {
    if (!day(card?.date) || !fold(card?.city)) return [];
    const races = list(card.races).filter((race) => Number(race?.no) > 0);
    const tally = { races: races.length, jockeys: new Map(), trainers: new Map() };
    for (const race of races) for (const horse of list(race.horses)) {
      if (!horse || horse.scratched === true) continue;
      for (const [map, name] of [[tally.jockeys, personKey(horse.jockey)], [tally.trainers, personKey(horse.trainer)]]) if (name) map.set(name, (map.get(name) || 0) + 1);
    }
    const old = new Map(list(previous).map((record) => [raceKey(record.d, record.c, record.n), record]));
    return races.filter((race) => race.finished !== true && race.inProgress !== true && isBlind(card, race))
      .map((race) => observeRace({ card, race, tally, history, order: order[race.no], coupons: coupons[race.no], previous: old.get(raceKey(card.date, card.city, race.no)) }))
      .filter(Boolean);
  }

  // ---------------------------------------------------------------- kalıcı kayıt
  const isoOf = (value) => (Number.isFinite(Date.parse(value || '')) ? new Date(value).toISOString() : '');
  const validRecord = (record) => Boolean(day(record?.d) && fold(record.c) && Number(record.n) > 0 && Array.isArray(record.h) && record.h.every(Array.isArray) && Array.isArray(record.m) && record.s && typeof record.s === 'object' && isoOf(record.at));
  function combineRecord(a, b) {
    const [older, newer] = String(a.at) <= String(b.at) ? [a, b] : [b, a];
    // İki cihazın okuması: ilk AGF daha eski olandan gelir.
    if (!older.t0 || older.g !== newer.g || (newer.t0 && newer.t0 <= older.t0)) return newer;
    const first = new Map(older.h.map((row) => [horseKey(row[1]), row[2]]));
    return { ...newer, t0: older.t0, h: newer.h.map((row) => [row[0], row[1], first.get(horseKey(row[1])) ?? row[2], row[3], row[4]]) };
  }
  // Gözlem başlangıcı ileri alınamaz: iki kopyadan erken olan kalır.
  function merge(...memories) {
    const known = memories.filter((memory) => memory && typeof memory === 'object');
    const start = known.map((memory) => isoOf(memory.observationStartDate)).filter(Boolean).sort()[0] || '';
    const races = new Map();
    for (const record of known.flatMap((memory) => list(memory.races))) {
      if (!validRecord(record)) continue;
      const key = raceKey(record.d, record.c, record.n);
      races.set(key, races.has(key) ? combineRecord(races.get(key), record) : record);
    }
    if (!start && !races.size) return null;
    const rows = [...races.values()].sort((a, b) => a.d.localeCompare(b.d) || (fold(a.c) < fold(b.c) ? -1 : fold(a.c) > fold(b.c) ? 1 : a.n - b.n)).slice(-CAPACITY);
    return { version: VERSION, observationStartDate: start, races: rows };
  }

  // ---------------------------------------------------------------- değerlendirme
  // Sonuç satırları → koşu başına kazananlar.
  function winnersIndex(...groups) {
    const index = new Map();
    for (const row of groups.flat()) {
      const winners = winnersOf(row).map((winner) => ({ number: numberOf(winner), name: horseKey(winner.name) }));
      if (winners.length) index.set(raceKey(row.race_date, row.city, row.race_no), winners);
    }
    return index;
  }
  // Kazananın adı kayıttaki atla tutmuyorsa sonuç başka koşunundur; bağlanmaz.
  function settle(record, winners) {
    const numbers = [];
    for (const winner of list(winners)) {
      const row = record.h.find((item) => (winner.name ? horseKey(item[1]) === winner.name : item[0] === winner.number));
      if (!row) return null;
      numbers.push(row[0]);
    }
    return numbers.length ? numbers : null;
  }
  const blank = () => ({ races: 0, horses: 0, wins: 0, priced: 0, pricedWins: 0, expected: 0, variance: 0, extraTop: 0, extra: Object.fromEntries(BUDGETS.map((budget) => [budget, 0])) });
  const finish = ({ variance, ...row }) => ({
    ...row, rate: row.horses ? round((100 * row.wins) / row.horses, 1) : null, expected: round(row.expected, 1),
    z: variance > 0 ? round((row.pricedWins - row.expected) / Math.sqrt(variance)) : null
  });

  function evaluate(records, winners) {
    const totals = new Map(signals.map((signal) => [signal.id, blank()]));
    const venues = new Map();
    const missed = Object.fromEntries(['top', ...BUDGETS].map((key) => [key, { races: 0, missed: 0, caught: 0, outside: 0, flagged: 0, bySignal: {} }]));
    let settled = 0;
    let engineWins = 0;
    for (const record of list(records)) {
      const won = settle(record, winners.get(raceKey(record.d, record.c, record.n)));
      if (!won) continue;
      settled += 1;
      const mass = record.h.reduce((sum, row) => sum + (row[3] || 0), 0);
      const share = new Map(mass >= 50 ? record.h.filter((row) => row[3] !== null).map((row) => [row[0], row[3] / mass]) : []);
      const live = { top: new Set(record.h.filter((row) => row[4] !== null && row[4] <= TOP).map((row) => row[0])) };
      for (const budget of BUDGETS) if (record.k?.[budget]) live[budget] = new Set(record.k[budget]);
      if (won.some((number) => live.top.has(number))) engineWins += 1;
      const lost = Object.fromEntries(Object.entries(live).map(([key, set]) => [key, set.size > 0 && !won.some((number) => set.has(number))]));
      const flagged = new Map(Object.entries(record.s).map(([id, hits]) => [id, new Set(hits.map((hit) => hit[0]))]));
      const any = new Set([...flagged.values()].flatMap((set) => [...set]));
      for (const [key, set] of Object.entries(live)) {
        if (!set.size) continue;
        const outside = record.h.filter((row) => !set.has(row[0])).map((row) => row[0]);
        const target = missed[key];
        target.races += 1;
        // Şans kıyası: işaretsiz de olsa dışarıda kalan her ata bakılır.
        target.outside += outside.length;
        target.flagged += outside.filter((number) => any.has(number)).length;
        if (!lost[key]) continue;
        target.missed += 1;
        if (won.some((number) => any.has(number))) target.caught += 1;
        for (const [id, numbers] of flagged) if (won.some((number) => numbers.has(number))) target.bySignal[id] = (target.bySignal[id] || 0) + 1;
      }
      for (const id of record.m) {
        if (!totals.has(id)) continue;
        totals.get(id).races += 1;
        const numbers = flagged.get(id);
        if (!numbers) continue;
        const venueKey = `${record.c}|${id}`;
        if (!venues.has(venueKey)) venues.set(venueKey, { city: record.c, id, ...blank() });
        const caught = won.some((number) => numbers.has(number));
        for (const row of [totals.get(id), venues.get(venueKey)]) {
          if (row !== totals.get(id)) row.races += 1;
          for (const number of numbers) {
            row.horses += 1;
            if (won.includes(number)) row.wins += 1;
            if (!share.has(number)) continue;
            const chance = share.get(number);
            row.priced += 1;
            row.expected += chance;
            row.variance += chance * (1 - chance);
            if (won.includes(number)) row.pricedWins += 1;
          }
          if (caught && lost.top) row.extraTop += 1;
          for (const budget of BUDGETS) if (caught && lost[budget]) row.extra[budget] += 1;
        }
      }
    }
    const strength = (row) => row.z ?? -99;
    return {
      races: list(records).length, settled, engineWins,
      signals: signals.map(({ id, label, group, needs }) => ({ id, label, group, needs: needs || '', ...finish(totals.get(id)) }))
        .sort((a, b) => Number(b.horses > 0) - Number(a.horses > 0) || strength(b) - strength(a) || b.races - a.races),
      venues: [...venues.values()].map(finish).filter((row) => row.horses >= GATE.venueHorses)
        .sort((a, b) => strength(b) - strength(a)).map((row) => ({ ...row, label: signals.find((signal) => signal.id === row.id).label, proven: strength(row) >= GATE.venueZ })),
      missed
    };
  }

  // ---------------------------------------------------------------- karar
  function progress(start, now) {
    const from = Date.parse(start || '');
    const to = Date.parse(now || '');
    if (!Number.isFinite(from) || !Number.isFinite(to)) return { days: 0, total: WINDOW_DAYS, done: false };
    const days = Math.max(0, Math.min(WINDOW_DAYS, Math.floor((to - from) / DAY_MS)));
    return { days, total: WINDOW_DAYS, done: days >= WINDOW_DAYS };
  }
  // Hazır hükmü yalnız öneridir: hiçbir şeyi açmaz. Kupona girmek kullanıcı onayı ve kör kapı ister.
  function decide(report, window) {
    const strong = report.signals.filter((row) => row.priced >= GATE.horses && row.z !== null && row.z >= GATE.z && row.extra[300] + row.extra[1200] > 0);
    const base = { locked: true, days: window.days, total: window.total, settled: report.settled, needed: Math.max(0, GATE.races - report.settled), strong: strong.map((row) => row.id) };
    if (!window.done || base.needed) return { ...base, status: 'watching', label: `GÖZLEM DEVAM EDİYOR (${window.days}/${window.total} Gün)` };
    return strong.length
      ? { ...base, status: 'ready', label: 'CANLIYA ALINMAYA HAZIR (ONAY BEKLİYOR)' }
      : { ...base, status: 'shadow', label: 'YETERSİZ KATKI - GÖLGEDE KALMALI' };
  }

  return {
    VERSION, WINDOW_DAYS, BUDGETS, CAPACITY, RULES, GATE, signals, register, raceKey, kinship, createHistory, addRow, historyRows, buildHistory,
    observe, merge, winnersIndex, evaluate, progress, decide
  };
});
