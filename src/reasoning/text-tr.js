// Yarış Muhakeme Ortağı — doğrulanmış JSON'dan kısa Türkçe metin. Cümlelerdeki her sayı kanıttan gelir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./validate'));
  else root.RaceReasoningText = factory(root.RaceReasoningValidate);
})(typeof globalThis === 'undefined' ? this : globalThis, function (validate) {
  const LABEL = Object.freeze({
    score: 'puan', agf: 'AGF', odds: 'Ganyan', hp: 'HP', kgs: 'KGS', weightKg: 'kilo', last6: 'Son 6', wins: 'birincilik', workoutFit: 'galop endeksi',
    workoutTime: 'galop derecesi', trackFit: 'pist uyumu', distanceFit: 'mesafe uyumu', coverage: 'kapsam', independentCoverage: 'bağımsız kapsam', rankWithoutMarket: 'piyasasız sıra'
  });
  const fmt = (value) => String(Math.round(value * 100) / 100).replace('.', ',');
  const money = (value) => value.toFixed(2).replace('.', ',').replace(',00', '');
  // Alan adı → değer; türetilmiş değerler işlem adıyla ve sırayla durur.
  function values(evidence) {
    const out = { ops: {}, missing: [] };
    for (const item of evidence) {
      if (item.op) (out.ops[item.op] ||= []).push(item.value);
      else if (item.value === null) out.missing.push(item.path.split('/').at(-1));
      else out[item.path.split('/').at(-1)] = item.value;
    }
    return out;
  }
  const PHRASE = Object.freeze({
    BUDGET_OVER: (v) => `Tutar ${money(v.totalTL)} TL, bütçe ${money(v.budgetTL)} TL; aşım ${money(v.ops.diff[0])} TL.`,
    COLUMN_MISMATCH: (v) => (v.columns !== undefined
      ? `Kupon ${fmt(v.columns)} kolon yazıyor, ayakların çarpımı ${fmt(v.ops.product[0])}.`
      : `Kupon tutarı ${money(v.totalTL)} TL yazıyor, kolon × birim fiyat ${money(v.ops.product[0])} TL.`),
    SINGLE_NOT_TOP: (v) => `Banko, puanda ${fmt(v.scoreRank)}. sırada (${fmt(v.score)}).`,
    SINGLE_THIN_EVIDENCE: (v) => `${[
      v.rankWithoutMarket !== undefined ? `Piyasa çıkarılınca ${fmt(v.fieldSize)} at içinde ${fmt(v.rankWithoutMarket)}. sırada` : '',
      v.independentCoverage !== undefined ? `bağımsız veri kapsamı %${fmt(v.independentCoverage)}` : ''
    ].filter(Boolean).join('; ').replace(/^b/, 'B')}.`,
    SCORE_WORKOUT_WEAK: (v) => `Puanda ${fmt(v.scoreRank)}. (${fmt(v.score)}), galop endeksi ${fmt(v.workoutFit)}.`,
    TRACK_MISFIT: (v) => `Puanda ${fmt(v.scoreRank)}., pist uyumu ${fmt(v.trackFit)}.`,
    DISTANCE_MISFIT: (v) => `Puanda ${fmt(v.scoreRank)}., mesafe uyumu ${fmt(v.distanceFit)}.`,
    AGF_ODDS_GAP: (v) => `AGF %${fmt(v.agf)} ile ${fmt(v.agfRank)}., Ganyan ${fmt(v.odds)} ile ${fmt(v.oddsRank)}. sırada.`,
    AGF_SCORE_GAP: (v) => `AGF %${fmt(v.agf)} ile ${fmt(v.agfRank)}., puanda ${fmt(v.scoreRank)}. sırada.`,
    TOP_SCORE_LEFT_OUT: (v) => `Puanda ${fmt(v.scoreRank)}. (${fmt(v.score)}) ama kuponda yok.`,
    HISTORY_RISK: (v) => `Bu tür, pist ve hipodromda ${fmt(v.samples)} koşunun ${fmt(v.losses)} tanesinde puan lideri kazanmadı.`,
    SCORE_WORKOUT_MISSING: (v) => `Puanda ${fmt(v.scoreRank)}.; galop verisi yok.`,
    NO_MEASURED_CONFLICT: () => 'Ölçülen alanlarda çelişki bulunmadı.'
  });
  function supportText(claim) {
    const v = values(claim.evidence);
    if (claim.code === 'COUPON_SHAPE') return `Ayaklardaki seçim: ${claim.evidence.map((item) => fmt(item.value)).join('-')}.`;
    const market = [v.agf !== undefined ? `AGF %${fmt(v.agf)}` : '', v.odds !== undefined ? `Ganyan ${fmt(v.odds)}` : ''].filter(Boolean).join(', ');
    const model = v.scoreRank !== undefined ? `puanda ${fmt(v.scoreRank)}. (${fmt(v.score)}${v.ops.diff ? `, ikinciyle fark ${fmt(v.ops.diff[0])}` : ''})` : '';
    return `${[market, model].filter(Boolean).join('; ')}.`;
  }
  function riskText(claim) {
    const v = values(claim.evidence);
    return `${PHRASE[claim.code](v)}${v.missing.length ? ` Eksik veri: ${v.missing.map((field) => LABEL[field]).join(', ')}.` : ''}`;
  }
  function questionText(claim) {
    const v = values(claim.evidence);
    if (claim.code === 'FIT_BUDGET') return `${money(v.budgetTL)} TL'ye inmek için hangi ayak daraltılsın, yoksa bütçe mi artsın?`;
    if (claim.code === 'CHECK_COUPON_MATH') return 'Kupon oynanmadan önce ayaklar ve tutar yeniden hesaplansın mı?';
    const past = v.total !== undefined ? `Kör testte ${fmt(v.total)} bankonun ${fmt(v.hits)} tanesi tuttu. ` : '';
    const [columns, cost] = v.ops.one_more || [];
    if (cost === undefined) return `${past}Banko kalsın mı?`;
    const fit = v.budgetTL === undefined ? '' : cost > v.budgetTL ? `, bütçe ${money(v.budgetTL)} TL aşılır` : `, bütçe ${money(v.budgetTL)} TL yeter`;
    return `${past}#${fmt(v.firstOut)} eklenirse ${fmt(v.columns)} yerine ${fmt(columns)} kolon, ${money(v.totalTL)} yerine ${money(cost)} TL olur${fit}. Banko kalsın mı?`;
  }

  function fieldCounts(rows) {
    const counts = new Map();
    for (const row of rows) {
      const field = row.path.split('/').at(-1);
      counts.set(field, (counts.get(field) || 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([field, count]) => `${LABEL[field]} ${count}`).join(', ');
  }

  function render(output, snapshot) {
    const name = (raceNo, horseNo) => {
      const horse = snapshot.races.find((race) => race.no === raceNo)?.horses.find((item) => item.no === horseNo);
      return horse ? `#${horse.no}${horse.name ? ` ${horse.name}` : ''}` : '';
    };
    const rows = output.contradictions;
    const count = (severity) => rows.filter((row) => row.severity === severity).length;
    const lines = [`Çelişki: ${count('HIGH')} HIGH, ${count('MEDIUM')} MEDIUM, ${count('LOW')} LOW.${output.status === 'partial' ? ' Kart eksik; yorum yalnız gelen veriye dayanır.' : ''}`];
    const told = new Set();
    for (const row of output.scenarios) {
      const leg = snapshot.coupons.flatMap((coupon) => coupon.legs).find((item) => item.raceNo === row.raceNo);
      const main = rows.find((item) => item.raceNo === row.raceNo && item.code === row.risk.code && (item.horseNo === null || !leg || leg.selected.includes(item.horseNo)));
      if (main) told.add(main);
      const title = row.raceNo === null ? 'Kupon' : `${row.raceNo}. koşu ${(leg?.selected || []).map((no) => name(row.raceNo, no)).join(' + ')} banko`;
      lines.push('', `${main ? `${main.severity} · ` : ''}${title}`, `Destek: ${supportText(row.support)}`, `Risk: ${riskText(row.risk)}`, `Karar: ${questionText(row.question)}`);
    }
    const rest = rows.filter((row) => !told.has(row) && row.code !== 'SCORE_WORKOUT_MISSING');
    if (rest.length) lines.push('', ...rest.map((row) => `${row.severity} · ${row.raceNo === null ? 'Kupon' : `${row.raceNo}. koşu ${name(row.raceNo, row.horseNo)}`.trim()}: ${PHRASE[row.code](values(row.evidence))}`));
    const noWorkout = [...new Set(rows.filter((row) => row.code === 'SCORE_WORKOUT_MISSING').map((row) => row.raceNo))].sort((a, b) => a - b);
    if (noWorkout.length) lines.push('', `Galop verisi yok (puanda ilk 2): ${noWorkout.join(', ')}. koşu.`);
    const { missing, trueZero } = output.dataHonesty;
    if (missing.length) lines.push(`Eksik veri (at sayısı): ${fieldCounts(missing)}.`);
    if (trueZero.length) lines.push(`Gerçek sıfır (at sayısı): ${fieldCounts(trueZero)}.`);
    return lines.join('\n');
  }

  return { LABEL, render, CODES: validate.CODES.filter((code) => PHRASE[code]) };
});
