// ÖZET DENETÇİSİ (yalnız test ve ölçüm aracı): Usta Strateji Özeti'ndeki her at adını ve her sayıyı ham kaynaktan
// yeniden türetir. Kaynağı bulunmayan ifadeyi listeler; boş liste = uydurma yok. Özet modülünün hesabını KULLANMAZ.
const membersOf = (unit) => (unit?.members?.length ? unit.members : [unit]);
const total = (list, field) => list.reduce((sum, item) => sum + (Number(item?.[field]) || 0), 0);

// Türkçe yazılı sayı: "1.234,5" → 1234.5
const valueOf = (token) => Number(token.replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.'));

function numbersFrom(value, found = []) {
  if (typeof value === 'number' && Number.isFinite(value)) found.push(value);
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => numbersFrom(item, found));
  return found;
}

function unsupported(summary, coupon, { races = [], facts = null, proof = null, learnedTo = '' } = {}) {
  const wrong = [];
  const legs = coupon.picks.map((pick) => pick.ranked.map((unit) => ({ number: Number(unit.number), name: String(unit.name || '').trim(), chance: total(membersOf(unit), 'winProbability'), market: total(membersOf(unit), 'marketProbability') })));
  const horses = legs.flat();
  const covers = coupon.picks.map((pick, index) => Math.min(1, legs[index].slice(0, pick.count).reduce((sum, horse) => sum + horse.chance, 0)));
  const chance = covers.reduce((product, value) => product * value, 1);
  const singles = covers.filter((_, index) => coupon.picks[index].count === 1 && legs[index].length > 1);
  const shares = [...horses.flatMap((horse) => [horse.chance, horse.market]), ...covers, chance, singles.reduce((product, value) => product * value, 1),
    ...(proof?.bands || []).map(([count, , top]) => 1 - top / count)].map((value) => value * 100);
  // Sayım sayıları: bilgi tabanı ve kör test hücreleri olduğu gibi; kupon ve bültenin kendi sayıları.
  const counts = [...numbersFrom(facts?.zones), ...numbersFrom(facts?.signals), ...numbersFrom(proof?.trap), ...numbersFrom(proof?.value), ...numbersFrom(proof?.bands),
    facts?.races, facts?.added, (facts?.races || 0) - (facts?.added || 0), coupon.columns, Math.round(1 / chance), total(covers.map((cover) => ({ cover })), 'cover'),
    coupon.nextStep?.cost, ...coupon.picks.flatMap((pick) => [pick.count, Number(pick.no)]), ...races.flatMap((race) => [Number(race.no), Number(race.distance)]),
    singles.length, ...legs.map((leg) => leg.length), 1, 2, 3, 4, 5, 6].filter((value) => Number.isFinite(value));
  const constants = new Set([7, 8, 10, 11, 13, 14, 60, 300, 1300, 1800]);
  const dates = new Set([facts?.to, learnedTo].filter(Boolean).map((day) => String(day).split('-').reverse().join('.')));
  for (const line of summary.lines) {
    let text = line.text;
    for (const day of text.match(/\d{2}\.\d{2}\.\d{4}/g) || []) { if (!dates.has(day)) wrong.push(`${line.key}: ${day}`); text = text.replace(day, ''); }
    // At: "#7 AD" numara ve adla birlikte, aynı koşunun olasılığıyla.
    for (const horse of horses.filter((item) => item.name).sort((a, b) => b.name.length - a.name.length)) text = text.replaceAll(`#${horse.number} ${horse.name}`, '@');
    for (const [, number] of text.matchAll(/#(\d+)(?=[\s,;.)]|$)/g)) if (line.key !== 'tempo' || !horses.some((horse) => horse.number === Number(number))) wrong.push(`${line.key}: at #${number}`);
    text = text.replace(/#\d+/g, '');
    for (const [, token] of text.matchAll(/%(\d+(?:[.,]\d+)?)/g)) {
      const value = valueOf(token);
      const step = token.includes(',') ? 0.05 : 0.5;
      if (!shares.some((share) => Math.abs(share - value) <= step + 1e-9)) wrong.push(`${line.key}: %${token}`);
    }
    text = text.replace(/%\d+(?:[.,]\d+)?/g, '');
    for (const token of text.match(/\d+(?:\.\d{3})*(?:,\d+)?/g) || []) {
      const value = valueOf(token);
      const step = token.includes(',') ? 0.05 : 0.5;
      if (!constants.has(value) && !counts.some((count) => Math.abs(count - value) <= step + 1e-9)) wrong.push(`${line.key}: ${token}`);
    }
  }
  return wrong;
}

module.exports = { unsupported };
