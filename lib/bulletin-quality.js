(function (root, factory) {
  const quality = factory();
  if (typeof module === 'object' && module.exports) module.exports = quality;
  else root.BulletinQuality = quality;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function auditCouponPool(races) {
    const items = Array.isArray(races) ? races : [];
    if (items.length !== 6) return { ok: false, error: `Altılı kupon için 6 okunabilir koşu gerekir; ${items.length} koşu bulundu.` };

    const raceNumbers = items.map((race) => Number(race.no));
    if (raceNumbers.some((number) => !Number.isSafeInteger(number) || number < 1) || new Set(raceNumbers).size !== 6) {
      return { ok: false, error: 'Koşu numaraları eksik veya tekrarlı. Yanlış ayak üretmemek için kupon oluşturulmadı; bülteni yeniden yapıştırın.' };
    }

    const finishedNos = items.filter((race) => race.finished).map((race) => Number(race.no));
    const inProgressNos = items.filter((race) => race.inProgress).map((race) => Number(race.no));
    if (finishedNos.length || inProgressNos.length) {
      const statuses = [
        ...finishedNos.map((number) => `${number}. koşu tamamlandı`),
        ...inProgressNos.map((number) => `${number}. koşu devam ediyor`)
      ];
      return {
        ok: false,
        code: finishedNos.length ? 'finished-race' : 'race-in-progress',
        finishedNos,
        inProgressNos,
        error: `Altılı kupon oluşturulmadı; açık olmayan ayaklar: ${statuses.join(', ')}.`
      };
    }

    for (const race of items) {
      const active = (Array.isArray(race.horses) ? race.horses : []).filter((horse) => !horse.scratched);
      if (!active.length) return { ok: false, error: `${race.no}. koşuda kupona alınabilecek at bulunamadı.` };
      if (active.some((horse) => !String(horse.name || '').trim())) {
        return { ok: false, error: `${race.no}. koşuda adı okunamayan at var. Eksik atla kupon oluşturulmadı; bülteni kontrol edin.` };
      }
      const numbers = active.map((horse) => Number(horse.horseNumber ?? horse.no));
      if (numbers.some((number) => !Number.isSafeInteger(number) || number < 1)) {
        return { ok: false, error: `${race.no}. koşuda numarası okunamayan at var. Yanlış at seçmemek için kupon oluşturulmadı; at numarası ve adı sütunlarıyla bülteni yeniden yapıştırın.` };
      }
      if (new Set(numbers).size !== numbers.length) {
        return { ok: false, error: `${race.no}. koşuda yinelenen at numarası var. Kupon oluşturulmadı; bülten sütunlarını kontrol edip yeniden yapıştırın.` };
      }
      if (!active.length) return { ok: false, error: `${race.no}. koşuda koşabilir at bulunamadı.` };
    }

    return { ok: true };
  }

  function auditRaces(races) {
    const items = Array.isArray(races) ? races : [];
    const warnings = [];
    const seen = new Set();
    for (const race of items) {
      const number = Number(race.no);
      if (!Number.isSafeInteger(number) || number < 1 || seen.has(number)) {
        warnings.push('Bültende eksik veya tekrarlanan koşu numarası var; kupon üretimi durdurulabilir.');
        break;
      }
      seen.add(number);
    }

    const missingDistance = items.filter((race) => !Number.isFinite(Number(race.distance)) || Number(race.distance) <= 0);
    if (missingDistance.length) {
      warnings.push(`Mesafe bilgisi okunamadı: ${missingDistance.map((race) => `${race.no}. koşu`).join(', ')}. Mesafe tahmin edilmedi; mesafeye/pedigriye dayalı sinyaller bu ayaklarda kullanılmıyor.`);
    }

    for (const race of items) {
      const active = (race.horses || []).filter((horse) => !horse.scratched);
      if (!active.length) warnings.push(`${race.no}. koşuda okunabilir/koşabilir at bulunamadı; bu ayakta analiz ve kupon eksik olabilir.`);
      if (active.some((horse) => !String(horse.name || '').trim())) warnings.push(`${race.no}. koşuda adı okunamayan at var; kupon oluşturulmayacak.`);
      if (active.some((horse) => !Number.isSafeInteger(Number(horse.horseNumber ?? horse.no)) || Number(horse.horseNumber ?? horse.no) < 1)) {
        warnings.push(`${race.no}. koşuda at numarası okunamayan at var; kupon oluşturulmayacak.`);
      }
      const numbers = active.map((horse) => Number(horse.horseNumber ?? horse.no)).filter((number) => Number.isSafeInteger(number) && number > 0);
      if (new Set(numbers).size !== numbers.length) {
        const seenNumbers = new Set();
        const duplicates = [...new Set(numbers.filter((number) => (seenNumbers.has(number) ? true : (seenNumbers.add(number), false))))];
        warnings.push(`${race.no}. koşuda tekrarlanan at numarası saptandı (#${duplicates.join(', #')}); bir at satırı kopyalanmış olabilir. Bu ayak kupon denetiminden geçmeyecek.`);
      }
      // Bültende çıkarılan at da numarasıyla listelenir; 1..en büyük arasında boşluk,
      // birleşmiş ya da kaybolmuş bir satırın işaretidir.
      if (numbers.length >= 3 && !(race.horses || []).some((horse) => horse.scratched)) {
        const maxNumber = Math.max(...numbers);
        const present = new Set(numbers);
        const missing = [];
        for (let candidate = 1; candidate <= maxNumber; candidate += 1) if (!present.has(candidate)) missing.push(candidate);
        if (missing.length) {
          warnings.push(`${race.no}. koşuda at numarası boşluğu var (#${missing.join(', #')} yok); bir satır birleşmiş veya kaybolmuş olabilir. Okunan bülten tablosunu kontrol edin.`);
        }
      }

      const agfLeader = active.filter((horse) => Number.isFinite(Number(horse.agf)) && Number(horse.agf) > 0).sort((a, b) => Number(b.agf) - Number(a.agf))[0];
      const oddsFavorite = active.filter((horse) => Number.isFinite(Number(horse.odds)) && Number(horse.odds) > 0).sort((a, b) => Number(a.odds) - Number(b.odds))[0];
      if (agfLeader && oddsFavorite && (agfLeader.horseNumber ?? agfLeader.no) !== (oddsFavorite.horseNumber ?? oddsFavorite.no) && Number(agfLeader.agf) - Number(oddsFavorite.agf || 0) >= 15) {
        warnings.push(`${race.no}. koşuda AGF lideri #${agfLeader.horseNumber ?? agfLeader.no} ile ganyan favorisi #${oddsFavorite.horseNumber ?? oddsFavorite.no} farklı. İki piyasa sinyali ayrı tutuldu; veriyi kontrol edin.`);
      }
    }

    return [...new Set(warnings)];
  }

  const BLOCKING_PATTERNS = [
    /tekrarlanan at numarası/i,
    /at numarası okunamayan/i,
    /adı okunamayan/i,
    /eksik veya tekrarlanan koşu numarası/i,
    /okunabilir\/koşabilir at bulunamadı/i
  ];

  function isBlockingWarning(message) {
    return BLOCKING_PATTERNS.some((pattern) => pattern.test(String(message || '')));
  }

  function blockingWarnings(races) {
    return auditRaces(races).filter(isBlockingWarning);
  }

  return { auditCouponPool, auditRaces, blockingWarnings, isBlockingWarning };
});
