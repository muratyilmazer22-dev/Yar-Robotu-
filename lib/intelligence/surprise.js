(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./support'));
  else root.RaceIntelSurprise = factory(root.RaceIntelSupport);
})(typeof globalThis === 'undefined' ? this : globalThis, function (support) {
  const REASONS = {
    bestTime: { weight: 3, label: 'en iyi derece gruba yakın/üstün' },
    classHistory: { weight: 2, label: 'sınıf geçmişi güçlü' },
    pedigree: { weight: 2, label: 'kan hattı pist/mesafe uyumu güçlü' },
    s20: { weight: 1.5, label: 's20 hazırlık puanı sahanın üst çeyreğinde' },
    kgs: { weight: 1.5, label: 'uzun aradan yüksek hazırlıkla dönüş' },
    tack: { weight: 1.5, label: 'yeni takı' },
    coupling: { weight: 2, label: 'gizli ekip bağı + iç kulvar' },
    draw: { weight: 1, label: 'iç kulvar avantajı' },
    jockey: { weight: 1, label: 'jokey arşiv performansı güçlü' },
    trainer: { weight: 1, label: 'antrenör arşiv performansı güçlü' }
  };
  const MAX_REASONS = 12;

  function horseNumber(value) {
    const number = Number(value?.horseNumber ?? value?.number ?? value?.no);
    return Number.isFinite(number) && number > 0 ? number : null;
  }

  // Sürpriz yalnızca piyasanın gözden kaçırdığı, gerçek gerekçesi olan at için üretilir.
  // AGF %5-15 (veya AGF yoksa oran >= 8) dışındaki atlar taranmaz; gerekçe yoksa aday da yoktur.
  function candidates(race, ranked, context) {
    const horses = Array.isArray(race?.horses) ? race.horses.filter((horse) => horse && !horse.scratched) : [];
    if (!horses.length) return [];
    const units = new Map();
    for (const unit of Array.isArray(ranked) ? ranked : []) {
      const number = horseNumber(unit);
      if (number) units.set(number, unit);
    }
    const featuresOf = (horse) => {
      const unit = units.get(horseNumber(horse));
      return unit?.features || horse?.features || {};
    };
    const s20Field = support.fieldValueStats(horses, 's20');
    const bestValues = horses.map((horse) => Number(featuresOf(horse).bestTimeFit)).filter((value) => Number.isFinite(value));
    const bestUpper = support.percentile(bestValues, 0.75);
    const fieldSize = horses.length;
    const distance = Number(context?.distance) || Number(race?.distance) || 0;
    const short = distance >= 1000 && distance <= 1400;
    const couplingGroups = Array.isArray(context?.coupling) ? context.coupling : [];
    const draws = Array.isArray(context?.draws) ? context.draws : [];
    const result = [];
    for (const horse of horses) {
      const unit = units.get(horseNumber(horse));
      const agf = support.numeric(unit?.agf ?? horse?.agf);
      const odds = support.numeric(unit?.odds ?? horse?.odds);
      const inPool = (agf !== null && agf >= 5 && agf <= 15)
        || (agf === null && odds !== null && odds >= 8);
      if (!inPool) continue;
      const features = featuresOf(horse);
      const reasons = [];
      const best = Number(features.bestTimeFit);
      if (Number.isFinite(best) && best >= 70 && (!Number.isFinite(bestUpper) || best >= bestUpper)) reasons.push({ key: 'bestTime' });
      const classHistory = Number(features.classHistory);
      if (Number.isFinite(classHistory) && classHistory >= 65) reasons.push({ key: 'classHistory' });
      const pedigree = Number(features.pedigree ?? context?.pedigreeByNumber?.get(horseNumber(horse)));
      if (Number.isFinite(pedigree) && pedigree >= 65) reasons.push({ key: 'pedigree' });
      const s20 = support.numeric(horse?.s20);
      const s20Upper = Number(s20Field.upper);
      if (Number.isFinite(s20) && Number.isFinite(s20Upper) && s20 >= s20Upper && s20Field.count >= 4) reasons.push({ key: 's20' });
      const kgs = support.numeric(horse?.daysSinceLastRace);
      const s20Median = Number(s20Field.median);
      if (Number.isFinite(kgs) && kgs >= 60 && Number.isFinite(s20) && Number.isFinite(s20Median) && s20 >= s20Median) reasons.push({ key: 'kgs' });
      const newTack = context?.newTackByNumber?.get?.(horseNumber(horse));
      if (Array.isArray(newTack) && newTack.length) reasons.push({ key: 'tack', detail: newTack.join(', ') });
      const draw = draws.find((entry) => entry.number === horseNumber(horse));
      const inside = draw && Number(draw.start) >= 1 && Number(draw.start) <= 3;
      const coupled = couplingGroups.some((group) => (group.horses || []).some((member) => member.number === horseNumber(horse)));
      if (coupled && inside) reasons.push({ key: 'coupling' });
      if (short && fieldSize >= 10 && inside) reasons.push({ key: 'draw' });
      const jockeyScore = Number(context?.jockeyScores?.get?.(horseNumber(horse)));
      if (Number.isFinite(jockeyScore) && jockeyScore >= 60) reasons.push({ key: 'jockey' });
      const trainerScore = Number(context?.trainerScores?.get?.(horseNumber(horse)));
      if (Number.isFinite(trainerScore) && trainerScore >= 60) reasons.push({ key: 'trainer' });
      if (!reasons.length) continue;
      const score = reasons.reduce((sum, reason) => sum + (REASONS[reason.key]?.weight || 0), 0);
      if (score < 2) continue;
      const strength = Math.min(100, Math.round((score / MAX_REASONS) * 100));
      result.push({
        number: horseNumber(horse),
        name: String(horse?.name || ''),
        agf,
        odds,
        score: support.round1(score),
        strength,
        coefficient: support.round1(1 + strength / 200),
        reasons: reasons.map((reason) => ({ key: reason.key, label: REASONS[reason.key].label, detail: reason.detail || '' }))
      });
    }
    return result
      .sort((a, b) => b.score - a.score || (Number(a.agf) || 99) - (Number(b.agf) || 99))
      .slice(0, 2);
  }

  return { REASONS, candidates };
});
