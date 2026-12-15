// Combined weight (sıklet) and draw (kulvar) analysis. It only reads values printed in the
// bulletin: weight, extra weight, St/DS, handicap points, distance and race type. It never
// changes the core score; the output is a diagnostic badge/note set.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./draw'));
  else root.RaceDrawWeight = factory(root.RaceIntelDraw);
})(typeof self !== 'undefined' ? self : this, function (drawModule) {
  function numeric(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(String(value).replace(',', '.'));
    return Number.isFinite(number) ? number : null;
  }

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function round(value, digits = 2) {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  }

  function fold(value) {
    return String(value || '')
      .toLocaleUpperCase('tr-TR')
      .replace(/İ/g, 'I')
      .replace(/Ş/g, 'S')
      .replace(/Ğ/g, 'G')
      .replace(/Ü/g, 'U')
      .replace(/Ö/g, 'O')
      .replace(/Ç/g, 'C')
      .replace(/[^A-Z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // "52+2.00" -> total 54, base 52, extra 2. Parser already returns total + weightExtra on the
  // normal path, so both shapes are supported without double counting.
  function parseWeight(value, extraWeight) {
    const raw = String(value ?? '').trim();
    const plus = raw.match(/^(\d+(?:[.,]\d+)?)\s*\+\s*(\d+(?:[.,]\d+)?)$/);
    if (plus) {
      const base = numeric(plus[1]);
      const extra = numeric(plus[2]) ?? 0;
      return { total: base === null ? null : round(base + extra, 2), base, extra };
    }
    const base = numeric(value);
    const extra = numeric(extraWeight) ?? 0;
    return { total: base === null ? null : round(base + extra, 2), base, extra };
  }

  function raceTypeOf(race) {
    const text = fold([race?.raceTypeCategory, race?.raceType, race?.title, race?.type].filter(Boolean).join(' '));
    if (/satis|claiming/i.test(text)) return { key: 'claiming', label: 'Satış Koşusu' };
    if (/handikap|handicap/i.test(text)) return { key: 'handicap', label: 'Handikap' };
    if (/maiden|bakire/i.test(text)) return { key: 'maiden', label: 'Maiden' };
    if (/grup|listed|\bg[123]\b/i.test(text)) return { key: 'group', label: 'Grup/Listed' };
    if (/sartli|conditional/i.test(text)) return { key: 'conditional', label: 'Şartlı' };
    return { key: 'open', label: 'Açık' };
  }

  function distanceFactor(distance) {
    const value = Number(distance) || 0;
    if (!value) return 1;
    if (value <= 1400) return 0.8;
    if (value <= 1700) return 1;
    if (value <= 2000) return 1.35;
    return 1.5;
  }

  function median(values) {
    const list = (values || []).filter(Number.isFinite).sort((a, b) => a - b);
    if (!list.length) return null;
    const middle = Math.floor(list.length / 2);
    return list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2;
  }

  function analyzeRace(race, options = {}) {
    const horses = Array.isArray(race?.horses) ? race.horses.filter((horse) => horse && !horse.scratched) : [];
    const distance = Number(options.distance) || Number(race?.distance) || 0;
    const fieldSize = Number(options.fieldSize) || horses.length;
    const type = raceTypeOf(race);
    const factor = distanceFactor(distance);
    const weights = horses.map((horse) => parseWeight(horse.weight, horse.weightExtra));
    const totals = weights.map((entry) => entry.total).filter(Number.isFinite);
    const average = totals.length ? round(totals.reduce((sum, value) => sum + value, 0) / totals.length, 2) : null;
    const hpMedian = median(horses.map((horse) => numeric(horse.handicapPoints ?? horse.hp)).filter(Number.isFinite));
    const rows = horses.map((horse, index) => {
      const weight = weights[index];
      const hp = numeric(horse.handicapPoints ?? horse.hp);
      const start = numeric(horse.programStartNumber ?? horse.startStall);
      const draw = drawModule?.analyzeDraw
        ? drawModule.analyzeDraw(horse, { fieldSize, distance })
        : { score: 50, note: '', isDisStart: false, start };
      const diff = average !== null && weight.total !== null ? round(average - weight.total, 2) : null;
      let weightDelta = 0;
      if (diff !== null) {
        if (type.key === 'handicap') weightDelta = clamp(diff * 2.2 * factor, -12, 12);
        else if (['conditional', 'group', 'maiden', 'claiming'].includes(type.key)) {
          weightDelta = clamp(diff * 1.2 * factor, -6, 6);
          if (Math.abs(diff) <= 0.5 && hp !== null && hpMedian !== null && hp >= hpMedian + 10) weightDelta += 4;
        } else weightDelta = clamp(diff * 1.2 * factor, -8, 8);
      }
      if (weight.extra > 0) weightDelta -= Math.min(weight.extra, 3) * 1.5 * factor;
      const drawDelta = Number.isFinite(Number(draw?.score)) ? round((Number(draw.score) - 50) * 0.35, 2) : 0;
      const inside = start !== null && start >= 1 && start <= 4;
      const outside = Boolean(draw?.isDisStart) || (start !== null && start >= 10);
      const short = distance > 0 && distance <= 1600;
      const light = weight.total !== null && ((average !== null && weight.total <= average - 1) || weight.total <= 53);
      const heavy = weight.total !== null && (weight.total >= 59 || weight.extra >= 3);
      let synergy = 0;
      const badges = [];
      if (short && inside && light) {
        synergy += 6;
        badges.push({ key: 'draw-weight-plus', label: 'Kulvar + Kilo Avantajı', tone: 'good' });
      }
      if (short && outside) {
        synergy -= heavy ? 8 : 4;
        badges.push({
          key: heavy ? 'draw-weight-risk' : 'draw-risk',
          label: heavy ? 'Dış Kulvar + Ağır Sıklet Riski' : 'Dış Kulvar Cezası',
          tone: 'warn'
        });
      }
      const delta = round(weightDelta + drawDelta + synergy, 2);
      const score = clamp(round(50 + delta, 2), 0, 100);
      const notes = [];
      if (weight.total !== null) {
        const extraText = weight.extra > 0 ? ` (+${round(weight.extra, 2)} fazla)` : '';
        const diffText = diff === null ? '' : `, saha ort. ${average.toFixed(1)}, ${diff >= 0 ? '+' : ''}${diff.toFixed(1)}`;
        notes.push(`${weight.total.toFixed(1)} kg${extraText}${diffText}`);
      }
      if (distance) notes.push(`${distance} m çarpan ${factor}`);
      if (draw?.note) notes.push(draw.note);
      if (type.key === 'handicap' && heavy) notes.push('handikap ağır sıklet');
      if (type.key === 'handicap' && light) notes.push('handikap hafif sıklet');
      return {
        number: Number(horse.horseNumber ?? horse.number ?? horse.no) || null,
        name: String(horse.name || ''),
        total: weight.total,
        base: weight.base,
        extra: weight.extra,
        weightDelta: round(weightDelta, 2),
        drawDelta,
        synergy,
        delta,
        score,
        start,
        isDis: Boolean(draw?.isDisStart),
        badges,
        notes
      };
    });
    return {
      raceType: type,
      distance,
      distanceFactor: factor,
      fieldAverage: average,
      fieldMedianHp: hpMedian,
      horses: rows,
      notes: average !== null ? [`Sıklet ortalaması ${average.toFixed(2)} kg · mesafe çarpanı ${factor}`] : []
    };
  }

  function analyzeBulletin(races, options = {}) {
    const list = Array.isArray(races) ? races : [];
    return list.map((race) => analyzeRace(race, { ...options, fieldSize: race?.horses?.length }));
  }

  return { parseWeight, raceTypeOf, distanceFactor, analyzeRace, analyzeBulletin };
});
