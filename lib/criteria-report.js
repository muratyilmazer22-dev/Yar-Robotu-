// Analiz kriterleri durum raporu (v349) — yalnız GÖSTERİM.
//
// Bir koşuda hangi ölçüt gerçekten çalıştı, hangisi veri olmadığı için ağırlığını diğerlerine
// devretti, hangisi yalnız teşhis için hesaplanıyor: puanlanmış at listesinden okunur. Ağırlık,
// puan veya olasılık hesaplamaz ve değiştirmez. Saf modül: DOM / ağ / depolama / saat yok.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RaceCriteriaReport = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function finite(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function members(ranked) {
    return (Array.isArray(ranked) ? ranked : [])
      .flatMap((unit) => (Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit]))
      .filter(Boolean);
  }

  // options: { weights: { ölçüt: puan }, labels, bots: { wired, total } }
  function summarize(ranked, options = {}) {
    const horses = members(ranked);
    const weights = options.weights || {};
    const labels = options.labels || {};
    const rows = Object.keys(weights).map((key) => {
      const present = horses.filter((horse) => finite(horse.features?.[key]) !== null).length;
      const weight = Math.max(0, finite(weights[key]) ?? 0);
      const status = weight === 0 ? 'diagnostic' : present ? 'active' : 'missing';
      return { key, label: labels[key] || key, weight, present, total: horses.length, status };
    }).sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label, 'tr'));
    const of = (status) => rows.filter((row) => row.status === status);
    const totalWeight = rows.reduce((sum, row) => sum + row.weight, 0);
    const missingWeight = of('missing').reduce((sum, row) => sum + row.weight, 0);
    const deltas = horses.map((horse) => finite(horse.edgeProtection?.sideDelta)).filter((value) => value !== null);
    const anchors = horses.map((horse) => finite(horse.marketAnchor?.points)).filter((value) => value !== null && value !== 0);
    return {
      horses: horses.length,
      anchored: anchors.length,
      maxAnchor: anchors.length ? Math.max(...anchors.map(Math.abs)) : null,
      rows,
      active: of('active'),
      missing: of('missing'),
      diagnostic: of('diagnostic'),
      missingShare: totalWeight ? Math.round((missingWeight / totalWeight) * 1000) / 10 : null,
      pedigree: {
        archive: horses.filter((horse) => finite(horse.pedigreeArchiveFit) !== null).length,
        dosage: horses.filter((horse) => horse.pedigreeDosage?.matched === true).length,
        signals: horses.filter((horse) => (finite(horse.pedigreeSignals?.points) ?? 0) > 0).length,
        youngSire: horses.filter((horse) => horse.pedigreeSireSkipped === true).length
      },
      robots: {
        wired: finite(options.bots?.wired),
        total: finite(options.bots?.total),
        touched: horses.filter((horse) => Array.isArray(horse.botLabels) && horse.botLabels.length).length,
        maxSide: deltas.length ? Math.max(...deltas.map(Math.abs)) : null
      }
    };
  }

  // Yabancı motorun ağırlık devri kapsam yüzdesini ister; null veri sayılmaz.
  function coverageOf(ranked) {
    const horses = members(ranked);
    const keys = new Set(horses.flatMap((horse) => Object.keys(horse.features || {})));
    return Object.fromEntries([...keys].map((key) => [key, horses.length
      ? horses.filter((horse) => finite(horse.features?.[key]) !== null).length / horses.length * 100
      : 0]));
  }

  return { summarize, coverageOf };
});
