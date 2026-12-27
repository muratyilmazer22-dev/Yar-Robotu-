// Hipodromu boş ya da tarihi yanlış okunmuş eski bülten kaydını, ona bağlı tahminleri ve kuponları
// metnin kendisinden düzeltir. Aynı gün iki kart (İzmir + Adana) boş hipodromla kaydedilince
// sonuçlar doğru tahmine bağlanamıyordu. Saf modül: metni çağıran okur, burada yalnız kayıt değişir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceBulletinHeaderRepair = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 1;
  const listOf = (value) => (Array.isArray(value) ? value : []);
  const nameKey = (value) => String(value || '').toLocaleUpperCase('tr-TR').replace(/\s+/g, ' ').trim();

  function pending(bulletins) {
    return listOf(bulletins).filter((item) => item?.kind === 'program' && item.status === 'saved' && item.text && item.headerRead !== VERSION);
  }

  // `header`: metnin bugünkü okunuşu · `previousDate`: eski okuyucunun bulduğu tarih.
  // Tarih yalnız eski okuyucunun hatasıysa değişir; kullanıcının verdiği tarihe dokunulmaz.
  function apply(state, id, { header = {}, previousDate = '', horseNames = [] } = {}) {
    const item = listOf(state?.bulletins).find((entry) => entry.id === id);
    if (!item) return state;
    const city = String(item.city || '').trim() || String(header.city || '').trim();
    const date = header.date && previousDate && item.date === previousDate ? header.date : item.date;
    const bulletins = state.bulletins.map((entry) => (entry.id === id ? { ...entry, city, date, headerRead: VERSION } : entry));
    if (city === String(item.city || '').trim() && date === item.date) return { ...state, bulletins };
    const names = new Set(horseNames.map(nameKey));
    const ownsCoupon = (legs) => {
      const horses = listOf(legs).flatMap((leg) => listOf(leg?.horses));
      return horses.length > 0 && horses.every((horse) => names.has(nameKey(horse?.name)));
    };
    const wasHere = (entryDate, entryCity) => entryDate === item.date && String(entryCity || '').trim() === String(item.city || '').trim();
    // "2.06.75" derecesi 02.06.2075 diye okunmuş olabilir: yarış, kuponun kurulduğu günden çok sonra olamaz.
    const impossibleDate = (entry) => Date.parse(entry.tarih) > Date.parse(entry.olusturuldu) + 30 * 86400000;
    const coupons = (list) => listOf(list).map((entry) => ((wasHere(entry.tarih, entry.hipodrom) || impossibleDate(entry)) && ownsCoupon(entry.legs) ? { ...entry, tarih: date, hipodrom: city } : entry));
    return {
      ...state,
      bulletins,
      predictions: listOf(state.predictions).map((entry) => (entry.bulletinRecordId === id
        ? { ...entry, date, city, country: entry.country || header.country || '', countryCode: entry.countryCode || header.countryCode || '' }
        : entry)),
      couponArchiveDomestic: coupons(state.couponArchiveDomestic),
      couponArchiveForeign: coupons(state.couponArchiveForeign)
    };
  }

  // Diskteki veya buluttaki eski kopya birleştirilirken düzeltilmiş tahminin eski tarihli/hipodromsuz
  // ikizi geri gelmesin: tahmin, bağlı olduğu düzeltilmiş kaydın kimliğini taşır.
  function align(predictions, bulletins) {
    const read = new Map(listOf(bulletins).filter((item) => item.headerRead === VERSION && item.city).map((item) => [item.id, item]));
    return listOf(predictions).map((entry) => {
      const item = read.get(entry?.bulletinRecordId);
      return item && (entry.date !== item.date || entry.city !== item.city) ? { ...entry, date: item.date, city: item.city } : entry;
    });
  }

  return { VERSION, pending, apply, align };
});
