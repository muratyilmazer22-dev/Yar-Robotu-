// VERİ SAĞLIĞI BEKÇİSİ (window.RaceDataSanity) — kupon kurulmadan önce okunan kartı denetler.
//
// Durdurur: yarım kalmış koşu, iki hipodromun/yarış gününün tek karta karışması, aynı koşunun iki
//   numarayla okunması. Bu üçü ayakları sessizce yanlış kuruyordu.
// Uyarır: koşudan düşen at satırı (AGF toplamı eksik ya da at numarası atlanmış), arada eksik koşu numarası,
//   kartın tamamında boş HP / sıklet / jokey sütunu.
// Puana, sıralamaya ve kupon matematiğine dokunmaz; eksik değeri doldurmaz.
//
// Eşikler 870 gerçek kartta (628 yabancı, 242 yerli) ölçüldü: durduran kuralların hiçbiri gerçek bir
// kartta çalışmadı. Koşudaki AGF toplamı en az 52,5'ti; yarışlar arası ortak at en çok 3'tü.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceDataSanity = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'data-sanity-1.1.0';
  const MIN_FIELD_AGF = 50;
  // En çok bir atın AGF'si boşken toplam 100'dür: 3.833 gerçek koşunun en düşüğü 100,0'dı. Altı, okunmayan at demektir.
  const FULL_FIELD_AGF = 97;
  const MIN_SHARED_HORSES = 4;
  const MIN_SHARED_RATIO = 0.6;
  const MIDNIGHT_WRAP_MINUTES = 720;
  const REQUIRED_SHARE = 0.9;

  function fold(value) {
    return String(value ?? '').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  }

  function positive(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
  }

  const runnersOf = (race) => (Array.isArray(race?.horses) ? race.horses : []).filter((horse) => horse && horse.scratched !== true);
  const numberOf = (horse) => Number(horse?.horseNumber ?? horse?.number ?? horse?.no);
  const printedNumbers = (races) => new Map((Array.isArray(races) ? races : []).map((race) => [Number(race?.no), (race?.horses || []).map(numberOf)]));
  const listOf = (numbers) => numbers.map((number) => `${number}.`).join(', ');

  function minutesOf(value) {
    const match = String(value ?? '').match(/(\d{1,2})[.:](\d{2})/);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  }

  // Koşudaki AGF payı toplamı (iki havuzdan büyük olanı). Tam okunmuş koşuda 100'e yakındır.
  function agfMass(horses) {
    const sum = (read) => horses.reduce((total, horse) => total + (positive(read(horse)) || 0), 0);
    return Math.max(sum((horse) => horse.agf), sum((horse) => horse.agfValues?.[0]), sum((horse) => horse.agfValues?.[1]));
  }

  function truncatedRaces(races) {
    const cut = [];
    const thin = [];
    for (const race of races) {
      if (race.finished) continue;
      const horses = runnersOf(race);
      const mass = agfMass(horses);
      if (!mass || mass >= MIN_FIELD_AGF) continue;
      const without = horses.filter((horse) => positive(horse.agf) === null && !(horse.agfValues || []).some((value) => positive(value) !== null)).length;
      // Çekilen favori ya da yarım yayımlanmış AGF de toplamı düşürür; o zaman yalnız uyarılır.
      const explained = race.horses.length !== horses.length || without > 1;
      (explained ? thin : cut).push({ no: Number(race.no), mass: Math.round(mass), horses: horses.length });
    }
    return { cut, thin };
  }

  // Kupon yine kurulur ama okunmayan at söylenir (v364.6): son koşusu kesilmiş bülten uyarısız kupon veriyordu.
  // `printed`: koşu no → bültende okunan bütün at numaraları (çekilenler süzülmeden önce). 7.028 gerçek koşunun
  // hiçbirinde numara atlaması yoktu.
  function missingRunners(races, printed) {
    const list = [];
    for (const race of races) {
      if (race.finished) continue;
      const known = printed?.get(Number(race.no)) || race.horses.map(numberOf);
      const numbers = new Set(known.filter((number) => Number.isSafeInteger(number) && number > 0));
      const absent = [];
      for (let number = 1; numbers.size && number < Math.max(...numbers); number += 1) if (!numbers.has(number)) absent.push(number);
      const horses = runnersOf(race);
      const mass = agfMass(horses);
      // Kesilen satırın kendisi AGF'siz kalabilir: en çok bir boş at yarım yayımlanmış AGF sayılmaz.
      const priced = horses.filter((horse) => positive(horse.agf) === null && !(horse.agfValues || []).some((value) => positive(value) !== null)).length <= 1;
      const short = priced && horses.length === known.length && mass >= MIN_FIELD_AGF && mass < FULL_FIELD_AGF;
      if (absent.length || short) list.push({ no: Number(race.no), absent, mass: short ? Math.round(mass) : null, horses: horses.length });
    }
    return list;
  }

  function duplicatedRaces(races) {
    const pairs = [];
    const names = races.map((race) => new Set(runnersOf(race).map((horse) => fold(horse.name)).filter(Boolean)));
    for (let left = 0; left < races.length; left += 1) {
      for (let right = left + 1; right < races.length; right += 1) {
        const smaller = Math.min(names[left].size, names[right].size);
        const shared = [...names[left]].filter((name) => names[right].has(name)).length;
        if (shared >= MIN_SHARED_HORSES && shared / smaller >= MIN_SHARED_RATIO) pairs.push([Number(races[left].no), Number(races[right].no)]);
      }
    }
    return pairs;
  }

  // "İstanbul;(10. Yarış Günü);02/12/2026" satırı yalnız kartın başında bulunur.
  function secondCardHeader(text) {
    const lines = String(text ?? '').split(/\r?\n/);
    const first = lines.findIndex((line) => /^\s*"?\d{1,2}\.\s*(?:ko[şs]u|race)/i.test(line));
    if (first < 0) return '';
    const isHeader = (line) => /yaris gunu\s*\)/.test(fold(line));
    const head = lines.slice(0, first).filter(isHeader).map(fold);
    const other = lines.slice(first + 1).find((line) => isHeader(line) && !head.includes(fold(line)));
    return head.length && other ? other.replace(/"/g, '').replace(/;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  }

  // Koşu saatleri numarayla birlikte ilerler; gece yarısını geçen kart geriye dönmüş sayılmaz.
  function clockReversal(races) {
    // Tekrarlı koşu numarasını parser zaten durdurur; saat karşılaştırması o durumda anlamsızdır.
    if (new Set(races.map((race) => Number(race.no))).size !== races.length) return null;
    let previous = null;
    for (const race of races) {
      const minutes = minutesOf(race.time);
      if (minutes === null) continue;
      if (previous && minutes < previous.minutes && previous.minutes - minutes < MIDNIGHT_WRAP_MINUTES) return [previous.no, Number(race.no)];
      previous = { no: Number(race.no), minutes };
    }
    return null;
  }

  function coverageOf(races) {
    const horses = races.filter((race) => !race.finished).flatMap(runnersOf);
    const filled = (read) => horses.filter((horse) => read(horse)).length;
    return {
      horses: horses.length,
      hp: filled((horse) => positive(horse.handicapPoints ?? horse.hp) !== null),
      agf: filled((horse) => positive(horse.agf) !== null),
      time: filled((horse) => String(horse.bestTime ?? '').trim()),
      form: filled((horse) => String(horse.form ?? '').trim()),
      weight: filled((horse) => positive(horse.weight) !== null),
      jockey: filled((horse) => String(horse.jockey ?? '').trim())
    };
  }

  function inspect({ races, text = '', foreign = false, printed = null } = {}) {
    const list = (Array.isArray(races) ? races : []).filter((race) => Number.isSafeInteger(Number(race?.no)) && race.horses?.length)
      .slice().sort((a, b) => Number(a.no) - Number(b.no));
    const blocking = [];
    const warnings = [];
    if (!list.length) return { version: VERSION, ok: true, blocking, warnings, coverage: null, line: '' };

    const { cut, thin } = truncatedRaces(list);
    for (const race of cut) blocking.push(`${race.no}. koşu yarım okunmuş: ${race.horses} atın AGF toplamı yalnız %${race.mass}. Eksik atlar var; koşunun tamamını yapıştırın.`);
    for (const race of thin) warnings.push(`${race.no}. koşuda okunan atların AGF toplamı %${race.mass}. Çekilen at ya da eksik AGF olabilir; koşuyu kontrol edin.`);
    for (const race of missingRunners(list, printed)) {
      const more = race.absent.length > 6 ? ` ve ${race.absent.length - 6} at daha` : '';
      const numbers = race.absent.length ? `${listOf(race.absent.slice(0, 6))}${more ? `${more} okunamadı. ` : ' numaralı at okunamadı. '}` : '';
      const mass = race.mass === null ? '' : `Okunan ${race.horses} atın AGF toplamı %${race.mass}; eksik at var. `;
      warnings.push(`${race.no}. koşu: ${numbers}${mass}Kupon bu atlar olmadan kuruldu; koşunun tamamını yapıştırıp yeniden analiz edin.`);
    }
    for (const [left, right] of duplicatedRaces(list)) blocking.push(`${left}. ve ${right}. koşuda aynı atlar var; bir koşu iki kez yapıştırılmış.`);

    const header = secondCardHeader(text);
    const clock = clockReversal(list);
    if (header) blocking.push(`Kutuda ikinci bir yarış günü var (${header}). Her hipodromu ayrı analiz edin.`);
    else if (clock) blocking.push(`${clock[1]}. koşunun saati ${clock[0]}. koşudan önce; iki ayrı kart karışmış olabilir. Tek hipodromun bültenini yapıştırın.`);

    const numbers = new Set(list.map((race) => Number(race.no)));
    const missing = [];
    for (let no = Math.min(...numbers); no < Math.max(...numbers); no += 1) if (!numbers.has(no)) missing.push(no);
    if (missing.length) warnings.push(`${listOf(missing)} koşu bültende yok; bu koşudan geçen altılı kurulamaz.`);

    const coverage = coverageOf(list);
    if (coverage.horses) {
      if (!foreign && !coverage.hp) warnings.push('Handikap puanı (HP) hiçbir atta okunamadı; puanlama HP olmadan yapıldı. HP sütununu kontrol edin.');
      if (coverage.weight / coverage.horses < REQUIRED_SHARE) warnings.push(`Sıklet ${coverage.horses - coverage.weight} atta okunamadı.`);
      if (coverage.jockey / coverage.horses < REQUIRED_SHARE) warnings.push(`Jokey ${coverage.horses - coverage.jockey} atta okunamadı.`);
    }
    const line = coverage.horses
      ? `Veri sağlığı (${coverage.horses} at): AGF ${coverage.agf} · HP ${coverage.hp} · en iyi derece ${coverage.time} · Son 6 ${coverage.form} · sıklet ${coverage.weight} · jokey ${coverage.jockey}. Boş alan 0 sayılmaz.`
      : '';
    return { version: VERSION, ok: blocking.length === 0, blocking, warnings, coverage, line };
  }

  return { VERSION, MIN_FIELD_AGF, FULL_FIELD_AGF, printedNumbers, inspect };
});
