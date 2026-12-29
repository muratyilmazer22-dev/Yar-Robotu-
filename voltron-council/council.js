// VOLTRON KONSEYİ — HAKEM (window.VoltronCouncil). GÖLGE: canlı kuponu okur, değiştirmez, bağlayan kod yoktur.
//
// Zayıf bölgedeki ayakta, kupondaki en zayıf atın yerine dışarıdaki bir atı önerir (1'e 1 takas: kolon ve tutar aynı).
// Öneri için bütün üyeler aynı fikirde olmalı:
//   Yerel Beyin      dışarıdaki at, çıkacak attan daha çok kazanıyor
//   Dedektif v2      girecek atta kanıtlı artı işaret ya da çıkacak atta kanıtlı risk işareti var
//   Bulut (varsa)    girecek atı kendi üçlüsüne ya da gizli aday olarak yazdı. Cevap yoksa oy kullanmaz.
// Dokunulmaz: tek (banko) ayak, güçlü bölge, bütün saha yazılmış ayak, AGF'si ya da işareti ölçülemeyen ayak.
// Kural ve eşikler ilk ölçümden önce yazıldı; sonuca bakıp değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VoltronCouncil = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'voltron-1.0.0';
  const RULE = Object.freeze({ zoneLegs: 30, zoneZ: 1, signalHorses: 30, signalZ: 2 });
  const TRAITS = Object.freeze({ city: 'Hipodrom', surface: 'Pist', type: 'Koşu türü', order: 'Ayak' });
  const list = (value) => (Array.isArray(value) ? value : []);
  const round = (value, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

  // rows: [{ city, surface, type, order, hit, expected }] → bölge satırları. z: bölgenin isabeti ile genel isabetin farkı.
  // surplus: AGF'nin beklediği isabete göre fark; zor koşuyu "zayıf sistem" sanmamak için ayrıca verilir.
  function zoneMap(rows) {
    const total = list(rows).length;
    const base = total ? rows.filter((row) => row.hit).length / total : 0;
    const zones = [];
    for (const trait of Object.keys(TRAITS)) {
      const groups = new Map();
      for (const row of list(rows)) {
        if (row[trait] === null || row[trait] === undefined || row[trait] === '') continue;
        const group = groups.get(row[trait]) || { trait, name: row[trait], legs: 0, hits: 0, expected: 0, variance: 0 };
        group.legs += 1;
        group.hits += Number(row.hit);
        group.expected += row.expected;
        group.variance += row.expected * (1 - row.expected);
        groups.set(row[trait], group);
      }
      for (const { variance, ...group } of groups.values()) {
        const deviation = Math.sqrt(group.legs * base * (1 - base) * (1 - group.legs / total));
        const z = deviation > 0 ? round((group.hits - group.legs * base) / deviation) : null;
        const known = group.legs >= RULE.zoneLegs && z !== null;
        zones.push({ ...group, expected: round(group.expected, 1), rate: round((100 * group.hits) / group.legs, 1), z, surplus: variance > 0 ? round((group.hits - group.expected) / Math.sqrt(variance)) : null, grade: !known ? 'unknown' : z <= -RULE.zoneZ ? 'weak' : z >= RULE.zoneZ ? 'strong' : 'normal' });
      }
    }
    return { legs: total, rate: round(100 * base, 1), zones: zones.sort((a, b) => a.rate - b.rate || b.legs - a.legs) };
  }

  // Ayağın bölgesi: zayıf özellikler güçlülerden fazlaysa zayıf.
  function gradeOf(leg, map) {
    const own = list(map?.zones).filter((zone) => leg[zone.trait] === zone.name);
    const count = (grade) => own.filter((zone) => zone.grade === grade).length;
    const weak = own.filter((zone) => zone.grade === 'weak').map((zone) => `${TRAITS[zone.trait]}: ${zone.name}`);
    return { grade: count('weak') > count('strong') ? 'weak' : count('strong') > count('weak') ? 'strong' : 'normal', weak };
  }

  // Dedektif karnesinden (autopsy.evaluate satırları) kanıtlı işaretler.
  function evidenceOf(signals) {
    const passes = (row, sign) => row.priced >= RULE.signalHorses && row.z !== null && sign * row.z >= RULE.signalZ;
    const pick = (tone, sign) => list(signals).filter((row) => row.tone === tone && (passes(row.all, sign) || passes(row.mid, sign))).map((row) => row.id);
    return { plus: pick('plus', 1), risk: pick('risk', -1) };
  }

  // leg: { city, surface, type, order, count, units: [[at no…], agf], win: { at: ihtimal } | null, signals: { at: [işaret id…] }, cloud?: [at no…] }
  // options.zones / options.detective === false yalnız ölçüm kıyasıdır (hangi üye ne katıyor).
  function judge(leg, { map, evidence }, options = {}) {
    const { grade, weak } = gradeOf(leg, map);
    const stay = (reason) => ({ swap: null, grade, weak, reason });
    const inside = list(leg.units).slice(0, leg.count);
    const outside = list(leg.units).slice(leg.count);
    if (inside.length === 1) return stay('single');
    if (!outside.length) return stay('full');
    if (options.zones !== false && grade !== 'weak') return stay('protected');
    if (!leg.win) return stay('no_data');
    const chance = ([numbers]) => numbers.reduce((sum, number) => sum + (leg.win[number] || 0), 0);
    const carries = ([numbers], ids) => numbers.flatMap((number) => list(leg.signals?.[number])).filter((id) => ids.includes(id));
    const out = inside.reduce((low, unit) => (chance(unit) <= chance(low) ? unit : low));
    const against = carries(out, evidence.risk);
    const better = outside.filter((unit) => chance(unit) > chance(out)).sort((a, b) => chance(b) - chance(a));
    if (!better.length) return stay('brain_keeps');
    const backed = options.detective === false ? better : better.filter((unit) => against.length || carries(unit, evidence.plus).length);
    if (!backed.length) return stay('no_evidence');
    const agreed = leg.cloud ? backed.filter(([numbers]) => numbers.some((number) => leg.cloud.includes(number))) : backed;
    if (!agreed.length) return stay('cloud_disagrees');
    const into = agreed[0];
    return { swap: { out: out[0], into: into[0], chanceOut: round(chance(out), 3), chanceInto: round(chance(into), 3), plus: carries(into, evidence.plus), risk: against, cloud: leg.cloud ? 'agreed' : 'absent' }, grade, weak, reason: 'swap' };
  }

  // Takas sonrası ayak: { count, units }. Kupon sırası bozulmaz, giren at çıkanın yerine yazılır.
  function applySwap(leg, swap) {
    const inside = leg.units.slice(0, leg.count).map(([numbers]) => numbers);
    return swap ? inside.map((numbers) => (numbers === swap.out ? swap.into : numbers)) : inside;
  }

  return { VERSION, RULE, TRAITS, zoneMap, gradeOf, evidenceOf, judge, applySwap };
});
