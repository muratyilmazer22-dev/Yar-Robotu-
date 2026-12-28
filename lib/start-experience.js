(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./form-parser'));
  else root.RaceStartExperience = factory(root.RaceFormParser);
})(typeof globalThis === 'undefined' ? this : globalThis, function (formParser) {
  // TJK prints the last (up to) six finishing positions in "Son 6 Y.". A horse with fewer than six
  // digits has run exactly that many races, so the digit count is its career start count; six digits
  // only means "six or more". A horse with two or fewer starts is running its 1st, 2nd or 3rd race,
  // where no past form exists and the result is the least predictable.
  //
  // TEK SAYAÇ: "0" hanesi 10. ve sonrası bitiriştir (kanıt: lib/form-parser.js), yani bir starttır.
  // `"000000"` formlu at debut DEĞİL, en az altı kez koşup hep geride kalmış attır.
  //   actualStarts()  → etiket, tablo ve kupon risk notu (gerçek start sayısı)
  //   careerStarts()  → puan girdisi; lib/form-parser.js'teki puan yolunu izler
  // Sistemdeki tek uygulama burasıdır: `lib/intelligence/start-class.js` ve
  // `lib/intelligence/foreignRaceAnalyzer.js` aynı fonksiyonu çağırır (çift sayaç yok).
  const MAX_TRACKED = 6;
  const LOW_START_LIMIT = 2;

  const EVIDENCE_NOTE = "Arşivde az startlı atlar AGF'nin fiyatladığı oranda kazanıyor (0,98–1,08x); bu bir puan bonusu değil, kapsam bilgisidir.";

  // Number(null) is 0, so a missing AGF must be filtered before coercion or a horse without any
  // market data would be reported as "AGF %0".
  function toAgf(value) {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  // Hücre doluysa start bilgisi BİLİNİR.
  const counter = (count) => (form) => {
    const text = String(form ?? "").trim();
    if (!text) return { starts: 0, capped: false, known: false };
    const starts = count(text);
    return { starts, capped: starts >= MAX_TRACKED, known: true };
  };
  const actualStarts = counter((text) => formParser.actualStarts(text));
  const careerStarts = counter((text) => formParser.startCount(text));

  function describe(starts) {
    const count = Number(starts);
    if (!Number.isFinite(count) || count < 0) return { key: "unknown", label: "Start bilinmiyor", low: false };
    if (count === 0) return { key: "debut", label: "İlk start", low: true };
    if (count === 1) return { key: "second", label: "2. start", low: true };
    if (count === 2) return { key: "third", label: "3. start", low: true };
    if (count === 3) return { key: "fourth", label: "4. start", low: false };
    if (count <= 5) return { key: "developing", label: `${count + 1}. start`, low: false };
    return { key: "experienced", label: "6+ start", low: false };
  }

  function horseExperience(horse) {
    const { starts, capped, known } = actualStarts(horse?.form);
    const info = describe(starts);
    if (!known) return { starts: 0, capped: false, known: false, ...info, label: "İlk start · form yok", low: true };
    return { starts, capped, known: true, ...info };
  }

  function summarizeHorses(horses) {
    const list = Array.isArray(horses) ? horses : [];
    const entries = list.map((horse, index) => ({
      number: horse?.number ?? horse?.horseNumber ?? horse?.no ?? null,
      name: horse?.name || "",
      agf: toAgf(horse?.agf),
      rank: Number(horse?.rank) || index + 1,
      ...horseExperience(horse)
    }));
    const known = entries.filter((entry) => entry.known);
    if (!known.length) return { available: false, fieldSize: entries.length, totalLow: 0, unknown: entries.length, unknownHorses: [], low: [] };
    const low = entries.filter((entry) => entry.known && entry.starts <= LOW_START_LIMIT).sort((a, b) => a.rank - b.rank);
    return {
      available: true,
      fieldSize: entries.length,
      totalLow: low.length,
      unknown: entries.length - known.length,
      unknownHorses: entries.filter((entry) => !entry.known).sort((a, b) => a.rank - b.rank),
      low
    };
  }

  function couponRisk(coupon, unit) {
    const picks = Array.isArray(coupon?.picks) ? coupon.picks : [];
    const columns = Number(coupon?.columns);
    // The coupon card keeps the per-leg counts on the picks; a plan object may also carry them.
    const counts = Array.isArray(coupon?.counts) && coupon.counts.length === picks.length
      ? coupon.counts.map((value) => Number(value) || 0)
      : picks.map((pick) => Number(pick?.count) || 0);
    if (picks.length !== 6 || counts.length !== 6 || !(columns > 0)) return null;
    const price = Number.isFinite(Number(unit)) && Number(unit) > 0 ? Number(unit) : Number(coupon?.total) / columns;
    if (!(price > 0)) return null;
    const legs = picks.map((pick, index) => {
      const count = counts[index];
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const low = [];
      ranked.forEach((selection, position) => {
        const experience = horseExperience(selection);
        if (!experience.known || experience.starts > LOW_START_LIMIT) return;
        low.push({
          number: selection?.number ?? null,
          name: selection?.name || "",
          starts: experience.starts,
          label: experience.label,
          agf: toAgf(selection?.agf),
          rank: position + 1,
          covered: position < count
        });
      });
      return { no: pick?.no ?? null, count, fieldSize: ranked.length, low, uncovered: low.filter((entry) => !entry.covered) };
    });
    const all = legs.flatMap((leg) => leg.low);
    // Most likely to matter first: the uncovered low-start horses are ordered by AGF (market support)
    // and then by their position, so a 6% horse is named before a 1% footnote.
    const uncovered = legs
      .flatMap((leg) => leg.uncovered.map((entry) => ({ ...entry, legNo: leg.no })))
      .sort((a, b) => (Number(b.agf) || 0) - (Number(a.agf) || 0) || a.rank - b.rank);
    // Widening is only suggested for a horse that can plausibly win: model/coupon rank within the
    // first five and AGF at least 8%. A 1% horse at rank 10 is a variance footnote, not a reason to
    // triple the ticket, so it stays in the list without a cost recommendation.
    const WIDEN_MAX_RANK = 5;
    const WIDEN_MIN_AGF = 8;
    let widen = null;
    for (const entry of uncovered) {
      if (entry.rank > WIDEN_MAX_RANK) continue;
      if (!(Number(entry.agf) >= WIDEN_MIN_AGF)) continue;
      const leg = legs.find((candidate) => candidate.no === entry.legNo);
      if (!leg || !(leg.count > 0)) continue;
      const nextColumns = Math.round((columns / leg.count) * entry.rank);
      if (!(nextColumns > columns)) continue;
      const total = nextColumns * price;
      if (!widen || entry.agf > widen.horse.agf || (entry.agf === widen.horse.agf && total < widen.total)) {
        widen = { legNo: entry.legNo, horse: entry, needPicks: entry.rank, columns: nextColumns, total };
      }
    }
    const highestUncoveredAgf = uncovered.reduce((best, entry) => (Number.isFinite(entry.agf) && entry.agf > best ? entry.agf : best), 0);
    return {
      legs,
      totalLow: all.length,
      coveredLow: all.filter((entry) => entry.covered).length,
      uncoveredCount: uncovered.length,
      uncovered,
      highestUncoveredAgf: uncovered.length ? highestUncoveredAgf : null,
      widen
    };
  }

  function riskLabel(coupon, unit, formatAgf) {
    const risk = couponRisk(coupon, unit);
    if (!risk || !risk.totalLow) return "";
    const agfOf = (entry) => (typeof formatAgf === "function" ? formatAgf(entry.agf) : `%${entry.agf}`);
    const parts = [`Az startlı at (2 start ve altı, yani 1.-3. yarışı): ${risk.totalLow}`, `kupon kapsamı ${risk.coveredLow}/${risk.totalLow}`];
    if (risk.uncoveredCount) {
      const list = risk.uncovered
        .slice(0, 3)
        .map((entry) => `${entry.legNo}. ayak #${entry.number ?? "?"} ${entry.name || "isimsiz at"} (${entry.label}, ${entry.agf === null ? "AGF yok" : `AGF ${agfOf(entry)}`}, sıra ${entry.rank})`)
        .join(" · ");
      parts.push(`Kapsanmayan: ${list}`);
      if (risk.widen) {
        parts.push(`en yakınını kapsamak için ${risk.widen.legNo}. ayağı ${risk.widen.needPicks} at yapmak ${risk.widen.columns} kolon / ${risk.widen.total.toFixed(2)} TL`);
      } else {
        const top = Number(risk.highestUncoveredAgf);
        parts.push(Number.isFinite(top) && top > 0
          ? `kapsanmayanların en yüksek AGF'si ${agfOf({ agf: top })}; kapsamak için bütçeyi katlamak gerekir, bu yüzden ek at önerilmiyor`
          : "kapsanmayanların AGF'si yok; ek at önerilmiyor");
      }
    }
    return `${parts.join(" · ")}. ${EVIDENCE_NOTE}`;
  }

  return { MAX_TRACKED, LOW_START_LIMIT, EVIDENCE_NOTE, toAgf, actualStarts, careerStarts, describe, horseExperience, summarizeHorses, couponRisk, riskLabel };
});
