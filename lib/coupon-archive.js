// ============================================================================
// v322.0 — YERLİ/YABANCI İZOLE KURGU ARŞİVİ (window.RaceCouponArchive)
// ----------------------------------------------------------------------------
// Üretilen her kuponu eski kayıtları ezmeden ayrı listelerde saklar.
// Kayıt: kurgu_id, kapsam (yerli|yabanci), tarih, saat, hipodrom, kosu_araligi,
//        butce, kolon_sayisi, secilen_atlar.
// Saf modül: DOM, ağ, depolama, Math.random, saat YOKTUR (createdAt parametre).
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceCouponArchive = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'coupon-archive-1.0.0';

  function fold(value) {
    return String(value ?? '')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function number(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function selectedNumbers(coupon) {
    const picks = Array.isArray(coupon?.picks) ? coupon.picks : [];
    return picks.map((pick) => {
      const count = Number(pick?.count) || 0;
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      return {
        no: Number(pick?.no) || null,
        horses: ranked.slice(0, count).map((horse) => Number(horse?.number ?? horse?.no)).filter((value) => Number.isSafeInteger(value))
      };
    });
  }

  // Deterministik kimlik: aynı bülten + aynı havuz + aynı bütçe aynı kaydı günceller.
  function kurguId({ kapsam = 'yerli', date = '', time = '', venue = '', range = '', budget = null } = {}) {
    return [kapsam, date, time, venue, range, budget].map((part) => fold(part)).join('|');
  }

  function legsOf(coupon) {
    if (Array.isArray(coupon?.legs) && coupon.legs.length) {
      return coupon.legs.map((leg) => ({
        raceNo: number(leg?.raceNo),
        horses: (Array.isArray(leg?.horses) ? leg.horses : [])
          .map((horse) => ({ number: number(horse?.number ?? horse?.no), name: String(horse?.name ?? '') }))
          .filter((horse) => horse.number)
      })).filter((leg) => leg.raceNo && leg.horses.length);
    }
    // Kurgu kuponu `legs` taşımaz; seçim `picks[].ranked` birimlerindedir. Eküri biriminin
    // tüm üyeleri tek bahis kapsamına girer, bu yüzden üyelerin numara+ismi yazılır.
    return (Array.isArray(coupon?.picks) ? coupon.picks : []).map((pick) => {
      const count = Number(pick?.count) || 0;
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const horses = [];
      for (const unit of ranked.slice(0, count)) {
        const members = Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit];
        for (const member of members) {
          const horseNumber = number(member?.number ?? member?.no);
          if (horseNumber) horses.push({ number: horseNumber, name: String(member?.name ?? '') });
        }
      }
      return { raceNo: number(pick?.no), horses };
    }).filter((leg) => leg.raceNo && leg.horses.length);
  }

  function record({ coupon = null, kapsam = 'yerli', date = '', time = '', venue = '', range = '', budget = null, unit = null, ordinal = null, createdAt = '', run = '', version = '', parcali = null } = {}) {
    const scope = kapsam === 'yabanci' ? 'yabanci' : 'yerli';
    const total = number(coupon?.total);
    const columns = number(coupon?.columns);
    return {
      kurgu_id: kurguId({ kapsam: scope, date, time, venue, range, budget }),
      kapsam: scope,
      tarih: String(date || ''),
      saat: String(time || ''),
      hipodrom: String(venue || ''),
      kosu_araligi: String(range || ''),
      butce: number(budget),
      birim: number(unit),
      kolon_sayisi: columns,
      toplam: total,
      sira: number(ordinal),
      secilen_atlar: selectedNumbers(coupon),
      legs: legsOf(coupon),
      ...(parcali ? { parcali } : {}),
      olusturuldu: String(createdAt || ''),
      run: String(run || ''),
      surum: String(version || ''),
      version: VERSION
    };
  }

  // Atları farklı olan bir önceki kupon yeni kaydın içinde (`onceki`) durur: aynı kart yeniden analiz edilince ilk
  // kupon iz bırakmadan siliniyordu (v372).
  const horsesKey = (row) => JSON.stringify((Array.isArray(row?.legs) ? row.legs : []).map((leg) => [leg.raceNo, leg.horses.map((horse) => horse.number).sort((a, b) => a - b)]));
  function withPrevious(entry, old) {
    if (!old || !Array.isArray(old.legs) || !old.legs.length) return entry;
    const { onceki, ...rest } = old;
    if (horsesKey(old) === horsesKey(entry)) return onceki ? { ...entry, onceki } : entry;
    return { ...entry, onceki: { legs: rest.legs, toplam: rest.toplam, olusturuldu: rest.olusturuldu, run: rest.run || '', surum: rest.surum || '' } };
  }

  // Parçalı kuponun (v374) önceki hali de kaydın içinde durur.
  const splitKey = (row) => JSON.stringify(row.parcali.kuponlar.map((ticket) => [ticket.toplam, horsesKey(ticket)]));
  function withPreviousSplit(entry, old) {
    if (!entry.parcali?.kuponlar || !old?.parcali?.kuponlar) return entry;
    const { onceki, ...rest } = old.parcali;
    const previous = splitKey(old) === splitKey(entry) ? onceki : { ...rest, olusturuldu: old.olusturuldu };
    return previous ? { ...entry, parcali: { ...entry.parcali, onceki: previous } } : entry;
  }

  // Aynı kurgu_id varsa günceller, yoksa ekler; diğer kayıtlar korunur.
  function upsert(list, entry, limit = 500) {
    const source = Array.isArray(list) ? list.filter((row) => row && typeof row === 'object') : [];
    const id = entry?.kurgu_id;
    if (!id) return source;
    const next = source.filter((row) => row.kurgu_id !== id);
    const old = source.findLast((row) => row.kurgu_id === id);
    next.push(withPreviousSplit(withPrevious(entry, old), old));
    return next.slice(-limit);
  }

  function split(records) {
    const list = Array.isArray(records) ? records : [];
    return {
      domestic: list.filter((row) => row?.kapsam !== 'yabanci'),
      foreign: list.filter((row) => row?.kapsam === 'yabanci')
    };
  }

  function summarize(records) {
    const list = Array.isArray(records) ? records : [];
    const { domestic, foreign } = split(list);
    return {
      total: list.length,
      domestic: domestic.length,
      foreign: foreign.length,
      lastDate: list.map((row) => String(row?.tarih || '')).sort().at(-1) || ''
    };
  }

  return { VERSION, kurguId, record, upsert, split, summarize, selectedNumbers };
});
