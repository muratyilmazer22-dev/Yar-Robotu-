// KARAR EŞİĞİ. Kilit AÇMAZ: en iyi durumda "onaya hazır" der. AI çıktısını kupona bağlayan kod depoda yoktur;
// bağlanması ayrı bir iş, `npm run blind:gate` ve kullanıcı onayı ister.
// Eşikler ilk AI ölçümünden önce yazıldı; sonuca bakıp değiştirilmez.
const LIMITS = Object.freeze({ pools: 60, legs: 300, midLost: 60, p: 0.05 });

// arms: { system, agf, swap, ai } → scorecard.score çıktıları (AI ile aynı ayaklarda) · failed: cevapsız ayak
function decide({ ai, system, agf, swap, failed = 0 } = {}) {
  if (!ai) return { locked: true, status: 'not_measured', label: 'AI Beyni kör testte henüz ölçülmedi', checks: [] };
  const reference = Math.max(agf.captureRate ?? 0, swap.captureRate ?? 0);
  const check = (id, label, pass) => ({ id, label, pass });
  const checks = [
    check('sample', `En az ${LIMITS.pools} altılı, ${LIMITS.legs} ayak ve ${LIMITS.midLost} "4-6'dan kaçan" ayak`, ai.pools.pools >= LIMITS.pools && ai.legs >= LIMITS.legs && ai.midLost >= LIMITS.midLost),
    check('answers', 'Cevapsız ayak %5 ve altında', failed <= 0.05 * (ai.legs + failed)),
    check('six', '6/6 mevcut sistemden az değil', ai.pools.six >= system.pools.six),
    check('five', '5/6+ mevcut sistemden fazla', ai.pools.five > system.pools.five),
    check('legs', `Ayak isabeti anlamlı biçimde fazla (p < ${LIMITS.p})`, ai.gained > ai.given && ai.p < LIMITS.p),
    check('capture', `4-6 yakalama oranı en iyi ücretsiz kıyastan (%${reference}) yüksek`, (ai.captureRate ?? 0) > reference)
  ];
  const pass = checks.every((item) => item.pass);
  return { locked: true, status: pass ? 'ready_for_approval' : checks[0].pass ? 'failed' : 'small_sample', label: pass ? 'Eşikler geçildi; canlıya bağlamak kullanıcı onayı ister' : checks[0].pass ? 'Eşiklerin hepsi geçilmedi' : 'Örnek karar için az', checks };
}

module.exports = { LIMITS, decide };
