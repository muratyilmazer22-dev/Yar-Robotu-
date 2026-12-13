(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PreRaceCheck = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  function normalizedName(value) {
    return String(value || "").toLocaleUpperCase("tr-TR").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "I").replace(/[^A-Z0-9]/g, "");
  }

  function normalizedText(value) {
    return String(value || "").trim().toLocaleUpperCase("tr-TR");
  }

  function tackKey(value) {
    const list = Array.isArray(value) ? value : String(value || "").split(/[\s,;/]+/);
    return [...new Set(list.map((item) => normalizedText(item)).filter(Boolean))].sort().join("|");
  }

  function bulletinUpdateTime(text, now = new Date()) {
    const match = String(text || "").match(/(?:son\s+güncelleme|güncelleme|güncellenme)\s*[:\-]?\s*(\d{1,2})[.:](\d{2})/i);
    if (!match) return null;
    const at = new Date(now);
    at.setHours(Number(match[1]), Number(match[2]), 0, 0);
    if (at > now) at.setDate(at.getDate() - 1);
    return at;
  }

  function horseIdentity(race, horse) {
    const raceNo = Number(race.no);
    const number = Number(horse.horseNumber ?? horse.number);
    const name = normalizedName(horse.name);
    return {
      raceNo,
      number,
      name,
      key: `${raceNo}:${number}:${name}`,
      nameKey: name ? `${raceNo}:${name}` : "",
      numberKey: Number.isSafeInteger(number) ? `${raceNo}:${number}` : ""
    };
  }

  function comparePreRaceChanges(currentRaces, previousRaces) {
    const previous = new Map();
    const previousByName = new Map();
    const previousByNumber = new Map();
    (previousRaces || []).forEach((race) => {
      (race.horses || []).forEach((horse) => {
        const identity = horseIdentity(race, horse);
        const entry = { raceNo: identity.raceNo, horse, key: identity.key };
        previous.set(identity.key, entry);
        if (identity.nameKey) previousByName.set(identity.nameKey, entry);
        if (identity.numberKey) previousByNumber.set(identity.numberKey, entry);
      });
    });
    const currentRaceNumbers = new Set((currentRaces || []).map((race) => Number(race.no)));
    const previousRaceByNo = new Map((previousRaces || []).map((race) => [Number(race.no), race]));
    const matched = new Set();
    const scratches = [];
    const jockeyChanges = [];
    const weightChanges = [];
    const tackChanges = [];
    const raceChanges = [];
    let compared = 0;
    (currentRaces || []).forEach((race) => {
      const previousRace = previousRaceByNo.get(Number(race.no));
      if (previousRace) {
        const previousDistance = Number(previousRace.distance);
        const currentDistance = Number(race.distance);
        if (Number.isFinite(previousDistance) && Number.isFinite(currentDistance) && previousDistance !== currentDistance) {
          raceChanges.push(`${race.no}. koşu: mesafe ${previousDistance} m → ${currentDistance} m`);
        }
        const previousSurface = normalizedText(previousRace.surface);
        const currentSurface = normalizedText(race.surface);
        if (previousSurface && currentSurface && previousSurface !== currentSurface) {
          raceChanges.push(`${race.no}. koşu: pist ${previousRace.surface} → ${race.surface}`);
        }
        const previousType = normalizedText(previousRace.type || previousRace.raceType || previousRace.title);
        const currentType = normalizedText(race.type || race.raceType || race.title);
        if (previousType && currentType && previousType !== currentType) {
          raceChanges.push(`${race.no}. koşu: yarış tipi ${previousRace.type || previousRace.raceType || previousRace.title} → ${race.type || race.raceType || race.title}`);
        }
      }
      (race.horses || []).forEach((horse) => {
        const identity = horseIdentity(race, horse);
        // Match by number+name first. Fall back to name when a runner was renumbered,
        // and to number only when the name is unavailable, so a renamed horse is not misidentified.
        const entry = previous.get(identity.key)
          || (identity.nameKey ? previousByName.get(identity.nameKey) : null)
          || (!identity.name && identity.numberKey ? previousByNumber.get(identity.numberKey) : null);
        if (!entry) return;
        matched.add(entry.key);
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
        const currentWeight = Number(horse.weight);
        const previousWeight = Number(before.weight);
        if (Number.isFinite(currentWeight) && Number.isFinite(previousWeight) && Math.abs(currentWeight - previousWeight) > 1e-9) {
          weightChanges.push(`${race.no}. koşu #${horse.horseNumber ?? horse.number} ${horse.name || "isimsiz at"}: ${previousWeight} → ${currentWeight} kg`);
        }
        const currentTack = tackKey(horse.tack);
        const previousTack = tackKey(before.tack);
        if (currentTack !== previousTack) {
          tackChanges.push(`${race.no}. koşu #${horse.horseNumber ?? horse.number} ${horse.name || "isimsiz at"}: ${previousTack || "takı yok"} → ${currentTack || "takı yok"}`);
        }
      });
    });
    const removed = [];
    for (const [key, entry] of previous) {
      if (matched.has(key) || entry.horse.scratched || !currentRaceNumbers.has(entry.raceNo)) continue;
      removed.push(`${entry.raceNo}. koşu #${entry.horse.horseNumber ?? entry.horse.number} ${entry.horse.name || "isimsiz at"}`);
    }
    return { scratches, jockeyChanges, weightChanges, tackChanges, raceChanges, removed, compared };
  }

  function buildNotices({ scratches = [], jockeyChanges = [], weightChanges = [], tackChanges = [], raceChanges = [], removed = [], compared = 0, updateAt = null, hasPrevious = false, now = new Date() } = {}) {
    const notices = [];
    if (scratches.length) notices.push(`Son kayıtlı bültenden bu yana koşmaz: ${scratches.join(", ")}. Bu atlar kupon dışında tutuldu.`);
    if (raceChanges.length) notices.push(`Yarış şartı değişikliği: ${raceChanges.join(" · ")}. Güncel mesafe/pist/yarış tipi analize alındı; geçmiş pist uyumu bu koşul için sınırlı güvenilir.`);
    if (weightChanges.length) notices.push(`Sıklet değişikliği: ${weightChanges.join(" · ")}. Güncel kilo analize alındı.`);
    if (tackChanges.length) notices.push(`Takı değişikliği: ${tackChanges.join(" · ")}. Takı geçmişi bu at için sınırlı güvenilir.`);
    // Without a single matched runner the previous program is unrelated; listing every
    // previous horse as "removed" would be misleading.
    if (compared > 0 && removed.length) notices.push(`Son kayıtlı bültende olup güncel listede bulunmayan atlar: ${removed.join(", ")}. Koşmaz/scratch durumunu TJK'dan doğrulayın.`);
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

  // Aynı gün/hipodrom sanılan iki bülten aslında farklı kartlar olabilir (tarihi okunamayan
  // yapıştırma bugünün tarihiyle kaydedilir). İsim örtüşmesi düşükse karşılaştırma yapılmaz:
  // aksi hâlde "jokey değişti" uyarısı başka kartın atlarıyla üretilir.
  function identityOverlap(racesA, racesB, threshold = 0.5) {
    const names = (races) => new Set((Array.isArray(races) ? races : [])
      .flatMap((race) => (Array.isArray(race?.horses) ? race.horses : []))
      .map((horse) => normalizedName(horse?.name))
      .filter(Boolean));
    const a = names(racesA);
    const b = names(racesB);
    if (!a.size || !b.size) return 0;
    let shared = 0;
    for (const name of a) if (b.has(name)) shared += 1;
    return shared / Math.min(a.size, b.size);
  }

  function sameCard(racesA, racesB, threshold = 0.5) {
    return identityOverlap(racesA, racesB, threshold) >= threshold;
  }

  return { normalizedName, bulletinUpdateTime, comparePreRaceChanges, buildNotices, identityOverlap, sameCard };
});
