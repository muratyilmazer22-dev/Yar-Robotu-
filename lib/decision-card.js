(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceDecisionCard = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  const SAFE_SHARE = 0.6;
  const SAFE_FIELD = 10;
  const EXCLUDED_TYPES = Object.freeze(["KV"]);
  const SIX_PATTERN = Object.freeze([2, 2, 3, 3, 4, 4]);

  function unitAgf(unit) {
    const agf = Number(unit?.agf);
    return Number.isFinite(agf) && agf > 0 ? agf : null;
  }

  function topAgf(unit) {
    const members = Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit];
    const values = members.map(unitAgf).filter((value) => value !== null);
    return values.length ? Math.max(...values) : 0;
  }

  function normalizeType(value) {
    return String(value || "").toLocaleUpperCase("tr-TR").trim();
  }

  function legProfile(leg) {
    const ranked = Array.isArray(leg?.ranked) ? leg.ranked : [];
    const agfs = ranked.map(topAgf);
    const mass = agfs.reduce((total, value) => total + value, 0);
    const sorted = [...agfs].sort((a, b) => b - a);
    const top2 = sorted.slice(0, 2).reduce((total, value) => total + value, 0);
    return {
      no: Number(leg?.no ?? leg?.raceNo ?? 0),
      field: ranked.length,
      type: normalizeType(leg?.raceType || leg?.type),
      top2Share: mass > 0 ? top2 / mass : 0,
      leaderAgf: sorted[0] || 0
    };
  }

  function isSafeLeg(profile) {
    return profile.top2Share >= SAFE_SHARE
      && profile.field <= SAFE_FIELD
      && !EXCLUDED_TYPES.includes(profile.type);
  }

  function unitPrice(options) {
    const unit = Number(options?.unit);
    return Number.isFinite(unit) && unit > 0 ? unit : 1.25;
  }

  function profilesOf(legs) {
    return (Array.isArray(legs) ? legs : []).map((leg, index) => ({ leg, index, profile: legProfile(leg) }));
  }

  function planSmallKurgu(legs, options = {}) {
    const profiles = profilesOf(legs);
    const safe = profiles
      .filter((entry) => isSafeLeg(entry.profile))
      .sort((a, b) => b.profile.top2Share - a.profile.top2Share || b.profile.leaderAgf - a.profile.leaderAgf);
    if (safe.length < 2) {
      return {
        verdict: "skip",
        mode: "2+5",
        reason: "İki güvenli ayak yok (ilk-2 AGF payı ≥ %60, saha ≤ 10, KV değil).",
        profiles
      };
    }
    const chosen = safe.slice(0, 2);
    const requested = [2, 5];
    const counts = requested.map((count, index) => Math.min(count, chosen[index].profile.field));
    if (counts.some((count) => count < 1)) {
      return {
        verdict: "skip",
        mode: "2+5",
        reason: "Güvenli ayaklardan birinde seçilecek at yok.",
        profiles
      };
    }
    const columns = counts[0] * counts[1];
    return {
      verdict: "play",
      mode: "2+5",
      reason: "İki güvenli ayak; yüksek AGF paylı ayağa 2, diğerine 5 at.",
      legs: chosen.map((entry, index) => ({
        no: entry.profile.no,
        picks: counts[index],
        requested: requested[index],
        top2Share: entry.profile.top2Share,
        field: entry.profile.field,
        type: entry.profile.type
      })),
      columns,
      cost: columns * unitPrice(options),
      unit: unitPrice(options),
      capped: counts.some((count, index) => count < requested[index])
    };
  }

  function planSixLeg(legs, options = {}) {
    const profiles = profilesOf(legs);
    if (profiles.length < 6) {
      return {
        verdict: "skip",
        mode: "6/6",
        reason: "Altı ayak yok.",
        profiles
      };
    }
    const sorted = profiles
      .slice()
      .sort((a, b) => b.profile.top2Share - a.profile.top2Share || b.profile.leaderAgf - a.profile.leaderAgf);
    const requested = Array(6).fill(0);
    sorted.forEach((entry, rank) => { requested[entry.index] = SIX_PATTERN[rank]; });
    const counts = requested.map((count, index) => Math.min(count, profiles[index].profile.field));
    if (counts.some((count) => count < 1)) {
      return {
        verdict: "skip",
        mode: "6/6",
        reason: "En az bir ayakta seçilecek at yok.",
        profiles
      };
    }
    const columns = counts.reduce((product, count) => product * count, 1);
    return {
      verdict: "play",
      mode: "6/6",
      reason: "Market sırası; en güvenli iki ayağa 2, orta iki ayağa 3, geniş iki ayağa 4 at.",
      legs: profiles.map((entry, index) => ({
        no: entry.profile.no,
        picks: counts[index],
        requested: requested[index],
        top2Share: entry.profile.top2Share,
        field: entry.profile.field,
        type: entry.profile.type
      })),
      columns,
      cost: columns * unitPrice(options),
      unit: unitPrice(options),
      capped: counts.some((count, index) => count < requested[index])
    };
  }

  function resolveTakeout() {
    const poolValue = typeof globalThis !== "undefined" ? globalThis.RacePoolValue : null;
    const value = Number(poolValue && poolValue.STAKE_TAKEOUT);
    return Number.isFinite(value) && value > 0 && value < 1 ? value : null;
  }

  // A coupon returns (1 - takeout) x cost in the long run unless a carryover makes the pool
  // positive, so the coverage verdict must never be read as a profit verdict.
  function expectedEconomics(plan, options = {}) {
    const cost = Number(plan && plan.cost);
    if (!Number.isFinite(cost) || cost <= 0) return null;
    const supplied = Number(options.expectedReturn);
    if (Number.isFinite(supplied) && supplied >= 0) {
      return {
        cost,
        expectedReturn: supplied,
        difference: supplied - cost,
        positive: supplied >= cost,
        retained: supplied / cost,
        source: options.source || "pool"
      };
    }
    const takeout = resolveTakeout();
    if (takeout === null) return null;
    const retained = 1 - takeout;
    return {
      cost,
      expectedReturn: cost * retained,
      difference: cost * retained - cost,
      positive: false,
      retained,
      source: "structural"
    };
  }

  function formatEconomics(economics) {
    if (!economics) return "";
    const difference = economics.difference;
    const sign = difference >= 0 ? "+" : "−";
    const label = economics.positive ? "kazanç" : "kayıp";
    const retained = Math.round(economics.retained * 1000) / 10;
    const source = economics.source === "structural" ? ` · devirsiz havuzda maliyetin %${retained}'i döner` : "";
    return `beklenen getiri ${economics.expectedReturn.toFixed(2)} TL · ${label} ${sign}${Math.abs(difference).toFixed(2)} TL${source}`;
  }

  function buildDecision(legs, options = {}) {
    const small = planSmallKurgu(legs, options);
    const six = planSixLeg(legs, options);
    const recommended = { ...small, economics: expectedEconomics(small, options) };
    // The default decision is the small kurgu. A 6/6 plan is offered separately and never
    // replaces a "skip" verdict: a wide pool must not silently become a 720 TL ticket.
    return {
      small: recommended,
      six,
      sixEligible: six.verdict === "play",
      recommended
    };
  }

  function formatDecision(decision) {
    const plan = decision?.recommended || decision?.small || decision?.six;
    if (!plan) return "Karar üretilemedi.";
    if (plan.verdict === "skip") return `GEÇ · ${plan.reason}`;
    const legs = plan.legs.map((leg) => `#${leg.no} (${leg.picks} at)`).join(" · ");
    const lines = [
      `OYNA · ${plan.mode}${plan.capped ? " · kapsama kısıtlı" : ""}`,
      `${legs}`,
      `${plan.columns} kolon · ${plan.cost.toFixed(2)} TL`,
      plan.reason
    ];
    const economics = formatEconomics(plan.economics);
    if (economics) lines.push(economics);
    return lines.join("\n");
  }

  return {
    SAFE_SHARE,
    SAFE_FIELD,
    EXCLUDED_TYPES,
    SIX_PATTERN,
    legProfile,
    isSafeLeg,
    planSmallKurgu,
    planSixLeg,
    buildDecision,
    formatDecision,
    expectedEconomics,
    formatEconomics
  };
});
