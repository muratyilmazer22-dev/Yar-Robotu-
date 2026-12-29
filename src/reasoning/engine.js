// Yarış Muhakeme Ortağı — kural motoru: RaceSnapshot → ReasoningOutput (saf; ağ, saat, rastgelelik yok).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./validate'), require('./rules'), require('./text-tr'));
  else root.RaceReasoningEngine = factory(root.RaceReasoningValidate, root.RaceReasoningRules, root.RaceReasoningText);
})(typeof globalThis === 'undefined' ? this : globalThis, function (validate, rules, text) {
  const { at, derived } = validate;
  // Sıra alanları kaynak alandan türer; eksik ya da sıfır listesine ikinci kez yazılmaz.
  const FIELDS = Object.freeze(['score', 'agf', 'odds', 'hp', 'kgs', 'weightKg', 'last6', 'wins', 'workoutFit', 'workoutTime', 'trackFit', 'distanceFit', 'coverage', 'independentCoverage', 'rankWithoutMarket']);
  const RISK_FIELDS = Object.freeze(['agf', 'odds', 'workoutFit', 'kgs', 'last6']);

  function honesty(snapshot) {
    const missing = [];
    const trueZero = [];
    snapshot.races.forEach((race, raceIndex) => race.horses.forEach((horse, index) => {
      for (const field of FIELDS) {
        const path = `/races/${raceIndex}/horses/${index}/${field}`;
        if (horse[field] === null) missing.push({ path, reason: horse.nullReasons[field] });
        else if (horse[field] === 0) trueZero.push({ path, value: 0 });
      }
    }));
    return { missing, trueZero };
  }

  function singleScenario(snapshot, couponIndex, legIndex, contradictions) {
    const coupon = snapshot.coupons[couponIndex];
    const leg = coupon.legs[legIndex];
    const raceIndex = snapshot.races.findIndex((race) => race.no === leg.raceNo);
    const race = snapshot.races[raceIndex];
    if (!race) return null;
    const own = contradictions.filter((row) => row.raceNo === race.no && (row.horseNo === null || leg.selected.includes(row.horseNo)));
    const main = own.find((row) => row.horseNo !== null);
    const horseNo = main?.horseNo ?? race.horses.filter((horse) => leg.selected.includes(horse.no)).sort((a, b) => (a.scoreRank ?? 99) - (b.scoreRank ?? 99))[0]?.no;
    const horseIndex = race.horses.findIndex((horse) => horse.no === horseNo);
    const horse = race.horses[horseIndex];
    if (!horse) return null;
    const path = (field, index = horseIndex) => `/races/${raceIndex}/horses/${index}/${field}`;
    const support = ['agf', 'odds', 'scoreRank', 'score'].filter((field) => horse[field] !== null).map((field) => at(snapshot, path(field)));
    if (!support.length) return null;
    const second = race.horses.findIndex((item) => item.scoreRank === 2);
    if (horse.scoreRank === 1 && second >= 0) support.push(derived(snapshot, 'diff', [path('score'), path('score', second)]));
    const risk = own.find((row) => row.code !== 'SCORE_WORKOUT_MISSING') || null;
    const gaps = RISK_FIELDS.filter((field) => horse[field] === null).map((field) => at(snapshot, path(field)));
    const question = [at(snapshot, `/coupons/${couponIndex}/legs/${legIndex}/isSingle`)];
    if (snapshot.history.singles) question.push(at(snapshot, '/history/singles/total'), at(snapshot, '/history/singles/hits'));
    if (leg.firstOut !== null && coupon.columns !== null && coupon.totalTL !== null && snapshot.meta.unitPrice !== null) {
      const from = [`/coupons/${couponIndex}/columns`, `/coupons/${couponIndex}/legs/${legIndex}/units`];
      question.push(
        at(snapshot, `/coupons/${couponIndex}/legs/${legIndex}/firstOut`), at(snapshot, from[0]), at(snapshot, `/coupons/${couponIndex}/totalTL`),
        derived(snapshot, 'one_more', from), derived(snapshot, 'one_more', [...from, '/meta/unitPrice'])
      );
      if (coupon.budgetTL !== null) question.push(at(snapshot, `/coupons/${couponIndex}/budgetTL`));
    }
    return {
      raceNo: race.no,
      support: { code: 'SINGLE_CASE', evidence: support },
      // Ölçülmüş çelişki yoksa bu da söylenir; risk uydurulmaz.
      risk: { code: risk ? risk.code : 'NO_MEASURED_CONFLICT', evidence: [...(risk ? risk.evidence : [at(snapshot, path('no'))]), ...gaps] },
      question: { code: 'KEEP_SINGLE', evidence: question }
    };
  }

  function scenarios(snapshot, contradictions) {
    const rows = contradictions.filter((row) => row.raceNo === null).map((row) => ({
      raceNo: null,
      support: { code: 'COUPON_SHAPE', evidence: snapshot.coupons[0].legs.map((_leg, index) => at(snapshot, `/coupons/0/legs/${index}/units`)) },
      risk: { code: row.code, evidence: row.evidence },
      question: { code: row.code === 'BUDGET_OVER' ? 'FIT_BUDGET' : 'CHECK_COUPON_MATH', evidence: row.evidence }
    }));
    snapshot.coupons.forEach((coupon, couponIndex) => coupon.legs.forEach((leg, legIndex) => {
      const row = leg.isSingle ? singleScenario(snapshot, couponIndex, legIndex, contradictions) : null;
      if (row) rows.push(row);
    }));
    return rows;
  }

  function run(snapshot) {
    if (!validate.snapshotOk(snapshot) || !snapshot.races.some((race) => race.horses.length)) return validate.unavailable('no_snapshot', typeof snapshot?.id === 'string' ? snapshot.id : null);
    const contradictions = rules.detect(snapshot);
    const raceNos = new Set(snapshot.races.map((race) => race.no));
    const complete = snapshot.coupons.length > 0
      && snapshot.coupons.every((coupon) => coupon.legs.every((leg) => raceNos.has(leg.raceNo)))
      && snapshot.races.every((race) => race.horses.some((horse) => horse.agf !== null) && race.horses.some((horse) => horse.score !== null));
    const output = {
      schema: validate.OUTPUT_SCHEMA, snapshotId: snapshot.id, status: complete ? 'ok' : 'partial', reason: null,
      contradictions, dataHonesty: honesty(snapshot), scenarios: scenarios(snapshot, contradictions), textTr: ''
    };
    return { ...output, textTr: text.render(output, snapshot) };
  }

  return { run };
});
