// v304 — Akıllı Yarış Yorumlayıcı + idman-jokey uyumu.
//
// Bülten, puanlama ve kupon planındaki mevcut verileri (AGF/Ganyan, HP, Son 6, KGS,
// s20, En İyi Derece, idman, orijin, sıklet, eküri, (Koşmaz)) insan gibi akıcı Türkçe
// yoruma çevirir. Deterministik, ağsız ve sıfır maliyetlidir; hiçbir puanlama/kupon
// kuralını değiştirmez. Veri yoksa cümle uydurmaz, yalnız eldeki kanıtı yazar.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./race-class-dynamics'), require('./race-class-hierarchy'));
  } else {
    root.RaceCommentary = factory(root.RaceClassDynamics, root.RaceClassHierarchy);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (classDynamics, hierarchy) {
  const VERSION = 'v306.0';
  const MAX_EVIDENCE = 4;
  const DEFAULT_HORSE_LIMIT = 4;

  function text(value) {
    return typeof value === 'string' ? value.trim() : '';
  }
  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
  function round(value, digits = 1) {
    const number = num(value);
    return number === null ? null : Number(number.toFixed(digits));
  }
  function fold(value) {
    return text(value)
      .toLocaleLowerCase('tr-TR')
      .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
      .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c')
      .replace(/\s+/g, ' ');
  }
  function pct(value) {
    const number = num(value);
    return number === null ? null : `%${round(number, 1)}`;
  }
  function weightOf(horse) {
    const base = num(horse?.weight);
    if (base === null) return null;
    return base + (num(horse?.weightExtra) || 0);
  }
  function raceTimeOf(race) {
    const direct = text(race?.time) || text(race?.startTime) || text(race?.postTime);
    if (direct && !/^--/.test(direct)) return direct;
    const match = text(race?.title).match(/(?:^|\s)(\d{1,2}[:.]\d{2})(?:\s|$)/);
    return match ? match[1] : '';
  }
  function raceTypeLabel(race) {
    const raw = fold([
      race?.raceTypeCategory,
      race?.raceType?.label,
      race?.raceType?.key,
      typeof race?.raceType === 'string' ? race.raceType : '',
      race?.title,
      race?.type
    ].filter(Boolean).join(' '));
    if (/maiden|bakire/.test(raw)) return 'Maiden';
    if (/sartli\s*[-]?\s*1\b/.test(raw)) return 'Şartlı 1';
    if (/sartli/.test(raw)) return 'Şartlı';
    if (/handikap/.test(raw)) return 'Handikap';
    if (/grup|\bkv\b|listed/.test(raw)) return 'Grup/KV';
    if (/satis|claiming/.test(raw)) return 'Satış';
    return 'Açık koşu';
  }
  function isMaidenRace(race) {
    return raceTypeLabel(race) === 'Maiden';
  }
  function isSartliOne(race) {
    return raceTypeLabel(race) === 'Şartlı 1';
  }
  function isForeignRace(race, options = {}) {
    if (options.foreign === true) return true;
    const code = text(race?.countryCode).toLocaleUpperCase('tr-TR');
    if (code && !['TR', 'TÜRKİYE', 'TURKIYE', 'TURKEY'].includes(code)) return true;
    const country = fold(race?.country);
    return Boolean(country && !/turkiye|turkey/.test(country));
  }
  function formInfo(horse) {
    const raw = text(horse?.form) || text(horse?.last6);
    const digits = raw.replace(/[^1-9]/g, '').split('');
    return {
      raw,
      starts: digits.length,
      wins: digits.filter((digit) => digit === '1').length,
      top3: digits.filter((digit) => digit === '1' || digit === '2' || digit === '3').length,
      last3: digits.slice(-3)
    };
  }
  function agfMass(ranked) {
    return (Array.isArray(ranked) ? ranked : [])
      .map((horse) => num(horse?.agf))
      .filter((value) => value !== null && value > 0)
      .reduce((sum, value) => sum + value, 0);
  }
  function topTwoShare(ranked) {
    const values = (Array.isArray(ranked) ? ranked : [])
      .map((horse) => num(horse?.agf))
      .filter((value) => value !== null && value > 0)
      .sort((a, b) => b - a);
    const mass = values.reduce((sum, value) => sum + value, 0);
    return mass > 0 ? (values.slice(0, 2).reduce((sum, value) => sum + value, 0) / mass) * 100 : null;
  }
  function scoreGap(ranked) {
    const scores = (Array.isArray(ranked) ? ranked : []).map((horse) => num(horse?.score)).filter((value) => value !== null);
    return scores.length > 1 ? scores[0] - scores[1] : null;
  }
  function difficultyOf(race, ranked, pick) {
    const share = topTwoShare(ranked);
    const gap = scoreGap(ranked);
    const pickKey = text(pick?.difficulty?.key);
    const selectedCount = Number(pick?.count) || 0;
    let key;
    if (pickKey === 'chaos' || pick?.chaosLeg === true || (share !== null && share < 45)) key = 'chaos';
    else if (pickKey === 'easy' || (selectedCount <= 1 && (pick?.bankoLocked === true || (pickKey === 'banko' && /banko/i.test(text(pick?.difficulty?.label)) && !/bütçe|sahada tek/i.test(text(pick?.difficulty?.label))) || (share !== null && share >= 60 && (gap === null || gap >= 6))))) key = 'banko';
    else if (selectedCount <= 1 && share === null && gap !== null && gap >= 12) key = 'banko';
    else key = 'balanced';
    // "Net Banko" yalnız tek atlı ayağın etiketi olabilir; 2+ atlı ayak dengeli/zorlu kalır.
    if (selectedCount > 1 && key === 'banko') key = 'balanced';
    const label = key === 'banko' ? 'Net Banko Adaylı Koşu' : key === 'chaos' ? 'Sürprize Açık Zorlu Ayak' : 'Dengeli Mücadele';
    const parts = [];
    if (share !== null) parts.push(`İlk iki at piyasa kütlesinin ${pct(share)}'ini taşıyor`);
    else parts.push('Piyasa dağılımı için yeterli AGF yok');
    if (gap !== null) parts.push(`model lideri ile ikinci arasında ${round(gap, 1)} puan fark var`);
    if (isMaidenRace(race) || isSartliOne(race)) parts.push('derecesiz/az startlı atların ağırlığı yüksek');
    return { key, label, text: `${parts.join('; ')}.` };
  }
  function originText(horse) {
    const sire = text(horse?.sire);
    const damSire = text(horse?.damSire);
    if (sire && damSire) return `Baba ${sire}, kısrak babası ${damSire} orijini`;
    if (sire) return `Baba ${sire} orijini`;
    if (damSire) return `Kısrak babası ${damSire} orijini`;
    return '';
  }
  function workoutTextOf(horse) {
    const boost = horse?.v301?.workout;
    if (horse?.workoutSource !== 'paste' && !text(horse?.workoutTime) && !boost) return '';
    const speed = num(horse?.workoutSpeedIndex);
    const fit = num(horse?.workoutFit);
    const type = text(horse?.workoutType) || 'galop';
    const recency = num(horse?.workoutRecencyDays);
    const distances = Array.isArray(horse?.workoutDetail?.distances) ? horse.workoutDetail.distances : [];
    const workoutDistance = num(horse?.workoutDistance);
    const distance = workoutDistance !== null ? `${workoutDistance}m ` : distances.length ? `${Math.max(...distances)}m ` : '';
    if (speed !== null) {
      return `${distance}${type} idman hız endeksi ${round(speed, 2)} m/s${recency !== null ? ` (${Math.round(recency)} gün önce)` : ''}${fit !== null ? `, uyum ${Math.round(fit)}/100` : ''}`;
    }
    if (text(horse?.workoutTime)) return `bültendeki idman derecesi ${text(horse.workoutTime)}`;
    if (boost && num(boost.fit) !== null) {
      const profile = boost.profile === 'primary' ? 'Maiden/Şartlı 1 profili' : boost.profile === 'secondary' ? 'derece boş profili' : 'destek profili';
      return `idman uyumu ${Math.round(Number(boost.fit))}/100 (${profile})${num(boost.delta) !== null ? `, ${Number(boost.delta) > 0 ? '+' : ''}${round(boost.delta, 1)} puan` : ''}`;
    }
    return '';
  }
  function classProfileOf(race, ranked) {
    if (classDynamics && typeof classDynamics.profileFor === 'function') {
      return classDynamics.profileFor(race, ranked);
    }
    return { key: 'open', label: 'Açık koşu', strategy: '', allocation: {} };
  }

  function jockeyWorkoutTextOf(horse, race) {
    if (horse?.jockeyWorkoutMatch !== true) return '';
    const jockey = text(horse?.jockey) || text(horse?.workoutJockey);
    if (!jockey) return '';
    const type = text(horse?.workoutType || horse?.jockeyWorkoutType);
    const word = /galop|gallop/i.test(type) ? 'galobunu' : /sprint/i.test(type) ? 'sprint idmanını' : 'idmanını';
    const distance = num(horse?.workoutDistance);
    const time = text(horse?.workoutTime);
    const detail = [distance !== null ? `${distance}m` : '', time].filter(Boolean).join(' ');
    const profile = classProfileOf(race, [horse]);
    const detailText = `${word}${detail ? ` (${detail})` : ''}`;
    if (profile.key === 'maiden') {
      return `Dikkat: Son ${detailText} yarış günü binecek jokeyi ${jockey} bizzat yaptırmış.`;
    }
    return `Önlem sinyali: Son ${detailText} yarış jokeyi ${jockey} tarafından bizzat yaptırılmış; sigorta olarak dikkat edilmeli.`;
  }

  function lineageTextOf(horse) {
    const signals = horse?.pedigreeSignals || null;
    const parts = [];
    const surfaceName = { cim: 'çim', kum: 'kum', sentetik: 'sentetik' }[signals?.nick?.surface] || '';
    const bandName = { kisa: 'kısa', orta: 'orta', uzun: 'uzun' }[signals?.nick?.band] || '';
    if (signals?.nick && Number(signals.nick.starts) >= 2) {
      const scope = signals.nick.scope === 'pist-mesafe'
        ? `${surfaceName} ${bandName} pist/mesafede`
        : 'genel kariyerde';
      parts.push(`baba ${signals.nick.sire} × kısrak babası ${signals.nick.damSire} ${scope} ${signals.nick.starts} startta ${signals.nick.wins} galibiyet, ${signals.nick.top3} ilk-3`);
    }
    if (signals?.dam && Number(signals.dam.starts) >= 2) {
      parts.push(`anne hattı ${signals.dam.dam} ${signals.dam.starts} startta ${signals.dam.wins} galibiyet, ${signals.dam.top3} ilk-3${signals.dam.proven ? ' (kanıtlanmış)' : ''}`);
    }
    if (signals?.hotSire && Number(signals.hotSire.count) >= 2) {
      parts.push(`aynı programda ${signals.hotSire.sire} aygırının ${signals.hotSire.count} atı var`);
    }
    const pair = horse?.jockeyPair;
    if (pair && !pair.firstTime && Number(pair.starts) > 0) {
      parts.push(`geçmiş jokey-at ${pair.starts} startta ${pair.wins} galibiyet, ${pair.topThree} ilk-3`);
    }
    return parts.length ? `Soy/jokey geçmişi: ${parts.join(' · ')}` : '';
  }

  function estimateTextOf(horse) {
    const boost = horse?.v301?.estimatedTime;
    const pace = num(horse?.estimatedTimePace);
    if (pace === null) {
      if (boost && num(boost.fit) !== null) {
        const source = text(boost.source);
        if (source === 'cross-distance') return `farklı mesafedeki derecelerinden tahmini derece uyumu ${Math.round(Number(boost.fit))}/100`;
        if (source === 'hp-s20') return `HP/s20 tabanından tahmini derece uyumu ${Math.round(Number(boost.fit))}/100`;
      }
      return '';
    }
    const source = text(horse?.estimatedPaceSource);
    if (source === 'cross-distance') return `farklı mesafedeki derecelerinden tahmini ${round(pace, 2)} sn/km`;
    if (source === 'hp-s20') return `HP/s20 tabanından tahmini ${round(pace, 2)} sn/km`;
    return `tahmini hız ${round(pace, 2)} sn/km`;
  }
  function evidenceFor(horse, context) {
    const evidence = [];
    const add = (value) => { if (value && !evidence.includes(value)) evidence.push(value); };
    const agf = num(horse?.agf);
    const odds = num(horse?.odds);
    const hp = num(horse?.hp ?? horse?.handicapPoints);
    const form = formInfo(horse);
    const kgs = num(horse?.daysSinceLastRace);
    const s20 = num(horse?.s20);
    const bestTime = text(horse?.bestTime);
    const origin = originText(horse);
    const workout = workoutTextOf(horse);
    const jockeyWorkout = jockeyWorkoutTextOf(horse, context.race);
    const lineage = lineageTextOf(horse);
    const estimate = estimateTextOf(horse);
    const weight = weightOf(horse);
    const favoriteWeight = weightOf(context.favorite);
    const lighter = weight !== null && favoriteWeight !== null && context.favorite && context.favorite !== horse
      ? favoriteWeight - weight : null;

    if (context.foreign) {
      // Yabancı bültede idman/HP yoksa uydurma yok: yalnız piyasa, form, ekip ve orijin.
      add(agf !== null ? `AGF ${pct(agf)}${odds !== null ? `, Ganyan ${round(odds, 2)}` : ''}` : '');
      add(form.starts ? `Son 6: ${form.raw} (${form.wins} galibiyet, ${form.top3} ilk-3)` : '');
      const jockey = text(horse?.jockey);
      const trainer = text(horse?.trainer);
      add(jockey || trainer ? `Jokey ${jockey || '—'}${trainer ? ` · antrenör ${trainer}` : ''}` : '');
      add(origin);
      add(lineage);
      add(hp !== null ? `HP ${hp}` : '');
      add(estimate);
      add(workout);
      add(jockeyWorkout);
      if (lighter !== null && lighter >= 3) evidence.unshift(`favoriye göre ${round(lighter, 1)} kg hafif; sıklet avantajıyla dikkat çekiyor`);
      return evidence.slice(0, 5);
    }
    if (context.banko) {
      add(agf !== null ? `AGF ${pct(agf)}${odds !== null ? `, Ganyan ${round(odds, 2)}` : ''}` : '');
      add(hp !== null ? `HP ${hp}` : '');
      add(form.starts ? `Son 6: ${form.raw} (${form.wins} galibiyet, ${form.top3} ilk-3)` : '');
      add(lineage);
      add(workout);
      add(jockeyWorkout);
      add(bestTime ? `En İyi Derece ${bestTime}` : '');
    } else if (context.thin) {
      add(workout);
      add(jockeyWorkout);
      add(origin);
      add(lineage);
      add(hp !== null ? `HP ${hp}` : '');
      add(s20 !== null ? `s20 ${s20}` : '');
      add(estimate);
      add(agf !== null ? `AGF ${pct(agf)}` : '');
    } else {
      add(agf !== null ? `AGF ${pct(agf)}${odds !== null ? `, Ganyan ${round(odds, 2)}` : ''}` : '');
      add(hp !== null ? `HP ${hp}` : '');
      add(form.starts ? `Son 6: ${form.raw} (${form.wins} galibiyet, ${form.top3} ilk-3)` : '');
      add(lineage);
      add(bestTime ? `En İyi Derece ${bestTime}` : '');
      add(workout);
      add(jockeyWorkout);
      add(origin);
    }
    if (lighter !== null && lighter >= 3) evidence.unshift(`favoriye göre ${round(lighter, 1)} kg hafif; sıklet avantajıyla dikkat çekiyor`);
    // Sınıf geçişi her zaman yazılır: yorum, sıralamadaki sınıf geçmişi ölçütüyle aynı kaynaktan okur.
    const move = hierarchy?.describe(horse?.classMovement);
    if (move) evidence.unshift(move.text);
    if (kgs !== null && kgs > 0) add(kgs <= 35 && kgs >= 7 ? `KGS ${kgs} gün (taze)` : kgs > 90 ? `uzun ara (KGS ${kgs} gün)` : `KGS ${kgs} gün`);
    if (s20 !== null && !context.thin) add(`s20 ${s20}`);
    if (context.surprise && agf !== null) add(`sürpriz adayı; model sırası #${context.modelRank || '—'}`);
    return evidence.slice(0, MAX_EVIDENCE);
  }
  function roleOf(horse, context) {
    if (context.banko) return { key: 'banko', label: 'Banko adayı' };
    if (context.selected) return { key: 'selected', label: 'Kupon seçimi' };
    if (context.index === 0) return { key: 'leader', label: 'Model lideri' };
    if (context.index < DEFAULT_HORSE_LIMIT) return { key: 'watch', label: 'İzleme adayı' };
    return { key: 'outside', label: 'Kapsam dışı' };
  }
  function roleSentence(role, context) {
    if (role.key === 'banko') return 'Net üstünlük nedeniyle tek (banko) olarak değerlendirilebilir; kazanma garantisi değildir.';
    if (role.key === 'selected') return context.formTop3 ? 'Formu nedeniyle kuponda sigorta atı olarak yer alıyor.' : 'Kuponda ikinci/üçüncü at olarak sigorta görevi görüyor.';
    if (role.key === 'leader') return 'Model lideri; tek at için bağımsız veri yeterli değil.';
    if (role.key === 'watch') return 'İlk dört aday içinde; sürpriz hanesinde değerlendirilebilir.';
    return 'İlk dört dışında kaldığı için kupona alınmadı; izleme adayı.';
  }
  function horseComment(horse, context = {}) {
    const number = Number.isSafeInteger(Number(horse?.number ?? horse?.no)) && Number(horse?.number ?? horse?.no) > 0
      ? Number(horse?.number ?? horse?.no) : null;
    const name = text(horse?.name) || 'İsimsiz at';
    const form = formInfo(horse);
    const role = roleOf(horse, context);
    const evidence = evidenceFor(horse, context);
    const prefix = `${number ? `#${number} ` : ''}${name}`;
    const body = evidence.length
      ? `${evidence.join('; ')}. ${roleSentence(role, { ...context, formTop3: form.top3 > 0 })}`
      : `Piyasa/jokey dışında doğrulanmış veri yok; veri uydurulmadı. ${roleSentence(role, context)}`;
    return {
      number,
      name,
      role: role.label,
      roleKey: role.key,
      evidence,
      body,
      comment: `${prefix}: ${body}`
    };
  }
  function notesFor(race, ranked, options = {}) {
    const notes = [];
    const scratched = (Array.isArray(race?.horses) ? race.horses : []).filter((horse) => horse?.scratched === true);
    if (scratched.length) {
      notes.push(`(Koşmaz) ${scratched.map((horse) => `#${horse.number ?? horse.no ?? '?'} ${text(horse.name) || 'isimsiz at'}`).join(', ')} analiz ve kupon havuzundan çıkarıldı.`);
    }
    const groups = new Map();
    for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
      const group = text(horse?.couplingGroup);
      if (!group) continue;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(horse);
    }
    const coupled = [...groups.values()].filter((members) => members.length > 1);
    if (coupled.length) {
      notes.push(`Eküri: ${coupled.map((members) => members.map((horse) => `#${horse.number ?? horse.no ?? '?'} ${text(horse.name) || 'isimsiz at'}`).join(' + ')).join(' · ')}; grup tek seçim sayılır.`);
    }
    const jockeyMatches = (Array.isArray(race?.horses) ? race.horses : []).filter((horse) => horse?.jockeyWorkoutMatch === true);
    if (jockeyMatches.length) {
      notes.push(`İdman-jokey uyumu: ${jockeyMatches.map((horse) => `#${horse.number ?? horse.no ?? '?'} ${text(horse.name) || 'isimsiz at'}`).join(', ')}; son idmanı yarış günü binecek jokey yaptırmış.`);
    }
    const foreign = isForeignRace(race, options);
    if (foreign) notes.push('Yabancı bülten: idman/HP yoksa yalnız piyasa, jokey ve son yarış verileri kullanıldı.');
    const thin = (Array.isArray(ranked) ? ranked : []).some((horse) => !text(horse?.bestTime));
    if (thin && !foreign) notes.push('En İyi Derece hanesi boş olan atlarda derece uydurulmadı; HP, s20, idman ve orijin varsa kullanıldı.');
    return notes;
  }
  function raceSummary(race, ranked, options = {}) {
    const list = Array.isArray(ranked) ? ranked : [];
    const pick = options.pick || null;
    const count = Math.max(0, Number(pick?.count) || 0);
    const limit = Math.max(DEFAULT_HORSE_LIMIT, count);
    const favorite = list[0] || null;
    const difficulty = difficultyOf(race, list, pick);
    const classProfile = classProfileOf(race, list);
    const distance = Number(race?.distance) > 0 ? `${Number(race.distance)} m` : 'mesafe belirtilmedi';
    const surface = text(race?.surface);
    const fieldSize = list.length || (Array.isArray(race?.horses) ? race.horses.length : 0);
    const typeLabel = raceTypeLabel(race);
    const clock = raceTimeOf(race);
    const venue = text(race?.city || race?.venue || race?.trackName || options.venue);
    const classStrategy = classProfile.strategy ? ` ${classProfile.strategy}` : '';
    const intro = `${race?.no ?? '—'}. Koşu ${distance}${surface ? ` ${surface}` : ''}${clock ? ` · ${clock}` : ''}${venue ? ` · ${venue}` : ''} · ${typeLabel}${fieldSize ? ` · ${fieldSize} at` : ''}. ${difficulty.label}. ${difficulty.text}${classStrategy}`;
    const horses = list.slice(0, limit).map((horse, index) => horseComment(horse, {
      index,
      count,
      selected: count > 0 && index < count,
      banko: count === 1 && index === 0,
      favorite,
      thin: !text(horse?.bestTime) || isMaidenRace(race) || isSartliOne(race),
      surprise: text(horse?.signal) === 'Sürpriz adayı' || (num(horse?.agf) !== null && num(horse.agf) <= 10 && index >= 3),
      modelRank: index + 1,
      race,
      foreign: isForeignRace(race, options)
    }));
    const notes = notesFor(race, list, options);
    return {
      version: VERSION,
      no: race?.no ?? null,
      typeLabel,
      distance,
      surface,
      fieldSize,
      difficulty,
      classProfile,
      intro,
      notes,
      horses,
      plainText: [intro, ...horses.map((horse) => horse.comment), ...notes].join('\n')
    };
  }
  function couponCommentary(coupon, races, options = {}) {
    const picks = Array.isArray(coupon?.picks) ? coupon.picks : [];
    const byNo = new Map((Array.isArray(races) ? races : []).map((race) => [Number(race?.no), race]));
    const legs = picks.map((pick, index) => {
      const source = Array.isArray(races) ? races[index] : null;
      const base = byNo.get(Number(pick?.no)) || { no: pick?.no, raceType: pick?.raceType, distance: pick?.distance, surface: pick?.surface, horses: [] };
      // Kupon pick'i ile koşu nesnesi farklı bir listeden gelirse mesafe/tür/saat kaybolmasın.
      const race = {
        ...base,
        distance: base.distance || pick?.distance || source?.distance,
        surface: base.surface || source?.surface,
        raceType: base.raceType || source?.raceType,
        title: base.title || source?.title,
        time: base.time || source?.time,
        city: base.city || source?.city
      };
      const summary = raceSummary(race, pick?.ranked, { ...options, pick });
      return { ...summary, legIndex: index + 1, count: Number(pick?.count) || 0 };
    });
    const bankoLegs = legs.filter((leg) => leg.difficulty.key === 'banko' && leg.count === 1).length;
    const chaosLegs = legs.filter((leg) => leg.difficulty.key === 'chaos').length;
    const intro = `${legs.length} ayaklık kupon · ${Number(coupon?.columns) || 0} kolon · ${Number(coupon?.total || 0).toFixed(2)} TL. ${bankoLegs ? `${bankoLegs} ayakta net banko adayı, ` : ''}${chaosLegs ? `${chaosLegs} ayakta sürprize açık dağılım var.` : 'Ayaklar dengeli bir mücadele profili gösteriyor.'}`;
    const plainText = [
      'KOŞU & KUPON YORUMU',
      intro,
      ...legs.map((leg) => `${leg.legIndex}. AYAK · ${leg.no}. KOŞU · ${leg.difficulty.label}\n${leg.plainText}`)
    ].join('\n\n');
    return { version: VERSION, intro, legs, bankoLegs, chaosLegs, plainText };
  }
  return {
    VERSION,
    raceTypeLabel,
    isMaidenRace,
    isSartliOne,
    formInfo,
    topTwoShare,
    difficultyOf,
    horseComment,
    raceSummary,
    couponCommentary
  };
});
