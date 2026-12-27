// KAYIP KARNESİ (window.RaceLossScorecard) — v356
//
// Kayıtlı kurguları (couponArchiveDomestic / couponArchiveForeign) kişisel at veritabanındaki gerçek
// sonuçlarla (raceArchive) karşılaştırır ve kaybettiren ayakları hipodrom ve koşu türüne göre sayar:
//   single  tek (banko) yazılan at kazanmadı
//   unseen  kazanan AGF sırasında 5. veya daha geride: piyasa da beklemiyordu
//   budget  kazanan AGF'de ilk 4'teydi ama kupona sığmadı
//   data    kazananın AGF sırası okunamadı
// Yalnız okur ve sayar. Puan, sıra, tek kararı ve kupon bu modülü okumaz.
// Saf modül: DOM, ağ, depolama ve saat yoktur.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./memory-fifo'), require('./race-class-hierarchy'), require('./personal-race-archive'));
  else root.RaceLossScorecard = factory(root.RaceMemoryFifo, root.RaceClassHierarchy, root.PersonalRaceArchive);
})(typeof globalThis === 'undefined' ? this : globalThis, function (memory, hierarchy, personal) {
  const VERSION = 'loss-scorecard-1.0.0';
  const MIN_RACES = 100;
  const MARKET_DEPTH = 4;
  const MIN_AGF_MASS = 50;
  const REASONS = Object.freeze(['single', 'budget', 'unseen', 'data']);
  const REASON_LABELS = Object.freeze({ single: 'Tek yattı', budget: 'Kupona sığmadı', unseen: 'Piyasa da görmedi', data: 'AGF okunamadı' });
  const TURKEY_OFFSET_MS = 3 * 3600 * 1000;

  const list = (value) => (Array.isArray(value) ? value : []);
  const fold = (value) => String(value || '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]/g, '');
  const numberOf = (horse) => Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
  const raceKey = (date, city, no) => `${String(date || '').slice(0, 10)}|${fold(city)}|${Number(no)}`;

  // Kupondaki at sonuçtaki at mı? Aynı numarada ad uyuşmalı; numara kaymışsa ad birebir aynı olmalı.
  function sameHorse(left, right) {
    if (!left?.name || !right?.name) return numberOf(left) > 0 && numberOf(left) === numberOf(right);
    if (fold(left.name) === fold(right.name)) return true;
    return numberOf(left) === numberOf(right) && personal.namesCompatible(left.name, right.name, { minLength: 2, numberVerified: true });
  }

  // Yarış gününden sonra kurulan kurgu sayılmaz. Amerika kartları Türkiye saatiyle ertesi güne taşar.
  function builtInTime(coupon) {
    const built = Date.parse(coupon.olusturuldu || '');
    const day = Date.parse(`${coupon.tarih}T00:00:00Z`);
    if (!Number.isFinite(built) || !Number.isFinite(day)) return false;
    return built + TURKEY_OFFSET_MS < day + (coupon.kapsam === 'yabanci' ? 2 : 1) * 86400000;
  }

  // Aynı altılı farklı bütçelerle yeniden kurulduysa yalnız son kurgu sayılır.
  function latestCoupons(coupons) {
    const latest = new Map();
    for (const coupon of list(coupons)) {
      if (list(coupon?.legs).length !== 6 || !coupon.hipodrom || !builtInTime(coupon)) continue;
      const key = `${coupon.kapsam}|${coupon.tarih}|${fold(coupon.hipodrom)}|${coupon.kosu_araligi}`;
      const previous = latest.get(key);
      if (!previous || String(coupon.olusturuldu) >= String(previous.olusturuldu)) latest.set(key, coupon);
    }
    return [...latest.values()];
  }

  // Orta ayaklarda iki AGF satırı vardır: ilk değer 1. altılının, son değer 2. altılının.
  function agfOf(runner, ordinal) {
    const values = list(runner?.agfValues).map(Number).filter((value) => Number.isFinite(value) && value >= 0 && value <= 100);
    if (values.length > 1) return ordinal === 2 ? values.at(-1) : values[0];
    return runner?.agf === null || runner?.agf === undefined ? null : Number(runner.agf);
  }

  function typeOf(program) {
    const text = String(program?.raceType || program?.title || '');
    const { label } = hierarchy.classify(text);
    if (/^Handikap/.test(label)) return 'Handikap';
    if (/^Satış/.test(label)) return 'Satış';
    // Sınıf listesinde olmayan Şartlı 19 da şartlı koşudur.
    if (/^Şartlı/.test(label) || fold(text).includes('SARTLI')) return 'Şartlı';
    if (label === 'Maiden') return 'Maiden';
    return label ? 'KV / Açık / Grup' : 'Diğer';
  }

  // Ayağın sonucu: { hit, reason, share } ya da kazanan bilinmiyorsa null.
  function readLeg(leg, coupon, row) {
    const picked = list(leg.horses);
    const field = list(row?.program?.runners);
    // Aynı gün ve numarada başka bir koşunun sonucu bağlanmasın: kupondaki atların en az yarısı koşuda olmalı.
    const known = picked.filter((horse) => [...field, ...list(row?.results?.runners)].some((runner) => sameHorse(horse, runner))).length;
    const usable = Boolean(row) && known * 2 >= picked.length;
    const winners = usable ? list(row.results?.runners).filter((runner) => Number(runner.finishPosition) === 1) : [];
    const stored = list(coupon.legResults).find((result) => Number(result.raceNo) === Number(leg.raceNo));
    if (!winners.length && !stored) return null;
    const hit = winners.length
      ? winners.some((winner) => picked.some((horse) => sameHorse(horse, winner)))
      : picked.some((horse) => numberOf(horse) === Number(stored.winnerNumber));
    const market = usable ? field.map((runner) => ({ runner, agf: agfOf(runner, coupon.sira) })).filter(({ agf }) => agf !== null) : [];
    const mass = market.reduce((sum, { agf }) => sum + agf, 0);
    const share = mass >= MIN_AGF_MASS
      ? market.filter(({ runner }) => picked.some((horse) => sameHorse(horse, runner))).reduce((sum, { agf }) => sum + agf, 0) / mass
      : null;
    if (hit) return { hit, reason: null, share };
    if (picked.length === 1) return { hit, reason: 'single', share };
    const won = share === null ? null : market.find(({ runner }) => winners.some((winner) => sameHorse(runner, winner)));
    if (!won) return { hit, reason: 'data', share };
    const rank = market.filter(({ agf }) => agf > won.agf).length + 1;
    return { hit, reason: rank > MARKET_DEPTH ? 'unseen' : 'budget', share };
  }

  const emptyGroup = (name) => ({ name, races: 0, legs: 0, hits: 0, measured: 0, measuredHits: 0, expected: 0, single: 0, budget: 0, unseen: 0, data: 0 });
  const tally = (group, leg, key) => {
    (group.seen ||= new Set()).add(key);
    group.legs += 1;
    if (leg.hit) group.hits += 1;
    else group[leg.reason] += 1;
    if (leg.share !== null) { group.measured += 1; group.expected += leg.share; if (leg.hit) group.measuredHits += 1; }
  };
  const finish = ({ seen, ...group }) => ({ ...group, races: seen?.size || 0, expected: Math.round(group.expected * 10) / 10, enough: (seen?.size || 0) >= MIN_RACES });

  function scopeReport(coupons, rows) {
    const total = emptyGroup('Toplam');
    const venues = new Map();
    const types = new Map();
    const report = { coupons: 0, hit6: 0, hit5: 0, hit4: 0, waiting: 0, lastLeg: { single: 0, budget: 0, unseen: 0, data: 0 } };
    for (const coupon of latestCoupons(coupons)) {
      const legs = coupon.legs.map((leg) => {
        const key = raceKey(coupon.tarih, coupon.hipodrom, leg.raceNo);
        const row = rows(key);
        return { key, row, result: readLeg(leg, coupon, row) };
      });
      const complete = legs.every((leg) => leg.result);
      if (!complete) report.waiting += 1;
      for (const { key, row, result } of legs) {
        if (!result) continue;
        const type = row ? typeOf(row.program) : 'Diğer';
        if (!venues.has(coupon.hipodrom)) venues.set(coupon.hipodrom, emptyGroup(coupon.hipodrom));
        if (!types.has(type)) types.set(type, emptyGroup(type));
        for (const group of [total, venues.get(coupon.hipodrom), types.get(type)]) tally(group, result, key);
      }
      if (!complete) continue;
      const hits = legs.filter((leg) => leg.result.hit).length;
      report.coupons += 1;
      if (hits === 6) report.hit6 += 1;
      if (hits >= 5) report.hit5 += 1;
      if (hits >= 4) report.hit4 += 1;
      if (hits === 5) report.lastLeg[legs.find((leg) => !leg.result.hit).result.reason] += 1;
    }
    const groups = (map) => [...map.values()].map(finish).sort((a, b) => b.races - a.races || a.name.localeCompare(b.name, 'tr'));
    return { ...report, total: finish(total), venues: groups(venues), types: groups(types) };
  }

  function build({ domestic = [], foreign = [], raceArchive = [] } = {}) {
    const packed = new Map(list(raceArchive).map((row) => [raceKey(row.d, row.c, row.n), row]));
    const opened = new Map();
    const rows = (key) => {
      if (!opened.has(key)) opened.set(key, packed.has(key) ? memory.unpackRow(packed.get(key)) : null);
      return opened.get(key);
    };
    return { version: VERSION, minRaces: MIN_RACES, domestic: scopeReport(domestic, rows), foreign: scopeReport(foreign, rows) };
  }

  return { VERSION, MIN_RACES, MARKET_DEPTH, REASONS, REASON_LABELS, build, latestCoupons, typeOf };
});
