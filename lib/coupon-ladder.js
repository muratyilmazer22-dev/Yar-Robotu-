// Bütçe merdiveni (v348) — canlı kuponun TEK sayaç kararı.
//
// Kartın genişleme sırası bütçeden BAĞIMSIZ bir kez kurulur; bütçe yalnız bu sıranın nereye
// kadar gidileceğini belirler. Büyük bütçenin kuponu bu yüzden küçük bütçenin kuponunu her
// zaman içerir: bütçe artınca hiçbir at düşmez (KURAL A), 20 TL'den 5.000 TL ve üstüne kadar.
//   1. Tek at yasağı olan ayaklar 2 ata çıkar (KURAL B). Bütçe buraya yetmiyorsa "ekonomik".
//   2. Koruma tabanları (model 2. atı, 1900 m kum HP lideri, Maiden 3 seçim ...).
//   3. Kilitli dağıtıcının adım listesi (lib/column-allocation.js) — değişmedi.
//   4. Üst sınırlı ayaklar (banko vb.) dahil kalan bütün atlar; yüksek bütçe kuponsuz kalmaz.
// "Bütçeyi tam doldur" 3. ve 4. basamağın yerine en yüksek kapsam/kolon verimli adımı seçer;
// o da sabit bir sıradır, yani KURAL A bu modda da geçerlidir.
//
// Ayak içi sıra da bütçeden bağımsızdır: ilk üç at modelindir; özel adaylar (gizli piyasa,
// gizli form, form ve sürpriz wildcard) 4. sıradan itibaren girer.
// Saf modül: DOM / ağ / saat / rastgelelik yok; girdi seçimleri değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./coupon-protection'), require('./column-allocation'), require('./rest-policy'));
  } else {
    root.RaceCouponLadder = factory(root.RaceCouponProtection, root.RaceColumnAllocation, root.RaceRestPolicy);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (protection, allocation, restPolicy) {
  const VERSION = 'coupon-ladder-1.0.0';
  // Özel adayların ilk yeri (0 tabanlı): 4. seçim.
  const EXTRA_SLOT = 3;
  const LONGSHOT_AGF = 3;
  const FULL_FIELD_MAX = 6;
  const MAX_FILL_GROWTH = 1.5;
  const MODES = Object.freeze({
    standard: { form: false, surprise: 0 },
    form: { form: true, surprise: 0 },
    'form+surprise': { form: true, surprise: 2 },
    'form+surprise4': { form: true, surprise: 4 }
  });

  const lengthOf = (pick) => (Array.isArray(pick?.ranked) ? pick.ranked.length : 0);
  const numberOf = (unit) => Number(unit?.number ?? unit?.horseNumber ?? unit?.no);
  const holds = (unit, number) => numberOf(unit) === Number(number)
    || (Array.isArray(unit?.members) && unit.members.some((member) => numberOf(member) === Number(number)));
  const cents = (value) => Math.round(value * 100) / 100;

  // Dar ayakta (ilk üç seçim) uzun ara riski ve %3 altı AGF'li at yer almaz; yeterli başka at varsa.
  function narrowRisk(unit) {
    const agf = Number(unit?.agf) || 0;
    return (agf > 0 && agf < LONGSHOT_AGF) || restPolicy.isNarrowLegRisk(unit);
  }

  // Tek ata inemeyen ayaklar (bütçeden bağımsız): şişkin AGF'li favori, 6+ startta hiç kazanmamış
  // Maiden lideri. Ayağın kupondaki SIRASI tek atı yasaklamaz: ilk iki ayakta aranan "1,5 kat puan"
  // şartı kör testte ortalamadan iyi tutan tekleri eliyordu (v350'de kaldırıldı).
  function singleBan(pick, inflated) {
    const [leader, second] = pick.ranked;
    if (!second) return '';
    if (inflated !== undefined && holds(leader, inflated)) return 'şişkin AGF favorisi';
    const digits = String(leader.form ?? leader.last6 ?? '').replace(/[^1-9]/g, '');
    if (/maiden/i.test(String(pick.raceType || '')) && digits.length >= 6 && !digits.includes('1')) return '6+ startta galibiyetsiz Maiden lideri';
    return '';
  }

  function orderLeg(pick, options) {
    const mode = MODES[options.mode] || MODES.form;
    let ranked = (Array.isArray(pick.ranked) ? pick.ranked : []).slice();
    const safe = ranked.slice(1).filter((unit) => !narrowRisk(unit));
    if (safe.length >= EXTRA_SLOT - 1) {
      const head = [ranked[0], ...safe.slice(0, EXTRA_SLOT - 1)];
      ranked = [...head, ...ranked.filter((unit) => !head.includes(unit))];
    }
    const extras = [];
    const add = (type, unit) => {
      if (!unit || ranked.indexOf(unit) < EXTRA_SLOT || extras.some((entry) => entry.unit === unit)) return;
      extras.push({ type, unit });
    };
    if (options.underpriced !== undefined) add('underpriced', ranked.find((unit) => holds(unit, options.underpriced)));
    if (options.chaos && !ranked.slice(0, EXTRA_SLOT + 1).some((unit) => unit.hiddenFormCandidate === true)) {
      add('hidden', ranked.filter((unit) => unit.hiddenFormCandidate === true)
        .sort((a, b) => (Number(b.hiddenFormScore) || 0) - (Number(a.hiddenFormScore) || 0))[0]);
    }
    if (mode.form) {
      add('form', ranked
        .filter((unit, index) => index >= EXTRA_SLOT && unit?.signal === 'Sinyaller uyumlu' && Number.isFinite(unit?.features?.form))
        .sort((a, b) => b.features.form - a.features.form
          || (Number(b.features.bestTimeFit) || 0) - (Number(a.features.bestTimeFit) || 0))[0]);
    }
    ranked.filter((unit, index) => index >= EXTRA_SLOT && unit?.signal === 'Sürpriz adayı')
      .sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0))
      .slice(0, mode.surprise)
      .forEach((unit) => add('surprise', unit));
    if (extras.length) {
      const chosen = extras.map((entry) => entry.unit);
      ranked = ranked.filter((unit) => !chosen.includes(unit));
      ranked.splice(EXTRA_SLOT, 0, ...chosen);
    }
    return { ranked, extras };
  }

  function gainOf(pick, count) {
    const before = allocation.coverageOf(pick.ranked, count);
    const after = allocation.coverageOf(pick.ranked, count + 1);
    return before > 0 && after > 0 ? Math.max(0, Math.log(after) - Math.log(before)) : 0;
  }

  // Bütçeden bağımsız adım listesi: [{ index, from, to, stage }]
  function buildSteps(legs, hard, soft, options) {
    const counts = legs.map(() => 1);
    const steps = [];
    const lengths = legs.map(lengthOf);
    const push = (index, stage) => {
      steps.push({ index, from: counts[index], to: counts[index] + 1, stage });
      counts[index] += 1;
      if (stage !== 'single-ban') closeField(index);
    };
    // Yabancı kart: en fazla 6 atlı ayakta tek at dışarıda bırakılmaz (N-1 → HEPSİ). Tek at yasağı
    // olan bütün ayaklar 2 ata çıkmadan uygulanmaz; yoksa bütçe bitince bir ayak tek atta kalıyordu.
    const closeField = (index) => {
      if (options.foreign && lengths[index] <= FULL_FIELD_MAX && counts[index] === lengths[index] - 1 && counts[index] >= 2) push(index, 'all');
    };
    const raise = (targets, stage) => {
      for (;;) {
        let best = null;
        for (let index = 0; index < legs.length; index += 1) {
          if (counts[index] >= Math.min(targets[index], lengths[index])) continue;
          const priority = gainOf(legs[index], counts[index]) * counts[index] * allocation.priorityWeight(legs[index]);
          if (!best || priority > best.priority) best = { index, priority };
        }
        if (!best) return;
        push(best.index, stage);
      }
    };
    const follow = (list, stage) => {
      for (const step of allocation.expansionSequence(list, counts.slice())) {
        if (counts[step.index] === step.from) push(step.index, stage);
      }
    };
    raise(hard, 'single-ban');
    legs.forEach((_, index) => closeField(index));
    raise(soft, 'floor');
    if (options.fullFill) {
      for (;;) {
        const candidates = legs.map((pick, index) => ({ index, growth: (counts[index] + 1) / counts[index], gain: gainOf(pick, counts[index]) }))
          .filter(({ index }) => counts[index] < lengths[index]);
        if (!candidates.length) break;
        const cheap = candidates.filter((entry) => entry.growth <= MAX_FILL_GROWTH + 1e-9);
        const best = (cheap.length ? cheap : candidates)
          .map((entry) => ({ ...entry, value: entry.gain / Math.log(entry.growth) }))
          .reduce((a, b) => (b.value > a.value ? b : a));
        push(best.index, 'fill');
      }
    } else {
      follow(legs, 'coverage');
      follow(legs.map((pick) => ({ ...pick, maxPicks: undefined, bankoCandidate: false })), 'open');
    }
    raise(lengths, 'open');
    return steps;
  }

  // options: { mode, fullFill, foreign, hints: [{ underpriced, inflated }] }
  function build(picks, options = {}) {
    const mode = MODES[options.mode] ? options.mode : 'form';
    const hints = Array.isArray(options.hints) ? options.hints : [];
    const source = (Array.isArray(picks) ? picks : []).map((pick, index) => {
      const reason = singleBan(pick, hints[index]?.inflated);
      return reason ? { ...pick, noSingle: true, singleBanReason: reason } : { ...pick };
    });
    const chaos = protection.chaosFlagsFor(source);
    const flags = chaos.effectiveFlags || chaos.flags;
    const extras = [];
    const legs = source.map((pick, index) => {
      const ordered = orderLeg(pick, { mode, chaos: chaos.flags[index], underpriced: hints[index]?.underpriced });
      ordered.extras.forEach(({ type, unit }) => extras.push({
        type,
        index,
        no: pick.no,
        number: numberOf(unit),
        name: unit.name,
        score: Number(unit.score),
        form: Number(unit.features?.form),
        slot: ordered.ranked.indexOf(unit) + 1
      }));
      return { ...pick, ranked: ordered.ranked };
    });
    const soft = legs.map((pick, index) => Math.min(lengthOf(pick), protection.singleFloorOf(pick, flags[index])));
    const hard = legs.map((pick, index) => Math.min(soft[index],
      flags[index] || !(protection.isValidatedSingle(pick) || pick.dominantFavorite === true) ? 2 : 1));
    return { mode, fullFill: options.fullFill === true, legs, chaos, flags, hard, soft, extras, steps: buildSteps(legs, hard, soft, options) };
  }

  function columnsFor(budget, unit) {
    return Number(budget) > 0 ? Math.floor(Number(budget) / unit + 1e-9) : Number.MAX_SAFE_INTEGER;
  }

  // Merdivenin bütçeye sığan en uzun öneki. Sığmayan ilk adımda DURULUR (KURAL A).
  function countsAt(ladder, maxColumns) {
    const counts = ladder.legs.map(() => 1);
    let columns = 1;
    for (const step of ladder.steps) {
      const next = (columns / counts[step.index]) * step.to;
      if (next > maxColumns) return { counts, columns, nextStep: { index: step.index, from: step.from, to: step.to, columns: next } };
      counts[step.index] = step.to;
      columns = next;
    }
    return { counts, columns, nextStep: null };
  }

  function plan(picks, budget, unit, options = {}) {
    const price = Number(unit);
    if (!Number.isFinite(price) || price <= 0) return { ok: false, error: 'Kolon birim fiyatı 0\'dan büyük olmalı.' };
    if (!Array.isArray(picks) || picks.length !== 6) return { ok: false, error: 'Kupon 6 ayak olmalıdır.' };
    if (picks.some((pick) => !lengthOf(pick))) return { ok: false, error: 'Açık ayaklardan birinde koşabilir at bulunamadı.' };
    const maxColumns = columnsFor(budget, price);
    if (maxColumns < 1) return { ok: false, error: `Girilen bütçe tek kolon için yetersiz; en az ${price.toFixed(2)} TL gerekir.` };
    const ladder = options.ladder || build(picks, options);
    const minimumColumns = ladder.hard.reduce((product, count) => product * count, 1);
    const minimumCost = cents(minimumColumns * price);
    const { counts, columns, nextStep } = countsAt(ladder, maxColumns);
    const economy = columns < minimumColumns;
    const legs = ladder.legs.map((pick, index) => {
      const cap = Number(pick.maxPicks);
      return { ...pick, ...(cap >= 1 && counts[index] > cap ? { maxPicks: null, capLifted: cap } : {}) };
    });
    const result = protection.assemblePlan(legs, counts, { ...ladder.chaos, numericFlags: ladder.flags }, price, {
      maxColumns,
      minimumColumns,
      referenceBudget: Number(budget) > 0 ? Number(budget) : 0,
      nextStep,
      extra: { fullFill: ladder.fullFill, ladderVersion: VERSION }
    });
    if (options.foreign) {
      legs.forEach((pick) => {
        if (lengthOf(pick) < 2 || lengthOf(pick) > FULL_FIELD_MAX || pick.count !== lengthOf(pick)) return;
        pick.foreignAll = true;
        pick.difficulty = { ...(pick.difficulty || {}), key: 'all', label: 'HEPSİ (H)', foreignAll: true };
      });
    }
    if (!economy) {
      const verification = protection.verifyPlan(legs, result, budget, price);
      if (!verification.ok) return { ok: false, error: `Kupon doğrulanamadı: ${verification.error}` };
    } else if (legs.some((pick) => pick.ranked.slice(0, pick.count).some((unit) => !(numberOf(unit) > 0)))) {
      return { ok: false, error: 'At numarası (N) okunamayan seçim var; bu kupon oynanamaz.' };
    }
    return {
      ok: true,
      picks: legs,
      plan: result,
      economy,
      safeMinimumColumns: minimumColumns,
      safeMinimumCost: minimumCost,
      economyReason: economy
        ? `Girilen bütçe güvenli tabanı karşılamıyor; en az ${minimumCost.toFixed(2)} TL (${minimumColumns} kolon) gerekir.`
        : '',
      selectedMode: economy ? 'economy' : ladder.fullFill ? 'fullfill' : 'guarded',
      extras: ladder.extras.map((entry) => ({ ...entry, selected: counts[entry.index] >= entry.slot })),
      ladder
    };
  }

  // KURAL A denetimi: önceki kupondaki her at sonraki kuponda da olmalı.
  function droppedHorses(previous, next) {
    return (Array.isArray(previous) ? previous : []).flatMap((pick, index) => {
      const kept = new Set((next?.[index]?.ranked || []).slice(0, next?.[index]?.count).map(numberOf));
      return pick.ranked.slice(0, pick.count).map(numberOf).filter((number) => !kept.has(number)).map((number) => ({ leg: index + 1, number }));
    });
  }

  return { VERSION, MODES, EXTRA_SLOT, build, countsAt, plan, droppedHorses };
});
