// 360° SİSTEM & VOLTRON RÖNTGENİ — EKRAN METNİ (window.VoltronPanel). Yalnız işaretleme üretir; kupona yazmaz.
// `ui`, ai-strategist/lab-panel.js'in yardımcılarıdır: { table, escape, amount, day, chance }.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./council'));
  else root.VoltronPanel = factory(root.VoltronCouncil);
})(typeof globalThis === 'undefined' ? this : globalThis, function (council) {
  const list = (value) => (Array.isArray(value) ? value : []);
  const SURFACE = { KUM: 'Kum', CIM: 'Çim', SENTETIK: 'Sentetik' };
  const REASON = {
    swap: 'Takas önerisi', protected: 'Zayıf bölge değil: mevcut kurgu korundu', single: 'Tek (banko) ayak: dokunulmaz', full: 'Bütün saha yazılı',
    no_data: 'AGF yok: karar verilmedi', brain_keeps: 'Yerel Beyin mevcut atları koruyor', no_evidence: 'Dedektif kanıtı yok: mevcut kurgu korundu', cloud_disagrees: 'Bulut üyeleri oybirliğiyle katılmadı: mevcut kurgu korundu'
  };

  function xrayMarkup({ domestic, foreign, rescue, contest }, ui) {
    const { table, escape, amount, day, chance } = ui;
    const signed = (value) => (value === null ? '—' : `${value > 0 ? '+' : ''}${amount(value)}`);
    const zoneRow = (zone) => [`${council.TRAITS[zone.trait]}: <strong>${escape(zone.name)}${zone.trait === 'order' ? '. ayak' : ''}</strong>`, `%${amount(zone.rate)}<br><small>${zone.hits}/${zone.legs}</small>`, `%${amount((100 * zone.expected) / zone.legs)}`, signed(zone.z)];
    const HEAD = ['Bölge', 'Ayak isabeti', "AGF'nin beklediği", 'Genelden farkı (z)'];
    const zones = ({ map }) => {
      const strong = map.zones.filter((zone) => zone.grade === 'strong').reverse();
      const weak = map.zones.filter((zone) => zone.grade === 'weak');
      return `<h4>Güçlü bölgeler (dokunulmaz)</h4>${table(HEAD, strong.map(zoneRow))}<h4>Zayıf bölgeler</h4>${table(HEAD, weak.map(zoneRow))}`;
    };
    const lastLeg = ({ last }) => `<p class="sub">${last.pools} altılının ${last.five} tanesi 5/6 kaldı. Yatan ayak ${last.single} kuponda tek attı. Kazanan ${last.next} kez kupona yazılacak sıradaki ilk attı, ${last.second} kez ikinci, ${last.later} kez daha gerideydi.</p>
      ${table(['Özellik', 'Yatan ayak', 'Yatanlardaki payı', 'Bütün ayaklardaki payı', 'z'], last.traits.flatMap((trait) => trait.groups.filter((group) => group.dead > 0).slice(0, trait.key === 'order' ? 6 : 5).map((group) => [`${escape(trait.label)}: ${escape(group.name)}`, group.dead, `%${amount(group.share)}`, `%${amount(group.base)}`, signed(group.z)])))}`;
    const scoreRow = (name, hits, legHits) => [name, hits[6], hits[5], hits[4], hits[3], hits[2] + hits[1] + hits[0], legHits];
    const main = contest.arms.council;
    const race = table(['Kupon', '6/6', '5/6', '4/6', '3/6', '2/6 ve altı', 'Tutan ayak'], main.budgets.flatMap((row) => [scoreRow(`${row.budget} TL mevcut`, row.system.hits, row.system.legHits), scoreRow(`${row.budget} TL Voltron`, row.council.hits, row.council.legHits)]));
    const arms = table(['Kıyas (300 TL)', 'Takas', '6/6', '5/6+', 'Yükselen / gerileyen kupon', '5/6+ için p'], Object.values(contest.arms).map((arm) => {
      const row = arm.budgets.find((item) => item.budget === 300);
      const five = (hits) => hits[6] + hits[5];
      return [escape(arm.label), arm.swaps, `${row.system.hits[6]} → ${row.council.hits[6]}`, `${five(row.system.hits)} → ${five(row.council.hits)}`, `${row.up} / ${row.down}`, chance(row.p5.p)];
    }));
    const { gate } = contest;
    return `<div class="alert ${gate.status === 'ready_for_approval' ? 'success' : 'warning'}" data-voltron-gate="${escape(gate.status)}"><strong>Voltron canlı kupon kilidi: KAPALI.</strong> ${escape(gate.label)}.<ul>${gate.checks.map((check) => `<li>${check.pass ? '✓' : '✗'} ${escape(check.label)}${check.detail ? ` <small>(${escape(check.detail)})</small>` : ''}</li>`).join('')}</ul></div>
      <h3>Kör yarış: mevcut sistem ve Voltron Konseyi</h3><p class="sub">${day(contest.from)} – ${day(contest.to)} · ${contest.pools} yerli altılı, aynı tutar. Konsey her haftayı yalnız önceki günlerden öğrenerek, sonucu görmeden çözdü.</p>${race}
      <details class="analysis-details"><summary>Hangi üye ne katıyor?</summary>${arms}<p class="hint">Karara yalnız ilk satır girer. Dört kıyas birlikte denendiği için tek bir artış kanıt sayılmaz.</p></details>
      <h3>Yerli harita</h3><p class="sub">${day(domestic.from)} – ${day(domestic.to)} · 300 TL kupon · genel ayak isabeti %${amount(domestic.map.rate)}. Zor koşusu çok olan bölge de zayıf görünür; bu yüzden AGF sütunu, piyasanın aynı atlara verdiği şansı gösterir.</p>${zones(domestic)}
      <h3>5/6 → 6/6: yatan tek ayak (yerli)</h3>${lastLeg(domestic)}<p class="hint">z değeri 2'nin altındaysa o özellik yatan ayakta şanstan fazla görülmüyor demektir.</p>
      <h3>Yerel Beyin 5/6'yı tamamlar mıydı?</h3><p class="sub">Sınavda 5/6 kalan ${rescue.five} kuponda kuponun en zayıf atı, dışarıdaki en güçlü atla değişseydi: yatan ayağı ${rescue.saved} kez kurtarır, tutan bir ayağı ${rescue.broken} kez bozardı. Tek attan yatan ${rescue.single} kupona dokunulmaz.</p>
      ${table(['Koşu türü', 'Yatan ayak', 'Kurtardığı', 'Bozduğu tutan ayak'], rescue.types.map((type) => [escape(type.name), type.dead, type.saved, type.broken]))}
      <details class="analysis-details"><summary>Yabancı harita</summary><p class="sub">${day(foreign.from)} – ${day(foreign.to)} · 300 TL kupon · genel ayak isabeti %${amount(foreign.map.rate)}. Konsey yabancı kartta çalışmaz: beyin yalnız yerli arşivde ölçüldü.</p>${zones(foreign)}<h4>5/6 → 6/6: yatan tek ayak</h4>${lastLeg(foreign)}</details>`;
  }

  // Güncel kupon + laboratuvarın yorumladığı ayaklar → konsey kararları.
  // legs: [{ record, packet, detail, cloud? }] · coupons: script.js'in kuponları (yalnız okunur)
  function judgeCoupon(coupon, legs, { map, evidence }, fold) {
    return list(coupon?.picks).map((pick, index) => {
      const leg = legs.find((item) => item.record.n === Number(pick.no));
      if (!leg) return { no: Number(pick.no), order: index + 1, swap: null, reason: 'no_data', weak: [] };
      const units = list(pick.ranked).map((unit) => [(unit.members?.length ? unit.members : [unit]).map((horse) => Number(horse.number)), Number(unit.agf) || 0]);
      const city = list(map.zones).find((zone) => zone.trait === 'city' && fold(zone.name) === fold(leg.record.c))?.name ?? leg.record.c;
      const input = { city, surface: SURFACE[leg.record.q?.surface] || null, type: leg.record.q?.type || null, order: index + 1, count: pick.count, units, win: leg.detail?.win || null, signals: Object.fromEntries(leg.packet.horses.map((horse) => [horse.number, horse.signals.map((signal) => signal.id)])), cloud: leg.cloud };
      return { no: Number(pick.no), order: index + 1, ...council.judge(input, { map, evidence }) };
    });
  }

  function couponMarkup({ title, verdicts, legs }, ui) {
    const { escape, amount } = ui;
    const nameOf = (no, numbers) => { const rows = legs.find((leg) => leg.record.n === no)?.record.h || []; return numbers.map((number) => `<strong>${number}</strong> ${escape(rows.find((row) => row[0] === number)?.[1] || '')}`).join(' / '); };
    const labelOf = (id) => { for (const leg of legs) for (const horse of leg.packet.horses) for (const signal of horse.signals) if (signal.id === id) return signal.label; return id; };
    return `<h4>${escape(title)}</h4><ul>${verdicts.map(({ no, order, swap, reason, weak }) => `<li><strong>${order}. ayak</strong> <small>(${no}. koşu)</small>: ${swap ? `${nameOf(no, swap.out)} (%${amount(100 * swap.chanceOut)}) yerine ${nameOf(no, swap.into)} (%${amount(100 * swap.chanceInto)})<br><small>${escape([weak.join(', '), ...[...new Set([...swap.plus, ...swap.risk])].map(labelOf)].filter(Boolean).join(' · '))}</small>` : escape(REASON[reason] || reason)}</li>`).join('')}</ul>`;
  }

  return { REASON, xrayMarkup, judgeCoupon, couponMarkup };
});
