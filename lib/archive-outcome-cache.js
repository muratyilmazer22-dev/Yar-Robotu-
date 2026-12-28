// v357.1 — ARŞİV PUANLAMA ÖNBELLEĞİ. Arşivdeki her koşu her açılışta baştan puanlanıyordu (2.024
// koşu ≈ 40 sn işlemci). Bir koşunun geçmişi yalnız kendi gününden önceki yarışlardan okunur; bu
// yüzden sonucu, o güne kadarki bütün satırlar ve puanlama ayarları aynı kaldıkça değişmez.
// Anahtar tam olarak bunları taşır: biri değişirse o koşu ve sonrası yeniden puanlanır.
//
// Modül saftır: DOM, ağ, depo ve saat okumaz.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceArchiveOutcomeCache = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 1;
  const dayOf = (row) => String(row?.race_date || row?.raceDate || '').slice(0, 10);
  const monthOf = (row) => dayOf(row).slice(0, 7);

  // 53 bitlik metin özeti (cyrb53).
  function hash(text) {
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      a = Math.imul(a ^ code, 2654435761);
      b = Math.imul(b ^ code, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }

  // `rows` puanlanacak koşular, `extraRows` geçmişe katılan öteki koşular (kişisel arşiv).
  // Dönen dizi `rows` ile aynı sıradadır. `pause` uzun işi böler; vermek zorunlu değildir.
  async function keysFor({ rows = [], extraRows = [], salt = '', pause = null }) {
    const digests = [];
    const days = new Map();
    for (const [index, row] of [...rows, ...extraRows].entries()) {
      const digest = hash(JSON.stringify(row));
      digests.push(digest);
      const day = dayOf(row);
      if (!days.has(day)) days.set(day, []);
      days.get(day).push(digest);
      if (pause && index % 50 === 49) await pause();
    }
    let chain = hash(`${VERSION}|${salt}`);
    const chains = new Map();
    for (const day of [...days.keys()].sort()) {
      chain = hash(`${chain}|${day}|${days.get(day).sort().join(',')}`);
      chains.set(day, chain);
    }
    return rows.map((row, index) => `${chains.get(dayOf(row))}.${digests[index]}`);
  }

  return { VERSION, hash, monthOf, keysFor };
});
