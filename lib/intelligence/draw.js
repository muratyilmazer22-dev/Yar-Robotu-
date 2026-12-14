(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./support'));
  else root.RaceIntelDraw = factory(root.RaceIntelSupport);
})(typeof globalThis === 'undefined' ? this : globalThis, function (support) {
  const SHORT_MIN = 1000;
  const SHORT_MAX = 1400;
  const CROWDED_FIELD = 12;

  // TJK prints the gate as "11DS" or "9 DS"; DS means the horse starts from the outside draw.
  // The parser keeps the number in programStartNumber and DS in the tack list, so both are read.
  function parseStart(value, tack) {
    const text = String(value == null ? '' : value).trim();
    const match = text.match(/\d{1,2}/);
    const start = match ? Number(match[0]) : null;
    const tackCodes = support.tackCodes(tack);
    return {
      start: Number.isFinite(start) && start > 0 ? start : null,
      isDisStart: /DS\b/i.test(text) || tackCodes.includes('DS')
    };
  }

  function analyzeDraw(horse, context) {
    const parsed = parseStart(horse?.programStartNumber ?? horse?.startStall ?? horse?.st, horse?.tack);
    const fieldSize = Number(context?.fieldSize) || 0;
    const distance = Number(context?.distance) || 0;
    const short = distance >= SHORT_MIN && distance <= SHORT_MAX;
    const crowded = fieldSize >= CROWDED_FIELD;
    const inside = parsed.start !== null && parsed.start <= 4;
    const outside = parsed.start !== null && parsed.start >= 9;
    let score = 50;
    const notes = [];
    if (short && crowded) {
      if (inside) { score += 8; notes.push(`${parsed.start}. kulvar iç — ${distance} m kalabalık koşuda avantaj`); }
      if (outside) { score -= 8; notes.push(`${parsed.start}. kulvar dış — ${distance} m kalabalık koşuda dezavantaj`); }
    } else if (short) {
      if (inside) { score += 4; notes.push(`${parsed.start}. kulvar iç — kısa mesafede hafif avantaj`); }
      if (outside) { score -= 4; notes.push(`${parsed.start}. kulvar dış — kısa mesafede hafif dezavantaj`); }
    } else {
      if (inside) { score += 2; notes.push(`${parsed.start}. kulvar iç — hafif avantaj`); }
      if (outside) { score -= 2; notes.push(`${parsed.start}. kulvar dış — hafif dezavantaj`); }
    }
    if (parsed.isDisStart && short) {
      score -= 4;
      notes.push('DS dış start — kısa mesafede ek dezavantaj');
    }
    return {
      number: horse?.horseNumber ?? horse?.number ?? horse?.no ?? null,
      name: String(horse?.name || ''),
      start: parsed.start,
      isDisStart: parsed.isDisStart,
      zone: parsed.start === null ? 'bilinmiyor' : inside ? 'iç' : outside ? 'dış' : 'orta',
      score: support.round1(support.clamp(score, 0, 100)),
      note: notes.join(' · ')
    };
  }

  return { SHORT_MIN, SHORT_MAX, CROWDED_FIELD, parseStart, analyzeDraw };
});
