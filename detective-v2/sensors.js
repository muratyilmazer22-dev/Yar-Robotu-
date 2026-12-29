// DEDEKTİF ROBOT v2 — SENSÖR MERKEZİ (window.RaceDetectiveV2)
//
// GÖLGE MODU: puan, sıra, tek ve kupon bu modülü okumaz. v1'in 18 sinyali v1'in kendi koduyla ölçülür,
// buradaki sensörler aynı kayda eklenir. Yeni sensör `register()` ile takılır:
//   { id, family, label, needs, tone: 'plus' | 'risk', detect(ctx) → [{ number, note }] ya da null }
//   null = veri yok (ölçülemedi) · [] = ölçüldü, işaret yok
// Hatalı sensör ötekileri susturmaz. Eşikler sonuç görülmeden yazıldı; sonuca bakıp değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../lib/intelligence/detective-bot'), require('./history'), require('../lib/race-dynamics-engine'), require('../lib/loss-scorecard'));
  else root.RaceDetectiveV2 = factory(root.RaceDetectiveBot, root.RaceDetectiveV2History, root.RaceDynamicsEngine, root.RaceLossScorecard);
})(typeof globalThis === 'undefined' ? this : globalThis, function (v1, past, dynamics, scorecard) {
  const VERSION = 'detective-v2-1.0.0';
  const FAMILIES = Object.freeze({
    pace: 'Tempo', market: 'AGF ve piyasa', track: 'Pist, hava, mesafe', gear: 'Takı, kilo, apranti',
    people: 'İnsan ağı ve lojistik', form: 'Soy, dinlenme, form'
  });
  const RULES = Object.freeze({
    quietMax: 5, quietRise: 2, quietRatio: 1.5, moveRise: 2, trapRisks: 2,
    surfaceStarts: 3, surfaceRate: 0.6, distanceNear: 100, distanceNew: 200,
    weightDrop: 2, weightRise: 3, claimStarts: 20, claimRate: 0.1,
    hotDays: 14, hotStarts: 5, hotRate: 0.25, moverStarts: 3,
    layoff: 60, freshGap: 45, badPlace: 6, goodPlace: 3, bestTimeRank: 2, improve: 0.01
  });
  const { num, positive, fold, tackOf, personKey } = past;
  const list = (value) => (Array.isArray(value) ? value : []);
  const numberOf = (horse) => Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
  const one = (value) => Number(value).toLocaleString('tr-TR', { maximumFractionDigits: 1 });

  // ---------------------------------------------------------------- kayıt defteri
  const sensors = [];
  function register(sensor) {
    if (!sensor?.id || !sensor.label || !FAMILIES[sensor.family] || typeof sensor.detect !== 'function') throw new Error('Sensör için id, label, geçerli family ve detect gerekir.');
    if (sensors.some((item) => item.id === sensor.id) || v1.signals.some((item) => item.id === sensor.id)) throw new Error(`Sensör zaten kayıtlı: ${sensor.id}`);
    sensors.push(Object.freeze({ needs: '', tone: 'plus', meta: false, ...sensor }));
    return sensor.id;
  }
  // test(horse): null = bu atta ölçülemedi, false = işaret yok, metin/true = işaret.
  function each(ctx, test) {
    let known = false;
    const hits = [];
    for (const horse of ctx.horses) {
      const result = test(horse);
      if (result === null || result === undefined) continue;
      known = true;
      if (result) hits.push({ number: horse.number, note: typeof result === 'string' ? result : '' });
    }
    return known ? hits : null;
  }

  // ---------------------------------------------------------------- 1) tempo
  // TJK koşu içi yer bilgisi yayımlamaz. Rol, geçmiş dereceden TAHMİN edilir (race-dynamics-engine vekili).
  const paced = (ctx) => (ctx.pace.scenario === 'veri-yetersiz' ? null : ctx.pace);
  const TEMPO = 'En az 3 atın geçmiş derecesi (stil tahminidir)';
  register({ id: 'pace_war_closer', family: 'pace', label: 'Çoklu kaçak: geriden gelene şans', needs: TEMPO,
    detect: (ctx) => (!paced(ctx) ? null : each(ctx, (horse) => ctx.pace.scenario === 'yuksek-tempo' && horse.role === 'closer' && `${ctx.pace.front} ön grup atı var`)) });
  register({ id: 'pace_war_front', family: 'pace', label: 'Çoklu kaçak: önde yıpranma', tone: 'risk', needs: TEMPO,
    detect: (ctx) => (!paced(ctx) ? null : each(ctx, (horse) => ctx.pace.scenario === 'yuksek-tempo' && horse.role === 'front' && `${ctx.pace.front} ön grup atı var`)) });
  register({ id: 'lone_front', family: 'pace', label: 'Tek kaçak avantajı', needs: TEMPO,
    detect: (ctx) => (!paced(ctx) ? null : each(ctx, (horse) => ctx.pace.front === 1 && horse.role === 'front' && 'tek ön grup atı')) });

  // ---------------------------------------------------------------- 2) AGF ve piyasa
  // Hareket yalnız aynı kart AGF değişince yeniden okunduysa ölçülür.
  const moved = (horse) => (!horse.updated || horse.agf === null || horse.agfFirst === null ? null : horse.agf - horse.agfFirst);
  const REPASTE = 'Aynı bültenin AGF değişince yeniden yapıştırılması';
  register({ id: 'agf_quiet_riser', family: 'market', label: 'Düşük AGF sessizce yükseldi', needs: REPASTE,
    detect: (ctx) => each(ctx, (horse) => (moved(horse) === null ? null : horse.agfFirst <= RULES.quietMax && moved(horse) >= RULES.quietRise && horse.agf >= horse.agfFirst * RULES.quietRatio && `%${one(horse.agfFirst)} → %${one(horse.agf)}`)) });
  register({ id: 'hidden_value_mover', family: 'market', label: 'Puanda 4-6, AGF hareketli', needs: REPASTE,
    detect: (ctx) => each(ctx, (horse) => (moved(horse) === null || horse.rank === null ? null : horse.rank >= 4 && horse.rank <= 6 && moved(horse) >= RULES.moveRise && `%${one(horse.agfFirst)} → %${one(horse.agf)}`)) });
  register({ id: 'market_backs_46', family: 'market', label: 'Puanda 4-6, AGF ilk 3', needs: 'AGF',
    detect: (ctx) => each(ctx, (horse) => (horse.agfRank === null || horse.rank === null ? null : horse.rank >= 4 && horse.rank <= 6 && horse.agfRank <= 3 && `AGF ${horse.agfRank}. sıra`)) });
  register({ id: 'system_over_market', family: 'market', label: 'Puanda ilk 3, AGF 5 ve gerisi', tone: 'risk', needs: 'AGF',
    detect: (ctx) => each(ctx, (horse) => (horse.agfRank === null || horse.rank === null ? null : horse.rank <= 3 && horse.agfRank >= 5 && `AGF ${horse.agfRank}. sıra`)) });

  // ---------------------------------------------------------------- 3) pist, hava, mesafe
  // Bültendeki "Son 6" harfi pisti söyler; harf yoksa yerleşik arşivdeki koşular okunur.
  function onSurface(ctx, horse) {
    if (!ctx.surface) return null;
    const lettered = horse.form.filter((run) => run.surface);
    const runs = lettered.length ? lettered : horse.starts.filter((run) => run.surface && run.place !== null);
    return runs.length ? { all: runs.length, here: runs.filter((run) => run.surface === ctx.surface) } : null;
  }
  const top3 = (runs) => runs.filter((run) => run.place <= 3).length;
  register({ id: 'surface_specialist', family: 'track', label: 'Bu pistin uzmanı', needs: '"Son 6" ya da arşivde bu pistte 3 koşu',
    detect: (ctx) => each(ctx, (horse) => { const runs = onSurface(ctx, horse)?.here; return !runs || runs.length < RULES.surfaceStarts ? null : top3(runs) / runs.length >= RULES.surfaceRate && `${runs.length} koşuda ${top3(runs)} ilk 3`; }) });
  register({ id: 'surface_misfit', family: 'track', label: 'Bu pistte hiç ilk 3 yok', tone: 'risk', needs: '"Son 6" ya da arşivde bu pistte 3 koşu',
    detect: (ctx) => each(ctx, (horse) => { const runs = onSurface(ctx, horse)?.here; return !runs || runs.length < RULES.surfaceStarts ? null : top3(runs) === 0 && `${runs.length} koşuda ilk 3 yok`; }) });
  register({ id: 'wet_proven', family: 'track', label: 'Islak/ağır pistte ilk 3 yaptı', needs: 'Bugünkü pist durumu ve atın ıslak pistteki koşusu',
    detect: (ctx) => (ctx.going !== 'ISLAK' ? null : each(ctx, (horse) => { const runs = horse.starts.filter((run) => run.going === 'ISLAK' && run.place !== null); return runs.length ? top3(runs) > 0 && `${runs.length} ıslak koşuda ${top3(runs)} ilk 3` : null; })) });
  const distances = (horse) => horse.starts.filter((run) => run.distance);
  register({ id: 'distance_proven', family: 'track', label: 'Bu mesafede ilk 3 alışkanlığı', needs: 'Arşivde bu mesafeye yakın 2 koşu',
    detect: (ctx) => (!ctx.distance ? null : each(ctx, (horse) => { const runs = distances(horse).filter((run) => Math.abs(run.distance - ctx.distance) <= RULES.distanceNear && run.place !== null); return runs.length < 2 ? null : top3(runs) / runs.length >= RULES.surfaceRate && `${runs.length} koşuda ${top3(runs)} ilk 3`; })) });
  const firstDistance = (pick, sign) => (ctx) => (!ctx.distance ? null : each(ctx, (horse) => {
    const runs = distances(horse);
    if (runs.length < 2) return null;
    const edge = pick(...runs.map((run) => run.distance));
    return sign * (ctx.distance - edge) >= RULES.distanceNew && `arşivdeki sınırı ${edge} m`;
  }));
  register({ id: 'first_long', family: 'track', label: 'İlk kez bu kadar uzun', tone: 'risk', needs: 'Arşivde 2 koşu', detect: firstDistance(Math.max, 1) });
  register({ id: 'first_short', family: 'track', label: 'İlk kez bu kadar kısa', tone: 'risk', needs: 'Arşivde 2 koşu', detect: firstDistance(Math.min, -1) });

  // ---------------------------------------------------------------- 4) takı, kilo, apranti
  const lastWith = (horse, field) => horse.starts.filter((run) => run[field] !== null && run[field] !== undefined).at(-1) || null;
  register({ id: 'gear_on', family: 'gear', label: 'Son koşusuna göre takı eklendi', needs: 'Takı ve atın önceki koşusu',
    detect: (ctx) => (!ctx.tackKnown ? null : each(ctx, (horse) => { const last = lastWith(horse, 'tack'); if (!last) return null; const items = horse.tack.filter((item) => !last.tack.includes(item)); return items.length > 0 && `+${items.join(', ')}`; })) });
  register({ id: 'gear_off', family: 'gear', label: 'Son koşusuna göre takı çıktı', needs: 'Takı ve atın önceki koşusu',
    detect: (ctx) => (!ctx.tackKnown ? null : each(ctx, (horse) => { const last = lastWith(horse, 'tack'); if (!last) return null; const items = last.tack.filter((item) => !horse.tack.includes(item)); return items.length > 0 && `−${items.join(', ')}`; })) });
  const weightShift = (test) => (ctx) => each(ctx, (horse) => { const last = lastWith(horse, 'weight'); return !last || horse.weight === null ? null : test(horse.weight - last.weight) && `${one(last.weight)} → ${one(horse.weight)} kg`; });
  register({ id: 'weight_drop', family: 'gear', label: 'Kilo 2+ kg düştü', needs: 'Kilo ve atın önceki koşusu', detect: weightShift((shift) => shift <= -RULES.weightDrop) });
  register({ id: 'weight_rise', family: 'gear', label: 'Kilo 3+ kg arttı', tone: 'risk', needs: 'Kilo ve atın önceki koşusu', detect: weightShift((shift) => shift >= RULES.weightRise) });
  register({ id: 'claim_rider', family: 'gear', label: 'Kazanan apranti indirimi', needs: 'Jokey adında AP eki ve 20 biniş',
    detect: (ctx) => each(ctx, (horse) => {
      if (!horse.jockey) return null;
      if (!past.isApprentice(horse.jockey)) return false;
      const row = ctx.history.base.jockeys.get(personKey(horse.jockey));
      return !row || row.starts < RULES.claimStarts ? null : row.wins / row.starts >= RULES.claimRate && `${row.starts} binişte ${row.wins} birincilik`;
    }) });

  // ---------------------------------------------------------------- 5) insan ağı ve lojistik (v1'in 11 sinyaline ek)
  const hot = (role, id, label) => register({ id, family: 'people', label, needs: 'Son 14 günde 5 koşu',
    detect: (ctx) => each(ctx, (horse) => {
      const log = horse[role] ? past.recentLog(ctx.history, role, horse[role], ctx.date, RULES.hotDays) : [];
      const wins = log.filter((start) => start.win).length;
      return log.length < RULES.hotStarts ? null : wins / log.length >= RULES.hotRate && `14 günde ${log.length} koşu, ${wins} birincilik`;
    }) });
  hot('trainer', 'hot_trainer', 'Formda antrenör');
  hot('owner', 'hot_stable', 'Formda ahır');
  register({ id: 'horse_ships_in', family: 'people', label: 'At başka şehirden geldi', needs: 'Arşivde 3 koşu',
    detect: (ctx) => each(ctx, (horse) => (horse.starts.length < RULES.moverStarts ? null : horse.starts.slice(-RULES.moverStarts).every((run) => run.city !== ctx.city) && `son 3 koşusu ${[...new Set(horse.starts.slice(-RULES.moverStarts).map((run) => run.city))].join(', ')}`)) });
  register({ id: 'winning_rider_back', family: 'people', label: 'Kazandıran jokey geri döndü', needs: 'Atın önceki koşusu',
    detect: (ctx) => each(ctx, (horse) => { const now = personKey(horse.jockey); return !now || !horse.starts.length ? null : horse.starts.at(-1).jockey !== now && horse.starts.some((run) => run.jockey === now && run.place === 1); }) });

  // ---------------------------------------------------------------- 6) dinlenme, form, derece
  register({ id: 'long_layoff', family: 'form', label: '60+ gün ara', tone: 'risk', needs: 'KGS',
    detect: (ctx) => each(ctx, (horse) => (horse.kgs === null ? null : horse.kgs >= RULES.layoff && `${horse.kgs} gün`)) });
  register({ id: 'fresh_performer', family: 'form', label: 'Ara sonrası ilk 3 geçmişi', needs: 'KGS ve arşivde 45+ gün aralı bir dönüş',
    detect: (ctx) => each(ctx, (horse) => {
      if (horse.kgs === null) return null;
      if (horse.kgs < RULES.freshGap) return false;
      const returns = horse.starts.filter((run, index) => index > 0 && run.place !== null && past.daysBetween(horse.starts[index - 1].date, run.date) >= RULES.freshGap);
      return returns.length ? top3(returns) > 0 && `${returns.length} dönüşte ${top3(returns)} ilk 3` : null;
    }) });
  register({ id: 'form_rising', family: 'form', label: 'Son 3 koşuda sürekli iyileşme', needs: '"Son 6"da 3 koşu',
    detect: (ctx) => each(ctx, (horse) => { const run = horse.form.slice(-3).map((item) => item.place); return run.length < 3 ? null : run[0] > run[1] && run[1] > run[2] && run.map((place) => (place === 10 ? '10+' : place)).join(' → '); }) });
  register({ id: 'one_bad_run', family: 'form', label: 'Tek kötü koşu, öncesi sağlam', needs: '"Son 6"da 4 koşu',
    detect: (ctx) => each(ctx, (horse) => { const run = horse.form.map((item) => item.place); if (run.length < 4) return null; const before = run.slice(-4, -1); return run.at(-1) >= RULES.badPlace && before.every((place) => place <= RULES.goodPlace) && `önceki üçü ${before.join('-')}, sonuncusu ${run.at(-1) === 10 ? '10+' : run.at(-1)}`; }) });
  register({ id: 'misjudged_time', family: 'form', label: 'Puanda 4-6, derecesi ilk 2', needs: 'En iyi derece',
    detect: (ctx) => {
      const times = ctx.horses.map((horse) => horse.best).filter((value) => value !== null).sort((a, b) => a - b);
      if (times.length < 3) return null;
      return each(ctx, (horse) => (horse.best === null || horse.rank === null ? null : horse.rank >= 4 && horse.rank <= 6 && horse.best <= times[RULES.bestTimeRank - 1] && 'sahanın en iyi iki derecesinden biri'));
    } });
  register({ id: 'time_improving', family: 'form', label: 'Aynı mesafede derecesi iyileşti', needs: 'Arşivde aynı pist ve mesafede 2 derece',
    detect: (ctx) => each(ctx, (horse) => {
      const last = horse.starts.at(-1);
      if (!last?.seconds) return null;
      const before = horse.starts.slice(0, -1).filter((run) => run.seconds && run.surface === last.surface && run.distance === last.distance).at(-1);
      return before ? last.seconds <= before.seconds * (1 - RULES.improve) && `${one(before.seconds - last.seconds)} sn daha hızlı` : null;
    }) });
  register({ id: 'sharp_gallop', family: 'form', label: 'Sahanın en iyi iki galobundan biri', needs: 'İdman tablosunun yapıştırılması',
    detect: (ctx) => { const fits = ctx.horses.map((horse) => horse.gallop).filter((value) => value !== null).sort((a, b) => b - a); return fits.length < 3 ? null : each(ctx, (horse) => (horse.gallop === null ? null : horse.gallop >= fits[1])); } });
  // Kayıtlı durur ki "ölçülemiyor" açıkça görünsün; veri kaynağı olmadan işaret üretmez.
  register({ id: 'trouble_trip', family: 'form', label: 'Son koşuda sıkışma / kötü start', needs: 'Koşu içi olay kaydı: TJK dosyalarında yok', detect: () => null });

  // Üst sensör: ilk 3 favorisi iki risk taşıyorsa tuzak adayıdır.
  register({ id: 'trap_favourite', family: 'market', label: 'Tuzak favori (2+ risk)', tone: 'risk', meta: true, needs: 'AGF',
    detect: (ctx) => each(ctx, (horse) => {
      if (horse.agfRank === null || horse.rank === null) return null;
      const risks = sensors.filter((item) => item.tone === 'risk' && !item.meta && ctx.found[item.id]?.some((hit) => hit.number === horse.number));
      return horse.agfRank <= 2 && horse.rank <= 3 && risks.length >= RULES.trapRisks && risks.map((item) => item.label).join(' + ');
    }) });

  // v1 sinyalleri de aynı ailelerde listelenir.
  const V1_FAMILY = { AGF: 'market', Kadro: 'people', İdman: 'people', Seyahat: 'people', Akrabalık: 'people', Ahır: 'people', Takı: 'gear', Orijin: 'form' };
  const catalog = () => [
    ...v1.signals.map(({ id, label, group, needs }) => ({ id, label, family: V1_FAMILY[group] || 'people', needs: needs || '', tone: 'plus', source: 'v1' })),
    ...sensors.map(({ id, label, family, needs, tone }) => ({ id, label, family, needs, tone, source: 'v2' }))
  ];

  // ---------------------------------------------------------------- gözlem
  function contextOf({ card, race, record, history }) {
    const runners = list(race.horses).filter((horse) => horse && horse.scratched !== true && horse.isScratched !== true && numberOf(horse) > 0);
    const rows = new Map(record.h.map((row) => [row[0], row]));
    const updated = Boolean(record.t0 && record.t1 && record.t0 < record.t1);
    const pace = dynamics.summarizeRace(race, runners.map((horse) => ({ ...horse, number: numberOf(horse) })));
    const roles = new Map(list(pace.roles).map((item) => [item.number, item.role]));
    const horses = runners.map((horse) => {
      const [, , agfFirst = null, agf = null, rank = null] = rows.get(numberOf(horse)) || [];
      return Object.freeze({
        number: numberOf(horse), name: String(horse.name || ''), rank, agf, agfFirst, updated,
        agfRank: agf === null ? null : record.h.filter((row) => row[3] !== null && row[3] > agf).length + 1,
        form: past.formOf(horse.form ?? horse.last6), starts: past.startsOf(history, horse.name), role: roles.get(numberOf(horse)) || 'unknown',
        weight: positive(horse.weight), kgs: num(horse.daysSinceLastRace ?? horse.kgs), best: past.seconds(horse.bestTime), gallop: num(horse.features?.workoutFit ?? horse.workoutFit),
        tack: tackOf(horse), jockey: String(horse.jockey || ''), trainer: String(horse.trainer || ''), owner: String(horse.owner || '')
      });
    });
    return {
      date: card.date, city: fold(card.city), surface: fold(race.surface), distance: positive(race.distance), going: past.goingOf(race.trackCondition),
      horses, history, pace, tackKnown: horses.some((horse) => horse.tack.length), found: {}
    };
  }

  // Koşunun otopside sayılan özellikleri. Yazılmamış alan null kalır.
  const traitsOf = (race, ctx) => ({
    type: scorecard.typeOf({ raceType: race.raceType || race.type || race.title }), surface: ctx.surface || null, distance: ctx.distance, going: ctx.going, field: ctx.horses.length
  });

  // Girdi v1.observe ile aynıdır; `history` detective-v2/history.js'ten gelir. Kart değiştirilmez.
  // Dönen: v1 biçiminde kayıtlar + `x` (açıklamalar) + `p` (tempo senaryosu).
  function observe({ card, history, order = {}, coupons = {}, previous = [] }) {
    const races = new Map(list(card?.races).map((race) => [Number(race.no), race]));
    return v1.observe({ card, history: history.base, order, coupons, previous }).map((record) => {
      const ctx = contextOf({ card, race: races.get(record.n), record, history });
      const measured = [];
      const notes = {};
      for (const sensor of [...sensors.filter((item) => !item.meta), ...sensors.filter((item) => item.meta)]) {
        let hits = null;
        try { hits = sensor.detect(ctx); } catch { hits = null; }
        if (hits === null) continue;
        measured.push(sensor.id);
        if (!hits.length) continue;
        ctx.found[sensor.id] = hits;
        for (const { number, note } of hits) if (note) notes[`${sensor.id}|${number}`] = note;
      }
      return {
        ...record, q: traitsOf(races.get(record.n), ctx), m: [...record.m, ...measured], s: { ...record.s, ...Object.fromEntries(Object.entries(ctx.found).map(([id, hits]) => [id, hits.map((hit) => [hit.number])])) },
        x: notes, p: ctx.pace.scenario === 'veri-yetersiz' ? null : { scenario: ctx.pace.scenario, label: ctx.pace.label, front: ctx.pace.front, closer: ctx.pace.closer, roles: Object.fromEntries(ctx.horses.map((horse) => [horse.number, horse.role])) }
      };
    });
  }

  // Bir atın işaretleri: [{ id, label, tone, family, note }]
  function signalsFor(record, number) {
    const known = new Map(catalog().map((item) => [item.id, item]));
    return Object.entries(record.s).filter(([id, hits]) => known.has(id) && hits.some((hit) => hit[0] === number))
      .map(([id]) => ({ id, label: known.get(id).label, tone: known.get(id).tone, family: known.get(id).family, note: record.x?.[`${id}|${number}`] || '' }));
  }

  return { VERSION, FAMILIES, RULES, sensors, register, catalog, observe, signalsFor };
});
