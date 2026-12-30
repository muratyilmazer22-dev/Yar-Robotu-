// ASTRA 6.3 HATTI ↔ VOLTRON DÜELLOSU ve BİRLEŞİK SÜPER BEYİN (window.VoltronDuel). GÖLGE: canlı kuponu yalnız okur.
//
//   Astra 6.3 hattı  canlı sistemin kuponu (puan + değer merdiveni). GPT-6.3 Astra modeli kuponu hiç kurmaz, yalnız
//                    rapor yazar; hesabının kotası bittiği için modelin kendisi arşivde ölçülemedi.
//   Voltron          aynı ayağa aynı sayıda at; sıra Yerel Beyin ile Gemini'nin ortak sırasıdır, Dedektif'in kanıtlı
//                    işareti yarım basamak oynatır.
//   Birleşik         her ayağı, benzer ayaklarda ÖNCEKİ haftalarda üstün olana verir. Tek (banko) ayak hep Astra'nındır.
// Kural ve eşikler ilk Gemini sınavından önce yazıldı; sonuca bakıp değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./council'));
  else root.VoltronDuel = factory(root.VoltronCouncil);
})(typeof globalThis === 'undefined' ? this : globalThis, function (council) {
  const VERSION = 'duel-1.0.0';
  const RULE = Object.freeze({ pairs: 10, z: 1, step: 0.5 });
  const list = (value) => (Array.isArray(value) ? value : []);
  const round = (value, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

  // vote: { triple: [at no…], hidden: at no | null } → 1-3 üçlü, 4 gizli aday, 6 ötekiler
  const votePlace = (numbers, vote) => Math.min(...numbers.map((number) => { const index = vote.triple.indexOf(number); return index >= 0 ? index + 1 : number === vote.hidden ? 4 : 6; }));

  // leg: { units: [[at no…], agf], win: { at: ihtimal }, vote, signals: { at: [işaret…] } } → Voltron sırası
  function voltronOrder(leg, evidence) {
    const chance = ([numbers]) => numbers.reduce((sum, number) => sum + (leg.win[number] || 0), 0);
    const carries = ([numbers], ids) => numbers.some((number) => list(leg.signals?.[number]).some((id) => ids.includes(id)));
    return [...leg.units].sort((a, b) => chance(b) - chance(a))
      .map((unit, index) => ({ unit, index, place: (index + 1 + votePlace(unit[0], leg.vote)) / 2 - (carries(unit, evidence.plus) ? RULE.step : 0) + (carries(unit, evidence.risk) ? RULE.step : 0) }))
      .sort((a, b) => a.place - b.place || a.index - b.index).map((row) => row.unit);
  }
  const canJudge = (leg) => Boolean(leg.win && leg.vote);

  // rows: [{ city, surface, type, order, astra: tuttu mu, voltron: tuttu mu }] (tek olmayan, bütün saha yazılmamış ayaklar)
  // owner: yalnız iki tarafın farklı sonuç verdiği ayaklardan. En az 10 fark ve 1 standart sapma ister.
  function duelMap(rows) {
    const zones = [];
    for (const trait of Object.keys(council.TRAITS)) {
      const groups = new Map();
      for (const row of list(rows)) {
        if (row[trait] === null || row[trait] === undefined || row[trait] === '') continue;
        const group = groups.get(row[trait]) || { trait, name: row[trait], legs: 0, astra: 0, voltron: 0, gained: 0, given: 0 };
        group.legs += 1; group.astra += Number(row.astra); group.voltron += Number(row.voltron);
        group.gained += Number(row.voltron && !row.astra); group.given += Number(row.astra && !row.voltron);
        groups.set(row[trait], group);
      }
      for (const group of groups.values()) {
        const pairs = group.gained + group.given;
        const z = pairs ? round((group.gained - group.given) / Math.sqrt(pairs)) : 0;
        zones.push({ ...group, z, owner: pairs < RULE.pairs || Math.abs(z) < RULE.z ? 'even' : z > 0 ? 'voltron' : 'astra' });
      }
    }
    return zones.sort((a, b) => b.z - a.z || b.legs - a.legs);
  }

  // Ayağı kim oynar? Voltron ancak kendi bölgeleri Astra'nınkilerden fazlaysa seçilir.
  function routeOf(leg, zones) {
    const own = list(zones).filter((zone) => leg[zone.trait] === zone.name);
    const count = (owner) => own.filter((zone) => zone.owner === owner).length;
    return { owner: count('voltron') > count('astra') ? 'voltron' : 'astra', zones: own.filter((zone) => zone.owner !== 'even') };
  }

  // → { owner, reason, units: kupondaki seçimler [[at no…]] }
  function unify(leg, { zones, evidence }) {
    const live = leg.units.slice(0, leg.count).map(([numbers]) => numbers);
    const keep = (reason, own = []) => ({ owner: 'astra', reason, zones: own, units: live });
    if (leg.count === 1) return keep('single');
    if (leg.count >= leg.units.length) return keep('full');
    if (!canJudge(leg)) return keep('no_data');
    const route = routeOf(leg, zones);
    if (route.owner === 'astra') return keep(route.zones.length ? 'astra_zone' : 'even', route.zones);
    return { owner: 'voltron', reason: 'voltron_zone', zones: route.zones, units: voltronOrder(leg, evidence).slice(0, leg.count).map(([numbers]) => numbers) };
  }

  return { VERSION, RULE, votePlace, voltronOrder, canJudge, duelMap, routeOf, unify };
});
