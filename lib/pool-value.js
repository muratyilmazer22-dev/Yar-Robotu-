(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RacePoolValue = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  // Same constants the coupon card already uses: TJK keeps 52.5% of the stake, and AGF is a
  // preference share, so longshot coverage reads optimistic and is shrunk by 0.75.
  const STAKE_TAKEOUT = 0.525;
  const MARKET_CALIBRATION = 0.75;
  // Enumerating columns is exact; a full-field coupon can reach millions, so refuse instead of
  // freezing the tab.
  const MAX_COLUMNS = 250000;

  function agfOf(unit) {
    if (!unit) return 0;
    if (Array.isArray(unit.members) && unit.members.length) {
      return unit.members.reduce((sum, member) => sum + Math.max(0, Number(member.agf) || 0), 0);
    }
    return Math.max(0, Number(unit.agf) || 0);
  }

  // Per-leg AGF shares of the picked horses, normalised by the leg's AGF mass, so a column's
  // probability is the product of one share per leg. Returns null when any leg lacks a complete
  // market, because mixing market and model scales would produce a meaningless number.
  function legSharesFromCoupon(coupon) {
    const picks = Array.isArray(coupon?.picks) ? coupon.picks : [];
    if (!picks.length) return null;
    const shares = picks.map((pick) => {
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const total = ranked.reduce((sum, unit) => sum + agfOf(unit), 0);
      const count = Math.max(0, Number(pick?.count) || 0);
      if (!(total > 0) || count <= 0) return null;
      const picked = ranked.slice(0, count).map((unit) => agfOf(unit) / total).filter((value) => value > 0);
      return picked.length ? picked : null;
    });
    return shares.every(Boolean) ? shares : null;
  }

  function columnCount(legShares) {
    return legShares.reduce((product, shares) => product * shares.length, 1);
  }

  // Expected return of a coupon against a published pool.
  //
  // A column that wins pays pool / (1 + N*p): N is the number of tickets implied by the fresh
  // stake, so a crowded pool shares and a thin (carryover) pool pays almost everything to one
  // ticket. Summed over the coupon's columns this reproduces (1 - takeout) x cost when the pool
  // is crowded, and approaches coverage x pool when nobody else holds the combination.
  //
  // AGF is not a calibrated probability, so only the upside above the takeout baseline is
  // discounted by MARKET_CALIBRATION; the baseline itself is exact and stays untouched.
  function computePoolValue({ legShares, unit, pool, carryover = 0 } = {}) {
    const price = Number(unit);
    const distributed = Number(pool);
    if (!(distributed > 0)) return { ok: false, code: "no-pool" };
    if (!(price > 0)) return { ok: false, code: "no-unit" };
    if (!Array.isArray(legShares) || !legShares.length) return { ok: false, code: "no-market" };
    const columns = columnCount(legShares);
    if (!Number.isFinite(columns) || columns < 1) return { ok: false, code: "no-market" };
    if (columns > MAX_COLUMNS) return { ok: false, code: "too-many-columns", columns };

    const carried = Math.min(Math.max(0, Number(carryover) || 0), distributed);
    const fresh = distributed - carried;
    const retained = 1 - STAKE_TAKEOUT;
    const tickets = fresh / (price * retained);
    const cost = columns * price;

    let expectedReturnAgf = 0;
    let coverage = 0;
    const walk = (index, probability) => {
      if (index === legShares.length) {
        coverage += probability;
        expectedReturnAgf += probability * (distributed / (1 + tickets * probability));
        return;
      }
      for (const share of legShares[index]) walk(index + 1, probability * share);
    };
    walk(0, 1);

    const baseline = cost * retained;
    const premium = Math.max(0, expectedReturnAgf - baseline);
    const expectedReturn = baseline + MARKET_CALIBRATION * premium;
    const expectedValue = expectedReturn - cost;

    // The devir test uses the most likely single combination (each leg's strongest pick), the
    // same reference the earlier notes used: a thin pool means fewer than one ticket is
    // expected to hit even that combination.
    const referenceProduct = legShares.reduce((product, shares) => product * Math.max(...shares), 1);
    const expectedWinners = tickets * referenceProduct;

    return {
      ok: true,
      columns,
      cost,
      coverage,
      calibratedCoverage: coverage * MARKET_CALIBRATION,
      tickets,
      referenceProduct,
      expectedWinners,
      payoutPerWinner: distributed / (1 + expectedWinners),
      baseline,
      expectedReturn,
      expectedValue,
      ratio: cost > 0 ? expectedReturn / cost : 0,
      thin: expectedWinners < 1,
      carried,
      fresh
    };
  }

  return { STAKE_TAKEOUT, MARKET_CALIBRATION, MAX_COLUMNS, agfOf, legSharesFromCoupon, columnCount, computePoolValue };
});
