(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PreRaceCheck = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  function normalizedName(value) {
    return String(value || "").toLocaleUpperCase("tr-TR").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "I").replace(/[^A-Z0-9]/g, "");
  }

  function bulletinUpdateTime(text, now = new Date()) {
    const match = String(text || "").match(/(?:son\s+güncelleme|güncelleme|güncellenme)\s*[:\-]?\s*(\d{1,2})[.:](\d{2})/i);
    if (!match) return null;
    const at = new Date(now);
    at.setHours(Number(match[1]), Number(match[2]), 0, 0);
    if (at > now) at.setDate(at.getDate() - 1);
    return at;
  }

  function comparePreRaceChanges(currentRaces, previousRaces) {
    const previous = new Map();
    (previousRaces || []).forEach((race) => {
      (race.horses || []).forEach((horse) => {
        previous.set(`${Number(race.no)}:${Number(horse.horseNumber ?? horse.number)}:${normalizedName(horse.name)}`, {
          raceNo: Number(race.no),
          horse
        });
      });
    });
    const currentRaceNumbers = new Set((currentRaces || []).map((race) => Number(race.no)));
    const matched = new Set();
    const scratches = [];
    const jockeyChanges = [];
    let compared = 0;
    (currentRaces || []).forEach((race) => {
      (race.horses || []).forEach((horse) => {
        const key = `${Number(race.no)}:${Number(horse.horseNumber ?? horse.number)}:${normalizedName(horse.name)}`;
        const entry = previous.get(key);
        if (!entry) return;
        matched.add(key);
        compared += 1;
        const before = entry.horse;
        if (horse.scratched && !before.scratched) {
          scratches.push(`${race.no}. koşu #${horse.horseNumber ?? horse.number} ${horse.name || "isimsiz at"}`);
        }
        const currentJockey = String(horse.jockey || "").trim();
        const previousJockey = String(before.jockey || "").trim();
        if (currentJockey && previousJockey && normalizedName(currentJockey) !== normalizedName(previousJockey)) {
          jockeyChanges.push(`${race.no}. koşu #${horse.horseNumber ?? horse.number} ${horse.name || "isimsiz at"}: ${previousJockey} → ${currentJockey}`);
        }
      });
    });
    const removed = [];
    for (const [key, entry] of previous) {
      if (matched.has(key) || entry.horse.scratched || !currentRaceNumbers.has(entry.raceNo)) continue;
      removed.push(`${entry.raceNo}. koşu #${entry.horse.horseNumber ?? entry.horse.number} ${entry.horse.name || "isimsiz at"}`);
    }
    return { scratches, jockeyChanges, removed, compared };
  }

  function buildNotices({ scratches = [], jockeyChanges = [], removed = [], compared = 0, updateAt = null, hasPrevious = false, now = new Date() } = {}) {
    const notices = [];
    if (scratches.length) notices.push(`Son kayıtlı bültenden bu yana koşmaz: ${scratches.join(", ")}. Bu atlar kupon dışında tutuldu.`);
    if (removed.length) notices.push(`Son kayıtlı bültende olup güncel listede bulunmayan atlar: ${removed.join(", ")}. Koşmaz/scratch durumunu TJK'dan doğrulayın.`);
    if (jockeyChanges.length) notices.push(`Jokey değişikliği: ${jockeyChanges.join(" · ")}. Güncel jokey verisi analize alındı; geçmiş jokey uyumu bu at için sınırlı güvenilir.`);
    if (!hasPrevious) notices.push("Aynı tarih/hipodrom için önceki kayıtlı bülten bulunamadı; son jokey ve scratch değişiklikleri karşılaştırılamadı.");
    else if (!compared) notices.push("Önceki bülten bulundu ancak at numarası/isim eşleşmesi kurulamadı; jokey ve scratch değişiklikleri doğrulanamadı.");
    if (!updateAt) {
      notices.push("Bültende son güncelleme saati yok; yarış öncesi son jokey/scratch değişikliklerini TJK’dan ayrıca doğrulayın.");
    } else {
      const ageMinutes = Math.max(0, Math.round((now.getTime() - updateAt.getTime()) / 60000));
      if (ageMinutes > 60) notices.push(`Bültenin son güncellemesi ${ageMinutes} dakika önce; yarış öncesi son jokey/scratch değişikliklerini TJK’dan yeniden kontrol edin.`);
    }
    return notices;
  }

  return { normalizedName, bulletinUpdateTime, comparePreRaceChanges, buildNotices };
});
