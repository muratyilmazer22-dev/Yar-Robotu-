// v340.0 — ORİJİNAL UZMAN KOPYASI (`localAstraCore`).
//
// Baş Orkestratör Şef'in (GPT-6.3 Astra) OpenAI'sız, çevrimdışı ve ömür boyu ücretsiz çalışan
// deterministik kopyası. Girdi: `lib/astra-orchestrator.js` `buildInput()` çıktısı
// (`OrchestratorInput`) — yani deterministik robotların GERÇEK rakamları. Çıktı: canlı Şef ile
// AYNI rapor şeması (`verdict`, `favoriteRisks`, `sleepers`, `coupon`, `notes`) + `steps`
// (4 adımlı muhakeme izi) + `learning` (Supabase `learning_state` adaptasyonu).
//
// KURALLAR (bağlayıcı):
//   * Uydurma yok: her kanıt cümlesi bültendeki/öğrenme hafızasındaki somut bir sayıya dayanır.
//     Veri yoksa o kural susar (`null` eşik → kanıt üretilmez).
//   * Determinizm: `Math.random`, `Date.now`, `new Date` YOKTUR. Aynı girdi → aynı rapor.
//   * Puanlama kuralı: Puanlama, kolon dağıtımı (KURAL A/B), birim fiyat (1,25/1,00 TL) ve 6/6
//     matematiği DEĞİŞMEZ; bu katman yalnız danışmanlık üretir.
//   * Çekirdek dokunulmaz: bu dosya `CORE_LOCK.json` içinde değildir.
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./form-parser') : root.RaceFormParser);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RaceLocalAstraCore = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function (formParser) {
  const VERSION = 'local-astra-core-1.2.0';
  const ENGINE = 'localAstraCore';
  const ENGINE_LABEL = 'Orijinal Uzman Kopyası (localAstraCore)';

  // Öğrenme adaptasyonu: bu eşiğin altında çarpan UYGULANMAZ (gürültü yazılmaz).
  const MIN_LEARNING_SAMPLES = 12;
  const FACTOR_MIN = 0.5;
  const FACTOR_MAX = 1.5;

  // Tempo eşikleri `lib/race-dynamics-engine.js` ile BİREBİR aynıdır (testle pinlenir).
  const ROLE_PACE_LOW = 0.33;
  const ROLE_PACE_HIGH = 0.67;
  const FRONT_STALL_MAX = 8;
  const CLOSER_FORM_MIN = 45;
  const HIGH_PACE_SPREAD = 0.08;
  const MIN_PACE_RUNNERS = 3;

  // Sürpriz radarı bandı: brief gereği puan sıralamasında 5.–10. sıra.
  const SLEEPER_MIN_RANK = 5;
  const SLEEPER_MAX_RANK = 10;
  const SLEEPER_MIN_EVIDENCE = 2;

  // Favori tuzağı bandı: puan sıralamasında 1.–2. sıra (+ yalnız çok yüksek riskte 3.).
  const TRAP_MAX_RANK = 2;
  const TRAP_INCLUDE_THIRD_RISK = 1.2;
  const SEVERITY_HIGH = 1.2;
  const SEVERITY_MEDIUM = 0.7;

  // v344.0 — Astra karar kuralları (DANIŞMANLIK). Kupon matematiği/KURAL A-B değişmez.
  // 1) Kaos ayak tek yasağı ve bütçe kaydırma
  const CHAOS_TOP2_MAX = 55;          // ilk-2 AGF payı bunun altındaysa kaos/riskli
  const CHAOS_MIN_PICKS = 4;          // kaos ayağa en az 4 at
  const CHAOS_WIDE_FIELD = 12;        // 12+ atlı kaos ayağında 5 at
  const CHAOS_WIDE_MIN_PICKS = 5;
  // 2) Yabancı yarış kuralları (ABD / İngiltere / Fransa)
  const FOREIGN_STRONG_AGF = 45;      // AGF >= %45 güçlü favori (Tampa Bay PINPOINT %60)
  const FOREIGN_KGS_RISK = 60;        // 60+ gün ağır risk
  const FOREIGN_KGS_FRESH = 25;       // 25- gün taze/formda öncelik
  // 3) Son yarış tuzağı + derece/kilo koruması
  const HIDDEN_FORM_MIN_EVIDENCE = 2;
  const HIDDEN_FORM_WEIGHT_GAP = 4;   // 4+ kg sıklet avantajı
  const HIDDEN_FORM_KGS_FRESH = 14;
  // 4) Maiden koşu kuralı
  const MAIDEN_MAX_STARTS = 3;        // 1-3 start = taze
  const MAIDEN_PLACED = [2, 3, 4];    // ilk yarışında 2.-4.

  function formDigits(form) {
    return formParser.finishesOf(form);
  }
  function lastTwoOf(form) {
    return formDigits(form).slice(-2);
  }
  // Son yarış EN SAĞDAKİ hanedir (0 = 10. ve sonrası); ilk hane en eski koşudur.
  function lastInTable(form) {
    const last = formDigits(form).at(-1);
    return last !== undefined && last <= 3;
  }
  // "1.24.10" → 84.10 sn (En İyi Derece karşılaştırması için).
  function timeSeconds(value) {
    const matched = String(value ?? '').trim().match(/^(\d+)\.(\d{1,2})\.(\d{1,2})$/);
    if (!matched) return null;
    return Number(matched[1]) * 60 + Number(matched[2]) + Number(matched[3]) / 100;
  }
  function isForeignLeg(leg) {
    if (leg?.foreign === true) return true;
    const country = String(leg?.country ?? '').toUpperCase();
    if (!country) return false;
    if (country === 'TR' || country === 'TÜRKİYE' || country === 'TURKIYE') return false;
    return /ABD|USA|US\b|İNGİLTERE|INGILTERE|GB\b|UK\b|FRANSA|FRANCE|FR\b|AVUSTRALYA|KANADA|ALMANYA|İRLANDA/.test(country);
  }
  function isDirtSurface(surface) {
    return /kum|dirt|toprak|sentetik|tapeta/i.test(String(surface ?? ''));
  }

  function num(value, digits = 2) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return null;
    const factor = 10 ** digits;
    return Math.round(parsed * factor) / factor;
  }

  function clamp(value, min = 0, max = 100) {
    if (!Number.isFinite(Number(value))) return min;
    return Math.min(max, Math.max(min, Number(value)));
  }

  function median(values) {
    const list = values.map(Number).filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
    if (!list.length) return null;
    const middle = Math.floor(list.length / 2);
    return list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2;
  }

  function percentile(values, ratio) {
    const list = values.map(Number).filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
    if (!list.length) return null;
    const index = Math.min(list.length - 1, Math.max(0, Math.floor(list.length * ratio)));
    return list[index];
  }

  function legHorses(leg) {
    return Array.isArray(leg?.horses) ? leg.horses : [];
  }

  // ------------------------------------------------------------ 1) alan istatistiği
  function fieldStats(leg) {
    const horses = legHorses(leg);
    const weights = horses.map((horse) => num(horse.kg, 1)).filter((value) => value !== null);
    const paces = horses.map((horse) => Number(horse.timePace)).filter((value) => Number.isFinite(value) && value > 0);
    return {
      fieldSize: horses.length,
      weightMedian: num(median(weights), 1),
      weightMean: weights.length ? num(weights.reduce((sum, value) => sum + value, 0) / weights.length, 1) : null,
      paces,
      paceLow: percentile(paces, ROLE_PACE_LOW),
      paceHigh: percentile(paces, ROLE_PACE_HIGH)
    };
  }

  // ------------------------------------------------------------ 2) tempo modellemesi
  // Rol/senaryo kuralı `lib/race-dynamics-engine.js` ile aynı eşikleri kullanır; orada koşu
  // nesnesi + `features.form` okunur, burada özet (digest) alanları okunur. Stil verisi
  // (`runningStyle`) bültende yoksa rol "vekil" olarak işaretlenir — uydurma stil yazılmaz.
  function horseRole(horse, stats) {
    const style = String(horse?.runningStyle || horse?.style || '').toLowerCase();
    const folded = style
      .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c');
    if (folded) {
      if (/front|onde|lider|kacak|pace|leading/.test(folded)) return { role: 'front', source: 'runningStyle', proxy: false };
      if (/closer|sprinter|geriden|bekleyen|kapanis/.test(folded)) return { role: 'closer', source: 'runningStyle', proxy: false };
      if (/stalker|taktik|takip|presser|on-grup/.test(folded)) return { role: 'tactical', source: 'runningStyle', proxy: false };
    }
    const pace = Number(horse?.timePace);
    if (!Number.isFinite(pace) || pace <= 0 || stats.paceLow === null || stats.paceHigh === null) {
      return { role: 'unknown', source: 'veri-yok', proxy: true };
    }
    const stall = num(horse?.stall, 0);
    const form = num(horse?.features?.form, 1);
    if (pace <= stats.paceLow && (stall === null || stall <= FRONT_STALL_MAX)) {
      return { role: 'front', source: 'timePace+kulvar (vekil)', proxy: true };
    }
    if (pace >= stats.paceHigh && (form === null || form >= CLOSER_FORM_MIN)) {
      return { role: 'closer', source: 'timePace+form (vekil)', proxy: true };
    }
    return { role: 'tactical', source: 'timePace (vekil)', proxy: true };
  }

  const SCENARIO_LABELS = Object.freeze({
    'olu-tempo': 'Ölü tempo (kaçak yok)',
    'tek-kacak': 'Tek kaçak (kaçak avantajı)',
    dengeli: 'Dengeli tempo',
    'yuksek-tempo': 'Yüksek tempo (kapanışçı avantajı)',
    'veri-yetersiz': 'Tempo verisi yetersiz'
  });

  function paceModel(leg) {
    const horses = legHorses(leg);
    const stats = fieldStats(leg);
    const roles = horses.map((horse) => ({ n: horse.n, rank: horse.rank, name: horse.name, ...horseRole(horse, stats) }));
    const known = roles.filter((entry) => entry.role !== 'unknown');
    if (known.length < MIN_PACE_RUNNERS) {
      return {
        scenario: 'veri-yetersiz',
        label: SCENARIO_LABELS['veri-yetersiz'],
        note: `Yalnız ${known.length} atın rolü gerçek tempo verisinden belirlenebildi (en az ${MIN_PACE_RUNNERS} gerekir).`,
        front: null,
        closer: null,
        spread: null,
        roles,
        proxy: true
      };
    }
    const front = known.filter((entry) => entry.role === 'front').length;
    const closer = known.filter((entry) => entry.role === 'closer').length;
    const paces = stats.paces;
    const spread = paces.length > 1 ? num((Math.max(...paces) - Math.min(...paces)) / Math.max(...paces), 4) : 0;
    let scenario = 'dengeli';
    if (front === 0) scenario = 'olu-tempo';
    else if (front === 1) scenario = 'tek-kacak';
    else if (front >= 3 || (front >= 2 && spread !== null && spread >= HIGH_PACE_SPREAD)) scenario = 'yuksek-tempo';
    const note = scenario === 'yuksek-tempo'
      ? `${front} kaçak/ön grup at ölçüldü; sert tempo bekleniyor, kapanışçı rolündeki atlar tek başına faydalanabilir.`
      : scenario === 'tek-kacak'
        ? 'Tek kaçak/ön grup at ölçüldü; ölü tempo ve kaçak avantajı senaryosu izlenir.'
        : scenario === 'olu-tempo'
          ? 'Kaçak rolü belirlenemedi; tempo ölü olabilir, taktik takipçiler öne çıkabilir.'
          : `${front} kaçak/ön grup at ölçüldü; dengeli tempo bekleniyor.`;
    return { scenario, label: SCENARIO_LABELS[scenario], note, front, closer, spread, roles, proxy: roles.some((entry) => entry.proxy) };
  }

  // ------------------------------------------------------------ 3) öğrenme adaptasyonu
  // Supabase `learning_state` GERÇEK alanları: `robotScorecards` (robot karnesi, çarpan 0,5–1,5,
  // min 12 örneklem), `riskThresholds` (kayıp yaşanan bağlamlar), `orchestrator.contexts`
  // (bağlam isabet oranları). Buradan yalnız DANIŞMANLIK çarpanları türetilir; ağırlıklara yazılmaz.
  const SLEEPER_BOT = /form|maiden|pedigree|jockey|workout|pace|speed|s20|track|distance/i;
  const TRAP_BOT = /handicap|class|weight|kgs|rest|draw|market/i;

  function adaptiveWeights(learningState) {
    const state = learningState && typeof learningState === 'object' ? learningState : {};
    const cards = Object.values(state.robotScorecards || {}).filter((card) => card && card.overall);
    const usable = cards.filter((card) => Number(card.overall.samples) >= MIN_LEARNING_SAMPLES && Number.isFinite(Number(card.overall.factor)));
    const average = (list) => {
      if (!list.length) return null;
      const total = list.reduce((sum, value) => sum + value, 0);
      return num(total / list.length, 3);
    };
    const bounded = (value) => (value === null ? 1 : num(Math.min(FACTOR_MAX, Math.max(FACTOR_MIN, value)), 3));
    const sleeperFactor = bounded(average(usable.filter((card) => SLEEPER_BOT.test(String(card.botId || ''))).map((card) => Number(card.overall.factor))));
    const trapFactor = bounded(average(usable.filter((card) => TRAP_BOT.test(String(card.botId || ''))).map((card) => Number(card.overall.factor))));
    const traps = Object.entries(state.riskThresholds || {})
      .filter(([, value]) => value && Number(value.losses) > 0)
      .map(([context, value]) => ({ context: String(context).slice(0, 32), losses: Number(value.losses) || 0, samples: Number(value.samples) || 0, minPicks: Number(value.minPicks) || 0 }))
      .sort((a, b) => b.losses - a.losses)
      .slice(0, 6);
    const contexts = Object.entries(state.orchestrator?.contexts || {})
      .filter(([, bucket]) => bucket && Number(bucket.samples) >= MIN_LEARNING_SAMPLES)
      .map(([context, bucket]) => ({
        context: String(context).slice(0, 32),
        samples: Number(bucket.samples) || 0,
        hitRate: num((Number(bucket.hits) || 0) / Number(bucket.samples) * 100, 1),
        top3Rate: num((Number(bucket.top3) || 0) / Number(bucket.samples) * 100, 1)
      }))
      .sort((a, b) => b.samples - a.samples)
      .slice(0, 6);
    const notes = [];
    if (!usable.length) {
      notes.push(`Öğrenme çarpanı uygulanmadı: ${MIN_LEARNING_SAMPLES}+ örneklemli robot karnesi yok (mevcut ${cards.length} kayıt).`);
    } else {
      notes.push(`${usable.length} robot karnesi (≥${MIN_LEARNING_SAMPLES} örneklem) okundu; sürpriz çarpanı ${sleeperFactor}, tuzak çarpanı ${trapFactor}.`);
    }
    const weakContexts = contexts.filter((entry) => entry.hitRate !== null && entry.hitRate < 20);
    if (weakContexts.length) {
      notes.push(`Zayıf bağlam: ${weakContexts.map((entry) => `${entry.context} (%${entry.hitRate} isabet / ${entry.samples})`).join(', ')}.`);
    }
    return {
      source: usable.length ? 'learning_state' : 'empty',
      samples: Number(state.samples?.outcomes) || 0,
      factors: { sleeper: sleeperFactor, trap: trapFactor },
      bots: usable.slice(0, 8).map((card) => ({ bot: String(card.botId || '').slice(0, 24), factor: num(Number(card.overall.factor), 2), samples: Number(card.overall.samples) || 0 })),
      traps,
      contexts,
      notes
    };
  }

  // ------------------------------------------------------------ 4) favori tuzağı
  function strongFavoriteDisadvantage(horse) {
    const rows = [];
    if (Number.isFinite(horse.kgs) && horse.kgs >= FOREIGN_KGS_RISK) rows.push(`KGS ${horse.kgs} gün`);
    if (Number.isFinite(horse.kgExtra) && horse.kgExtra >= 2) rows.push(`+${horse.kgExtra} kg fazla`);
    if ((horse.flags || []).includes('ilk kez pist')) rows.push('ilk kez pist');
    const coverage = coverageOf(horse);
    if (coverage !== null && coverage < 40) rows.push(`veri kapsamı %${num(coverage, 1)}`);
    return rows;
  }

  function favoriteTraps(leg, context) {
    const horses = legHorses(leg);
    const stats = context.stats;
    const pace = context.pace;
    const adaptive = context.adaptive;
    const distance = Number(leg?.distance) || null;
    const foreign = isForeignLeg(leg);
    const rows = [];
    const scanLimit = TRAP_MAX_RANK + 1;
    for (const horse of horses.slice(0, scanLimit)) {
      const rank = Number(horse.rank) || 0;
      const strongForeignFavorite = foreign && rank === 1 && Number(horse.agf) >= FOREIGN_STRONG_AGF;
      const evidences = [];
      let weight = 0;
      const trackFit = horse.features?.trackFit;
      const classHistory = horse.features?.classHistory;

      if (Number.isFinite(horse.kg) && stats.weightMedian !== null && horse.kg >= stats.weightMedian + 2.5 && distance !== null && distance >= 1600) {
        evidences.push(`ağır sıklet + uzun mesafe (${horse.kg} kg · saha medyanı ${num(stats.weightMedian, 1)} kg · ${distance} m)`);
        weight += 0.8;
      }
      if (Number.isFinite(horse.kgs) && horse.kgs >= 60 && (trackFit === undefined || trackFit === null || Number(trackFit) < 40)) {
        evidences.push(`uzun ara + pist geçmişi yok/zayıf (KGS ${horse.kgs} gün${trackFit === undefined || trackFit === null ? ', pist uyumu ölçülmedi' : `, pist uyumu ${num(trackFit, 1)}`})`);
        weight += (foreign || horse.kgs >= 120) ? 1.2 : 0.7 * adaptive.factors.trap;
      } else if (foreign && Number.isFinite(horse.kgs) && horse.kgs >= FOREIGN_KGS_RISK) {
        evidences.push(`yabancı kartta uzun ara (KGS ${horse.kgs} gün ≥ 60) — ağır risk`);
        weight += 1.2;
      }
      const frontRole = (pace.roles || []).find((entry) => Number(entry.n) === Number(horse.n));
      if (pace.scenario === 'yuksek-tempo' && frontRole?.role === 'front') {
        evidences.push(`önde aşırı tempo baskısı (${pace.front} kaçak/ön grup · tempo yayılımı ${pace.spread})`);
        weight += 0.6;
      }
      if (Number.isFinite(classHistory) && Number(classHistory) < 40 && lastInTable(horse.form) && Number.isFinite(horse.kgs) && horse.kgs <= 30) {
        evidences.push(`sınıf atlama riski (sınıf geçmişi ${num(classHistory, 1)} · Son 6 ${horse.form} · KGS ${horse.kgs})`);
        weight += 0.5 * adaptive.factors.trap;
      }
      if (Number.isFinite(horse.stall) && horse.stall >= 10 && distance !== null && distance <= 1400) {
        evidences.push(`dış kulvar + kısa mesafe (St ${horse.stall} · ${distance} m)`);
        weight += 0.4;
      }
      if (Number.isFinite(horse.marketRank) && horse.marketRank >= 4) {
        evidences.push(`piyasa modeli desteklemiyor (piyasa sırası ${horse.marketRank})`);
        weight += 0.5;
      }
      const coverage = coverageOf(horse);
      if (coverage !== null && coverage < 40) {
        evidences.push(`veri kapsamı düşük (%${num(coverage, 1)})`);
        weight += 0.3;
      }
      if (strongForeignFavorite) {
        // Kural 2: yabancı kartta AGF >= %45 güçlü favori, GEÇERLİ dezavantaj yoksa tuzağa
        // yazılmaz (kupon dışı bırakılmaz; banko adayıdır). Dezavantaj varsa normal tarama sürer.
        const disadvantage = strongFavoriteDisadvantage(horse);
        if (!disadvantage.length) continue;
        evidences.push(`güçlü yabancı favori ama dezavantaj: ${disadvantage.join(' · ')}`);
      }
      if (!evidences.length) continue;
      // Brief: favori tuzağı 1.-2. sıra. 3. sıra YALNIZ çok yüksek riskle (>=1,2) listelenir.
      if (rank > TRAP_MAX_RANK && weight < TRAP_INCLUDE_THIRD_RISK) continue;
      const severity = weight >= SEVERITY_HIGH ? 'yüksek' : weight >= SEVERITY_MEDIUM ? 'orta' : 'düşük';
      rows.push({
        leg: Number(leg?.leg) || 0,
        number: horse.n,
        name: horse.name,
        rank,
        severity,
        riskScore: num(weight, 2),
        evidenceCount: evidences.length,
        risks: evidences
      });
    }
    return rows.sort((a, b) => b.riskScore - a.riskScore || a.rank - b.rank);
  }

  function coverageOf(horse) {
    return num(horse?.coverage);
  }

  // ------------------------------------------------------------ 5) sürpriz radarı
  function sleeperRadar(leg, context) {
    const horses = legHorses(leg);
    const stats = context.stats;
    const pace = context.pace;
    const adaptive = context.adaptive;
    const distance = Number(leg?.distance) || null;
    const candidates = [];
    for (const horse of horses) {
      const rank = Number(horse.rank) || 0;
      if (rank < SLEEPER_MIN_RANK || rank > SLEEPER_MAX_RANK) continue;
      // Kural 2: yabancı kartta KGS >= 60 ağır risk — sürpriz adayı sayılmaz.
      if (isForeignLeg(leg) && Number.isFinite(horse.kgs) && horse.kgs >= FOREIGN_KGS_RISK) continue;
      const evidence = [];
      let weight = 0;
      const features = horse.features || {};
      const roleEntry = (pace.roles || []).find((entry) => Number(entry.n) === Number(horse.n));
      // Kural 3: son 1-2 yarışı 6./7. + taze dönüş → gizli form kanıtı.
      const lastTwo = lastTwoOf(horse.form);
      if (lastTwo.some((digit) => digit === 6 || digit === 7) && Number.isFinite(horse.kgs) && horse.kgs <= HIDDEN_FORM_KGS_FRESH) {
        evidence.push(`gizli form + taze dönüş (son yarış 6./7. · KGS ${horse.kgs} gün)`);
        weight += 0.7;
      }
      // Kural 4: Maiden'de taze isim (1-3 start, ilk yarış 2.-4. veya iç start) kanıtı.
      if (/maiden|bakire/i.test(String(leg?.type || ''))) {
        const digits = formDigits(horse.form);
        const starts = digits.length;
        const first = digits[0];
        const inner = Number(horse.stall) >= 1 && Number(horse.stall) <= 3;
        if (starts >= 1 && starts <= MAIDEN_MAX_STARTS && (MAIDEN_PLACED.includes(first) || inner)) {
          evidence.push(`maiden taze isim (${starts} start${first ? ` · ilk yarış ${first}.` : ''}${inner ? ` · St ${horse.stall}` : ''})`);
          weight += 0.7;
        }
      }
      if (Number.isFinite(features.distanceFit) && features.distanceFit >= 60) {
        evidence.push(`sevdiği mesafe (mesafe uyumu ${num(features.distanceFit, 1)}${distance ? ` · ${distance} m` : ''})`);
        weight += 0.9;
      }
      if (Number.isFinite(features.trackFit) && features.trackFit >= 60) {
        evidence.push(`sevdiği pist (pist uyumu ${num(features.trackFit, 1)})`);
        weight += 0.9;
      }
      if (Number.isFinite(horse.kg) && stats.weightMedian !== null && horse.kg <= stats.weightMedian - 2) {
        evidence.push(`ciddi kilo avantajı (${horse.kg} kg · saha medyanı ${num(stats.weightMedian, 1)} kg)`);
        weight += 0.8;
      } else if (Number.isFinite(features.weightFit) && features.weightFit >= 70) {
        evidence.push(`sıklet avantajı (kilo uyumu ${num(features.weightFit, 1)})`);
        weight += 0.6;
      }
      if (Number.isFinite(features.jockeyFit) && features.jockeyFit >= 60) {
        evidence.push(`formda jokey (jokey uyumu ${num(features.jockeyFit, 1)}${horse.jockey ? ` · ${horse.jockey}` : ''})`);
        weight += 0.7;
      }
      if (Number.isFinite(features.workoutFit) && features.workoutFit >= 65) {
        evidence.push(`galop sıçraması (idman endeksi ${num(features.workoutFit, 1)})`);
        weight += 0.7;
      }
      if (pace.scenario === 'yuksek-tempo' && roleEntry?.role === 'closer') {
        evidence.push(`tempodan tek başına fayda (${pace.front} kaçak · kapanışçı rolü)`);
        weight += 1.0;
      } else if ((pace.scenario === 'tek-kacak' || pace.scenario === 'olu-tempo') && roleEntry?.role === 'front' && pace.front === 1) {
        evidence.push('rakipsiz kaçak (tek kaçak · ölü tempo)');
        weight += 1.0;
      }
      if (Number.isFinite(features.pedigree) && features.pedigree >= 55 && rank >= SLEEPER_MIN_RANK) {
        evidence.push(`az koşmuş pedigri avantajı (soy puanı ${num(features.pedigree, 1)})`);
        weight += 0.6;
      }
      if (Number.isFinite(horse.marketRank) && Number.isFinite(rank) && horse.marketRank <= rank - 2) {
        evidence.push(`piyasa modelden iyi görüyor (piyasa sırası ${horse.marketRank})`);
        weight += 0.5;
      }
      if (Number.isFinite(features.s20Fit) && features.s20Fit >= 65) {
        evidence.push(`hazır dönüş (s20 endeksi ${num(features.s20Fit, 1)})`);
        weight += 0.5;
      }
      if (evidence.length < SLEEPER_MIN_EVIDENCE) continue;
      const scaled = weight * adaptive.factors.sleeper;
      candidates.push({
        leg: Number(leg?.leg) || 0,
        number: horse.n,
        name: horse.name,
        rank,
        score: num(horse.score, 1),
        sleeperScore: Math.round(clamp(20 + 16 * scaled, 20, 100)),
        evidenceCount: evidence.length,
        evidence: evidence.slice(0, 5)
      });
    }
    return candidates
      .sort((a, b) => b.sleeperScore - a.sleeperScore || b.evidenceCount - a.evidenceCount || a.rank - b.rank)
      .slice(0, 3);
  }

  // ------------------------------------------------------------ 6) alt robot çelişki denetimi
  // "Çelişki" yalnız ÖLÇÜLEN iki sinyal ters düştüğünde yazılır (uydurma yok).
  function contradictionAudit(leg, context) {
    const horses = legHorses(leg);
    const rows = [];
    const leader = horses[0];
    if (leader) {
      const marketRank = Number(leader.marketRank);
      const rank = Number(leader.rank) || 1;
      if (Number.isFinite(marketRank) && marketRank >= 3) {
        rows.push({
          leg: Number(leg?.leg) || 0,
          kind: 'model-piyasa',
          level: marketRank >= 5 ? 'yüksek' : 'orta',
          detail: `Model lideri piyasa sırasında ${marketRank}. (model #1, piyasa #${marketRank})`
        });
      }
      const coverage = coverageOf(leader);
      if (coverage !== null && coverage < 45) {
        rows.push({
          leg: Number(leg?.leg) || 0,
          kind: 'veri-kapsamı',
          level: coverage < 30 ? 'yüksek' : 'orta',
          detail: `Model lideri düşük veri kapsamıyla önde (%${num(coverage, 1)} kapsam).`
        });
      }
      const agfTop2 = num(leg?.top2AgfShare, 1);
      if (agfTop2 === null) {
        rows.push({ leg: Number(leg?.leg) || 0, kind: 'piyasa-verisi', level: 'düşük', detail: 'AGF verisi yok; piyasa dağılımı ölçülemedi.' });
      } else if (num(leader.agf) !== null && rank === 1 && agfTop2 < 45) {
        rows.push({
          leg: Number(leg?.leg) || 0,
          kind: 'dağınık-piyasa',
          level: 'orta',
          detail: `Piyasa dağınık (ilk-2 AGF payı %${num(agfTop2, 1)}); lider tek başına güvenilir değil.`
        });
      }
    }
    const pace = context.pace;
    if (pace.scenario === 'veri-yetersiz') {
      rows.push({ leg: Number(leg?.leg) || 0, kind: 'tempo-verisi', level: 'düşük', detail: pace.note });
    }
    return rows;
  }

  // ------------------------------------------------------------ 7) esnek tartım (v340.0)
  // Brief: "tek bir kurala takılıp kalmama". Ağır kilo, tempo baskısı, sınıf farkı ve pist
  // şartları TEK eşiğe bağlı kalmadan BİRLİKTE tartılır: her aile 0–100 kanıt gücü üretir,
  // veri yoksa `null` kalır (uydurma yok). Güçlü kanıt birleştiğinde (≥3 aile ve hepsi ≥60)
  // model lideri olmayan at için "inisiyatif" önerilir; tek aile varsa ısrar edilmez.
  const FAMILY_WEIGHTS = Object.freeze({ classHistory: 0.3, tempo: 0.25, weight: 0.25, track: 0.2 });
  const CONVERGENCE_MIN = 60;
  const CONFLICT_SUPPORT = 70; // bir aile bu kadar destekliyor...
  const CONFLICT_OPPOSE = 30;  // ...başka bir aile bu kadar karşı çıkıyorsa çelişki
  const INITIATIVE_MIN_FAMILIES = 3;

  function familyScores(horse, stats, pace) {
    const features = horse?.features || {};
    // Sıklet: saha medyanından hafif olan yüksek puan (12 puan/kg, 0–100).
    const weight = Number.isFinite(horse?.kg) && stats.weightMedian !== null
      ? num(clamp(50 + (stats.weightMedian - horse.kg) * 12, 0, 100), 1)
      : null;
    const role = (pace.roles || []).find((entry) => Number(entry.n) === Number(horse?.n));
    let tempo = null;
    if (role && role.role !== 'unknown' && pace.scenario !== 'veri-yetersiz') {
      if (pace.scenario === 'yuksek-tempo') tempo = role.role === 'closer' ? 85 : role.role === 'front' ? 25 : 50;
      else if (pace.scenario === 'tek-kacak' || pace.scenario === 'olu-tempo') tempo = role.role === 'front' ? 80 : 50;
      else tempo = 50;
    }
    const tableBonus = lastInTable(horse?.form) ? 10 : 0;
    const klass = Number.isFinite(features.classHistory) ? num(clamp(features.classHistory + tableBonus, 0, 100), 1) : null;
    const trackParts = [features.trackFit, features.distanceFit].filter((value) => Number.isFinite(value)).map(Number);
    const track = trackParts.length ? num(clamp(trackParts.reduce((sum, value) => sum + value, 0) / trackParts.length, 0, 100), 1) : null;
    return { weight, tempo, classHistory: klass, track };
  }

  function flexibleWeighing(leg, context) {
    const rows = legHorses(leg).map((horse) => {
      const families = familyScores(horse, context.stats, context.pace);
      const available = Object.entries(families).filter(([, value]) => value !== null);
      const evidenceCount = available.length;
      let balance = null;
      if (evidenceCount) {
        const totalWeight = available.reduce((sum, [key]) => sum + FAMILY_WEIGHTS[key], 0);
        balance = num(available.reduce((sum, [key, value]) => sum + value * FAMILY_WEIGHTS[key], 0) / totalWeight, 1);
      }
      const values = available.map(([, value]) => value);
      const spread = values.length > 1 ? num(Math.max(...values) - Math.min(...values), 1) : null;
      const conflict = values.length > 1 && Math.max(...values) >= CONFLICT_SUPPORT && Math.min(...values) <= CONFLICT_OPPOSE;
      const verdict = evidenceCount < 2
        ? 'yetersiz veri'
        : conflict
          ? 'çelişki'
          : evidenceCount >= INITIATIVE_MIN_FAMILIES && values.every((value) => value >= CONVERGENCE_MIN)
            ? 'güçlü birleşim'
            : 'dengeli';
      return {
        number: horse.n,
        name: horse.name,
        rank: Number(horse.rank) || 0,
        families,
        evidenceCount,
        balance,
        spread,
        verdict,
        initiative: false
      };
    });
    const initiatives = rows
      .filter((row) => row.verdict === 'güçlü birleşim' && row.rank > 1)
      .sort((a, b) => b.balance - a.balance || a.rank - b.rank)
      .slice(0, 2);
    for (const row of initiatives) row.initiative = true;
    return { rows, initiatives };
  }

  // ------------------------------------------------------------ 8) ayak düzeyinde kapsam
  // Brief: "temiz onaylı" ayaklarda kapsamı DARALT (banko/çatı), riskli ayaklarda küçük kurguda
  // güvenli alternatifi, büyük kurguda `sleeperScan` adayını kapsama AL. Bu bölüm YALNIZ
  // danışmanlıktır: kolon dağıtımı (KURAL A/B) ve kupon matematiği değişmez; hesaplar mevcut
  // plan sayıları ve birim fiyatla yapılır (kolon = sayaçların çarpımı, TL = kolon × birim).
  const COVERAGE_CLEAN_TOP2 = 55;
  const COVERAGE_BANKO_COVERAGE = 60;

  function planCounts(input, legCount) {
    const draft = (Array.isArray(input?.couponDraft) ? input.couponDraft : []).find((coupon) => Array.isArray(coupon?.picks) && coupon.picks.length);
    const picks = new Map();
    if (draft) for (const pick of draft.picks) picks.set(Number(pick.leg), (Array.isArray(pick.numbers) ? pick.numbers : []).map(Number).filter(Number.isFinite));
    const counts = [];
    // Eküri tek seçimdir: `count` varsa kolon hesabı at sayısını değil onu kullanır.
    const units = new Map((draft?.picks || []).map((pick) => [Number(pick.leg), Number(pick.count) || 0]));
    for (let leg = 1; leg <= legCount; leg += 1) counts.push(units.get(leg) || (picks.get(leg) || []).length || 1);
    return { draft, picks, counts };
  }

  function productOf(list) {
    return list.reduce((total, value) => total * Math.max(1, Number(value) || 1), 1);
  }

  function coveragePlan(legInputs, analyses, input) {
    const unitPrice = Number(input?.meta?.unitPrice) > 0 ? Number(input.meta.unitPrice) : null;
    const budget = Number(input?.meta?.budget) > 0 ? Number(input.meta.budget) : null;
    const { draft, picks, counts } = planCounts(input, analyses.length);
    const columnsNow = draft?.columns > 0 ? Number(draft.columns) : productOf(counts);
    // Hedef sayaçlar: öneri tek tek ayaklarda üretilir, kolon/tutar EN SON tek çarpımdan gelir
    // (mevcut planın gerçek kolon sayısıyla oransal olarak tutarlı kalır).
    const targets = counts.slice();
    const rows = analyses.map((entry, index) => {
      const current = picks.get(entry.leg) || [];
      const legInput = legInputs[index] || {};
      const horses = legHorses(legInput);
      const top2 = num(legInput.top2AgfShare, 1) ?? NaN;
      const leader = horses.find((horse) => Number(horse.rank) === 1) || horses[0] || null;
      const trapSeverity = entry.traps.reduce((worst, row) => (row.severity === 'yüksek' ? 3 : row.severity === 'orta' && worst < 2 ? 2 : worst), 0);
      const highContradiction = entry.contradictions.some((row) => row.level === 'yüksek');
      const risky = trapSeverity >= 3 || highContradiction || (trapSeverity >= 2 && entry.sleepers.length > 0);
      const clean = !entry.traps.length && !entry.contradictions.length && entry.pace.scenario !== 'veri-yetersiz' && Number.isFinite(top2) && top2 >= COVERAGE_CLEAN_TOP2;
      const countNow = Math.max(1, counts[index] || current.length || 1);
      const columnsFor = (count) => Math.round((columnsNow * productOf(counts.map((value, legIndex) => (legIndex === index ? count : value)))) / productOf(counts));
      const costFor = (count) => {
        if (unitPrice === null) return null;
        return num(columnsFor(count) * unitPrice, 2);
      };
      const fits = (count) => {
        const cost = costFor(count);
        return budget === null || cost === null || cost <= budget;
      };
      let mode = 'koru';
      let suggested = current.slice();
      let reason = '';
      if (risky) {
        // BÜYÜK KURGU: sürpriz adayı (+2 seçim). KÜÇÜK KURGU: güvenli alternatif (+1 seçim).
        const sleeperCandidate = entry.sleepers.find((row) => !current.includes(Number(row.number))) || null;
        const safeAlternative = horses
          .filter((horse) => !current.includes(Number(horse.number ?? horse.n)))
          .filter((horse) => Number(horse.rank) <= countNow + 2)
          .filter((horse) => (num(horse.marketRank) !== null && Number(horse.marketRank) <= 4)
            || Number(horse.features?.coverage ?? horse.coverage) >= 50)
          .sort((a, b) => (Number(a.rank) || 99) - (Number(b.rank) || 99))[0] || null;
        const bigCount = countNow + 2;
        const smallCount = countNow + 1;
        if (sleeperCandidate && safeAlternative && fits(bigCount)) {
          mode = 'genişlet (büyük kurgu · sürpriz)';
          suggested = current.concat([Number(safeAlternative.number ?? safeAlternative.n), Number(sleeperCandidate.number)]);
          targets[index] = bigCount;
          reason = `riskli ayak: ${entry.traps[0]?.risks?.[0] || entry.contradictions[0]?.detail || 'tempo/çelişki'} → güvenli #${Number(safeAlternative.number ?? safeAlternative.n)} + sürpriz adayı #${sleeperCandidate.number} (skor ${sleeperCandidate.sleeperScore}) kapsama alınmalı`;
        } else if (sleeperCandidate && fits(bigCount)) {
          mode = 'genişlet (büyük kurgu · sürpriz)';
          suggested = current.concat([Number(sleeperCandidate.number)]);
          targets[index] = smallCount;
          reason = `riskli ayak: ${entry.traps[0]?.risks?.[0] || entry.contradictions[0]?.detail || 'tempo/çelişki'} → sürpriz adayı #${sleeperCandidate.number} (skor ${sleeperCandidate.sleeperScore}) kapsama alınmalı`;
        } else if (safeAlternative && fits(smallCount)) {
          mode = 'genişlet (küçük kurgu · güvenli)';
          suggested = current.concat([Number(safeAlternative.number ?? safeAlternative.n)]);
          targets[index] = smallCount;
          const safeNumber = Number(safeAlternative.number ?? safeAlternative.n);
          const safeMarketRank = num(safeAlternative.marketRank);
          reason = `${sleeperCandidate ? 'sürpriz adayı (+2 seçim) bütçeye sığmıyor' : 'bu ayakta kanıtlı sürpriz adayı yok'} → güvenli alternatif #${safeNumber} (piyasa sırası ${safeMarketRank ?? '—'})`;
        } else {
          reason = 'riskli ayak ama ek kolon bütçeye sığmıyor; mevcut seçim korunur';
        }
      } else if (clean && countNow > 1) {
        const leaderCoverage = Number(leader?.coverage);
        const leaderMarketRank = Number(leader?.marketRank);
        const banko = Number.isFinite(leaderCoverage) && leaderCoverage >= COVERAGE_BANKO_COVERAGE
          && leaderMarketRank === 1 && Number.isFinite(top2) && top2 >= COVERAGE_BANKO_COVERAGE;
        const target = banko ? 1 : 2;
        if (countNow > target) {
          mode = banko ? 'daralt (banko)' : 'daralt (çatı)';
          suggested = current.slice(0, target);
          targets[index] = target;
          reason = banko
            ? `temiz onaylı ayak: lider piyasa #1 · kapsam %${num(leaderCoverage, 1)} · ilk-2 AGF %${num(top2, 1)} → tek at yeterli, bütçe korunur`
            : `temiz onaylı ayak (tuzak yok, çelişki yok, ilk-2 AGF %${num(top2, 1)}) → ${target} at yeterli`;
        } else {
          reason = `temiz onaylı ayak; ${countNow} at zaten yeterli`;
        }
      } else {
        reason = entry.pace.scenario === 'veri-yetersiz'
          ? 'tempo verisi yetersiz: kapsam daraltılmaz, mevcut seçim korunur'
          : entry.traps.length
            ? 'hafif favori riski: kapsam korunur'
            : 'ölçülen verilerle daralt/genişlet gerekmiyor';
      }
      return {
        leg: entry.leg,
        mode,
        risk: risky ? (trapSeverity >= 3 ? 'yüksek' : 'orta') : clean ? 'temiz' : 'normal',
        picksNow: current,
        picksSuggested: suggested,
        countNow,
        countSuggested: targets[index],
        columnDelta: targets[index] === countNow ? 0 : num(columnsFor(targets[index]) - columnsNow, 2),
        costDelta: targets[index] === countNow ? 0 : (unitPrice === null ? null : num((columnsFor(targets[index]) - columnsNow) * unitPrice, 2)),
        reason
      };
    // Kuponda olmayan koşu için kapsam satırı yazılmaz (tek altılıdan uzun kartlar).
    }).filter((row) => !draft || picks.has(row.leg));
    const columnRatio = productOf(counts) === 0 ? 1 : productOf(targets) / productOf(counts);
    const columnsSuggested = Math.max(1, Math.round(columnsNow * columnRatio));
    const costNow = unitPrice === null ? null : num(columnsNow * unitPrice, 2);
    const costSuggested = unitPrice === null ? null : num(columnsSuggested * unitPrice, 2);
    return {
      unitPrice,
      budget,
      planOrdinal: Number(draft?.ordinal) || null,
      columnsNow,
      columnsSuggested,
      costNow,
      costSuggested,
      deltaCost: costNow === null || costSuggested === null ? null : num(costSuggested - costNow, 2),
      withinBudget: budget === null || costSuggested === null ? null : costSuggested <= budget,
      rows,
      note: 'Danışmanlık: kolon dağıtımı (KURAL A/B) ve kupon matematiği DEĞİŞMEDİ; kolon = sayaçların çarpımı, TL = kolon × birim fiyat.'
    };
  }

  // ------------------------------------------------------------ 9) rapor
  // ------------------------------------------------------------ 9) v344 Astra karar kuralları
  // Hepsi DANIŞMANLIKTIR: kupon matematiği (KURAL A/B), kolon dağıtımı ve birim fiyat DEĞİŞMEZ.
  // 1) Kaos ayak tek yasağı + bütçe kaydırma
  function chaosPolicy(legs) {
    const chaos = [];
    const clean = [];
    for (const entry of legs) {
      const top2 = entry.top2AgfShare ?? NaN;
      const trapRisk = entry.traps.some((row) => row.severity === 'yüksek' || row.severity === 'orta');
      const contradiction = entry.contradictions.some((row) => row.level === 'yüksek');
      const wide = Number(entry.fieldSize) >= CHAOS_WIDE_FIELD;
      const risky = trapRisk || contradiction || (Number.isFinite(top2) && top2 < CHAOS_TOP2_MAX) || wide;
      if (risky) {
        const reasons = [];
        if (Number.isFinite(top2) && top2 < CHAOS_TOP2_MAX) reasons.push(`ilk-2 AGF %${num(top2, 1)}`);
        if (wide) reasons.push(`${entry.fieldSize} at`);
        if (trapRisk) reasons.push('favori riski');
        if (contradiction) reasons.push('çelişki');
        chaos.push({
          leg: entry.leg,
          minPicks: wide ? CHAOS_WIDE_MIN_PICKS : CHAOS_MIN_PICKS,
          fieldSize: entry.fieldSize,
          top2AgfShare: entry.top2AgfShare,
          reason: reasons.join(' · ') || 'riskli ayak'
        });
      } else if (!entry.traps.length && !entry.contradictions.length && Number.isFinite(top2) && top2 >= CHAOS_TOP2_MAX) {
        clean.push({ leg: entry.leg, top2AgfShare: entry.top2AgfShare, leader: entry.leader });
      }
    }
    return {
      chaos,
      clean,
      note: 'Kaos/riskli ayağa tek at YASAK (en az 4, 12+ atlıda 5); daha net ayakta 2./3. yan atları kesip kolonu kaosa kaydır.'
    };
  }

  // 1b) Kasa koruma (NO-BET): 4+ kaos/riskli ayak ve net banko yoksa PAS GEÇ uyarısı.
  const KASA_MIN_CHAOS = 4;
  const KASA_MESSAGE = '⛔ BUGÜN PAS GEÇ (YÜKSEK KAOS — KASA KORUMA MODU)';
  const KASA_DETAIL = 'Bu program aşırı sürprize açık: 4+ kaos/riskli ayak var ve net güvenilirlikli banko adayı yok. Kupon üretildi ama oynamaman önerilir (kasa koruma).';

  function kasaGuard(chaos, coverage, legs) {
    const chaosCount = Array.isArray(chaos?.chaos) ? chaos.chaos.length : 0;
    const rows = Array.isArray(coverage?.rows) ? coverage.rows : [];
    const coverageBankers = rows
      .filter((row) => row.mode === 'daralt (banko)' || (row.risk === 'temiz' && Number(row.countNow) === 1))
      .map((row) => row.leg);
    // Tempo verisi yoksa coveragePlan daraltma öneremez; yine de ilk-2 AGF payı >= %60,
    // model lideri AGF >= %40 ve yüksek şiddetli favori riski olmayan ayak "net güvenilirlikli
    // banko adayı" sayılır (kupon matematiği değişmez).
    const strongBankers = (Array.isArray(legs) ? legs : [])
      .filter((entry) => {
        const top2 = entry?.top2AgfShare ?? NaN;
        const leader = entry?.leader || {};
        const highTrap = (Array.isArray(entry?.traps) ? entry.traps : []).some((row) => row.severity === 'yüksek');
        return Number.isFinite(top2) && top2 >= 60 && Number(leader.agf) >= 40 && !highTrap;
      })
      .map((entry) => entry.leg);
    const bankerLegs = [...new Set([...coverageBankers, ...strongBankers])].sort((a, b) => a - b);
    const noBet = chaosCount >= KASA_MIN_CHAOS && bankerLegs.length === 0;
    return {
      noBet,
      chaosCount,
      threshold: KASA_MIN_CHAOS,
      bankerLegs,
      message: noBet ? KASA_MESSAGE : '',
      detail: noBet ? KASA_DETAIL : '',
      note: noBet
        ? 'Kupon üretimi engellenmedi; bu yalnız kasa koruma uyarısıdır (puanlama/kupon matematiği değişmedi).'
        : 'Kasa koruma eşiği aşılmadı (4+ kaos/riskli ayak ve banko yok koşulu birlikte aranır).'
    };
  }

  // 3) Son yarış tuzağı + derece/kilo koruması
  function hiddenFormRadar(leg, context) {
    const horses = legHorses(leg);
    const stats = context.stats;
    // Eksik s20 `0` değildir: 0 hem medyanı düşürüyor hem o ata "son 200m daha hızlı" kanıtı uyduruyordu.
    const s20Values = horses.map((horse) => num(horse.s20)).filter((value) => value !== null);
    const s20Median = median(s20Values);
    const bestMedian = median(horses.map((horse) => timeSeconds(horse.bestTime)).filter((value) => Number.isFinite(value)));
    const rows = [];
    for (const horse of horses) {
      const lastTwo = lastTwoOf(horse.form);
      if (!lastTwo.some((digit) => digit === 6 || digit === 7)) continue;
      const evidence = [];
      const distanceFit = num(horse.features?.distanceFit);
      const trackFit = num(horse.features?.trackFit);
      const speed = num(horse.features?.speed);
      if (Number.isFinite(distanceFit) && distanceFit >= 60) evidence.push(`mesafe uyumu ${num(distanceFit, 1)} (daha iyi derece profili)`);
      if (Number.isFinite(trackFit) && trackFit >= 60) evidence.push(`pist uyumu ${num(trackFit, 1)}`);
      if (Number.isFinite(speed) && speed >= 60) evidence.push(`hız/derece endeksi ${num(speed, 1)}`);
      if (num(horse.s20) !== null && s20Median !== null && num(horse.s20) <= s20Median - 1) {
        evidence.push(`son 200m daha hızlı (s20 ${horse.s20} · saha medyanı ${num(s20Median, 1)})`);
      }
      const best = timeSeconds(horse.bestTime);
      if (best !== null && bestMedian !== null && best <= bestMedian - 1) {
        evidence.push(`daha iyi En İyi Derece (${horse.bestTime})`);
      }
      if (Number.isFinite(horse.kg) && stats.weightMedian !== null && horse.kg <= stats.weightMedian - HIDDEN_FORM_WEIGHT_GAP) {
        evidence.push(`sıklet avantajı ${num(stats.weightMedian - horse.kg, 1)} kg (${horse.kg} kg · medyan ${num(stats.weightMedian, 1)})`);
      }
      if (Number.isFinite(horse.kgs) && horse.kgs <= HIDDEN_FORM_KGS_FRESH) {
        evidence.push(`taze dönüş (KGS ${horse.kgs} gün)`);
      }
      if (evidence.length < HIDDEN_FORM_MIN_EVIDENCE) continue;
      rows.push({
        leg: Number(leg?.leg) || 0,
        number: horse.n,
        name: horse.name,
        rank: Number(horse.rank) || 0,
        hiddenForm: true,
        evidenceCount: evidence.length,
        evidence,
        slotAdvice: `kaos ayağın son 1-2 slotuna ayır (#${horse.n})`
      });
    }
    return rows.sort((a, b) => b.evidenceCount - a.evidenceCount || a.rank - b.rank);
  }

  // 2) Yabancı (ABD / İngiltere / Fransa) yarış kuralları
  function foreignPolicy(leg, context) {
    if (!isForeignLeg(leg)) return null;
    const horses = legHorses(leg);
    const pace = context.pace;
    const dirt = isDirtSurface(leg?.surface);
    const leader = horses.find((horse) => Number(horse.rank) === 1) || horses[0] || null;
    const strong = leader && Number(leader.agf) >= FOREIGN_STRONG_AGF ? leader : null;
    const disadvantage = strong ? strongFavoriteDisadvantage(strong) : [];
    const kgsRisks = horses
      .filter((horse) => Number.isFinite(horse.kgs) && horse.kgs >= FOREIGN_KGS_RISK)
      .map((horse) => ({ number: horse.n, name: horse.name, kgs: Number(horse.kgs), rank: Number(horse.rank) || 0 }));
    const fresh = horses
      .filter((horse) => Number.isFinite(horse.kgs) && horse.kgs <= FOREIGN_KGS_FRESH)
      .map((horse) => ({ number: horse.n, name: horse.name, kgs: Number(horse.kgs), rank: Number(horse.rank) || 0 }));
    const innerStall = dirt
      ? horses.filter((horse) => Number(horse.stall) >= 1 && Number(horse.stall) <= 3)
        .map((horse) => ({ number: horse.n, name: horse.name, stall: Number(horse.stall), rank: Number(horse.rank) || 0 }))
      : [];
    const frontRunners = dirt
      ? horses.filter((horse) => {
        const role = (pace.roles || []).find((entry) => Number(entry.n) === Number(horse.n));
        return role?.role === 'front';
      }).map((horse) => ({ number: horse.n, name: horse.name, rank: Number(horse.rank) || 0 }))
      : [];
    return {
      foreign: true,
      country: leg?.country || '',
      surface: leg?.surface || '',
      dirt,
      strongFavorite: strong ? { number: strong.n, name: strong.name, agf: Number(strong.agf), marketRank: strong.marketRank ?? null } : null,
      strongFavoriteDisadvantage: disadvantage,
      bankoCandidate: Boolean(strong && !disadvantage.length),
      kgsRisks,
      fresh,
      innerStall,
      frontRunners,
      note: strong
        ? (disadvantage.length
          ? `AGF %${num(strong.agf, 1)} güçlü favori ama dezavantaj: ${disadvantage.join(' · ')}`
          : `AGF %${num(strong.agf, 1)} güçlü favori: geçerli dezavantaj yok → banko adayı, kupon dışı bırakma`)
        : 'AGF ≥ %45 güçlü favori ölçülmedi'
    };
  }

  // 4) Maiden koşu kuralı: taze (1-3 start) + ilk yarış 2.-4. veya iç start önceliği
  function maidenPolicy(leg) {
    if (!/maiden|bakire/i.test(String(leg?.type || ''))) return null;
    const horses = legHorses(leg);
    const rows = horses.map((horse) => {
      const digits = formDigits(horse.form);
      const starts = digits.length;
      const first = digits.length ? digits[0] : null;
      const inner = Number(horse.stall) >= 1 && Number(horse.stall) <= 3;
      const placedFirst = first !== null && MAIDEN_PLACED.includes(first);
      const everTop3 = digits.some((digit) => digit <= 3);
      const fresh = starts >= 1 && starts <= MAIDEN_MAX_STARTS;
      const score = (placedFirst ? 2 : 0) + (inner ? 1 : 0) + (starts >= 1 && starts <= 2 ? 1 : 0);
      return { number: horse.n, name: horse.name, rank: Number(horse.rank) || 0, starts, first, placedFirst, everTop3, inner, fresh, score };
    });
    const preferred = rows
      .filter((row) => row.fresh && (row.placedFirst || row.inner))
      .sort((a, b) => b.score - a.score || a.rank - b.rank)
      .slice(0, 3);
    const stale = rows
      .filter((row) => row.starts > MAIDEN_MAX_STARTS && !row.everTop3)
      .map((row) => ({ number: row.number, name: row.name, rank: row.rank, starts: row.starts }));
    return {
      maiden: true,
      preferred,
      stale,
      note: preferred.length
        ? `taze isim önceliği: ${preferred.map((row) => `#${row.number} (${row.starts} start${row.placedFirst ? ` · ilk yarış ${row.first}.` : ''}${row.inner ? ' · iç start' : ''})`).join(', ')}`
        : 'taze/ilk-3 startlı aday ölçülmedi; deneyimli tabela dışı atlara üstünlük iddia edilmez'
    };
  }

  function analyzeLeg(leg, adaptive) {
    const stats = fieldStats(leg);
    const pace = paceModel(leg);
    const context = { stats, pace, adaptive };
    return {
      leg: Number(leg?.leg) || 0,
      race: Number(leg?.race) || 0,
      type: leg?.type || '',
      distance: Number(leg?.distance) || null,
      surface: leg?.surface || '',
      fieldSize: Number(leg?.fieldSize) || legHorses(leg).length,
      top2AgfShare: num(leg?.top2AgfShare, 1),
      stats: { weightMedian: stats.weightMedian, weightMean: stats.weightMean, paceLow: num(stats.paceLow, 3), paceHigh: num(stats.paceHigh, 3) },
      pace: { scenario: pace.scenario, label: pace.label, note: pace.note, front: pace.front, closer: pace.closer, spread: pace.spread, proxy: pace.proxy },
      traps: favoriteTraps(leg, context),
      sleepers: sleeperRadar(leg, context),
      contradictions: contradictionAudit(leg, context),
      flexible: flexibleWeighing(leg, context),
      hiddenForm: hiddenFormRadar(leg, context),
      foreign: foreignPolicy(leg, context),
      maiden: maidenPolicy(leg),
      leader: legHorses(leg)[0] ? { number: legHorses(leg)[0].n, name: legHorses(leg)[0].name, score: legHorses(leg)[0].score, agf: num(legHorses(leg)[0].agf, 2) } : null
    };
  }

  function verdictOf(legs) {
    const high = legs.flatMap((entry) => entry.traps).filter((row) => row.severity === 'yüksek');
    const medium = legs.flatMap((entry) => entry.traps).filter((row) => row.severity === 'orta');
    const unresolved = legs.filter((entry) => entry.pace.scenario === 'veri-yetersiz').length;
    const status = high.length ? 'riskli' : medium.length || unresolved > legs.length / 2 ? 'dikkat' : 'onay';
    // Güven: kural güvenidir (olasılık iddiası değil). Ölçülen veri oranı yükseldikçe artar.
    const measured = legs.filter((entry) => entry.pace.scenario !== 'veri-yetersiz').length;
    const withPace = legs.length ? measured / legs.length : 0;
    const penalty = high.length * 6 + medium.length * 3;
    const confidence = Math.round(clamp(45 + 25 * withPace - penalty, 30, 85));
    return { status, confidence, high, medium };
  }

  function buildReport(input, reason = 'local') {
    const legsInput = Array.isArray(input?.legs) ? input.legs : [];
    const adaptive = adaptiveWeights(input?.learning);
    const legs = legsInput.map((leg) => analyzeLeg(leg, adaptive));
    const verdict = verdictOf(legs);
    // v340.0 — esnek tartım özeti + ayak düzeyinde kapsam planı (danışmanlık; matematik değişmez).
    const flexible = {
      legs: legs.map((entry) => {
        const rows = entry.flexible?.rows || [];
        const strongest = rows.slice().sort((a, b) => (b.balance ?? -1) - (a.balance ?? -1))[0] || null;
        return {
          leg: entry.leg,
          initiatives: (entry.flexible?.initiatives || []).map((row) => ({ number: row.number, name: row.name, rank: row.rank, balance: row.balance, families: row.families })),
          conflicts: rows.filter((row) => row.verdict === 'çelişki').map((row) => row.number),
          thin: rows.filter((row) => row.verdict === 'yetersiz veri').length,
          strongest: strongest ? { number: strongest.number, balance: strongest.balance, evidenceCount: strongest.evidenceCount } : null
        };
      }),
      initiatives: legs
        .flatMap((entry) => (entry.flexible?.initiatives || []).map((row) => ({ leg: entry.leg, ...row })))
        .sort((a, b) => (b.balance ?? -1) - (a.balance ?? -1))
        .slice(0, 6)
    };
    const coverage = coveragePlan(legsInput, legs, input);
    // v344.0 — 4 karar kuralı (danışmanlık): kaos, gizli form, yabancı, maiden.
    const chaos = chaosPolicy(legs);
    const hiddenForm = legs
      .flatMap((entry) => entry.hiddenForm || [])
      .sort((a, b) => b.evidenceCount - a.evidenceCount || a.leg - b.leg)
      .slice(0, 8);
    const foreignLegs = legs.filter((entry) => entry.foreign);
    const maidenLegs = legs.filter((entry) => entry.maiden);
    const kasa = kasaGuard(chaos, coverage, legs);
    const favoriteRisks = legs.flatMap((entry) => entry.traps).slice(0, 12);
    const sleepers = legs
      .flatMap((entry) => entry.sleepers)
      .sort((a, b) => b.sleeperScore - a.sleeperScore || b.evidenceCount - a.evidenceCount || a.leg - b.leg)
      .slice(0, 12);
    const anchors = [];
    const coreRaces = [];
    for (const entry of legs) {
      const highTrap = entry.traps.some((row) => row.severity === 'yüksek' || row.severity === 'orta');
      if (entry.leader && !highTrap) anchors.push({ leg: entry.leg, number: entry.leader.number });
      if (highTrap) coreRaces.push(entry.leg);
    }
    // Kural 3: kaos ayaktaki gizli form adayı sürpriz hamlesi olarak öne alınır.
    const hiddenChaos = hiddenForm.filter((row) => chaos.chaos.some((entry) => entry.leg === row.leg));
    const moveSeen = new Set();
    const sleeperMoves = [...hiddenChaos, ...sleepers]
      .filter((row) => {
        const key = `${row.leg}#${row.number}`;
        if (moveSeen.has(key)) return false;
        moveSeen.add(key);
        return true;
      })
      .slice(0, 2)
      .map((row) => ({ leg: row.leg, number: row.number }));
    const advice = [];
    if (kasa.noBet) advice.push(`${kasa.message} — ${kasa.detail}`);
    const tempoLegs = legs.filter((entry) => entry.pace.scenario === 'yuksek-tempo');
    if (tempoLegs.length) {
      advice.push(`Yüksek tempo ölçülen ayak(lar): ${tempoLegs.map((entry) => `${entry.leg} (${entry.pace.front} kaçak)`).join(', ')} — bu ayaklarda kapanışçı adayı kupona eklenmeli.`);
    }
    const singleKaçak = legs.filter((entry) => entry.pace.scenario === 'tek-kacak');
    if (singleKaçak.length) {
      advice.push(`Tek kaçak ölçülen ayak(lar): ${singleKaçak.map((entry) => entry.leg).join(', ')} — kaçak atlasın öne çıkma olasılığı yüksek, ayak tek ata indirilmemeli.`);
    }
    for (const row of verdict.high.slice(0, 3)) {
      advice.push(`${row.leg}. ayakta favori zayıf karnı: #${row.number} ${row.name ? `(${row.name})` : ''} — ${row.risks[0]}. Banko yazmak yerine en az 2 at.`);
    }
    for (const row of sleepers.slice(0, 2)) {
      advice.push(`${row.leg}. ayakta gizli kazanan: #${row.number} ${row.name ? `(${row.name})` : ''} — ${row.evidence.slice(0, 2).join(' · ')}.`);
    }
    for (const row of coverage.rows.filter((entry) => entry.mode.startsWith('daralt')).slice(0, 2)) {
      advice.push(`${row.leg}. ayak temiz onaylı: ${row.mode} · ${row.countNow}→${row.countSuggested} at (${row.reason}).`);
    }
    for (const row of coverage.rows.filter((entry) => entry.mode.startsWith('genişlet')).slice(0, 2)) {
      advice.push(`${row.leg}. ayak riskli: ${row.mode} · ${row.countNow}→${row.countSuggested} at, +${row.columnDelta ?? 0} kolon / +${row.costDelta ?? 0} TL (${row.reason}).`);
    }
    for (const row of flexible.initiatives.slice(0, 2)) {
      advice.push(`${row.leg}. ayakta güçlü kanıt birleşimi: #${row.number} ${row.name ? `(${row.name})` : ''} — sıklet ${row.families.weight ?? '—'} · tempo ${row.families.tempo ?? '—'} · sınıf ${row.families.classHistory ?? '—'} · pist ${row.families.track ?? '—'} (denge ${row.balance}); model lideri değilse inisiyatif alınabilir.`);
    }
    // v344.0 — Kural 1: kaos ayak tek yasağı + bütçe kaydırma (danışmanlık).
    for (const row of chaos.chaos.slice(0, 3)) {
      advice.push(`${row.leg}. ayak KAOS/RİSKLİ (${row.reason}) → tek at YASAK; en az ${row.minPicks} at ayır, kolonu bu ayağa kaydır.`);
    }
    for (const row of chaos.clean.slice(0, 2)) {
      advice.push(`${row.leg}. ayak daha net (ilk-2 AGF %${num(row.top2AgfShare, 1)}) → gereksiz 2./3. yan atları kes, kolonu kaos ayaklara kaydır.`);
    }
    // v344.0 — Kural 2: yabancı yarış kuralları.
    for (const entry of foreignLegs.slice(0, 3)) {
      const policy = entry.foreign;
      if (!policy) continue;
      if (policy.strongFavorite) {
        advice.push(`${entry.leg}. ayak yabancı: AGF %${num(policy.strongFavorite.agf, 1)} güçlü favori #${policy.strongFavorite.number} ${policy.strongFavorite.name ? `(${policy.strongFavorite.name})` : ''} — ${policy.bankoCandidate ? 'geçerli dezavantaj yok, banko adayı; kupon dışı bırakma' : `dezavantaj: ${policy.strongFavoriteDisadvantage.join(' · ')}`}.`);
      }
      if (policy.kgsRisks.length) {
        advice.push(`${entry.leg}. ayak yabancı: KGS ≥ 60 ağır risk → ${policy.kgsRisks.slice(0, 3).map((row) => `#${row.number} (${row.kgs} gün)`).join(', ')}; taze (KGS ≤ 25) atlara öncelik.`);
      }
      if (policy.dirt && (policy.innerStall.length || policy.frontRunners.length)) {
        const parts = [];
        if (policy.innerStall.length) parts.push(`iç kulvar ${policy.innerStall.slice(0, 3).map((row) => `#${row.number} (St ${row.stall})`).join(', ')}`);
        if (policy.frontRunners.length) parts.push(`önde giden ${policy.frontRunners.slice(0, 3).map((row) => `#${row.number}`).join(', ')}`);
        advice.push(`${entry.leg}. ayak ABD kumu: ${parts.join(' · ')} avantajı dikkate alınmalı.`);
      }
    }
    // v344.0 — Kural 3: son yarış tuzağı / derece-kilo koruması.
    for (const row of hiddenForm.slice(0, 3)) {
      advice.push(`${row.leg}. ayakta gizli form: #${row.number} ${row.name ? `(${row.name})` : ''} son yarış 6./7. ama ${row.evidence.slice(0, 2).join(' · ')} → ${row.slotAdvice}.`);
    }
    // v344.0 — Kural 4: Maiden taze isim önceliği.
    for (const entry of maidenLegs.slice(0, 2)) {
      if (!entry.maiden) continue;
      if (entry.maiden.preferred.length) {
        advice.push(`${entry.leg}. ayak Maiden: ${entry.maiden.note}; deneyimli tabela dışı atları geri plana at.`);
      } else if (entry.maiden.stale.length) {
        advice.push(`${entry.leg}. ayak Maiden: taze aday ölçülmedi; çok koşmuş tabela dışı ${entry.maiden.stale.slice(0, 3).map((row) => `#${row.number}`).join(', ')} yerine iç startlı isimler denenebilir.`);
      }
    }
    if (!advice.length) advice.push('Ölçülen verilerle öne çıkan zayıf karın veya sürpriz adayı yok; model sıralaması korunabilir.');
    const steps = {
      contradictionAudit: {
        rows: legs.flatMap((entry) => entry.contradictions),
        count: legs.reduce((sum, entry) => sum + entry.contradictions.length, 0)
      },
      tempoModel: { legs: legs.map((entry) => ({ leg: entry.leg, scenario: entry.pace.scenario, label: entry.pace.label, front: entry.pace.front, closer: entry.pace.closer })) },
      matching: {
        rows: legs
          .filter((entry) => entry.traps.length && entry.sleepers.length)
          .map((entry) => ({ leg: entry.leg, trap: entry.traps[0].number, sleeper: entry.sleepers[0].number }))
      },
      output: { anchors: anchors.length, coreRaces: coreRaces.length, sleeperMoves: sleeperMoves.length },
      flexible: {
        initiatives: flexible.initiatives.length,
        legs: flexible.legs.map((entry) => ({ leg: entry.leg, initiatives: entry.initiatives.length, conflicts: entry.conflicts.length }))
      },
      coverage: {
        tighten: coverage.rows.filter((row) => row.mode.startsWith('daralt')).map((row) => row.leg),
        widen: coverage.rows.filter((row) => row.mode.startsWith('genişlet')).map((row) => row.leg),
        columnsNow: coverage.columnsNow,
        columnsSuggested: coverage.columnsSuggested
      },
      decision: {
        chaos: chaos.chaos.map((row) => row.leg),
        hiddenForm: hiddenForm.map((row) => `${row.leg}#${row.number}`),
        foreignStrong: foreignLegs.filter((entry) => entry.foreign?.strongFavorite).map((entry) => entry.leg),
        foreignKgsRisks: foreignLegs.reduce((sum, entry) => sum + (entry.foreign?.kgsRisks.length || 0), 0),
        maidenPreferred: maidenLegs.reduce((sum, entry) => sum + (entry.maiden?.preferred.length || 0), 0)
      },
      kasa: { noBet: kasa.noBet, chaosCount: kasa.chaosCount, threshold: kasa.threshold, bankerLegs: kasa.bankerLegs }
    };
    const summary = verdict.high.length
      ? `${verdict.high.length} ayakta favori zayıf karnı; ${coreRaces.length} ayakta geniş kurgu, ${sleepers.length} sürpriz adayı.`
      : verdict.medium.length
        ? `${verdict.medium.length} orta düzey favori riski ölçüldü; ${sleepers.length} sürpriz adayı.`
        : `Ölçülen verilerle favori tuzağı işareti yok; ${sleepers.length} sürpriz adayı izleniyor.`;
    const notes = [
      `Deterministik uzman kopyası (${ENGINE}) çalıştı: ${legs.length} ayak, ${legs.filter((entry) => entry.pace.proxy).length} ayakta tempo vekili, ${adaptive.source === 'learning_state' ? 'öğrenme çarpanı uygulandı' : 'öğrenme çarpanı yok'}.`,
      `Esnek tartım: ${flexible.initiatives.length} inisiyatif adayı, ${flexible.legs.reduce((sum, entry) => sum + entry.conflicts.length, 0)} çelişkili at (güçlü destek + güçlü karşıt); ayak kapsamı ${coverage.rows.filter((row) => row.mode.startsWith('daralt')).length} daraltma / ${coverage.rows.filter((row) => row.mode.startsWith('genişlet')).length} genişletme önerisi (kolon ${coverage.columnsNow}→${coverage.columnsSuggested}).`,
      `v344 karar kuralları: ${chaos.chaos.length} kaos/riskli ayak (tek at yasak), ${hiddenForm.length} gizli form adayı, ${foreignLegs.filter((entry) => entry.foreign?.strongFavorite).length} yabancı güçlü favori, ${maidenLegs.reduce((sum, entry) => sum + (entry.maiden?.preferred.length || 0), 0)} maiden taze isim.`,
      `Kasa koruma (v345): ${kasa.noBet ? 'PAS GEÇ uyarısı AKTİF' : 'eşik aşılmadı'} · ${kasa.chaosCount} kaos/riskli ayak · ${kasa.bankerLegs.length} banko adayı.`,
      'Kupon matematiği değişmedi: bu öneriler danışmanlıktır; kolon dağıtımını (KURAL A/B) ve birim fiyatı kupon çekirdeği belirler.'
    ];
    if (reason && reason !== 'local') notes.push(`Canlı Şef ulaşılamadı (${reason}); rapor yerel uzman kopyasından üretildi.`);
    return {
      engine: ENGINE,
      engineLabel: ENGINE_LABEL,
      version: VERSION,
      deterministic: true,
      reason: String(reason || 'local').slice(0, 40),
      verdict: { status: verdict.status, confidence: verdict.confidence, summary, noBet: kasa.noBet },
      favoriteRisks,
      sleepers,
      coupon: { anchors: anchors.slice(0, 6), coreRaces: coreRaces.slice(0, 6), sleeperMoves, advice: advice.slice(0, 10) },
      flexible,
      coverage,
      kasa,
      decision: {
        chaos,
        hiddenForm,
        foreign: foreignLegs.map((entry) => ({ leg: entry.leg, ...entry.foreign })),
        maiden: maidenLegs.map((entry) => ({ leg: entry.leg, ...entry.maiden }))
      },
      steps,
      learning: adaptive,
      notes: notes.slice(0, 8)
    };
  }

  return {
    VERSION,
    ENGINE,
    ENGINE_LABEL,
    MIN_LEARNING_SAMPLES,
    SLEEPER_MIN_RANK,
    SLEEPER_MAX_RANK,
    TRAP_MAX_RANK,
    SCENARIO_LABELS,
    CHAOS_MIN_PICKS,
    CHAOS_WIDE_MIN_PICKS,
    FOREIGN_STRONG_AGF,
    FOREIGN_KGS_RISK,
    FOREIGN_KGS_FRESH,
    HIDDEN_FORM_MIN_EVIDENCE,
    HIDDEN_FORM_WEIGHT_GAP,
    HIDDEN_FORM_KGS_FRESH,
    MAIDEN_MAX_STARTS,
    KASA_MIN_CHAOS,
    fieldStats,
    paceModel,
    horseRole,
    adaptiveWeights,
    favoriteTraps,
    sleeperRadar,
    contradictionAudit,
    chaosPolicy,
    kasaGuard,
    hiddenFormRadar,
    foreignPolicy,
    maidenPolicy,
    analyzeLeg,
    flexibleWeighing,
    familyScores,
    coveragePlan,
    buildReport
  };
});
