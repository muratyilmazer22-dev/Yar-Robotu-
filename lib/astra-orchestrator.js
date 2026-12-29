// ============================================================================
// v338.0 — ÖRÜMCEK AĞI BAŞ ORKESTRATÖR ŞEF · İSTEMCİ KATMANI (izole, UMD)
// ----------------------------------------------------------------------------
// ÜST KATMAN. Puanlama, kupon matematiği, birim fiyat, arşiv ve kalibrasyon
// DEĞİŞMEZ; bu modül hiçbir puan/kolon/seçim yazmaz. Yalnız:
//   1) deterministik robotların çıktısını KOMPAKT `OrchestratorInput` özetine çevirir
//      (ham bülten metni ASLA pakete girmez),
//   2) favori tuzağı + gizli kazanan (sürpriz) radarını deterministik olarak ön tarar,
//   3) `/api/astra-orchestrator` ucunu asenkron çağırır (12 s zaman aşımı),
//   4) çift katmanlı önbellek kullanır (IndexedDB + Supabase `learning_state`),
//   5) model/anahtar/kota/zaman aşımı yoksa sessizce deterministik rapora düşer.
// DOM/ağ erişimi yalnız `analyze` içindedir; tarama fonksiyonları saf ve deterministiktir.
// ============================================================================
(function (root, factory) {
  // v340.0: kök nesne fabrikaya da geçirilir; yerel uzman kopyası (`localAstraCore`) hem
  // tarayıcıda (`window.RaceLocalAstraCore`) hem Node'da (`require`) çözülebilsin.
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root, require('./form-parser'));
  } else {
    root.RaceAstraOrchestrator = factory(root, root.RaceFormParser);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (root, formParser) {
  const VERSION = 'astra-orchestrator-1.2.0';
  const MODEL_LABEL = 'GPT-6.3 Astra';
  const SCHEMA = 'orchestrator-input@1';
  // v344.0 — DÖRT KURAL: Şef istemine (api/astra-orchestrator.js SYSTEM_PROMPT) TEK kaynaktan
  // eklenir. Danışmanlık metnidir; kupon matematiğini/puanlamayı değiştirmez.
  const V344_CHAOS_RULES = [
    '12. KAOS AYAK TEK YASAĞI VE BÜTÇE KAYDIRMA (v344.0): "Kaos ayak" veya "Yüksek riskli ayak" olarak',
    '   işaretlenen hiçbir ayağa ASLA tek at (banko) yazma; en az 4 at (12+ atlı sahada 5) ayır. "Daha net ayak"',
    '   (yüksek güvenilirlikli favori) ayaklarda gereksiz 2. ve 3. yan atları keserek kolon bütçesini doğrudan',
    '   kaos ayaklara kaydır.',
    '13. SON YARIŞ TUZAĞI VE DERECE/KİLO KORUMASI (v344.0): son 1-2 yarışında 6. veya 7. kalmış ama (a) o',
    '   mesafe/pistte rakiplerinden daha iyi En İyi Derece, (b) belirgin sıklet avantajı (4+ kg), (c) KGS<=14',
    '   kanıtlarından en az ikisini taşıyan gizli formdaki atı (ör. İzmir TILISIM, BOLD RUNNER, SİYAH PENÇE)',
    '   doğrudan eleme; kaos ayakların son 1-2 slotunu bu sürpriz/derece adaylarına ayır.',
    '14. SÜRPRİZ KONTENJANI (v344.0): kaos ayaklarda tüm kontenjanı yalnız AGF favorilerine/klasik forma',
    '   doldurma; son 1-2 slotu Kural 13 adayına ayır. Kolon sayısını/bütçeyi SEN değiştirme.',
    '15. YABANCI YARIŞ (v344.0 — ABD/İngiltere/Fransa): AGF >= %45 güçlü eküri/antrenör-jokey favorisini (ör.',
    '   Tampa Bay 5. Koşu %60 AGF PINPOINT) geçerli sakatlık/dezavantaj yoksa kupon dışı bırakma; bütçe',
    '   tasarrufu için banko adayı yap. KGS >= 60 (60+ gün ara) atlara ağır risk cezası uygula; taze',
    '   (KGS <= 25) ve formda atlara öncelik ver. ABD kum yarışlarında iç kulvar (St 1-3) ve hızlı çıkan',
    '   (front-runner) atların avantajını dikkate al.',
    '16. MAIDEN KOŞU (v344.0): Maiden koşularda çok yarış koşup tabela dışı kalmış atlar yerine, az koşmuş',
    '   (1-3 start), ilk yarışında 2.-4. olmuş veya iç start (St 1-3) avantajı bulunan taze isimleri önceliklendir.'
  ].join('\n');
  // v345.0 — KASA KORUMA / PAS GEÇ: 4+ kaos/riskli ayak + banko yok → oynamama tavsiyesi.
  const V345_KASA_RULES = [
    '17. KASA KORUMA / PAS GEÇ (v345.0): 6\'lı programda 4 veya daha fazla "Kaos ayak / Yüksek riskli ayak"',
    '   varsa VE net güvenilirlikli banko adayı çıkmıyorsa kupon ekranının en üstünde ve raporunda',
    '   "⛔ BUGÜN PAS GEÇ (YÜKSEK KAOS — KASA KORUMA MODU)" uyarısı ver. Kupon üretimini engelleme;',
    '   "Bu program aşırı sürprize açık, oynamaman önerilir" de. Puanlama/kupon matematiğini DEĞİŞTİRME.'
  ].join('\n');
  const DEFAULT_ENDPOINT = '/api/astra-orchestrator';
  const CLOUD_CACHE_KEY = 'astra-cache';
  const CLOUD_CACHE_ENDPOINT = '/api/learning-sync';
  const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
  const CLOUD_CACHE_MAX_ENTRIES = 40;
  const TIMEOUT_MS = 12_000;
  // Yumuşak eşikten sonra geç cevap için tanınan ek süre (istek bu süre sonunda abort edilir).
  // Sunucu bütçesi 50 s olduğu için pencere 60 s: geç yanıt gerçekten yakalanır.
  const GRACE_MS = 60_000;
  const MAX_LEGS = 12;
  const MAX_HORSES = 8;
  const SLEEPER_MIN_RANK = 4; // puan sıralamasında 4. … 10. sıra taranır
  const SLEEPER_MAX_RANK = 10;
  // v344.0 — Astra karar eşikleri (yerel uzman kopyasıyla aynı; danışmanlık).
  const FOREIGN_STRONG_AGF = 45;
  const FOREIGN_KGS_RISK = 60;
  const HIDDEN_FORM_KGS_FRESH = 14;
  const MAIDEN_MAX_STARTS = 3;
  const FEATURE_KEYS = ['market', 'form', 'rating', 'weightFit', 'drawFit', 'distanceFit', 'trackFit', 'jockeyFit', 'workoutFit', 'restFit', 'speed', 'classHistory', 'pedigree', 's20Fit'];

  function num(value, digits = 2) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    const factor = 10 ** digits;
    return Math.round(number * factor) / factor;
  }
  function text(value, length = 40) {
    const message = String(value ?? '').replace(/\s+/g, ' ').trim();
    return message.length > length ? `${message.slice(0, length - 1)}…` : message;
  }
  function clamp(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(100, Math.max(0, number)) : 50;
  }
  function median(values) {
    const list = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
    if (!list.length) return null;
    const middle = Math.floor(list.length / 2);
    return list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2;
  }

  // v344.0 — form yardımcıları: TJK Son 6'da SAĞDAKİ hane en son yarıştır.
  function formDigits(form) {
    return formParser.finishesOf(form);
  }
  function startsOf(form) {
    return formDigits(form).length;
  }
  function lastTwoOf(form) {
    return formDigits(form).slice(-2);
  }
  // Son 6 soldan sağa eski → yeni yazılır; son yarış EN SAĞDAKİ hanedir.
  function lastFinishOf(form) {
    return formDigits(form).at(-1) ?? null;
  }
  // "1.24.10" → 84.10 sn (En İyi Derece karşılaştırması için).
  function timeSeconds(value) {
    const matched = String(value ?? '').trim().match(/^(\d+)\.(\d{1,2})\.(\d{1,2})$/);
    if (!matched) return null;
    return Number(matched[1]) * 60 + Number(matched[2]) + Number(matched[3]) / 100;
  }
  function isForeignRace(race, meta) {
    if (meta?.foreign) return true;
    if (race?.foreign === true) return true;
    const country = String(race?.country ?? race?.countryCode ?? '').toUpperCase();
    if (!country) return false;
    if (country === 'TR' || country === 'TÜRKİYE' || country === 'TURKIYE') return false;
    return /ABD|USA|US\b|İNGİLTERE|INGILTERE|GB\b|UK\b|FRANSA|FRANCE|FR\b|AVUSTRALYA|KANADA|ALMANYA|İRLANDA/.test(country);
  }

  // ------------------------------------------------------------ digest
  // Puanlama hattı bültende basılı %0 AGF'yi null yapar. Ham atta 0 duruyorsa bu ölçülmüş sıfırdır.
  function agfOf(horse, raw) {
    const scored = num(horse?.agf, 2);
    return scored === null && num(raw?.agf, 2) === 0 ? 0 : scored;
  }
  const numberOf = (horse) => Number(horse?.number ?? horse?.horseNumber ?? horse?.no);

  function horseDigest(horse, rank, raw) {
    const features = {};
    for (const key of FEATURE_KEYS) {
      const value = num(horse?.features?.[key], 1);
      if (value !== null) features[key] = value;
    }
    const flags = [];
    if (horse?.preventSingle) flags.push('tek at yasak');
    if (horse?.longBreakSignal) flags.push('uzun ara');
    if (horse?.firstTimeTrack) flags.push('ilk kez pist');
    if (horse?.isCoupled) flags.push('eküri');
    if (horse?.marketFavorite) flags.push('piyasa favorisi');
    return {
      rank,
      n: Number(horse?.number) || 0,
      name: text(horse?.name, 28),
      score: num(horse?.score, 1),
      share: num(horse?.modelShare, 6) === null ? null : num(Number(horse.modelShare) * 100, 1),
      agf: agfOf(horse, raw),
      odds: num(horse?.odds, 2),
      kg: num(horse?.weight, 1),
      kgExtra: num(horse?.weightExtra, 1),
      kgs: num(horse?.daysSinceLastRace, 0),
      hp: num(horse?.handicapPoints ?? horse?.hp, 0),
      s20: num(horse?.s20, 1),
      // Harfli biçim ("S0Ç8Ç7Ç6Ç6Ç8") kısaltılırsa en yeni koşular kaybolurdu.
      form: text(horse?.last6 ?? horse?.form, 20),
      starts: startsOf(horse?.last6 ?? horse?.form),
      bestTime: text(horse?.bestTime, 10),
      jockey: text(horse?.jockey, 24),
      stall: num(horse?.startStall ?? horse?.programStartNumber, 0),
      // v340.0: tempo modellemesi (yerel uzman kopyası) gerçek timePace ve varsa stille çalışır.
      timePace: num(horse?.timePace, 3),
      runningStyle: text(horse?.runningStyle ?? horse?.style, 16),
      coverage: num(horse?.coverage, 1),
      confidence: text(horse?.confidence, 12),
      marketRank: num(horse?.marketRank, 0),
      flags,
      features
    };
  }

  function legDigest(race, ranked, leg, meta) {
    const horses = Array.isArray(ranked) ? ranked : [];
    const fieldSize = horses.length;
    const raws = new Map((Array.isArray(race?.horses) ? race.horses : []).map((horse) => [numberOf(horse), horse]));
    const rawOf = (horse) => raws.get(numberOf(horse));
    const sortedAgf = horses.map((horse) => agfOf(horse, rawOf(horse))).filter((value) => value !== null).sort((a, b) => b - a);
    const agfMass = sortedAgf.reduce((total, value) => total + value, 0);
    const top2 = sortedAgf.slice(0, 2).reduce((total, value) => total + value, 0);
    return {
      leg,
      race: Number(race?.no) || 0,
      type: text(race?.type || race?.raceType || race?.title, 40),
      distance: Number(race?.distance) || null,
      surface: text(race?.surface, 16),
      foreign: isForeignRace(race, meta),
      country: text(race?.country ?? race?.countryCode ?? meta?.country, 12),
      fieldSize,
      // AGF hiç gelmemişse dağılım ölçülmemiştir: null kalır, "%0" yazılmaz.
      agfMass: sortedAgf.length ? num(agfMass, 1) : null,
      top2AgfShare: agfMass > 0 ? num((top2 / agfMass) * 100, 1) : null,
      horses: horses.slice(0, MAX_HORSES).map((horse, index) => horseDigest(horse, index + 1, rawOf(horse)))
    };
  }

  // ------------------------------------------------------------ deterministic radar
  // Favori tuzağı: puan sıralamasının ilk 3'ündeki atların ZAYIF KARNI, yalnız ölçülmüş
  // alanlarla denetlenir. Veri yoksa risk yazılmaz (uydurma yok).
  function favoriteScan(leg) {
    const horses = Array.isArray(leg?.horses) ? leg.horses : [];
    const medianWeight = median(horses.map((horse) => horse.kg));
    const foreign = leg?.foreign === true;
    const rows = [];
    for (const horse of horses.slice(0, 3)) {
      const risks = [];
      let weight = 0;
      if (Number.isFinite(horse.kgs) && horse.kgs >= FOREIGN_KGS_RISK) {
        risks.push(`uzun ara (KGS ${horse.kgs} gün)`);
        // Kural 2: yabancı kartta 60+ gün AĞIR risk (1.2).
        weight += (foreign || horse.kgs >= 120) ? 1.2 : 0.6;
      }
      if (Number.isFinite(horse.kg) && medianWeight !== null && horse.kg >= medianWeight + 2.5) {
        risks.push(`ağır sıklet (${horse.kg} kg · saha medyanı ${num(medianWeight, 1)} kg)`);
        weight += 0.7;
      }
      if (Number.isFinite(horse.kgExtra) && horse.kgExtra >= 2) {
        risks.push(`fazla kilo (+${horse.kgExtra} kg)`);
        weight += 0.3;
      }
      const noHistory = horse.features.trackFit === undefined && horse.features.distanceFit === undefined;
      if (horse.flags.includes('ilk kez pist') || noHistory) {
        risks.push('pist/mesafe geçmişi yok');
        weight += 0.5;
      }
      if (Number.isFinite(horse.marketRank) && horse.marketRank >= 4) {
        risks.push(`piyasa modeli desteklemiyor (piyasa sırası ${horse.marketRank})`);
        weight += 0.6;
      }
      if (Number.isFinite(horse.stall) && horse.stall >= 10 && Number(leg?.distance) >= 1200) {
        risks.push(`dış kulvar (St ${horse.stall})`);
        weight += 0.3;
      }
      if (Number.isFinite(horse.coverage) && horse.coverage < 40) {
        risks.push(`veri kapsamı düşük (%${horse.coverage})`);
        weight += 0.3;
      }
      // Kural 2: yabancı kartta AGF >= %45 güçlü favori, geçerli dezavantaj yoksa tuzağa
      // yazılmaz (kupon dışı bırakılmaz; banko adayıdır).
      if (foreign && horse.rank === 1 && Number(horse.agf) >= FOREIGN_STRONG_AGF) {
        const validDisadvantage = (Number.isFinite(horse.kgs) && horse.kgs >= FOREIGN_KGS_RISK)
          || (Number.isFinite(horse.kgExtra) && horse.kgExtra >= 2)
          || horse.flags.includes('ilk kez pist')
          || (Number.isFinite(horse.coverage) && horse.coverage < 40);
        if (!validDisadvantage) continue;
        risks.push(`güçlü yabancı favori (AGF %${num(horse.agf, 1)}) ama dezavantaj var`);
      }
      if (!risks.length) continue;
      rows.push({
        leg: Number(leg?.leg) || 0,
        number: horse.n,
        name: horse.name,
        rank: horse.rank,
        severity: weight >= 1.2 ? 'yüksek' : weight >= 0.7 ? 'orta' : 'düşük',
        riskScore: num(weight, 2),
        risks
      });
    }
    return rows.sort((a, b) => b.riskScore - a.riskScore);
  }

  // Gizli kazanan (sürpriz) radarı: puan sıralamasında 4.-10. sırada kalmış atlar. Her kanıt
  // gerçek sayıyla yazılır; en az 2 kanıt olmadan aday ilan edilmez.
  function sleeperScan(leg) {
    const horses = Array.isArray(leg?.horses) ? leg.horses : [];
    const medianWeight = median(horses.map((horse) => horse.kg));
    const bestMedian = median(horses.map((horse) => timeSeconds(horse.bestTime)).filter((value) => Number.isFinite(value)));
    const foreign = leg?.foreign === true;
    const candidates = [];
    for (const horse of horses) {
      if (horse.rank < SLEEPER_MIN_RANK || horse.rank > SLEEPER_MAX_RANK) continue;
      // Kural 2: yabancı kartta KGS >= 60 ağır risk — sürpriz adayı sayılmaz.
      if (foreign && Number.isFinite(horse.kgs) && horse.kgs >= FOREIGN_KGS_RISK) continue;
      const evidence = [];
      // Kural 3: son 1-2 yarışı 6./7. + taze dönüş → gizli form kanıtı.
      const lastTwo = lastTwoOf(horse.form);
      if (lastTwo.some((digit) => digit === 6 || digit === 7) && Number.isFinite(horse.kgs) && horse.kgs <= HIDDEN_FORM_KGS_FRESH) {
        evidence.push(`gizli form + taze dönüş (son yarış 6./7. · KGS ${horse.kgs} gün)`);
      }
      const best = timeSeconds(horse.bestTime);
      if (best !== null && bestMedian !== null && best <= bestMedian - 1) {
        evidence.push(`daha iyi En İyi Derece (${horse.bestTime})`);
      }
      // Kural 4: Maiden'de taze isim (1-3 start, ilk yarış 2.-4. veya iç start).
      if (/maiden|bakire/i.test(String(leg?.type || '')) && Number.isFinite(horse.starts) && horse.starts >= 1 && horse.starts <= MAIDEN_MAX_STARTS) {
        const digits = formDigits(horse.form);
        const first = digits[0];
        const inner = Number(horse.stall) >= 1 && Number(horse.stall) <= 3;
        if ((first >= 2 && first <= 4) || inner) {
          evidence.push(`maiden taze isim (${horse.starts} start${first ? ` · ilk yarış ${first}.` : ''}${inner ? ` · St ${horse.stall}` : ''})`);
        }
      }
      if (Number.isFinite(horse.features.distanceFit) && horse.features.distanceFit >= 60) {
        evidence.push(`sevdiği mesafe (mesafe uyumu ${horse.features.distanceFit})`);
      }
      if (Number.isFinite(horse.features.trackFit) && horse.features.trackFit >= 60) {
        evidence.push(`sevdiği pist (pist uyumu ${horse.features.trackFit})`);
      }
      if (Number.isFinite(horse.kg) && medianWeight !== null && horse.kg <= medianWeight - 1.5) {
        evidence.push(`kilo avantajı (${horse.kg} kg · saha medyanı ${num(medianWeight, 1)} kg)`);
      }
      if (Number.isFinite(horse.features.jockeyFit) && horse.features.jockeyFit >= 60) {
        evidence.push(`formda jokey (jokey uyumu ${horse.features.jockeyFit})`);
      }
      if (Number.isFinite(horse.features.workoutFit) && horse.features.workoutFit >= 65) {
        evidence.push(`galop sıçraması (idman endeksi ${horse.features.workoutFit})`);
      }
      const lastFinish = lastFinishOf(horse.form);
      if (lastFinish !== null && lastFinish <= 3) {
        evidence.push(`son yarışta tabelada (Son 6: ${horse.form})`);
      }
      if (Number.isFinite(horse.features.pedigree) && horse.features.pedigree >= 55) {
        evidence.push(`pedigri avantajı (soy puanı ${horse.features.pedigree})`);
      }
      if (Number.isFinite(horse.features.s20Fit) && horse.features.s20Fit >= 65) {
        evidence.push(`hazır dönüş (s20 endeksi ${horse.features.s20Fit})`);
      }
      if (Number.isFinite(horse.marketRank) && Number.isFinite(horse.rank) && horse.marketRank <= horse.rank - 2) {
        evidence.push(`piyasa modelden iyi görüyor (piyasa sırası ${horse.marketRank})`);
      }
      if (evidence.length < 2) continue;
      candidates.push({
        leg: Number(leg?.leg) || 0,
        number: horse.n,
        name: horse.name,
        rank: horse.rank,
        score: horse.score,
        evidenceCount: evidence.length,
        evidence
      });
    }
    return candidates
      .sort((a, b) => (b.evidenceCount - a.evidenceCount) || ((b.score || 0) - (a.score || 0)) || (a.number - b.number))
      .slice(0, 3);
  }

  // ------------------------------------------------------------ learning context
  // Supabase `learning_state` (ve yerel ayna) içinden GERÇEK alanlar okunur:
  // robot karneleri (sapma), orkestratör bağlamları, risk eşikleri ve karar defteri.
  // `recent_patterns` / `traps` / `upset_patterns` bu gerçek kayıtlardan TÜRETİLİR.
  function learningDigest(learningState, ledger) {
    const state = learningState && typeof learningState === 'object' ? learningState : {};
    const cards = Object.values(state.robotScorecards || {});
    const recentPatterns = [];
    for (const card of cards) {
      const overall = card?.overall;
      if (!overall || !Number.isFinite(Number(overall.factor))) continue;
      const factor = Number(overall.factor);
      if (factor === 1) continue;
      recentPatterns.push({
        robot: text(card.botId, 28),
        samples: Number(overall.samples) || 0,
        factor: num(factor, 2),
        trend: factor >= 1 ? 'güçleniyor' : 'zayıflıyor'
      });
    }
    recentPatterns.sort((a, b) => Math.abs(b.factor - 1) - Math.abs(a.factor - 1));
    const traps = [];
    for (const [key, value] of Object.entries(state.riskThresholds || {})) {
      if (!value || !(Number(value.losses) > 0)) continue;
      traps.push({ context: text(key, 32), minPicks: Number(value.minPicks) || 0, losses: Number(value.losses) || 0, samples: Number(value.samples) || 0 });
    }
    const upsetPatterns = [];
    const contexts = state.orchestrator?.contexts || {};
    for (const [key, bucket] of Object.entries(contexts)) {
      if (!bucket || !(Number(bucket.samples) > 0)) continue;
      const hitRate = Number(bucket.hits) / Number(bucket.samples);
      upsetPatterns.push({ context: text(key, 32), samples: Number(bucket.samples), hitRate: num(hitRate * 100, 1), top3Rate: num((Number(bucket.top3) / Number(bucket.samples)) * 100, 1) });
    }
    upsetPatterns.sort((a, b) => (b.samples || 0) - (a.samples || 0));
    const ledgerLosses = Array.isArray(ledger?.entries) ? ledger.entries.filter((entry) => entry && entry.rootCause) : [];
    return {
      samples: Number(state.samples?.outcomes) || 0,
      recent_patterns: recentPatterns.slice(0, 8),
      traps: traps.slice(0, 8),
      upset_patterns: upsetPatterns.slice(0, 8),
      recent_loss_causes: ledgerLosses.slice(-5).map((entry) => text(entry.rootCause, 60))
    };
  }

  // ------------------------------------------------------------ input builder
  // Kuponda GERÇEKTEN yazılı atlar: `pick.ranked` bütün sahadır, seçim ilk `count` birimdir.
  // Eküri tek seçimdir (count 1), numaraları ayrı ayrı yazılır. Ayak numarası `legs` ile aynı
  // olsun diye koşu numarasından bulunur; 2. altılının 1. ayağı kartın 1. koşusu değildir.
  function draftPick(pick, index, legs) {
    const units = (Array.isArray(pick?.ranked) ? pick.ranked : []).slice(0, Math.max(0, Math.floor(Number(pick?.count) || 0)));
    const members = units.flatMap((unit) => (Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit]));
    const raceNo = Number(pick?.no);
    return {
      leg: legs.find((leg) => leg.race === raceNo)?.leg ?? index + 1,
      label: text(pick?.label, 24),
      count: units.length,
      numbers: [...new Set(members.map(numberOf).filter((value) => Number.isFinite(value)))]
    };
  }

  // `races`: kupon ayaklarındaki koşular; `rankedByRace`: aynı sırada puanlanmış atlar.
  // `coupons`: kupon nesneleri (yalnız sayaç/numara özeti alınır).
  function buildInput(options = {}) {
    const races = Array.isArray(options.races) ? options.races.slice(0, MAX_LEGS) : [];
    const rankedByRace = Array.isArray(options.rankedByRace) ? options.rankedByRace : [];
    const legs = races.map((race, index) => legDigest(race, rankedByRace[index], index + 1, options.meta));
    const favoriteRisks = legs.flatMap((leg) => favoriteScan(leg));
    const sleepers = legs.flatMap((leg) => sleeperScan(leg));
    const coupons = Array.isArray(options.coupons) ? options.coupons : [];
    const couponDraft = coupons.filter((coupon) => coupon && !coupon.error).slice(0, 2).map((coupon) => ({
      ordinal: Number(coupon.ordinal) || 0,
      columns: Number(coupon.columns) || 0,
      total: Number(coupon.total) || 0,
      picks: (Array.isArray(coupon.picks) ? coupon.picks : []).slice(0, MAX_LEGS).map((pick, index) => draftPick(pick, index, legs))
    }));
    return {
      schema: SCHEMA,
      meta: {
        city: text(options.meta?.city, 40),
        date: text(options.meta?.date, 12),
        country: text(options.meta?.country, 12),
        foreign: Boolean(options.meta?.foreign),
        unitPrice: num(options.meta?.unitPrice, 2),
        budget: num(options.meta?.budget, 2),
        poolOrdinals: (Array.isArray(options.meta?.poolOrdinals) ? options.meta.poolOrdinals : []).slice(0, 2)
      },
      legs,
      couponDraft,
      deterministic: { favoriteRisks, sleepers },
      learning: learningDigest(options.learningState, options.ledger)
    };
  }

  // Ham bülten metni paketin içine sızmamalı: uzun tek parça metin varsa paket reddedilir.
  function assertCompact(input) {
    const walk = (value, depth = 0) => {
      if (depth > 6 || value === null || value === undefined) return true;
      if (typeof value === 'string') return value.length <= 400;
      if (typeof value !== 'object') return true;
      return Object.entries(value).every(([key, inner]) => {
        if (/^(rawText|raw|bulletinText|bulletin|programText)$/i.test(key)) return false;
        return walk(inner, depth + 1);
      });
    };
    return walk(input);
  }

  function buildCacheKey(input) {
    const basis = JSON.stringify({
      // Eski sürümün önbellekteki raporu (yanlış kupon ve form okuması) yeniden gösterilmez.
      version: VERSION,
      legs: (input?.legs || []).map((leg) => ({
        leg: leg.leg,
        race: leg.race,
        horses: (leg.horses || []).map((horse) => [horse.n, horse.score, horse.agf, horse.kg, horse.kgs, horse.form])
      })),
      meta: input?.meta || {},
      draft: (input?.couponDraft || []).map((coupon) => [coupon.ordinal, coupon.columns, coupon.total, (coupon.picks || []).map((pick) => [pick.leg, pick.numbers])])
    });
    // FNV-1a (64 bit'e kadar güvenli tam sayı aritmetiğiyle): deterministik, bağımlılıksız.
    let hash = 0x811c9dc5;
    for (let index = 0; index < basis.length; index += 1) {
      hash ^= basis.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    let second = 0x9e3779b9;
    for (let index = basis.length - 1; index >= 0; index -= 1) {
      second ^= basis.charCodeAt(index);
      second = Math.imul(second, 0x85ebca6b) >>> 0;
    }
    return `${hash.toString(16).padStart(8, '0')}${second.toString(16).padStart(8, '0')}`;
  }

  // ------------------------------------------------------------ cache (IndexedDB + localStorage)
  function openDatabase(indexedDB) {
    if (!indexedDB || typeof indexedDB.open !== 'function') return Promise.resolve(null);
    return new Promise((resolve) => {
      let request;
      try { request = indexedDB.open('race-astra-cache', 1); } catch { resolve(null); return; }
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains('entries')) database.createObjectStore('entries', { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
  }

  function createCache(options = {}) {
    const storage = options.storage || null;
    const now = options.now || (() => Date.now());
    const prefix = 'yaris-robotu:astra:';
    let databasePromise = null;
    const database = () => {
      if (!databasePromise) databasePromise = openDatabase(options.indexedDB);
      return databasePromise;
    };
    return {
      async get(key) {
        const db = await database();
        if (db) {
          const row = await new Promise((resolve) => {
            try {
              const request = db.transaction('entries', 'readonly').objectStore('entries').get(key);
              request.onsuccess = () => resolve(request.result || null);
              request.onerror = () => resolve(null);
            } catch { resolve(null); }
          });
          if (row && now() - Number(row.at || 0) < CACHE_TTL_MS) return row;
        }
        try {
          const stored = storage?.getItem?.(`${prefix}${key}`);
          if (!stored) return null;
          const parsed = JSON.parse(stored);
          if (parsed && now() - Number(parsed.at || 0) < CACHE_TTL_MS) return parsed;
        } catch { /* bozuk kayıt yok sayılır */ }
        return null;
      },
      async set(key, entry) {
        const row = { key, at: now(), model: text(entry?.model, 40), report: entry?.report || null };
        const db = await database();
        if (db) {
          await new Promise((resolve) => {
            try {
              const request = db.transaction('entries', 'readwrite').objectStore('entries').put(row);
              request.onsuccess = () => resolve(true);
              request.onerror = () => resolve(false);
            } catch { resolve(false); }
          });
        }
        try { storage?.setItem?.(`${prefix}${key}`, JSON.stringify(row)); } catch { /* kota dolu: sessiz */ }
        return true;
      }
    };
  }

  // Supabase `learning_state` üzerinden cihazlar arası ikinci katman (best-effort).
  function createCloudCache(options = {}) {
    const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch : null);
    const endpoint = options.endpoint || CLOUD_CACHE_ENDPOINT;
    const now = options.now || (() => Date.now());
    if (options.enabled === false || !fetchImpl) return null;
    // v346.2 — bulut önbelleği hesaba bağlıdır; oturum yoksa istek gönderilmez.
    const getAuthToken = typeof options.getAuthToken === 'function' ? options.getAuthToken : null;
    const authHeaders = async () => {
      if (!getAuthToken) return {};
      const token = await Promise.resolve().then(getAuthToken).catch(() => null);
      return token ? { Authorization: `Bearer ${token}` } : null;
    };
    const read = async () => {
      const auth = await authHeaders();
      if (!auth) return {};
      const response = await fetchImpl(`${endpoint}?key=${CLOUD_CACHE_KEY}`, { method: 'GET', headers: auth });
      if (!response.ok) return {};
      const body = await response.json().catch(() => null);
      const entries = body?.value?.entries;
      return entries && typeof entries === 'object' ? entries : {};
    };
    return {
      async get(key) {
        try {
          const entries = await read();
          const row = entries[key];
          if (!row || now() - Number(row.at || 0) >= CACHE_TTL_MS) return null;
          return { key, at: Number(row.at), model: row.model || null, report: row.report || null, source: 'cloud' };
        } catch { return null; }
      },
      async set(key, entry) {
        try {
          const auth = await authHeaders();
          if (!auth) return false;
          const entries = await read();
          entries[key] = { at: now(), model: text(entry?.model, 40), report: entry?.report || null };
          const keys = Object.keys(entries).sort((a, b) => (entries[b].at || 0) - (entries[a].at || 0));
          for (const stale of keys.slice(CLOUD_CACHE_MAX_ENTRIES)) delete entries[stale];
          const response = await fetchImpl(`${endpoint}?key=${CLOUD_CACHE_KEY}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', ...auth },
            body: JSON.stringify({ key: CLOUD_CACHE_KEY, value: { entries } })
          });
          // v340.0 — SESSİZ YAZMA HATASI KAPATILDI: eski kod yanıtı hiç okumuyordu, yani
          // `/api/learning-sync` 400/503 döndürse de `set()` "başarılı" diyordu (v338'deki
          // bulut yazma kusurunun aynı sınıfı). Artık HTTP durumu ve gövdedeki `ok` denetlenir.
          if (!response || response.ok === false) return false;
          const body = typeof response.json === 'function' ? await response.json().catch(() => null) : null;
          return body ? body.ok === true && body.cloud !== false : true;
        } catch { return false; }
      }
    };
  }

  // ------------------------------------------------------------ request
  async function requestAstra(input, options = {}) {
    const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!fetchImpl) return { ok: false, reason: 'no_fetch' };
    const endpoint = options.endpoint || DEFAULT_ENDPOINT;
    const timeoutMs = Number(options.timeoutMs) || TIMEOUT_MS;
    // İKİ FAZ: yumuşak eşik (varsayılan 12 s) dolunca panel deterministik yedeğe düşer, istek
    // ABORT EDİLMEZ; sert tavan (grace) içinde cevap gelirse `onLate` ile panel tazelenir.
    // Böylece arayüz asla beklemez ama yavaş sağlayıcı yanıtı da kaybolmaz.
    const graceMs = Number.isFinite(Number(options.graceMs)) ? Number(options.graceMs) : GRACE_MS;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = null;
    let hardTimer = null;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, reason: 'timeout', pending: true }), timeoutMs);
    });
    hardTimer = setTimeout(() => {
      try { controller?.abort(); } catch { /* ignore */ }
    }, timeoutMs + graceMs);
    const work = (async () => {
      try {
        const response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cacheKey: options.cacheKey || buildCacheKey(input), input }),
          signal: controller?.signal
        });
        const body = await response.json().catch(() => null);
        if (!response.ok) {
          return { ok: false, reason: response.status === 429 ? 'quota' : `http_${response.status}` };
        }
        if (!body || body.ok !== true || !body.report) {
          return { ok: false, reason: text(body?.reason || 'no_report', 40) };
        }
        // v340.0 — Sunucunun yerel uzman özeti (kapsam/esnek tartım) istemciye taşınır; panel
        // canlı modda da kapsam bloğunu basar. Rapor şeması değişmez, yalnız denetim izi.
        return {
          ok: true,
          report: sanitizeReport(body.report, input),
          model: body.model || MODEL_LABEL,
          cached: Boolean(body.cached),
          localCore: body.localCore && typeof body.localCore === 'object' ? body.localCore : null
        };
      } catch (error) {
        return { ok: false, reason: error?.name === 'AbortError' ? 'timeout' : 'network' };
      }
    })();
    const result = await Promise.race([work, timeout]);
    if (timer) clearTimeout(timer);
    if (result?.pending) {
      // Geç cevap: yalnız BAŞARILI rapor tazeler; hata/zaman aşımı sessizce yutulur.
      if (typeof options.onLate === 'function') {
        work.then((late) => { if (late && late.ok !== false) { try { options.onLate(late); } catch { /* ignore */ } } }).catch(() => {});
      }
      work.finally(() => { if (hardTimer) clearTimeout(hardTimer); }).catch(() => {});
    } else if (hardTimer) {
      clearTimeout(hardTimer);
    }
    return result;
  }

  // Sunucu da doğrular; bu ikinci savunma: modelin uydurduğu at/ayak rapora giremez.
  function sanitizeReport(raw, input) {
    const legs = new Map();
    for (const leg of input?.legs || []) legs.set(Number(leg.leg), new Set((leg.horses || []).map((horse) => Number(horse.n))));
    const numbersOf = (legNo) => legs.get(Number(legNo)) || null;
    const source = raw && typeof raw === 'object' ? raw : {};
    const verdict = source.verdict && typeof source.verdict === 'object' ? source.verdict : {};
    const status = ['onay', 'dikkat', 'riskli'].includes(String(verdict.status)) ? String(verdict.status) : 'dikkat';
    const risks = [];
    for (const row of Array.isArray(source.favoriteRisks) ? source.favoriteRisks : []) {
      const numbers = numbersOf(row?.leg);
      if (!numbers || !numbers.has(Number(row?.number))) continue;
      const items = (Array.isArray(row?.risks) ? row.risks : []).map((item) => text(item, 120)).filter(Boolean).slice(0, 5);
      if (!items.length) continue;
      risks.push({ leg: Number(row.leg), number: Number(row.number), severity: text(row?.severity, 8) || 'orta', risks: items, note: text(row?.note, 200) });
    }
    const sleepers = [];
    for (const row of Array.isArray(source.sleepers) ? source.sleepers : []) {
      const numbers = numbersOf(row?.leg);
      if (!numbers || !numbers.has(Number(row?.number))) continue;
      const evidence = (Array.isArray(row?.evidence) ? row.evidence : []).map((item) => text(item, 120)).filter(Boolean).slice(0, 5);
      if (!evidence.length) continue;
      sleepers.push({ leg: Number(row.leg), number: Number(row.number), confidence: clamp(num(row?.confidence, 0) ?? 50), evidence, note: text(row?.note, 200) });
    }
    const couponSource = source.coupon && typeof source.coupon === 'object' ? source.coupon : {};
    const pick = (row) => {
      const numbers = numbersOf(row?.leg);
      return numbers && numbers.has(Number(row?.number)) ? { leg: Number(row.leg), number: Number(row.number) } : null;
    };
    return {
      verdict: { status, confidence: clamp(num(verdict.confidence, 0) ?? 50), summary: text(verdict.summary, 400) },
      favoriteRisks: risks.slice(0, MAX_LEGS),
      sleepers: sleepers.slice(0, MAX_LEGS),
      coupon: {
        anchors: (Array.isArray(couponSource.anchors) ? couponSource.anchors : []).map(pick).filter(Boolean).slice(0, 6),
        coreRaces: (Array.isArray(couponSource.coreRaces) ? couponSource.coreRaces : []).map((legNo) => Number(legNo)).filter((legNo) => legs.has(legNo)).slice(0, 6),
        sleeperMoves: (Array.isArray(couponSource.sleeperMoves) ? couponSource.sleeperMoves : []).map(pick).filter(Boolean).slice(0, 6),
        advice: (Array.isArray(couponSource.advice) ? couponSource.advice : []).map((item) => text(item, 200)).filter(Boolean).slice(0, 8)
      },
      notes: (Array.isArray(source.notes) ? source.notes : []).map((item) => text(item, 200)).filter(Boolean).slice(0, 8)
    };
  }

  // ------------------------------------------------------------ local expert copy (v340.0)
  // `localAstraCore` (Orijinal Uzman Kopyası): OpenAI yok/ kota bitti/ çevrimdışı iken canlı Şef
  // ile AYNI rapor şemasını üreten deterministik uzman. Modül yoksa eski ince yedeğe düşülür.
  function localCoreModule() {
    if (root && root.RaceLocalAstraCore) return root.RaceLocalAstraCore;
    if (typeof require === 'function') {
      try { return require('./local-astra-core.js'); } catch { return null; }
    }
    return null;
  }

  function localCoreReport(input, reason = 'local-core') {
    const core = localCoreModule();
    if (!core || typeof core.buildReport !== 'function') return fallbackReport(input, reason);
    try {
      return core.buildReport(input, reason);
    } catch {
      return fallbackReport(input, reason);
    }
  }

  // ------------------------------------------------------------ deterministic fallback
  // Model/anahtar/kota yoksa: aynı deterministik radarlardan dürüst bir rapor. Uydurma yok;
  // "Şef çevrimdışı" bilgisi raporda açıkça taşınır.
  function fallbackReport(input, reason = 'fallback') {
    const legs = Array.isArray(input?.legs) ? input.legs : [];
    const risks = legs.flatMap((leg) => favoriteScan(leg)).filter((row) => row.riskScore >= 0.7);
    const sleepers = legs.flatMap((leg) => sleeperScan(leg));
    const highRisk = risks.filter((row) => row.severity === 'yüksek');
    return {
      deterministic: true,
      reason: text(reason, 40),
      verdict: {
        status: highRisk.length ? 'riskli' : risks.length ? 'dikkat' : 'onay',
        confidence: null,
        summary: highRisk.length
          ? `${highRisk.length} ayakta favori zayıf karnı var; sürpriz radarında ${sleepers.length} aday.`
          : risks.length
            ? `${risks.length} ayakta favori riski ölçüldü; sürpriz radarında ${sleepers.length} aday.`
            : `Ölçülen verilerle favori tuzağı işareti yok; sürpriz radarında ${sleepers.length} aday.`
      },
      favoriteRisks: risks.slice(0, MAX_LEGS),
      sleepers: sleepers.slice(0, MAX_LEGS),
      coupon: { anchors: [], coreRaces: [], sleeperMoves: sleepers.slice(0, 2).map((row) => ({ leg: row.leg, number: row.number })), advice: [] },
      notes: ['Baş Orkestratör çevrimdışı; bu rapor deterministik robot çıktılarından üretildi.']
    };
  }

  // ------------------------------------------------------------ orchestration
  async function analyze(options = {}) {
    const input = options.input || {};
    const key = buildCacheKey(input);
    const cache = options.cache || null;
    const cloudCache = options.cloudCache || null;
    if (cache) {
      const local = await cache.get(key).catch(() => null);
      if (local?.report) return { ok: true, source: 'cache-local', model: local.model, report: local.report, cacheKey: key };
    }
    if (cloudCache) {
      const cloud = await cloudCache.get(key).catch(() => null);
      if (cloud?.report) {
        if (cache) void cache.set(key, cloud).catch(() => {});
        return { ok: true, source: 'cache-cloud', model: cloud.model, report: cloud.report, cacheKey: key };
      }
    }
    const lateHandler = typeof options.onLate === 'function'
      ? (late) => {
        if (!late?.ok) return;
        if (cache) Promise.resolve(cache.set(key, late)).catch(() => {});
        if (cloudCache) Promise.resolve(cloudCache.set(key, late)).catch(() => {});
        try {
          options.onLate({ ok: true, source: 'astra-late', model: late.model, report: late.report, cacheKey: key });
        } catch { /* ignore */ }
      }
      : null;
    const response = await requestAstra(input, { ...options, cacheKey: key, onLate: lateHandler });
    if (response.ok) {
      if (cache) void cache.set(key, response).catch(() => {});
      if (cloudCache) void cloudCache.set(key, response).catch(() => {});
      return {
        ok: true,
        source: response.cached ? 'cache-server' : 'astra',
        model: response.model,
        report: response.report,
        localCore: response.localCore || null,
        cacheKey: key
      };
    }
    // Canlı Şef ulaşılamadı (anahtar yok / kota / zaman aşımı / sağlayıcı hatası): rapor
    // YEREL UZMAN KOPYASINDAN gelir — aynı şema, aynı uzmanlık, sıfır gecikme, sıfır hata.
    const report = localCoreReport(input, response.reason || 'offline');
    return {
      ok: true,
      source: 'local-core',
      degraded: true,
      reason: response.reason || 'offline',
      model: null,
      report,
      cacheKey: key
    };
  }

  return {
    VERSION,
    MODEL_LABEL,
    SCHEMA,
    V344_CHAOS_RULES,
    V345_KASA_RULES,
    DEFAULT_ENDPOINT,
    CLOUD_CACHE_KEY,
    CACHE_TTL_MS,
    TIMEOUT_MS,
    GRACE_MS,
    FEATURE_KEYS,
    horseDigest,
    legDigest,
    favoriteScan,
    sleeperScan,
    learningDigest,
    buildInput,
    assertCompact,
    buildCacheKey,
    createCache,
    createCloudCache,
    requestAstra,
    sanitizeReport,
    fallbackReport,
    localCoreModule,
    localCoreReport,
    analyze
  };
});
