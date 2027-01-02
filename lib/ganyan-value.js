// GANYANDA DEĞERLİ AT (v369, yalnız yerli) — modelin, piyasanın verdiğinden belirgin biçimde daha çok şans tanıdığı atlar.
//
// Kural: uzun geçmiş modelinin kazanma olasılığı ≥ 1,25 × AGF payı ve ≥ %8. Eşikler uzun dönemin sonucuna bakılmadan
// sabitlendi; ölçüm docs/GANYAN-DEGERLI-AT-OLCUMU.md içindedir. Liste yalnız düz ganyan içindir: puanı, sırayı ve kuponu
// okur, hiçbirini değiştirmez. Usta Strateji Özeti'ndeki "AGF fırsatı" ayrı bir kuraldır (1,2 kat, model lideri hariç).
//   · Ölçüm yalnız uzun geçmiş modeliyle (lib/long-history.js) yapıldı: onun puanlamadığı koşu listeye girmez, söylenir.
//   · Eküri ganyanda tek bahistir (ortakların oranı aynıdır): iki ortak da kurala uysa tek satır yazılır.
// Saf modül: DOM / ağ / saat / rastgelelik yok; girdi değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./ekuri'), require('./strategy-summary'));
  else root.RaceGanyanValue = factory(root.RaceEkuri, root.RaceStrategySummary);
})(typeof globalThis === 'undefined' ? this : globalThis, function (ekuri, strategy) {
  const VERSION = 'ganyan-value-1.0.0';
  const RATIO = 1.25;
  const FLOOR = 0.08;
  // Ölçüm (v377 modeliyle yenilendi): Temmuz 2024 – Eylül 2026, yerli; ata 1 TL, kapanış ganyanı. `back`: 1 TL'ye ortalama dönen para.
  const EVIDENCE = Object.freeze({ period: 'Temmuz 2024 – Eylül 2026', bets: 16494, wonRate: 0.2106, back: 1.127, longestLoss: 40 });

  const isValue = (chance, market) => chance >= FLOOR && market > 0 && chance >= market * RATIO;
  const numberOf = (horse) => (Number.isSafeInteger(Number(horse?.number)) && Number(horse.number) > 0 ? Number(horse.number) : null);

  // races: [{ no, time, measured, horses }] — horses: canlı zincirin sıraladığı atlar (winProbability, marketProbability).
  // Dönen: { rows, races: listeye giren koşu sayısı, pending: AGF'si olmayan koşular, unmeasured: modelin puanlamadığı koşular }.
  function listOf(races) {
    const result = { rows: [], races: 0, pending: [], unmeasured: [] };
    for (const race of Array.isArray(races) ? races : []) {
      const horses = (Array.isArray(race?.horses) ? race.horses : []).filter((horse) => horse && horse.scratched !== true);
      if (!horses.some((horse) => horse.winProbability > 0)) { result.pending.push(race.no); continue; }
      if (race.measured !== true) { result.unmeasured.push(race.no); continue; }
      result.races += 1;
      const bets = new Map();
      for (const horse of horses.slice().sort((a, b) => b.winProbability - a.winProbability)) {
        if (!isValue(horse.winProbability, horse.marketProbability)) continue;
        const group = ekuri.normalizeGroup(horse.couplingGroup);
        const key = group ? `ekuri:${group}` : horse;
        if (bets.has(key)) continue;
        bets.set(key, {
          no: race.no, time: String(race.time || ''), number: numberOf(horse), name: String(horse.name || '').trim(), chance: horse.winProbability, market: horse.marketProbability,
          partners: group ? horses.filter((other) => other !== horse && ekuri.normalizeGroup(other.couplingGroup) === group).map(numberOf).filter(Boolean) : []
        });
      }
      result.rows.push(...bets.values());
    }
    return result;
  }

  const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const decimal = (value, digits) => value.toFixed(digits).replace('.', ',');
  const racesText = (list) => `${list.join(', ')}. koşu`;

  const RULE = `Modelin kazanma olasılığı AGF payının en az ${decimal(RATIO, 2)} katı ve en az %${Math.round(FLOOR * 100)} olan atlar. Yalnız düz ganyan içindir; puanı, sırayı ve altılı kuponu değiştirmez.`;
  const WARNING = 'AGF kesinleşince bakın: liste, yapıştırdığınız bültendeki AGF ile kurulur. Ölçüm kesinleşmiş AGF ile yapıldı; erken AGF ile liste değişir ve sonucu ölçülmedi. Bahisten önce bülteni yeniden yapıştırıp analiz edin.';
  const PROOF = `Ölçüm (${EVIDENCE.period}): kurala uyan ${EVIDENCE.bets.toLocaleString('tr-TR')} atın ${strategy.percent(EVIDENCE.wonRate)} kadarı kazandı; her birine 1 TL ganyan, ortalama ${decimal(EVIDENCE.back, 2)} TL döndü. 2023'te aynı kural zarar etti, 2022'nin ikinci yarısında başa baş kaldı; art arda ${EVIDENCE.longestLoss} bahis kaybettiği oldu. Büyük bahis oranı düşürür ve kazancı siler. Kazanç garantisi yoktur.`;

  function markup(list) {
    if (!list || !(list.races + list.pending.length + list.unmeasured.length)) return '';
    const frame = (small, body) => `<section class="strategy-summary ganyan-value" data-ganyan-value="${list.rows.length}"><h3>Ganyanda değerli at <small>${small}</small></h3>${body}</section>`;
    const missing = [
      list.pending.length ? `${racesText(list.pending)}: AGF yayınlanmadı.` : '',
      list.unmeasured.length ? `${racesText(list.unmeasured)}: uzun geçmiş modeli puanlamadı, listeye alınmadı.` : ''
    ].filter(Boolean).join(' ');
    const note = missing ? `<p class="hint" data-ganyan-missing="1">${escape(missing)}</p>` : '';
    if (!list.races) return frame('liste kurulmadı', note);
    const rows = list.rows.map((row) => `<tr><th scope="row">${escape(row.no)}. koşu${row.time ? ` <small>${escape(row.time)}</small>` : ''}</th><td>#${row.number ?? '?'} ${escape(row.name || 'isimsiz at')}${row.partners.length ? `<small>Eküri ${row.partners.map((number) => `#${number}`).join(', ')}: aynı bahis</small>` : ''}</td><td>${strategy.percent(row.chance)}</td><td>${strategy.percent(row.market)}</td><td>${decimal(Math.floor(row.chance / row.market * 100 + 1e-9) / 100, 2)}</td></tr>`).join('');
    const table = rows
      ? `<div class="strategy-table-wrap" role="region" aria-label="Ganyanda değerli atlar tablosu" tabindex="0"><table class="strategy-table"><thead><tr><th scope="col">Koşu</th><th scope="col">At</th><th scope="col">Model</th><th scope="col">AGF</th><th scope="col">Kat</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<p>Bu kartta kurala uyan at yok.</p>';
    return frame(`${list.rows.length} at · ${list.races} koşu`, `<p class="hint">${escape(RULE)}</p>${table}${note}<p class="hint"><strong>${escape(WARNING.slice(0, WARNING.indexOf(':')))}</strong>${escape(WARNING.slice(WARNING.indexOf(':')))}</p><p class="hint">${escape(PROOF)}</p>`);
  }

  return { VERSION, RATIO, FLOOR, EVIDENCE, isValue, listOf, markup };
});
