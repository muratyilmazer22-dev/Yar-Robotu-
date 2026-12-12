(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FormulaLab = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function deVig(odds) {
    const inv = odds.map((value) => (Number(value) > 0 ? 1 / Number(value) : 0));
    const sum = inv.reduce((acc, value) => acc + value, 0);
    return inv.map((value) => (sum > 0 ? value / sum : 0));
  }

  function agfProbabilities(agf) {
    const values = agf.map((value) => (Number(value) > 0 ? Number(value) : 0));
    const sum = values.reduce((acc, value) => acc + value, 0);
    return values.map((value) => (sum > 0 ? value / sum : 0));
  }

  function marketProbabilities(odds, agf) {
    const oddsProb = deVig(odds);
    const agfProb = agfProbabilities(agf);
    return oddsProb.map((value, index) => {
      if (value > 0 && agfProb[index] > 0) return 0.55 * value + 0.45 * agfProb[index];
      return value || agfProb[index];
    });
  }

  function benter(modelProb, marketProb, beta) {
    const requested = Number(beta);
    const weight = Number.isFinite(requested) ? Math.max(0, Math.min(1, requested)) : 0.9;
    const model = modelProb.map((value) => (Number(value) > 0 ? Number(value) : 0));
    const market = marketProb.map((value) => (Number(value) > 0 ? Number(value) : 0));
    const modelSum = model.reduce((acc, value) => acc + value, 0);
    const marketSum = market.reduce((acc, value) => acc + value, 0);
    // A bulletin pasted before the AGF/odds are published has no market reading. Blending against
    // an empty market would zero every probability, so fall back to the model in that case.
    if (!(marketSum > 0)) {
      return model.map((value) => (modelSum > 0 ? value / modelSum : model.length ? 1 / model.length : 0));
    }
    if (!(modelSum > 0)) return market.map((value) => value / marketSum);
    const raw = model.map((value, index) => (value && market[index]
      ? Math.exp((1 - weight) * Math.log(value) + weight * Math.log(market[index]))
      : 0));
    const sum = raw.reduce((acc, value) => acc + value, 0);
    return raw.map((value) => (sum > 0 ? value / sum : 0));
  }

  function kelly(probability, fairOdds, fraction) {
    const p = Number(probability);
    const odds = Number(fairOdds);
    const c = Number(fraction);
    if (!(p > 0 && p < 1 && odds > 1 && c > 0)) return null;
    const b = odds - 1;
    return c * ((b * p) - (1 - p)) / b;
  }

  function parseTime(value) {
    const text = String(value || '').trim().replace(',', '.');
    if (!text) return null;
    const match = text.match(/^(\d+)[:.](\d{1,2})[.](\d{1,2})$/);
    if (match) return Number(match[1]) * 60 + Number(match[2]) + Number(match[3]) / 100;
    const seconds = Number(text);
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  }

  function beyer(bestTime, weight, distance, par, weightCoefficient) {
    const time = Number(bestTime);
    const kg = Number(weight);
    const metres = Number(distance);
    const parTime = Number(par);
    const k = Number(weightCoefficient);
    if (!(time > 0 && kg > 0 && metres > 0 && parTime > 0)) return null;
    const factor = metres <= 1400 ? 16 : metres <= 1800 ? 13 : 10;
    const adjusted = time - (kg - 55) * k * (metres / 1600);
    return 100 - (adjusted - parTime) * factor;
  }

  function softmax(scores, temperature = 10) {
    const values = scores.map((value) => (Number.isFinite(Number(value)) ? Number(value) : 0));
    if (!values.length) return [];
    const scale = Number(temperature) > 0 ? Number(temperature) : 10;
    const max = Math.max(...values);
    const raw = values.map((value) => Math.exp((value - max) / scale));
    const sum = raw.reduce((acc, value) => acc + value, 0);
    return raw.map((value) => (sum > 0 ? value / sum : 0));
  }

  function runKey(date, city, raceNo) {
    const day = String(date || '').slice(0, 10);
    const venue = String(city || '').trim().toLocaleUpperCase('tr-TR');
    const race = Number(raceNo);
    if (!day || !Number.isSafeInteger(race) || race < 1) return '';
    return `${day}|${venue}|${race}`;
  }

  function pickValue(row) {
    const value = Number(row?.benter ?? row?.blended);
    return Number.isFinite(value) ? value : 0;
  }

  function topPicks(rows, limit = 3) {
    const size = Number(limit) > 0 ? Math.floor(Number(limit)) : 3;
    return (Array.isArray(rows) ? rows : [])
      .filter((row) => row && Number.isFinite(Number(row.number)))
      .slice()
      .sort((left, right) => pickValue(right) - pickValue(left))
      .slice(0, size)
      .map((row) => ({ number: Number(row.number), name: String(row.name || ''), benter: pickValue(row) }));
  }

  function evaluateRun(run, winnerNumber, at) {
    const winner = Number(winnerNumber);
    const picks = Array.isArray(run?.picks) ? run.picks : [];
    if (!run || !Number.isSafeInteger(winner) || winner < 1 || !picks.length) return null;
    const numbers = picks.map((pick) => Number(pick.number));
    return {
      evaluated: true,
      winnerNumber: winner,
      top1Hit: numbers[0] === winner,
      top3Hit: numbers.slice(0, 3).includes(winner),
      evaluatedAt: String(at || new Date().toISOString())
    };
  }

  function summarizeRuns(runs) {
    const list = Array.isArray(runs) ? runs : [];
    const evaluated = list.filter((run) => run && run.evaluated === true);
    return {
      total: list.length,
      evaluated: evaluated.length,
      top1Hits: evaluated.filter((run) => run.top1Hit === true).length,
      top3Hits: evaluated.filter((run) => run.top3Hit === true).length
    };
  }

  return { deVig, agfProbabilities, marketProbabilities, benter, kelly, parseTime, beyer, softmax, runKey, topPicks, evaluateRun, summarizeRuns };
});
