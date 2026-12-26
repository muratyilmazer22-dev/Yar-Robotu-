// v335.0 — SEC SEÇİM KATMANI (kör test kanıtına dayalı, yalnız SEÇİM; şekil çekirdeğin).
//
// Kör test (1.349 koşu / 290 altılı penceresi) bulguları:
//   • Şekil önerisi (ayak başına at sayısı) 6/6'yı yarıya indirdi → ŞEKİL DEĞİŞTİRMEK YASAK.
//   • AGF 3-4. sıradan "gizli piyasa" terfisi tabanın ~1,5 katı kazandı (n=27).
//   • 5.+ sıradan terfi isabeti düşürdü → yasak.
//   • AGF 1. sıra "şişkin AGF" atları %7,7 kazandı (taban %29,7) → banko olmamalı.
//
// Bu modül kuponun ayak dağılımını (count/kolon/bütçe) ASLA değiştirmez; yalnız seçilen
// atların yerini değiştirir. Girdi mutasyona uğramaz; DOM/ağ/depolama/saat/rastgelelik yok.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceContextSelection = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'coupon-context-selection-1.0.0';
  const THRESHOLDS = {
    PROMOTE_MIN_AGF_RANK: 3,
    PROMOTE_MAX_AGF_RANK: 4,
    DEMOTE_REQUIRES_RUNNER_UP: true
  };

  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function horseNumber(unit) {
    return num(unit && (unit.number ?? unit.no ?? unit.horseNumber));
  }

  function unitNumbers(unit) {
    const numbers = [];
    const primary = horseNumber(unit);
    if (primary !== null && primary > 0) numbers.push(primary);
    for (const member of (Array.isArray(unit && unit.members) ? unit.members : [])) {
      const number = horseNumber(member);
      if (number !== null && number > 0 && !numbers.includes(number)) numbers.push(number);
    }
    return numbers;
  }

  function agfOf(unit) {
    return num(unit && unit.agf) ?? 0;
  }

  // AGF sırası: paya göre azalan; eşitlikte at numarası (deterministik).
  function agfRanks(ranked) {
    const sorted = [...ranked].sort((left, right) => (agfOf(right) - agfOf(left)) || ((horseNumber(left) ?? 0) - (horseNumber(right) ?? 0)));
    const ranks = new Map();
    sorted.forEach((unit, index) => {
      const number = horseNumber(unit);
      if (number !== null) ranks.set(number, index + 1);
    });
    return ranks;
  }

  function signalNumbers(report, id) {
    const signal = (Array.isArray(report && report.signals) ? report.signals : []).find((item) => item.id === id);
    return signal ? signal.numbers.map(Number).filter((number) => Number.isFinite(number) && number > 0) : [];
  }

  function findUnitIndex(ranked, number) {
    return ranked.findIndex((unit) => unitNumbers(unit).includes(Number(number)));
  }

  function describe(units) {
    const numbers = units.flatMap((unit) => unitNumbers(unit));
    return numbers.length ? `#${numbers.join('+#')}` : '—';
  }

  // Ana giriş: { picks, reports, budget, unit } → { picks, counts, columns, total, moves, applied }
  function apply(input) {
    const source = input && typeof input === 'object' ? input : {};
    const picks = Array.isArray(source.picks) ? source.picks : [];
    const reports = Array.isArray(source.reports) ? source.reports : [];
    const unit = num(source.unit) ?? 0;
    const budget = num(source.budget) ?? 0;
    const moves = { promotions: [], demotions: [], warnings: [] };
    if (!picks.length) return { ok: false, reason: 'empty', picks: [], counts: [], columns: 0, total: 0, moves, applied: false };

    const nextPicks = picks.map((pick) => {
      const ranked = Array.isArray(pick && pick.ranked) ? pick.ranked : [];
      const count = Math.max(0, Math.min(Number(pick && pick.count) || 0, ranked.length));
      return { ...pick, ranked, count, rankedSelected: ranked.slice(0, count) };
    });

    nextPicks.forEach((pick, legIndex) => {
      const report = reports[legIndex] || null;
      if (!report || !pick.ranked.length || pick.count < 1) return;
      const ranks = agfRanks(pick.ranked);
      const selected = pick.rankedSelected.slice();
      const selectedNumbers = new Set(selected.flatMap((unitHorse) => unitNumbers(unitHorse)));
      const inflated = new Set(signalNumbers(report, 'agf_inflated'));
      const underpriced = signalNumbers(report, 'market_underpriced');

      // KURAL A — yalnız AGF 3-4. sıradan "gizli piyasa" terfisi (son slot).
      // KURAL B — AGF 5+ kesinlikle terfi etmez (aşağıdaki filtre bunu yapısal olarak engeller).
      if (pick.count >= 2) {
        const candidateNumber = underpriced.find((number) => {
          const rank = ranks.get(Number(number));
          if (!rank) return false;
          if (rank < THRESHOLDS.PROMOTE_MIN_AGF_RANK || rank > THRESHOLDS.PROMOTE_MAX_AGF_RANK) return false;
          return !selectedNumbers.has(Number(number));
        });
        if (candidateNumber !== undefined) {
          const indexOf = findUnitIndex(pick.ranked, candidateNumber);
          if (indexOf >= 0 && indexOf >= pick.count) {
            const dropped = selected[selected.length - 1];
            // Eküri (çok atlı tek birim) tek ata devredilmez: aynı kolonda daha çok at kapsıyorken
            // terfi gerçek kapsamı DÜŞÜRÜR. Terfi yalnız tek atlı son slotta yapılır.
            if (unitNumbers(dropped).length > 1) return;
            selected[selected.length - 1] = pick.ranked[indexOf];
            moves.promotions.push({
              leg: legIndex + 1,
              number: Number(candidateNumber),
              agfRank: ranks.get(Number(candidateNumber)),
              replaced: unitNumbers(dropped)
            });
          }
        }
      }

      // KURAL C — AGF 1. sıra "şişkin AGF": banko olamaz, çoklu ayakta önceliği düşer.
      const agfLeaderUnit = pick.ranked.find((unitHorse) => ranks.get(horseNumber(unitHorse)) === 1) || null;
      const leaderNumber = horseNumber(agfLeaderUnit);
      const leaderInflated = leaderNumber !== null && inflated.has(leaderNumber);
      if (leaderInflated) {
        const leaderSelectedIndex = selected.findIndex((unitHorse) => unitNumbers(unitHorse).includes(leaderNumber));
        if (pick.count >= 2 && leaderSelectedIndex >= 0) {
          // Önceliği düşür: seçili kümenin sonuna taşı (kapsam/kolon değişmez).
          const [leader] = selected.splice(leaderSelectedIndex, 1);
          selected.push(leader);
          moves.demotions.push({ leg: legIndex + 1, number: leaderNumber, mode: 'priority', reason: 'şişkin AGF' });
        } else if (pick.count === 1 && leaderSelectedIndex === 0) {
          const runnerUp = pick.ranked.find((unitHorse, index) => {
            if (index === 0) return false;
            const number = horseNumber(unitHorse);
            return number !== null && !inflated.has(number) && ranks.get(number) === 2;
          });
          if (runnerUp) {
            selected[0] = runnerUp;
            moves.demotions.push({ leg: legIndex + 1, number: leaderNumber, replacement: horseNumber(runnerUp), mode: 'single-swap', reason: 'şişkin AGF banko yapılmaz' });
          } else {
            moves.warnings.push({ leg: legIndex + 1, number: leaderNumber, reason: 'şişkin AGF tek at kaldı; ikinci aday yok' });
          }
        }
      }

      pick.rankedSelected = selected;
    });

    // Şekil kilidi: sayaçlar ve kolon sayısı çekirdeğin verdiğiyle BİREBİR aynı olmalı.
    const counts = picks.map((pick, index) => Math.max(0, Math.min(Number(pick && pick.count) || 0, (nextPicks[index].ranked || []).length)));
    const columns = counts.reduce((product, value) => product * value, 1);
    const total = Math.round(columns * unit * 100) / 100;
    const changed = nextPicks.some((pick, index) => {
      const before = picks[index].ranked.slice(0, counts[index]).map((unitHorse) => unitNumbers(unitHorse).join('+')).join('|');
      const after = pick.rankedSelected.map((unitHorse) => unitNumbers(unitHorse).join('+')).join('|');
      return before !== after;
    });
    // Bütçe güvenliği: seçim değişikliği bütçeyi aşıyorsa dokunma.
    if (budget > 0 && total > budget + 1e-9) {
      return { ok: false, reason: 'budget', picks: picks.map((pick) => ({ ...pick })), counts: picks.map((pick) => Number(pick.count) || 0), columns, total, moves: { promotions: [], demotions: [], warnings: [] }, applied: false };
    }
    const finalized = nextPicks.map((pick) => {
      const ranked = pick.ranked;
      const count = pick.count;
      const selected = pick.rankedSelected;
      const rest = ranked.filter((unitHorse) => !selected.includes(unitHorse));
      return { ...pick, ranked: [...selected, ...rest], rankedSelected: selected, count };
    });
    return { ok: true, reason: null, picks: finalized, counts, columns, total, moves, applied: changed, version: VERSION };
  }

  // CANLI YOL (v348): seçimi değiştirmez, ayak başına bütçeden bağımsız ipucu verir.
  //   underpriced: AGF 3-4. sıradaki "gizli piyasa" adayı → 4. seçimden itibaren sıraya girer.
  //   inflated: AGF lideri "şişkin" ise at numarası → o ayak tek ata indirilmez.
  function hints(picks, reports) {
    return (Array.isArray(picks) ? picks : []).map((pick, index) => {
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const ranks = agfRanks(ranked);
      const underpriced = signalNumbers(reports?.[index], 'market_underpriced').find((number) => {
        const rank = ranks.get(number);
        return rank >= THRESHOLDS.PROMOTE_MIN_AGF_RANK && rank <= THRESHOLDS.PROMOTE_MAX_AGF_RANK;
      });
      const inflated = signalNumbers(reports?.[index], 'agf_inflated').find((number) => ranks.get(number) === 1);
      return { ...(underpriced === undefined ? {} : { underpriced }), ...(inflated === undefined ? {} : { inflated }) };
    });
  }

  function summarize(result) {
    if (!result || !result.ok) return '';
    const parts = [];
    for (const move of result.moves.promotions) parts.push(`${move.leg}. ayak: AGF ${move.agfRank}. sıradan kupona terfi edilen gizli piyasa adayı #${move.number} (yerine #${move.replaced.join('+#')})`);
    for (const move of result.moves.demotions) {
      parts.push(move.mode === 'single-swap'
        ? `${move.leg}. ayak: şüpheli favori #${move.number} banko yapılmadı, yerine #${move.replacement}`
        : `${move.leg}. ayak: şişkin AGF #${move.number} önceliği düşürüldü`);
    }
    for (const warning of result.moves.warnings) parts.push(`${warning.leg}. ayak: ${warning.reason} (#${warning.number})`);
    return parts.join(' · ');
  }

  return { VERSION, THRESHOLDS, apply, hints, summarize, agfRanks, unitNumbers };
});
