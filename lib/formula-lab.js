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
    const weight = Math.max(0, Math.min(1, Number(beta)));
    const raw = modelProb.map((value, index) => {
      const model = Number(value) > 0 ? Number(value) : 0;
      const market = Number(marketProb[index]) > 0 ? Number(marketProb[index]) : 0;
      if (!model || !market) return 0;
      return Math.exp((1 - weight) * Math.log(model) + weight * Math.log(market));
    });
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

  return { deVig, agfProbabilities, marketProbabilities, benter, kelly, parseTime, beyer, softmax };
});
