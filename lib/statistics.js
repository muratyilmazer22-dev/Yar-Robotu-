// Tek kaynak: eşleştirilmiş tek yönlü kesin binom (McNemar'ın kesin hâli).
// Terfi kapısı (automatic-learning) ve walk-forward raporu (advanced-model-evaluation)
// aynı testi kullanır; "kötüleşmeme" beceri kanıtı sayılmaz.

function pairedSkillPValue(candidateOutcomes, baselineOutcomes) {
  if (!Array.isArray(candidateOutcomes) || !Array.isArray(baselineOutcomes)) return 1;
  if (candidateOutcomes.length !== baselineOutcomes.length) return 1;
  let better = 0;
  let worse = 0;
  for (let index = 0; index < candidateOutcomes.length; index += 1) {
    if (candidateOutcomes[index] && !baselineOutcomes[index]) better += 1;
    else if (!candidateOutcomes[index] && baselineOutcomes[index]) worse += 1;
  }
  const total = better + worse;
  if (!total) return 1;
  // Tek yönlü p = P(X >= better): yalnız adayın bildiği yarışların bu kadarı şansla da olabilir mi?
  let tail = 0;
  for (let index = better; index <= total; index += 1) {
    let coefficient = 1;
    for (let step = 0; step < index; step += 1) coefficient = (coefficient * (total - step)) / (step + 1);
    tail += coefficient * Math.pow(0.5, total);
  }
  return Math.min(1, tail);
}

module.exports = { pairedSkillPValue };
