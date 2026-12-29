// YEREL SÜPER STRATEJİ BEYNİ (window.AiLocalBrain) — anahtarsız, internetsiz, kapalı devre.
//
// Bir dil modeli DEĞİLDİR: aynı çok adımlı sorgulamayı (tempo → ilk üç stres testi → pusudaki kazanan →
// üst kurgu) sayılarla yapar. Girdi ayak paketi, çıktı bulut modeliyle AYNI şemadır; aynı doğrulamadan geçer.
//   1) Karar matrisi: piyasa, puan, form, kilo, derece ve Dedektif işaretleri → atın gücü. Katsayılar elle
//      verilmez, arşivden öğrenilir (local-weights.js); bilinmeyen veri nötrdür, sıfır sayılmaz.
//   2) Tempo simülasyonu: her çekilişte hangi ön grup atlarının kaçacağı çekilir. İki ve daha çok kaçak
//      "savaş", bir kaçak "yalnız lider"dir. Etkinin yönü ve büyüklüğü de arşivden öğrenilir.
//   3) Kırılma: çekilişlerde ilk üçün dışından kazanan çıkma payı.
// Saf ve belirlenimci: aynı paket hep aynı cevabı verir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../detective-v2/sensors'), require('./local-weights'));
  else root.AiLocalBrain = factory(root.RaceDetectiveV2, root.AiLocalWeights);
})(typeof globalThis === 'undefined' ? this : globalThis, function (v2, trained) {
  const VERSION = 'local-brain-2';
  const DRAWS = 600;
  // Ön grup atı öne çıkma ihtimali; ölçülemediği için sabittir (stil zaten tahmindir).
  const GO = Object.freeze({ front: 0.8, tactical: 0.15, closer: 0, unknown: 0 });
  const TEMPO_SIGNALS = ['pace_war_closer', 'pace_war_front', 'lone_front'];
  const SIGNALS = Object.freeze(v2.catalog().map((item) => item.id).filter((id) => !TEMPO_SIGNALS.includes(id) && !['trouble_trip', 'trap_favourite'].includes(id)));
  const NUMERIC = Object.freeze({
    market: (horse) => (horse.agf > 0 ? Math.log(horse.agf) : null),
    score: (horse) => (horse.score === null ? null : horse.score / 10),
    weight: (horse) => (horse.weight === null ? null : horse.weight / 3),
    handicap: (horse) => (horse.handicap === null ? null : horse.handicap / 10),
    s20: (horse) => (horse.s20 === null ? null : horse.s20 / 5),
    formLast: (horse) => { const places = placesOf(horse); return places.length ? -places.at(-1) / 3 : null; },
    formAverage: (horse) => { const places = placesOf(horse).slice(-3); return places.length ? -places.reduce((a, b) => a + b, 0) / places.length / 3 : null; },
    layoff: (horse) => (horse.restDays === null ? null : -Math.max(0, Math.log(Math.max(1, horse.restDays) / 45))),
    bestTime: (horse) => (horse.bestTime === null ? null : -100 * Math.log(horse.bestTime)),
    stall: (horse) => (horse.stall === null ? null : horse.stall / 6)
  });
  const TEMPO = Object.freeze(['warFront', 'loneFront', 'warCloser']);
  // 4-6 AVCISI: yalnız puanda 4-6. sıradaki atta çalışan ek etkiler. Yön ve büyüklük arşivden öğrenilir;
  // eksi çıkarsa atı geri iter. midGear, otopside kanıt eşiğini geçen "son koşusuna göre takı eklendi"dir.
  const HUNTER = Object.freeze(['midGear', 'midWarCloser', 'midLoneFront']);
  const KEYS = Object.freeze([...Object.keys(NUMERIC), ...SIGNALS, ...TEMPO, ...HUNTER]);
  const isMiddle = (horse) => horse.rank >= 4 && horse.rank <= 6;
  // Beyin yalnız AGF'li koşularda ölçüldü. Bilinen AGF toplamı bunun altındaysa ihtimal yazmaz, kurguyu değiştirmez.
  const MIN_MARKET = 50;
  const PRIOR = Object.freeze({ market: 1 });
  const FALLBACK = ['last6', 'weight', 'restDays', 'stall', 'age', 'handicap', 's20', 'bestTime', 'agf'];
  const FIELD_OF = { market: 'agf', score: 'score', weight: 'weight', handicap: 'handicap', s20: 's20', formLast: 'last6', formAverage: 'last6', layoff: 'restDays', bestTime: 'bestTime', stall: 'stall' };
  const NAME = { market: 'AGF', score: 'puan', weight: 'kilo', handicap: 'handikap puanı', s20: 'son 20 performansı', formLast: 'son koşu', formAverage: 'son üç koşu', layoff: 'dinlenme süresi', bestTime: 'en iyi derece', stall: 'start yeri' };

  const placesOf = (horse) => [...String(horse.last6 || '').matchAll(/\d/g)].map(([digit]) => (digit === '0' ? 10 : Number(digit)));
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const pct = (value) => `%${Math.round(100 * value)}`;

  // Tempo hariç özellikler. Sayısal alan koşunun bilinen ortalamasına göre ölçülür; bilinmeyen = ortalama (nötr).
  function featuresOf(packet) {
    const rows = packet.horses.map(() => ({}));
    for (const [key, read] of Object.entries(NUMERIC)) {
      const values = packet.horses.map(read);
      const known = values.filter((value) => value !== null);
      const mean = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0;
      values.forEach((value, index) => { rows[index][key] = value === null || known.length < 2 ? 0 : clamp(value - mean, 4); });
    }
    packet.horses.forEach((horse, index) => { const own = new Set(horse.signals.map((signal) => signal.id)); for (const id of SIGNALS) rows[index][id] = own.has(id) ? 1 : 0; rows[index].midGear = isMiddle(horse) && own.has('gear_on') ? 1 : 0; });
    return rows;
  }

  // Eğitimde kullanılan beklenen tempo değerleri (simülasyonun ortalaması).
  function expectedTempo(packet) {
    const go = packet.horses.map((horse) => GO[horse.role] || 0);
    const none = go.reduce((product, value) => product * (1 - value), 1);
    const exactlyOne = go.reduce((sum, value) => sum + (value * none) / (1 - value), 0);
    return packet.horses.map((horse, index) => { const alone = none / (1 - go[index]); const lone = go[index] * alone;
      const chased = horse.role === 'closer' ? 1 - none - exactlyOne : 0;
      return { warFront: go[index] * (1 - alone), loneFront: lone, warCloser: chased, midWarCloser: isMiddle(horse) ? chased : 0, midLoneFront: isMiddle(horse) ? lone : 0 }; });
  }

  // Paketten türeyen sabit tohum.
  function random(packet) {
    let seed = 2166136261;
    for (const char of JSON.stringify(packet.horses)) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
    return () => { seed = (seed + 0x6d2b79f5) | 0; let value = Math.imul(seed ^ (seed >>> 15), 1 | seed); value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value; return ((value ^ (value >>> 14)) >>> 0) / 4294967296; };
  }

  function simulate(packet, weights = trained.weights, draws = DRAWS) {
    const features = featuresOf(packet);
    const base = features.map((row) => Object.entries(row).reduce((sum, [key, value]) => sum + value * (weights[key] || 0), 0));
    const roles = packet.horses.map((horse) => horse.role);
    const lone = packet.horses.map((horse) => (weights.loneFront || 0) + (isMiddle(horse) ? weights.midLoneFront || 0 : 0));
    const chased = packet.horses.map((horse) => (horse.role !== 'closer' ? 0 : (weights.warCloser || 0) + (isMiddle(horse) ? weights.midWarCloser || 0 : 0)));
    const next = random(packet);
    const win = base.map(() => 0);
    const scenes = { war: 0, lone: 0, slow: 0 };
    for (let draw = 0; draw < draws; draw += 1) {
      const goes = roles.map((role) => (GO[role] || 0) > 0 && next() < GO[role]);
      const count = goes.filter(Boolean).length;
      scenes[count >= 2 ? 'war' : count === 1 ? 'lone' : 'slow'] += 1;
      const power = base.map((value, index) => Math.exp(value + (goes[index] ? (count >= 2 ? weights.warFront || 0 : lone[index]) : 0) + (count >= 2 ? chased[index] : 0)));
      const total = power.reduce((a, b) => a + b, 0);
      power.forEach((value, index) => { win[index] += value / total / draws; });
    }
    return { win, features, scenes: Object.fromEntries(Object.entries(scenes).map(([key, value]) => [key, value / draws])) };
  }

  // Atı koşu ortalamasından en çok ayıran, pakette yazılı gerekçeler.
  function reasonsOf(horse, features, weights, sign) {
    const rows = Object.entries(features).filter(([key]) => key !== 'midGear').map(([key, value]) => ({ key, effect: value * (weights[key] || 0) + (key === 'gear_on' ? features.midGear * (weights.midGear || 0) : 0) })).filter((row) => sign * row.effect > 0.03).sort((a, b) => sign * (b.effect - a.effect))
      .filter((row) => row.key !== 'layoff' || !horse.signals.some((signal) => signal.id === 'long_layoff')).slice(0, 3);
    return rows.map(({ key }) => {
      const signal = horse.signals.find((item) => item.id === key);
      if (signal) return labelOf(signal);
      const value = { market: `AGF ${pct(horse.agf / 100)}`, weight: `${horse.weight} kg`, layoff: `${horse.restDays} gün ara`, formLast: `son koşusu ${placesOf(horse).at(-1) === 10 ? '10+' : placesOf(horse).at(-1)}.`, formAverage: `Son 6: ${horse.last6}` }[key];
      return { evidence: FIELD_OF[key], text: value || NAME[key] };
    });
  }
  const labelOf = (signal) => ({ evidence: signal.id, text: signal.note ? `${signal.label} (${signal.note})` : signal.label });
  const joined = (rows) => rows.map((row) => row.text).join(', ');

  // AGF yokken: işaretler okunur, ihtimal uydurulmaz, A-B-C korunur.
  function withoutMarket(packet) {
    const signals = (horse, tone) => horse.signals.filter((signal) => signal.tone === tone).map(labelOf);
    const basis = (horse, rows) => { const keys = rows.map((row) => row.evidence); return keys.length ? keys : horse.score !== null ? ['score'] : [...FALLBACK.filter((field) => horse[field] !== null)].slice(0, 1); };
    const system = packet.horses.slice(0, 3);
    const balance = (horse) => signals(horse, 'plus').length - signals(horse, 'risk').length;
    const pick = packet.horses.slice(3, 6).sort((a, b) => balance(b) - balance(a) || a.rank - b.rank)[0];
    const plus = pick ? signals(pick, 'plus').slice(0, 3) : [];
    return {
      answer: {
        scenario: 'AGF yazılı değil. Beyin AGF olmadan ölçülmedi; kazanma ihtimali ve tempo hesabı verilmedi.',
        top3: system.map((horse) => { const against = signals(horse, 'risk').slice(0, 3); return { number: horse.number, risk: against.length >= 2 ? 'orta' : 'dusuk', reason: against.length ? `Aleyhine: ${joined(against)}.` : 'Aleyhine işaret yok.', evidence: basis(horse, against) }; }),
        hidden: pick ? { number: pick.number, reason: plus.length ? `4-6. sırada işaret dengesi en iyi at. Lehine: ${joined(plus)}.` : '4-6. sırada lehine işaret taşıyan at yok; puanı en yakın olan yazıldı.', evidence: basis(pick, plus) } : null,
        triple: system.map((horse) => horse.number), tripleReason: 'A-B-C korundu: AGF olmadan değişiklik önermek için ölçülmüş dayanak yok.'
      },
      detail: { version: VERSION, weights: null, win: null, broken: null, scenes: null }
    };
  }

  // → { answer, detail }. answer, ai-strategist/doctrine.js şemasıdır.
  function interpret(packet, { weights = trained.weights, draws = DRAWS } = {}) {
    if (packet.horses.reduce((sum, horse) => sum + (horse.agf || 0), 0) < MIN_MARKET) return withoutMarket(packet);
    const { win, features, scenes } = simulate(packet, weights, draws);
    const rows = packet.horses.map((horse, index) => ({ horse, win: win[index], features: features[index] }));
    const byWin = [...rows].sort((a, b) => b.win - a.win || a.horse.rank - b.horse.rank);
    const system = rows.filter((row) => row.horse.rank <= 3);
    const middle = byWin.filter((row) => row.horse.rank >= 4 && row.horse.rank <= 6);
    const chosen = byWin.slice(0, Math.min(3, rows.length));
    const broken = 1 - system.reduce((sum, row) => sum + row.win, 0);
    const front = rows.filter((row) => row.horse.role === 'front').map((row) => row.horse.number);
    const read = rows.filter((row) => row.horse.role && row.horse.role !== 'unknown').length;
    const tempo = read < 3 ? 'Koşu stili için yeterli derece yok, tempo hesaba katılmadı.'
      : front.length >= 2 ? `Tahmini ön grup ${front.join(', ')}: çekilişlerin ${pct(scenes.war)} kadarında çoklu kaçak savaşı çıkıyor.`
        : front.length === 1 ? `Tahmini tek ön grup atı ${front[0]}: çekilişlerin ${pct(scenes.lone)} kadarında önde yalnız kalıyor.`
          : 'Belirgin kaçak yok, tempo yavaş bekleniyor.';
    const evidence = (row, picked) => [...new Set([...picked.map((item) => item.evidence), ...(row.horse.score !== null ? ['score'] : row.horse.agf !== null ? ['agf'] : [])])];

    const top3 = system.map((row) => {
      const minus = reasonsOf(row.horse, row.features, weights, -1);
      const warned = row.horse.signals.filter((signal) => signal.tone === 'risk').map(labelOf);
      const against = [...minus, ...warned.filter((item) => !minus.some((other) => other.evidence === item.evidence))].slice(0, 3);
      const market = row.horse.agf === null ? null : row.horse.agf / 100;
      const risk = !chosen.includes(row) ? 'yuksek' : warned.length >= 2 || (market !== null && row.win < 0.85 * market) ? 'orta' : 'dusuk';
      return { number: row.horse.number, risk, reason: `Simülasyonda ${pct(row.win)} kazanıyor. ${against.length ? `Aleyhine: ${joined(against)}.` : 'Aleyhine belirgin işaret yok.'}`, evidence: evidence(row, against) };
    });
    const pick = middle[0];
    // Tempo gerekçesi ancak öğrenilen etki artıysa ve o sahne çekilişlerde ağır basıyorsa yazılır.
    const pace = !pick ? null
      : pick.horse.role === 'closer' && scenes.war >= 0.5 && (weights.warCloser || 0) + (weights.midWarCloser || 0) > 0.03 ? { evidence: 'role', text: 'çoklu kaçakta geriden geliyor' }
        : pick.horse.role === 'front' && scenes.lone >= 0.5 && (weights.loneFront || 0) + (weights.midLoneFront || 0) > 0.03 ? { evidence: 'role', text: 'önde yalnız kalabilir' } : null;
    const why = pick ? [...reasonsOf(pick.horse, pick.features, weights, 1), ...(pace ? [pace] : [])] : [];
    const hidden = pick ? { number: pick.horse.number, reason: `4-6. sıranın en güçlüsü: ${pct(pick.win)}. ${why.length ? `Lehine: ${joined(why)}.` : 'Öne çıkaran ayrı bir işaret yok, en az zayıf olan aday.'}`, evidence: evidence(pick, why) } : null;
    const out = system.filter((row) => !chosen.includes(row));
    const into = chosen.filter((row) => !system.includes(row));
    const list = (items) => items.map((row) => `${row.horse.number} (${pct(row.win)})`).join(', ');
    const tripleReason = into.length ? `${list(out)} yerine ${list(into)}: çekilişlerde daha sık kazanıyor.` : pick ? `A-B-C korundu: en güçlü dışarıdaki aday ${list([pick])}, üçüncü seçim ${list([chosen.at(-1)])}.` : 'Koşuda üçten fazla at yok, A-B-C korundu.';
    return {
      answer: { scenario: `${tempo} İlk üçün dışından kazanan çıkma payı ${pct(broken)}.`, top3, hidden, triple: chosen.map((row) => row.horse.number), tripleReason },
      detail: { version: VERSION, weights: trained.version, win: Object.fromEntries(rows.map((row) => [row.horse.number, Math.round(1000 * row.win) / 1000])), broken: Math.round(1000 * broken) / 1000, scenes }
    };
  }

  return { VERSION, DRAWS, KEYS, HUNTER, PRIOR, featuresOf, expectedTempo, simulate, interpret };
});
