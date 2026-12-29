// Yarış Muhakeme Ortağı — çelişki kuralları (saf). Her satır snapshot yoluna bağlı kanıt taşır.
// Eşikler yalnız ekranda uyarı içindir; puanı, sırayı veya kuponu etkilemez ve kazanma iddiası değildir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./validate'));
  else root.RaceReasoningRules = factory(root.RaceReasoningValidate);
})(typeof globalThis === 'undefined' ? this : globalThis, function (validate) {
  const { at, derived } = validate;
  const LIMITS = Object.freeze({
    topRank: 2, weakFit: 40, rankGap: 3, thinCoverage: 35, money: 0.005,
    // `losses` = puan lideri kazanmadı. Kör testte bu zaten koşuların %69,4'ünde olur; yalnız bu
    // tabandan 2 standart sapma kötü olan bağlam uyarı sayılır.
    riskSamples: 12, riskBase: 0.694, riskZ: 2
  });
  const ORDER = Object.freeze({ HIGH: 0, MEDIUM: 1, LOW: 2 });
  const RAISE = Object.freeze({ HIGH: 'HIGH', MEDIUM: 'HIGH', LOW: 'MEDIUM' });
  const known = (...values) => values.every((value) => value !== null);

  function couponRules(snapshot, push) {
    snapshot.coupons.forEach((coupon, index) => {
      const base = `/coupons/${index}`;
      if (known(coupon.totalTL, coupon.budgetTL) && coupon.totalTL > coupon.budgetTL + LIMITS.money) {
        push('BUDGET_OVER', 'HIGH', null, null, [at(snapshot, `${base}/totalTL`), at(snapshot, `${base}/budgetTL`), derived(snapshot, 'diff', [`${base}/totalTL`, `${base}/budgetTL`])]);
      }
      if (coupon.columns === null || !coupon.legs.length) return;
      const columns = derived(snapshot, 'product', coupon.legs.map((_leg, leg) => `${base}/legs/${leg}/units`));
      if (columns.value !== coupon.columns) push('COLUMN_MISMATCH', 'HIGH', null, null, [at(snapshot, `${base}/columns`), columns]);
      if (!known(coupon.totalTL, snapshot.meta.unitPrice)) return;
      const cost = derived(snapshot, 'product', [`${base}/columns`, '/meta/unitPrice']);
      if (Math.abs(cost.value - coupon.totalTL) > LIMITS.money) push('COLUMN_MISMATCH', 'HIGH', null, null, [at(snapshot, `${base}/totalTL`), cost]);
    });
  }

  function raceRules(snapshot, race, index, leg, push) {
    const base = `/races/${index}`;
    const single = leg?.isSingle ? leg.selected : [];
    const workoutRead = race.horses.some((horse) => horse.workoutFit !== null);
    race.horses.forEach((horse, position) => {
      const path = (field) => at(snapshot, `${base}/horses/${position}/${field}`);
      const add = (code, severity, fields, extra = []) => push(code, single.includes(horse.no) ? RAISE[severity] : severity, race.no, horse.no, [...fields.map(path), ...extra]);
      const gap = (left, right) => derived(snapshot, 'diff', [`${base}/horses/${position}/${left}`, `${base}/horses/${position}/${right}`]);
      const top = horse.scoreRank !== null && horse.scoreRank <= LIMITS.topRank;
      if (top) {
        // Koşuda hiç idman okunmamışsa tek satır yeter; her at için tekrar edilmez.
        if (horse.workoutFit === null && (workoutRead || horse.scoreRank === 1)) add('SCORE_WORKOUT_MISSING', 'LOW', ['scoreRank', 'workoutFit']);
        if (horse.workoutFit !== null && horse.workoutFit < LIMITS.weakFit) add('SCORE_WORKOUT_WEAK', 'MEDIUM', ['scoreRank', 'score', 'workoutFit']);
        if (horse.trackFit !== null && horse.trackFit < LIMITS.weakFit) add('TRACK_MISFIT', 'MEDIUM', ['scoreRank', 'trackFit']);
        if (horse.distanceFit !== null && horse.distanceFit < LIMITS.weakFit) add('DISTANCE_MISFIT', 'MEDIUM', ['scoreRank', 'distanceFit']);
        if (leg && !leg.isSingle && !leg.selected.includes(horse.no)) add('TOP_SCORE_LEFT_OUT', 'MEDIUM', ['scoreRank', 'score']);
      }
      const marketTop = horse.agfRank !== null && horse.agfRank <= LIMITS.topRank;
      if (marketTop && horse.oddsRank !== null && horse.oddsRank - horse.agfRank >= LIMITS.rankGap) {
        add('AGF_ODDS_GAP', 'MEDIUM', ['agf', 'agfRank', 'odds', 'oddsRank'], [gap('oddsRank', 'agfRank')]);
      }
      if ((top || marketTop) && known(horse.scoreRank, horse.agfRank) && Math.abs(horse.agfRank - horse.scoreRank) >= LIMITS.rankGap) {
        add('AGF_SCORE_GAP', 'MEDIUM', ['agf', 'agfRank', 'scoreRank']);
      }
    });
    if (single.length) {
      // Eküride banko tek seçimdir: puanda en önde olan üye değerlendirilir.
      const position = race.horses.reduce((best, horse, item) => (single.includes(horse.no) && (best < 0 || (horse.scoreRank ?? 99) < (race.horses[best].scoreRank ?? 99)) ? item : best), -1);
      const horse = race.horses[position];
      if (horse) {
        const path = (field) => at(snapshot, `${base}/horses/${position}/${field}`);
        if (horse.scoreRank !== null && horse.scoreRank > 1) push('SINGLE_NOT_TOP', 'HIGH', race.no, horse.no, [path('scoreRank'), path('score')]);
        const thin = horse.independentCoverage !== null && horse.independentCoverage < LIMITS.thinCoverage;
        const marketOnly = known(horse.rankWithoutMarket, horse.scoreRank) && horse.rankWithoutMarket - horse.scoreRank >= LIMITS.rankGap;
        if (thin || marketOnly) {
          // LOW: kör testte bu bankolar ötekilerden sık yatmadı (yerli 11/25, taban 110/250; yabancı 51/119, taban 205/454).
          push('SINGLE_THIN_EVIDENCE', 'LOW', race.no, horse.no, [
            ...(thin ? [path('independentCoverage')] : []), ...(marketOnly ? [path('rankWithoutMarket'), at(snapshot, `${base}/fieldSize`)] : [])
          ]);
        }
      }
    }
    const context = snapshot.history.riskContexts.findIndex((row) => row.key === race.riskKey);
    const row = snapshot.history.riskContexts[context];
    if (row && row.samples >= LIMITS.riskSamples) {
      const z = (row.losses - row.samples * LIMITS.riskBase) / Math.sqrt(row.samples * LIMITS.riskBase * (1 - LIMITS.riskBase));
      if (z >= LIMITS.riskZ) push('HISTORY_RISK', single.length ? 'HIGH' : 'MEDIUM', race.no, null, [at(snapshot, `/history/riskContexts/${context}/samples`), at(snapshot, `/history/riskContexts/${context}/losses`)]);
    }
  }

  function detect(snapshot) {
    const rows = [];
    const push = (code, severity, raceNo, horseNo, evidence) => rows.push({ code, severity, raceNo, horseNo, evidence });
    couponRules(snapshot, push);
    const legs = new Map(snapshot.coupons.flatMap((coupon) => coupon.legs).map((leg) => [leg.raceNo, leg]));
    snapshot.races.forEach((race, index) => raceRules(snapshot, race, index, legs.get(race.no), push));
    const codeOrder = (code) => validate.CODES.indexOf(code);
    return rows.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || (a.raceNo ?? 0) - (b.raceNo ?? 0) || codeOrder(a.code) - codeOrder(b.code) || (a.horseNo ?? 0) - (b.horseNo ?? 0));
  }

  return { LIMITS, detect };
});
