// SERT KABUL BARİYERİ. Kilit AÇMAZ: en iyi durumda "onaya hazır" der; konseyi canlı kupona bağlayan kod yoktur.
// Eşikler ilk ölçümden önce yazıldı; sonuca bakıp değiştirilmez.
const LIMITS = Object.freeze({ pools: 200, p: 0.05 });

// budgets: [{ budget, pools, system: { hits, legHits }, council: { hits, legHits }, up, down, broken, p6, p5 }]
//   hits[k] = tam k ayak tutan altılı · down = canlıdan az tutan kupon · broken = 5/6 ve üstünden aşağı düşen kupon
//   nested = bütçe artınca at düşen altılı sayısı (KURAL A)
function decide({ budgets = [], nested = 0 } = {}) {
  if (!budgets.length) return { locked: true, status: 'not_measured', label: 'Konsey kör testte ölçülmedi', checks: [] };
  const least = (hits, count) => hits.slice(count).reduce((sum, value) => sum + value, 0);
  const every = (test) => budgets.every(test);
  const drops = budgets.flatMap((row) => [6, 5, 4, 3, 2, 1].filter((count) => least(row.council.hits, count) < least(row.system.hits, count)).map((count) => `${row.budget} TL ${count}/6${count < 6 ? '+' : ''} ${least(row.system.hits, count)} → ${least(row.council.hits, count)}`));
  const limit = LIMITS.p / (budgets.length * 2);
  const check = (id, label, pass, detail = '') => ({ id, label, pass, detail });
  const total = (key) => budgets.reduce((sum, row) => sum + row[key], 0);
  const checks = [
    check('sample', `Her bütçede en az ${LIMITS.pools} altılı`, every((row) => row.pools >= LIMITS.pools)),
    check('rise', '6/6 ve 5/6+ her bütçede arttı', every((row) => row.council.hits[6] > row.system.hits[6] && least(row.council.hits, 5) > least(row.system.hits, 5))),
    check('drops', 'Hiçbir bütçede 1/6+ … 6/6 sayılarından hiçbiri düşmedi', !drops.length, drops.join(' · ')),
    check('legs', 'Ayak isabeti hiçbir bütçede düşmedi', every((row) => row.council.legHits >= row.system.legHits)),
    check('down', 'Canlıdan daha az ayak tutan tek bir kupon bile yok', total('down') === 0, total('down') ? `${total('down')} kupon geriledi, ${total('broken')} tanesi 5/6 ve üstünden düştü` : ''),
    check('nested', 'Bütçe artınca kupondan at düşmüyor (KURAL A)', nested === 0, nested ? `${nested} altılıda bozuldu` : ''),
    check('proof', `Artış şanstan ayrılıyor (p < ${limit.toFixed(4)})`, budgets.some((row) => [row.p6, row.p5].some(({ wins, losses, p }) => wins > losses && p < limit)))
  ];
  const pass = checks.every((item) => item.pass);
  return { locked: true, status: pass ? 'ready_for_approval' : 'failed', label: pass ? 'Eşikler geçildi; canlıya bağlamak kullanıcı onayı ister' : 'Eşiklerin hepsi geçilmedi, konsey gölgede kalır', checks };
}

module.exports = { LIMITS, decide };
