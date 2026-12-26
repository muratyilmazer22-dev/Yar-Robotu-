// v334.0 — BAĞLAMSAL MUHAKEME KATMANI (contextual-reasoning)
//
// Tek bir işi vardır: koşunun bağlamını okumak ve DETERMİNİSTİK motora "danışmanlık"
// parametreleri üretmek. Kupon matematiğine, kolon sayısına, bütçeye veya puanlama
// ağırlıklarına DOKUNMAZ: çıktı yalnız gerekçe (madde), işaret (bayrak) ve doğrulanmış
// bir şekil ÖNERİSİdir. Uygulanan kuponu her zaman `lib/coupon-protection.js` kurar.
//
// Kurallar (hepsi eşikli ve ölçülmüş bülten verisinden):
//   * AGF ↔ Ganyan uçurumu: AGF sırası ile Ganyan sırası arasında >= 3 basamak fark varsa
//     AGF "şişkin" sayılır (o ata ekstra güven verilmez). Tersi yönde kısa Ganyan + düşük AGF
//     "gizli piyasa" adayıdır (ek kapsama önerilir).
//   * Havuz derinliği: ilk-2 AGF payı >= %60 net, <= %45 dağınık.
//   * Agresif banko: AGF >= %50 ve Ganyan <= 1,30 olan lider; tek at = tek hata noktası.
//   * KGS ekstremi: >= 180 gün uyarı, >= 365 gün risk (banko yapılmaz).
//   * Eküri verimliliği: >= 2 atlı grup toplam AGF >= %15 ise tek seçimde çok at.
//
// Saflık: DOM, ağ, depolama, saat ve rastgelelik yoktur; aynı girdi aynı çıktıyı verir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./race-class-hierarchy'));
  else root.RaceContextualReasoning = factory(root.RaceClassHierarchy);
})(typeof globalThis === 'undefined' ? this : globalThis, function (hierarchy) {
  const CONTEXTUAL_VERSION = 'contextual-reasoning-1.0.0';

  const SIGNAL = Object.freeze({
    AGF_INFLATED: 'agf_inflated',
    MARKET_UNDERPRICED: 'market_underpriced',
    BANKO_LOCK: 'banko_lock',
    POOL_DEPTH: 'pool_depth',
    KGS_EXTREME: 'kgs_extreme',
    EKURI_EFFICIENCY: 'ekuri_efficiency',
    CLASS_DROP: 'class_drop',
    CLASS_RISE: 'class_rise'
  });

  const SIGNAL_LABELS = Object.freeze({
    agf_inflated: 'Şişkin AGF (Ganyan uzun)',
    market_underpriced: 'Gizli piyasa (kısa Ganyan, düşük AGF)',
    banko_lock: 'Agresif banko',
    pool_depth: 'Havuz derinliği',
    kgs_extreme: 'KGS / uzun ara riski',
    ekuri_efficiency: 'Eküri verimliliği',
    class_drop: 'Sınıf düşüşü (üst sınıfta tutunmuş)',
    class_rise: 'Sınıf çıkışı'
  });

  const THRESHOLDS = Object.freeze({
    // Piyasa harmanı: AGF %35 + Ganyan %65 (çekirdek `scoring.js` ile aynı oran).
    AGF_WEIGHT: 0.35,
    ODDS_WEIGHT: 0.65,
    INFLATED_MIN_AGF_SHARE: 0.08,
    INFLATED_RANK_GAP: 3,
    UNDERPRICED_MAX_AGF_SHARE: 0.12,
    UNDERPRICED_MIN_AGF_SHARE: 0.02,
    UNDERPRICED_MAX_ODDS: 6,
    UNDERPRICED_ODDS_RATIO: 1.8,
    BANKO_MIN_AGF_SHARE: 0.50,
    BANKO_MAX_ODDS: 1.30,
    BANKO_MIN_FIELD: 6,
    DEEP_TOP_TWO: 0.60,
    WIDE_TOP_TWO: 0.45,
    KGS_WARN_DAYS: 180,
    KGS_RISK_DAYS: 365,
    EKURI_MIN_SHARE: 0.15,
    // Eğrilmiş öğrenme çarpanında sinyal güvenilmezse aday listesine alınmaz.
    MIN_MULTIPLIER_TO_RECOMMEND: 0.80,
    FLOOR_PICKS: 2,
    MAX_PICKS_PER_LEG: 6
  });

  function num(value) {
    // `Number(null)` 0'dır; eksik veri "sıfır" sayılmasın (eksik = bilinmiyor).
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function round1(value) {
    return Math.round(Number(value) * 1000) / 1000;
  }

  function percentText(share) {
    return `%${(Math.round(Number(share) * 1000) / 10).toFixed(1).replace('.0', '')}`;
  }

  function learningMultiplier(learning, signalId) {
    const raw = learning && typeof learning === 'object' ? learning[signalId] : null;
    const value = num(raw && raw.multiplier);
    if (value === null) return 1;
    return Math.min(1.5, Math.max(0.5, value));
  }

  // Koşudaki birimleri (eküri birimi dahil) piyasa tablosuna çevirir.
  // AGF payı = atın AGF'si / koşunun AGF kütlesi; Ganyan payı = de-vig edilmiş 1/oran.
  function marketTable(ranked) {
    const units = (Array.isArray(ranked) ? ranked : []).filter((unit) => unit && unit.scratched !== true);
    const entries = units.map((unit) => {
      const members = Array.isArray(unit.members) && unit.members.length ? unit.members : [unit];
      const memberNumbers = members.map((member) => num(member && (member.number ?? member.no))).filter((value) => value !== null);
      // Eküri biriminde `unit.agf` yalnız temsilcinin payı olabilir; grubun toplam AGF'si üyelerden toplanır.
      const memberAgf = members.reduce((sum, member) => sum + (num(member && member.agf) ?? 0), 0);
      const agf = members.length > 1 && memberAgf > 0 ? memberAgf : (num(unit.agf) ?? memberAgf);
      const groupKey = String(unit.couplingGroup || '')
        || (members.length > 1 ? `ekuri:${memberNumbers.slice().sort((left, right) => left - right).join('+')}` : '');
      return {
        number: num(unit.number ?? unit.no) ?? memberNumbers[0] ?? null,
        name: String(unit.name || (members[0] && members[0].name) || ''),
        members: memberNumbers,
        couplingGroup: groupKey,
        agf,
        odds: num(unit.odds),
        kgs: num(unit.daysSinceLastRace ?? unit.kgs),
        score: num(unit.score)
      };
    });
    const agfMass = entries.reduce((sum, entry) => sum + (entry.agf ?? 0), 0);
    const priced = entries.filter((entry) => entry.odds !== null && entry.odds > 0);
    const impliedSum = priced.reduce((sum, entry) => sum + 1 / entry.odds, 0);
    entries.forEach((entry) => {
      entry.agfShare = agfMass > 0 && entry.agf !== null ? entry.agf / agfMass : 0;
      entry.oddsShare = entry.odds !== null && entry.odds > 0 && impliedSum > 0 ? (1 / entry.odds) / impliedSum : 0;
      entry.blend = THRESHOLDS.AGF_WEIGHT * entry.agfShare + THRESHOLDS.ODDS_WEIGHT * entry.oddsShare;
      entry.agfRank = null;
      entry.oddsRank = null;
    });
    [...entries]
      .sort((left, right) => (right.agfShare - left.agfShare) || (left.number - right.number))
      .forEach((entry, index) => { entry.agfRank = index + 1; });
    [...priced]
      .sort((left, right) => (left.odds - right.odds) || (left.number - right.number))
      .forEach((entry, index) => { entry.oddsRank = index + 1; });
    return { entries, agfMass, impliedSum, priced: priced.length };
  }

  // "Gizli piyasa": Ganyan kısa (<= 6) ama AGF payı düşük (<= %12) ve oran payı AGF'nin
  // en az 1,8 katı. Uzun oranlı (Ganyan > 6) atlar bu sinyale girmez.
  function isUnderpriced(entry) {
    return entry.odds !== null && entry.odds > 0
      && entry.odds <= THRESHOLDS.UNDERPRICED_MAX_ODDS
      && entry.agfShare >= THRESHOLDS.UNDERPRICED_MIN_AGF_SHARE
      && entry.agfShare <= THRESHOLDS.UNDERPRICED_MAX_AGF_SHARE
      && entry.oddsShare >= THRESHOLDS.UNDERPRICED_ODDS_RATIO * entry.agfShare;
  }

  function topTwoShare(entries) {
    const shares = entries.map((entry) => entry.agfShare).sort((left, right) => right - left);
    return (shares[0] || 0) + (shares[1] || 0);
  }

  function analyzeRace(race, ranked, options = {}) {
    const table = marketTable(ranked);
    const entries = table.entries;
    const fieldSize = Math.max(entries.length, Number(race && race.horses && race.horses.length) || 0);
    const learning = options.learning && typeof options.learning === 'object' ? options.learning : null;
    const signals = [];
    const reasons = [];
    const push = (id, tone, numbers, text) => {
      const clean = [...new Set((numbers || []).filter((value) => Number.isFinite(Number(value))).map(Number))];
      if (!clean.length) return;
      signals.push({ id, tone, numbers: clean, text, label: SIGNAL_LABELS[id] || id });
      reasons.push(text);
    };

    const hasMarket = table.agfMass >= 50 && table.priced > 0;

    // 1) AGF ↔ Ganyan uçurumu (iki yön).
    if (hasMarket) {
      const inflated = entries.filter((entry) => entry.odds !== null && entry.odds > 0
        && entry.agfShare >= THRESHOLDS.INFLATED_MIN_AGF_SHARE
        && entry.agfRank !== null && entry.oddsRank !== null
        && (entry.oddsRank - entry.agfRank) >= THRESHOLDS.INFLATED_RANK_GAP)
        .sort((left, right) => (right.agfShare - left.agfShare) || (left.number - right.number))
        .slice(0, 2);
      if (inflated.length) {
        const detail = inflated.map((entry) => `#${entry.number} ${entry.name} (AGF ${percentText(entry.agfShare)}, Ganyan ${entry.odds}, sıra ${entry.agfRank}→${entry.oddsRank})`).join(' · ');
        push(SIGNAL.AGF_INFLATED, 'warn', inflated.map((entry) => entry.number),
          `Şişkin AGF: ${detail}. AGF payı Ganyan sırasına göre yüksek; bu ata "net favori" muamelesi yapılmaz.`);
      }
      const underpriced = entries.filter((entry) => isUnderpriced(entry))
        .sort((left, right) => (right.oddsShare - left.oddsShare) || (left.number - right.number))
        .slice(0, 4);
      if (underpriced.length) {
        const detail = underpriced.map((entry) => `#${entry.number} ${entry.name} (Ganyan ${entry.odds}, AGF ${percentText(entry.agfShare)})`).join(' · ');
        push(SIGNAL.MARKET_UNDERPRICED, 'good', underpriced.map((entry) => entry.number),
          `Gizli piyasa: ${detail}. AGF düşük ama Ganyan kısa; ek kapsama adayı.`);
      }
    }

    // 2) Havuz derinliği.
    const topTwo = topTwoShare(entries);
    let depth = 'dengeli';
    if (topTwo >= THRESHOLDS.DEEP_TOP_TWO) depth = 'net';
    else if (topTwo <= THRESHOLDS.WIDE_TOP_TWO) depth = 'dağınık';
    if (entries.length >= 3) {
      push(SIGNAL.POOL_DEPTH, depth === 'dağınık' ? 'warn' : 'info', [entries[0]?.number, entries[1]?.number],
        `Havuz derinliği: ilk-2 AGF payı ${percentText(topTwo)} → ${depth}${depth === 'dağınık' ? '; ekstra at bu ayağa yazılır' : ''}.`);
    }

    // 3) Agresif banko (tek at = tek hata noktası; KGS riski veto eder).
    const leader = [...entries].sort((left, right) => (right.agfShare - left.agfShare) || (left.number - right.number))[0] || null;
    let banko = null;
    if (leader && fieldSize >= THRESHOLDS.BANKO_MIN_FIELD
      && leader.agfShare >= THRESHOLDS.BANKO_MIN_AGF_SHARE
      && leader.odds !== null && leader.odds > 0 && leader.odds <= THRESHOLDS.BANKO_MAX_ODDS
      && !(leader.kgs !== null && leader.kgs >= THRESHOLDS.KGS_RISK_DAYS)
      && !leader.couplingGroup) {
      const multiplier = learningMultiplier(learning, SIGNAL.BANKO_LOCK);
      if (multiplier >= THRESHOLDS.MIN_MULTIPLIER_TO_RECOMMEND) {
        banko = leader.number;
        push(SIGNAL.BANKO_LOCK, 'info', [leader.number],
          `Agresif banko: #${leader.number} ${leader.name} AGF ${percentText(leader.agfShare)} ve Ganyan ${leader.odds}. Tek at yazılırsa tek hata noktası olur.`);
      }
    }

    // 4) KGS / uzun ara riski.
    const extreme = entries.filter((entry) => entry.kgs !== null && entry.kgs >= THRESHOLDS.KGS_WARN_DAYS)
      .sort((left, right) => (right.kgs - left.kgs) || (left.number - right.number))
      .slice(0, 3);
    if (extreme.length) {
      const detail = extreme.map((entry) => `#${entry.number} ${entry.name} ${entry.kgs} gün`).join(' · ');
      const risk = extreme.some((entry) => entry.kgs >= THRESHOLDS.KGS_RISK_DAYS);
      push(SIGNAL.KGS_EXTREME, risk ? 'risk' : 'warn', extreme.map((entry) => entry.number),
        `Uzun ara (KGS): ${detail}${risk ? ' → 365 günü aşan at banko yapılmaz, kapsam geniş tutulur' : ''}.`);
    }

    // 5) Eküri verimliliği: tek seçimde birden çok at.
    const groups = new Map();
    for (const entry of entries) {
      const key = entry.couplingGroup;
      if (!key) continue;
      const current = groups.get(key) || { members: [], share: 0 };
      for (const member of (entry.members.length ? entry.members : [entry.number])) {
        if (!current.members.includes(member)) current.members.push(member);
      }
      current.share += entry.agfShare;
      groups.set(key, current);
    }
    const efficient = [...groups.values()].filter((group) => group.members.length >= 2 && group.share >= THRESHOLDS.EKURI_MIN_SHARE);
    if (efficient.length) {
      const detail = efficient.map((group) => `#${group.members.join('+#')} (toplam AGF ${percentText(group.share)})`).join(' · ');
      push(SIGNAL.EKURI_EFFICIENCY, 'good', efficient.flatMap((group) => group.members),
        `Eküri verimliliği: ${detail} tek seçim sayılır; aynı kolonla ${efficient.reduce((sum, group) => sum + group.members.length, 0)} at kapsanır.`);
    }

    // 6) Sınıf geçişi (TJK kalite sıralaması). Puan değildir: çekirdekteki sınıf geçmişi ölçütü
    // aynı bilgiyi zaten taşır. Burada yalnız neden ve arşiv ölçümü yazılır.
    const moves = (Array.isArray(ranked) ? ranked : [])
      .map((horse) => ({ horse, note: hierarchy?.describe(horse?.classMovement) }))
      .filter((entry) => entry.note);
    const classLine = (id, tone, list, closing) => {
      const chosen = list.sort((a, b) => (Number(b.horse.agf) || 0) - (Number(a.horse.agf) || 0)).slice(0, 3);
      if (!chosen.length) return;
      push(id, tone, chosen.map(({ horse }) => horse.number ?? horse.no),
        `${SIGNAL_LABELS[id]}: ${chosen.map(({ horse }) => `#${horse.number ?? horse.no} ${horse.name || ''} (${horse.classMovement.fromType} → ${horse.classMovement.toType})`).join(' · ')}. ${closing}`);
    };
    classLine(SIGNAL.CLASS_DROP, 'good', moves.filter(({ note }) => note.id === 'class_drop' && note.tone === 'good'),
      `Daha kolay gruba iniyor; arşivde sınıf düşenler AGF'lerinin ${String(hierarchy?.ARCHIVE_RATIO.drop).replace('.', ',')} katı kazandı, düşüş tek başına banko nedeni değildir.`);
    classLine(SIGNAL.CLASS_RISE, 'warn', moves.filter(({ note }) => note.id === 'class_rise'),
      `Daha sert rakiplerle karşılaşıyor; yine de arşivde sınıf çıkanlar AGF'lerinin ${String(hierarchy?.ARCHIVE_RATIO.rise).replace('.', ',')} katı kazandı, elenmez.`);

    // Ek kapsama adayları: gizli piyasa atları, öğrenme çarpanı ve Ganyan payına göre sıralanır.
    const underMult = learningMultiplier(learning, SIGNAL.MARKET_UNDERPRICED);
    const extraCoverage = underMult < THRESHOLDS.MIN_MULTIPLIER_TO_RECOMMEND
      ? []
      : entries.filter((entry) => isUnderpriced(entry))
        .sort((left, right) => (right.oddsShare - left.oddsShare) || (left.number - right.number))
        .map((entry) => entry.number);

    return {
      version: CONTEXTUAL_VERSION,
      raceNo: num(race && race.no),
      foreign: options.foreign === true,
      fieldSize,
      agfMass: round1(table.agfMass),
      priced: table.priced,
      topTwoShare: round1(topTwo),
      depth,
      banko,
      signals,
      reasons,
      extraCoverage,
      units: entries.map((entry) => ({
        number: entry.number,
        members: entry.members,
        blend: round1(entry.blend),
        agfShare: round1(entry.agfShare),
        odds: entry.odds,
        kgs: entry.kgs
      }))
    };
  }

  // Havuz düzeyinde gerekçeler + doğrulanmış şekil önerisi.
  function analyzePool(reports, options = {}) {
    const list = (Array.isArray(reports) ? reports : []).filter(Boolean);
    const reasons = [];
    const wide = list.filter((report) => report.depth === 'dağınık');
    const net = list.filter((report) => report.depth === 'net');
    if (wide.length) reasons.push(`Dağınık ayaklar: ${wide.map((report) => `${report.raceNo}. koşu`).join(', ')} → ekstra at önce buraya.`);
    if (net.length) reasons.push(`Net ayaklar: ${net.map((report) => `${report.raceNo}. koşu`).join(', ')} → 2 seçim yeterli, tasarruf dağınık ayağa.`);
    const banko = list.filter((report) => report.banko !== null);
    if (banko.length) reasons.push(`Banko adayı: ${banko.map((report) => `${report.raceNo}. koşu #${report.banko}`).join(', ')} (tek ata bağlamak risklidir).`);
    const shape = suggestShape(list, options);
    if (shape.ok) reasons.push(`Önerilen şekil: ${shape.counts.join('-')} = ${shape.columns} kolon (${shape.total.toFixed(2)} TL) — uygulanan kuponu motor kurar.`);
    else if (shape.reason === 'budget') reasons.push(`Şekil önerisi yok: ${shape.note || 'bütçe tabanı karşılamıyor'}.`);
    return { reasons, shape, wide: wide.map((report) => report.raceNo), net: net.map((report) => report.raceNo) };
  }

  // Deterministik şekil önerisi: taban (banko 1 / diğer 2), sonra en yüksek marjinal
  // harman kapsamı kazancı olan ayağa +1. Ürün bütçeyi AŞMAZ; doğrulama `validateShape` ile.
  function suggestShape(reports, options = {}) {
    const list = (Array.isArray(reports) ? reports : []).filter((report) => report && Array.isArray(report.units));
    const budget = Number(options.budget);
    const unit = Number(options.unit);
    if (!list.length) return { ok: false, reason: 'empty', note: 'koşu yok' };
    if (!Number.isFinite(budget) || budget <= 0) return { ok: false, reason: 'no-budget', note: 'bütçe girilmedi' };
    if (!Number.isFinite(unit) || unit <= 0) return { ok: false, reason: 'no-unit', note: 'birim fiyat geçersiz' };
    const maxColumns = Math.floor(budget / unit + 1e-9);
    const sorted = list.map((report) => ({
      report,
      units: [...report.units].sort((left, right) => (right.blend - left.blend) || (left.number - right.number)),
      counts: 0
    }));
    for (const leg of sorted) {
      if (!leg.units.length) return { ok: false, reason: 'empty', note: `${leg.report.raceNo}. koşuda at yok` };
      const floor = leg.report.banko !== null && leg.units[0] && leg.units[0].number === leg.report.banko
        ? 1
        : Math.min(THRESHOLDS.FLOOR_PICKS, leg.units.length);
      leg.counts = floor;
    }
    const product = () => sorted.reduce((total, leg) => total * leg.counts, 1);
    const coverage = (leg) => leg.units.slice(0, leg.counts).reduce((sum, entry) => sum + entry.blend, 0);
    if (product() > maxColumns) {
      return {
        ok: false,
        reason: 'budget',
        note: `güvenli taban ${product()} kolon, bütçe ${maxColumns} kolon`,
        requiredColumns: product()
      };
    }
    for (let guard = 0; guard < 64; guard += 1) {
      let best = null;
      for (const leg of sorted) {
        if (leg.counts >= Math.min(leg.units.length, THRESHOLDS.MAX_PICKS_PER_LEG)) continue;
        if (leg.counts <= 0) continue;
        const current = coverage(leg);
        const next = leg.units.slice(0, leg.counts + 1).reduce((sum, entry) => sum + entry.blend, 0);
        const gain = next - current;
        if (!(gain > 0)) continue;
        // Göreli kolon maliyeti: (c+1)/c. Kazanç/maliyet oranı büyük olan ayak önce büyür.
        const cost = Math.log((leg.counts + 1) / leg.counts);
        const score = gain / Math.max(cost, 1e-6);
        const nextProduct = (product() * (leg.counts + 1)) / leg.counts;
        if (nextProduct > maxColumns) continue;
        if (!best || score > best.score + 1e-12) best = { leg, score };
      }
      if (!best) break;
      best.leg.counts += 1;
    }
    const counts = sorted.map((leg) => leg.counts);
    const columns = product();
    const total = Math.round(columns * unit * 100) / 100;
    const check = validateShape(counts, sorted.map((leg) => leg.units.length), { budget, unit });
    return { ok: check.ok, reason: check.reason || null, note: check.note || null, counts, columns, total };
  }

  // Güvenlik filtresi: şekil bütçeyi aşamaz, boş/tek atlı ayağa sınır dışına çıkamaz.
  function validateShape(counts, limits, options = {}) {
    const list = Array.isArray(counts) ? counts : [];
    const caps = Array.isArray(limits) ? limits : [];
    const budget = Number(options.budget);
    const unit = Number(options.unit);
    if (!list.length) return { ok: false, reason: 'empty', note: 'şekil boş' };
    if (list.some((count, index) => !Number.isInteger(count) || count < 1 || (caps[index] && count > caps[index]))) {
      return { ok: false, reason: 'bounds', note: 'seçim sayısı sınır dışında' };
    }
    const columns = list.reduce((total, count) => total * count, 1);
    if (Number.isFinite(budget) && Number.isFinite(unit) && unit > 0) {
      const maxColumns = Math.floor(budget / unit + 1e-9);
      if (columns > maxColumns) return { ok: false, reason: 'budget', note: `${columns} kolon > ${maxColumns} kolon`, columns };
    }
    return { ok: true, reason: null, note: null, columns };
  }

  // Öğrenme hafızası için kompakt iz: hangi sinyal hangi atları işaretledi.
  function snapshot(race, ranked, options = {}) {
    const report = analyzeRace(race, ranked, options);
    return {
      version: CONTEXTUAL_VERSION,
      raceNo: report.raceNo,
      depth: report.depth,
      banko: report.banko,
      topTwoShare: report.topTwoShare,
      signals: report.signals.map((signal) => ({ id: signal.id, numbers: signal.numbers, tone: signal.tone }))
    };
  }

  // Kupon ayağındaki seçimler için kısa gerekçe (kupon kartı).
  function describePicks(picks, options = {}) {
    const reasons = [];
    for (const pick of Array.isArray(picks) ? picks : []) {
      const units = Array.isArray(pick && pick.ranked) ? pick.ranked : [];
      const report = analyzeRace({ no: pick && pick.no, horses: units }, units, options);
      const signal = report.signals.find((item) => item.id === SIGNAL.AGF_INFLATED)
        || report.signals.find((item) => item.id === SIGNAL.EKURI_EFFICIENCY)
        || report.signals.find((item) => item.id === SIGNAL.KGS_EXTREME);
      if (signal) reasons.push(`${pick.no}. ayak: ${signal.text}`);
    }
    return reasons;
  }

  return {
    CONTEXTUAL_VERSION,
    SIGNAL,
    SIGNAL_LABELS,
    THRESHOLDS,
    marketTable,
    analyzeRace,
    analyzePool,
    suggestShape,
    validateShape,
    snapshot,
    describePicks
  };
});
