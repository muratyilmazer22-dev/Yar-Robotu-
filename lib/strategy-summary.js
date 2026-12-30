// USTA STRATEJİ ÖZETİ (v364) — Kurgu ve Analiz ekranındaki tek muhakeme metni.
//
// Altı ayağı tek hikâyede bağlar ve beş boyutu çapraz sorgular:
//   tempo (kaç hızlı at var) · AGF tuzağı ve fırsatı · form ve fizik (kilo, takı, sınıf, ara, ters pist) ·
//   ayaklar arası bütçe dengesi (tekler, en zayıf halka, sürpriz kaynağı) · kapalı devre hafıza (pist, yeni sonuçlar)
// Metindeki her sayı dört kaynaktan gelir ve başka hiçbir yerden gelemez:
//   1. kalibre kazanma olasılığı ve AGF payı  → lib/win-probability.js (atın üstünde yazılı)
//   2. kupon                                  → lib/value-ladder.js (at sayısı, kapsam, kolon)
//   3. yarış bilgi tabanı                     → lib/race-knowledge.js (arşivden sayım + girilen sonuçlar)
//   4. kör test                               → data/coupon-blind-summary.json (kazanan gizlenerek ölçüldü)
// Bir kaynak yoksa o cümle yazılmaz ya da "Veri yok" denir. Üretken yapay zekâ, tahmin cümlesi ve yuvarlak övgü yoktur.
// Saf modül: DOM / ağ / saat / rastgelelik yok; girdi değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./win-probability'), require('./race-knowledge'), require('./race-dynamics-engine'));
  else root.RaceStrategySummary = factory(root.RaceWinProbability, root.RaceKnowledge, root.RaceDynamicsEngine);
})(typeof globalThis === 'undefined' ? this : globalThis, function (win, knowledge, dynamics) {
  const { BANDS, bandOf } = win;
  const VERSION = 'strategy-summary-2.0.0';
  // Arşiv cümlesi için en az örnek: koşu bölgesi / at dinamiği.
  const MIN_RACES = 40;
  const MIN_HORSES = 100;
  // AGF tuzağı: favorinin model olasılığı AGF payının %85'ini aşmıyor. Fırsat: favori olmayan at AGF'nin en az
  // 1,2 katı ve en az %8 olasılıklı. Eşikler sonuca bakılmadan yazıldı; kör ölçümü özet dosyasındadır.
  const TRAP_RATIO = 0.85;
  const VALUE_RATIO = 1.2;
  const VALUE_FLOOR = 0.08;
  const TOP = 3;

  const membersOf = (unit) => (Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit]);
  const sumOf = (unit, field) => membersOf(unit).reduce((sum, horse) => sum + (Number(horse?.[field]) || 0), 0);

  // [{ chance, market }] → AGF lideri tuzak mı, hangi atlar fırsat? (sıra numaraları)
  function signalsOf(field) {
    const leader = field.reduce((best, horse, index) => (horse.market > field[best].market ? index : best), 0);
    return {
      leader,
      trap: field[leader].chance <= field[leader].market * TRAP_RATIO,
      values: field.map((horse, index) => index).filter((index) => index !== leader
        && field[index].chance >= VALUE_FLOOR && field[index].chance >= field[index].market * VALUE_RATIO)
    };
  }

  const nameOf = (unit) => String(unit?.name || '').trim();
  const labelOf = (horse) => `#${horse.number ?? '?'}${horse.name ? ` ${horse.name}` : ''}`;
  const percent = (value) => {
    const points = value * 100;
    return `%${points >= 9.95 ? Math.round(points) : (Math.round(points * 10) / 10).toString().replace('.', ',')}`;
  };
  const money = (value) => `${Number(value).toFixed(2).replace('.', ',')} TL`;
  const joined = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ve ${list.at(-1)}`);

  // Ayak: { no, ranked, count? }. Olasılığı olmayan ayak null döner.
  function readLeg(pick, index, races = null) {
    const units = Array.isArray(pick?.ranked) ? pick.ranked : [];
    const horses = units.map((unit) => ({ number: Number(unit?.number) || null, name: nameOf(unit), chance: sumOf(unit, 'winProbability'), market: sumOf(unit, 'marketProbability'), dynamics: [...new Set(membersOf(unit).flatMap((horse) => horse?.dynamics || []))] }));
    if (!horses.length || horses.some((horse) => !(horse.chance > 0))) return null;
    const order = horses.slice().sort((a, b) => b.chance - a.chance);
    const count = Number(pick.count) > 0 ? Math.min(Number(pick.count), horses.length) : null;
    const chosen = count ? horses.slice(0, count) : [];
    const entropy = win.entropy(horses.map((horse) => horse.chance));
    const signals = signalsOf(horses);
    horses.forEach((horse, position) => { horse.inCoupon = count ? position < count : null; });
    const race = races?.find((item) => Number(item?.no) === Number(pick.no)) || null;
    const runners = units.flatMap(membersOf);
    const tempo = race ? knowledge.tempoOf(dynamics.summarizeRace(race, runners)) : null;
    return {
      horses, tempo, runners: runners.map((horse) => ({ number: Number(horse?.number) || null, name: nameOf(horse) })), city: String(race?.city || '').trim(), zones: race ? knowledge.zonesOf(race, runners.length, tempo) : [],
      leg: index + 1, no: Number(pick.no) || index + 1, field: horses.length, entropy, band: BANDS[bandOf(entropy)], count,
      cover: count ? Math.min(1, chosen.reduce((sum, horse) => sum + horse.chance, 0)) : null,
      leader: order[0], next: count ? horses.slice(count).sort((a, b) => b.chance - a.chance)[0] || null : null,
      single: count === 1 && horses.length > 1 ? (pick.singleKind === 'forced' ? 'forced' : 'banko') : null,
      trap: signals.trap ? horses[signals.leader] : null,
      values: signals.values.map((position) => horses[position])
    };
  }

  const place = (leg) => `${leg.leg}. ayak`;

  function lineFor(key, title, text) {
    return { key, title, text };
  }

  function planLine(legs, coupon) {
    const singles = legs.filter((leg) => leg.single);
    const wide = legs.filter((leg) => !leg.single).sort((a, b) => b.count - a.count || b.entropy - a.entropy).slice(0, 2).sort((a, b) => a.leg - b.leg);
    const wideText = `en çok at ${joined(wide.map((leg) => `${leg.leg}. ayakta (${leg.count} at, ${leg.band.label.toLocaleLowerCase('tr-TR')})`))}`;
    if (!singles.length) return lineFor('plan', 'Plan', `Tek yok: ${coupon.columns} kolon altı ayağa yayıldı, ${wideText}.`);
    const singleText = joined(singles.map((leg) => `${place(leg)} ${labelOf(leg.leader)} (${percent(leg.leader.chance)}${leg.single === 'forced' ? ', bütçe teki' : ''})`));
    const agreed = singles.every((leg) => leg.leader.market === Math.max(...leg.horses.map((horse) => horse.market)));
    const clearest = singles.every((leg) => legs.filter((other) => other.entropy < leg.entropy).length < singles.length);
    const why = [agreed ? `model ve AGF ${singles.length > 1 ? 'bu ayaklarda' : 'bu ayakta'} aynı atı 1. gösteriyor` : '', clearest ? `belirsizliği en düşük ${singles.length > 1 ? `${singles.length} ayak bunlar` : 'ayak bu'}` : ''].filter(Boolean).join(', ');
    return lineFor('plan', 'Plan', `Tek: ${singleText}.${why ? ` ${sentence(why)}.` : ''} Kalan ${coupon.columns} kolon öteki ayaklara gitti; ${wideText}.`);
  }

  function chanceLine(legs) {
    const chance = legs.reduce((product, leg) => product * leg.cover, 1);
    const singles = legs.filter((leg) => leg.single);
    const together = singles.length > 1 ? ` Teklerin birlikte tutma ihtimali ${percent(singles.reduce((product, leg) => product * leg.cover, 1))}.` : '';
    return lineFor('chance', '6/6 ihtimali', `${percent(chance)} (yaklaşık ${Math.max(1, Math.round(1 / chance)).toLocaleString('tr-TR')} kuponda 1); beklenen doğru ayak ${legs.reduce((sum, leg) => sum + leg.cover, 0).toFixed(1).replace('.', ',')}/6.${together}`);
  }

  function weakLine(legs) {
    const weakest = legs.slice().sort((a, b) => a.cover - b.cover)[0];
    if (!weakest.next) return null;
    return lineFor('weak', 'En zayıf halka', `${place(weakest)} (${weakest.no}. koşu): ${weakest.count === 1 ? 'tek at' : `${weakest.count} at`} kazanma ihtimalinin ${percent(weakest.cover)} kadarını tutuyor; dışarıda kalan en güçlü at ${labelOf(weakest.next)} (${percent(weakest.next.chance)}).`);
  }

  function trapLine(legs, proof) {
    const traps = legs.filter((leg) => leg.trap).sort((a, b) => (b.trap.market - b.trap.chance) - (a.trap.market - a.trap.chance)).slice(0, 2);
    if (!traps.length) return null;
    const evidence = proof?.trap?.[0] > 0
      ? ` Kör ölçümde böyle ${proof.trap[0].toLocaleString('tr-TR')} favori, AGF'nin beklediği ${Math.round(proof.trap[1])} yerine ${proof.trap[2]} kez kazandı.` : '';
    return lineFor('trap', 'AGF tuzağı', `${joined(traps.map((leg) => `${leg.no}. koşu ${labelOf(leg.trap)} (AGF ${percent(leg.trap.market)}, model ${percent(leg.trap.chance)}${leg.single && leg.trap === leg.leader ? ', kuponda tek' : ''})`))}.${evidence}`);
  }

  function valueLine(legs, proof) {
    const values = legs.flatMap((leg) => leg.values.map((horse) => ({ ...horse, no: leg.no })))
      .sort((a, b) => (b.chance - b.market) - (a.chance - a.market)).slice(0, 2);
    if (!values.length) return null;
    const evidence = proof?.value?.[0] > 0
      ? ` Kör ölçümde böyle ${proof.value[0].toLocaleString('tr-TR')} at, AGF'nin beklediği ${Math.round(proof.value[1])} yerine ${proof.value[2]} kez kazandı.` : '';
    const where = (horse) => (horse.inCoupon === null ? '' : horse.inCoupon ? ', kuponda' : ', bütçe dışında');
    return lineFor('value', 'AGF fırsatı', `${joined(values.map((horse) => `${horse.no}. koşu ${labelOf(horse)} (AGF ${percent(horse.market)}, model ${percent(horse.chance)}${where(horse)})`))}.${evidence}`);
  }

  // ---------------------------------------------------------------- yarış dinamikleri (arşiv sayımı)
  const count = (value) => Math.round(value).toLocaleString('tr-TR');
  const certainty = (fact) => (fact.level === 'kanıtlı' ? 'kanıtlı' : fact.level ? 'eğilim, kesin kanıt değil' : 'fark şans sınırında');
  const evidenceOf = (fact) => `${fact.label}: ${count(fact.count)} at, ${count(fact.wins)} kazanan, AGF beklentisi ${count(fact.expected)} (${certainty(fact)})`;

  // Atın arşivde sayılmış dinamikleri; en güçlü sapma önde. "Yeni takı" özel kodu varken iki kez sayılmaz.
  function traitsOf(horse, facts) {
    const keys = horse.dynamics.some((key) => ['newKG', 'newDB', 'newSKG'].includes(key)) ? horse.dynamics.filter((key) => key !== 'newTack') : horse.dynamics;
    return keys.map((key) => knowledge.signalFact(facts, key)).filter((fact) => fact && fact.count >= MIN_HORSES).sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
  }
  const pull = (traits) => traits.reduce((sum, fact) => sum + fact.z, 0);
  const traitText = (traits) => joined(traits.slice(0, 2).map((fact) => fact.label));

  // Tempo: hızlı at, geçmiş derecesi sahanın en hızlı üçte birinde olan attır. Derece yoksa senaryo yazılmaz.
  function tempoLine(legs, facts) {
    const known = legs.filter((leg) => leg.tempo);
    if (!known.length) return lineFor('tempo', 'Tempo', 'Veri yok: bu kartta atların geçmiş derecesi okunamadı, senaryo kurulmadı.');
    const crowded = known.filter((leg) => leg.tempo.scenario === 'yuksek-tempo');
    const alone = known.filter((leg) => leg.tempo.scenario === 'tek-kacak' && leg.tempo.fast.length === 1);
    const parts = [];
    if (crowded.length) {
      const fact = knowledge.zoneFact(facts, 'tempo:yuksek-tempo');
      parts.push(`${joined(crowded.map((leg) => `${leg.no}. koşuda ${leg.tempo.fast.length}`))} hızlı at var, ön grupta yıpranma riski${fact?.races >= MIN_RACES ? ` (arşivde böyle ${count(fact.races)} koşunun ${count(fact.outside.wins)} tanesini AGF'nin ilk 3 atı dışından biri kazandı, beklenen ${count(fact.outside.expected)})` : ''}`);
    }
    if (alone.length) {
      const fact = knowledge.signalFact(facts, 'loneFast');
      parts.push(`tek hızlı at: ${joined(alone.map((leg) => `${leg.no}. koşu ${labelOf(leg.runners.find((horse) => horse.number === leg.tempo.fast[0]) || { number: leg.tempo.fast[0] })}`))}${fact?.count >= MIN_HORSES ? ` (arşivde böyle ${count(fact.count)} at ${count(fact.wins)} kez kazandı, AGF beklentisi ${count(fact.expected)})` : ''}`);
    }
    if (!parts.length) parts.push(`okunan ${known.length} koşuda belirgin tempo baskısı yok`);
    return lineFor('tempo', 'Tempo', `${sentence(parts.join('; '))}. Koşu içi konum bültende yazmaz; hız, atların geçmiş derecesinden okunur.`);
  }
  const sentence = (value) => value.charAt(0).toLocaleUpperCase('tr-TR') + value.slice(1);

  // Form ve fizik: AGF beklentisinin üstünde kazanan dinamikleri taşıyan atlar + teklerin taşıdığı risk.
  function formLine(legs, facts) {
    const field = legs.flatMap((leg) => leg.horses.map((horse) => ({ ...horse, no: leg.no, traits: traitsOf(horse, facts) }))).filter((horse) => horse.traits.length);
    const plus = field.filter((horse) => horse.chance >= VALUE_FLOOR / 2 && pull(horse.traits) >= knowledge.TREND)
      .map((horse) => ({ ...horse, traits: horse.traits.filter((fact) => fact.z > 0) }))
      .sort((a, b) => pull(b.traits) * b.chance - pull(a.traits) * a.chance).slice(0, 2);
    const risks = legs.filter((leg) => leg.single).map((leg) => ({ leg, traits: traitsOf(leg.leader, facts).filter((fact) => fact.z <= -knowledge.TREND) })).filter((item) => item.traits.length);
    if (!plus.length && !risks.length) return null;
    const parts = [];
    if (plus.length) parts.push(`${joined(plus.map((horse) => `${horse.no}. koşu ${labelOf(horse)} (${percent(horse.chance)}; ${traitText(horse.traits)}${horse.inCoupon === null ? '' : horse.inCoupon ? '; kuponda' : '; bütçe dışında'})`))}.`);
    if (risks.length) parts.push(`Tekte risk: ${joined(risks.map(({ leg, traits }) => `${place(leg)} ${labelOf(leg.leader)}, ${traitText(traits)}`))}.`);
    const evidence = [...new Map([...plus, ...risks].map((item) => [item.traits[0].key, item.traits[0]])).values()].slice(0, 2);
    return lineFor('form', 'Form ve fizik', `${parts.join(' ')} Arşiv: ${evidence.map(evidenceOf).join('; ')}.`);
  }

  // Pist hafızası: kartın koşullarından AGF beklentisinden en çok sapan ikisi.
  function trackLine(legs, facts) {
    const found = new Map();
    for (const leg of legs) {
      for (const key of leg.zones) {
        const fact = knowledge.zoneFact(facts, key, leg.city);
        if (!fact || fact.races < MIN_RACES) continue;
        const side = Math.abs(fact.favourite.z) >= Math.abs(fact.outside.z) ? 'favourite' : 'outside';
        if (!fact[side].level) continue;
        if (!found.has(key)) found.set(key, { fact, side, legs: [] });
        found.get(key).legs.push(leg);
      }
    }
    const top = [...found.values()].sort((a, b) => Math.abs(b.fact[b.side].z) - Math.abs(a.fact[a.side].z)).slice(0, 2);
    if (!top.length) return null;
    return lineFor('track', 'Pist hafızası', top.map(({ fact, side, legs: where }) => {
      const singles = where.filter((leg) => leg.single);
      const what = side === 'favourite' ? `favori ${count(fact.races)} koşuda ${count(fact.favourite.wins)} kez kazandı, beklenen ${count(fact.favourite.expected)}`
        : `${count(fact.races)} koşunun ${count(fact.outside.wins)} tanesini AGF'nin ilk 3 atı dışından biri kazandı, beklenen ${count(fact.outside.expected)}`;
      return `${sentence(fact.label)} (${joined(where.map((leg) => String(leg.no)))}. koşu): ${what}; ${certainty(fact[side])}${singles.length && fact.outside.z >= knowledge.TREND ? `, ${joined(singles.map(place))} teki bu yüzden risk taşıyor` : ''}.`;
    }).join(' '));
  }

  // Sürpriz nereden gelir: en karışık ayaklar, kör testte o sınıfın ilk 3 dışı payı ve ilk 3 dışındaki en güçlü aday.
  function surpriseLine(legs, facts, proof) {
    const chaos = legs.filter((leg) => leg.band.key === 'chaos');
    const target = (chaos.length ? chaos : legs.filter((leg) => leg.band.key === 'mixed')).slice().sort((a, b) => b.entropy - a.entropy).slice(0, 2).sort((a, b) => a.leg - b.leg);
    if (!target.length) return null;
    const outsiders = target.map((leg) => {
      const rest = leg.horses.slice().sort((a, b) => b.chance - a.chance).slice(TOP).map((horse) => ({ ...horse, traits: facts ? traitsOf(horse, facts).filter((fact) => fact.z >= knowledge.TREND) : [] }));
      const horse = rest.filter((item) => item.traits.length && item.chance >= VALUE_FLOOR / 2)[0] || rest[0];
      return horse && { leg, horse };
    }).filter(Boolean);
    if (!outsiders.length) return null;
    const [races, , top3] = proof?.bands?.[BANDS.indexOf(target[0].band)] || [];
    const evidence = races > 0 ? ` Kör testte ${target[0].band.label.toLocaleLowerCase('tr-TR')} koşularda kazananların ${percent(1 - top3 / races)} kadarı modelin ilk ${TOP} atının dışından geldi (${count(races)} koşu).` : '';
    return lineFor('missed', 'Sürpriz kaynağı', `${joined(outsiders.map(({ leg, horse }) => `${place(leg)} ${labelOf(horse)} (${percent(horse.chance)}${horse.traits.length ? `; ${traitText(horse.traits)}` : ''}${horse.inCoupon === null ? '' : horse.inCoupon ? '; kuponda' : '; bütçe dışında'})`))}.${evidence}`);
  }

  // Kapalı devre hafıza: sayımın hangi sonuçlardan geldiği.
  function memoryLine(facts, learned) {
    if (!facts?.races) return null;
    const day = String(facts.to || '').split('-').reverse().join('.');
    return lineFor('memory', 'Hafıza', `${count(facts.races - (facts.added || 0))} arşiv koşusu (${day} dahil)${facts.added ? ` ve sonradan gelen ${count(facts.added)} sonuç` : ''} sayıldı. ${facts.added ? `Yeni sonuçlar olasılığa da girdi (son gün ${String(learned || '').split('-').reverse().join('.')}).` : 'Bu günden sonra girilen her sonuç bu sayımı ve olasılığı günceller.'}`);
  }

  function nextLine(coupon, legs) {
    const step = coupon.nextStep;
    const leg = step && legs[step.leg - 1];
    if (!leg?.next || !(Number(step.cost) > 0)) return null;
    return lineFor('next', 'Sıradaki at', `${money(step.cost)} bütçede ${place(leg)} ${labelOf(leg.next)} eklenir (${percent(leg.next.chance)}); mevcut atların hiçbiri düşmez.`);
  }

  // coupon: { picks, columns, nextStep }. context: { races (bültenin koşuları), facts ve learnedTo (lib/race-knowledge.js
  // `at`), proof (kör test özetinin yerli/yabancı alanı) }. Olasılık yoksa (AGF yayınlanmadı) null: özet uydurulmaz.
  function forCoupon(coupon, { races = null, facts = null, proof = null, learnedTo = '' } = {}) {
    if (!Array.isArray(coupon?.picks) || coupon.picks.length !== 6) return null;
    const legs = coupon.picks.map((pick, index) => readLeg(pick, index, races));
    if (legs.some((leg) => !leg || !leg.count)) return null;
    return {
      legs, chance: legs.reduce((product, leg) => product * leg.cover, 1),
      lines: [
        planLine(legs, coupon), chanceLine(legs), weakLine(legs),
        races && facts && tempoLine(legs, facts), trapLine(legs, proof), valueLine(legs, proof), facts && formLine(legs, facts),
        races && facts && trackLine(legs, facts), surpriseLine(legs, facts, proof), nextLine(coupon, legs), memoryLine(facts, learnedTo)
      ].filter(Boolean)
    };
  }

  // Altılı kurulamayan kart (1-5 koşu): kupon cümlesi yazılmaz, yalnız koşuların resmi.
  function forRaces(list, { races = null, facts = null, proof = null, learnedTo = '' } = {}) {
    const legs = (Array.isArray(list) ? list : []).map((race, index) => readLeg({ no: race.no, ranked: race.ranked }, index, races)).filter(Boolean);
    if (!legs.length) return null;
    const clearest = legs.slice().sort((a, b) => a.entropy - b.entropy)[0];
    return {
      legs, chance: null,
      lines: [
        lineFor('plan', 'En net koşu', `${clearest.no}. koşu ${labelOf(clearest.leader)} (${percent(clearest.leader.chance)}).`),
        races && facts && tempoLine(legs, facts), trapLine(legs, proof), valueLine(legs, proof), facts && formLine(legs, facts),
        races && facts && trackLine(legs, facts), memoryLine(facts, learnedTo)
      ].filter(Boolean)
    };
  }

  // Kupon kartındaki tek satırlık ayak gerekçesi.
  function legReason(pick, index = 0) {
    const leg = readLeg(pick, index);
    if (!leg?.count) return '';
    const why = leg.single === 'forced' ? `Zorunlu tek: AGF payı ${percent(leg.leader.market)} ile banko sınırının altında, ama altı ayağın en net ikisinden biri. `
      : leg.single ? 'Banko: model ve AGF 1. sırada aynı atı gösteriyor. ' : '';
    const rest = leg.next ? ` Dışarıda kalan ilk at ${labelOf(leg.next)} (${percent(leg.next.chance)}).` : ' Koşan atların tamamı kuponda.';
    return `${why}${leg.band.label} ayak; ${leg.count} at kazanma ihtimalinin ${percent(leg.cover)} kadarını tutuyor.${rest}`;
  }

  // Analiz ekranında koşu başlığının altındaki cümle. `facts` varsa ilk 5 attaki sayılmış dinamikler de yazılır.
  function raceReason(race, facts = null) {
    const leg = readLeg({ no: race.no, ranked: race.ranked }, 0, race.surface ? [race] : null);
    if (!leg) return '';
    const second = (race.ranked || []).map((unit) => ({ number: Number(unit?.number) || null, name: nameOf(unit), chance: sumOf(unit, 'winProbability') })).sort((a, b) => b.chance - a.chance)[1];
    const notes = [`${leg.band.label} koşu: lider ${labelOf(leg.leader)} ${percent(leg.leader.chance)} (AGF ${percent(leg.leader.market)})`, second ? `ikinci ${labelOf(second)} ${percent(second.chance)}` : ''];
    if (leg.trap) notes.push(`AGF tuzağı ${labelOf(leg.trap)} (AGF ${percent(leg.trap.market)}, model ${percent(leg.trap.chance)})`);
    if (leg.values.length) notes.push(`AGF fırsatı ${joined(leg.values.slice(0, 2).map((horse) => `${labelOf(horse)} (AGF ${percent(horse.market)}, model ${percent(horse.chance)})`))}`);
    if (leg.tempo?.scenario === 'yuksek-tempo') notes.push(`tempo: ${leg.tempo.fast.length} hızlı at, ön grupta yıpranma riski`);
    else if (leg.tempo?.scenario === 'tek-kacak' && leg.tempo.fast.length === 1) notes.push(`tempo: tek hızlı at #${leg.tempo.fast[0]}`);
    const moving = facts ? leg.horses.slice(0, 5).map((horse) => ({ horse, traits: traitsOf(horse, facts).filter((fact) => fact.level) })).filter((item) => item.traits.length).slice(0, 2) : [];
    if (moving.length) notes.push(moving.map(({ horse, traits }) => `${labelOf(horse)}: ${traits.slice(0, 2).map((fact) => `${fact.label} (${fact.z > 0 ? 'artı' : 'eksi'})`).join(', ')}`).join('; '));
    return `${notes.filter(Boolean).join(' · ')}.`;
  }

  // Panoya kopyalanan metin: özet + kuponun atları.
  function plainText(summary, coupon, title) {
    const legs = coupon.picks.map((pick, index) => `${index + 1}. ayak (${pick.no}. koşu): ${pick.ranked.slice(0, pick.count).map((unit) => membersOf(unit).map((horse) => horse.number).join('+')).join(', ')}`);
    return [`${title} · ${coupon.columns} kolon · ${Number(coupon.total).toFixed(2)} TL`, ...legs, '', ...(summary?.lines || []).map((line) => `${line.title}: ${line.text}`)].join('\n').trim();
  }

  const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

  function markup(summary, title, note = '') {
    if (!summary) return '';
    const coupon = summary.chance !== null;
    const rows = summary.legs.map((leg) => `<tr><th scope="row">${coupon ? `${leg.leg}. ayak <small>${leg.no}. koşu</small>` : `${leg.no}. koşu`}</th><td><span class="strategy-band strategy-${leg.band.key}">${leg.band.label}</span></td><td>${escape(labelOf(leg.leader))}</td><td>${percent(leg.leader.chance)}</td><td>${percent(leg.leader.market)}</td>${coupon ? `<td>${leg.count}</td><td>${percent(leg.cover)}</td>` : ''}</tr>`).join('');
    const lines = summary.lines.map((line) => `<li data-strategy-line="${line.key}"><strong>${escape(line.title)}</strong> ${escape(line.text)}</li>`).join('');
    return `<section class="strategy-summary" data-strategy-summary="1"><h3>Usta Strateji Özeti <small>${escape(title)}</small></h3><ul class="strategy-lines">${lines}</ul><div class="strategy-table-wrap" role="region" aria-label="Ayakların olasılık tablosu" tabindex="0"><table class="strategy-table"><thead><tr><th scope="col">${coupon ? 'Ayak' : 'Koşu'}</th><th scope="col">Zorluk</th><th scope="col">Model lideri</th><th scope="col">Model</th><th scope="col">AGF</th>${coupon ? '<th scope="col">At</th><th scope="col">Kapsam</th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>${note ? `<p class="hint">${escape(note)}</p>` : ''}</section>`;
  }

  return { VERSION, BANDS, TRAP_RATIO, VALUE_RATIO, VALUE_FLOOR, TOP, bandOf, signalsOf, percent, forCoupon, forRaces, legReason, raceReason, plainText, markup };
});
