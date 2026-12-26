// TJK koşu türü kalite sıralaması — TEK KAYNAK (v348, kullanıcının kesin kuralı).
//
//   Grup           G1 > G2 > G3
//   Açık / KV      A2-A3 > KV-9 > KV-8 > KV-7 > KV-6   (KV-21 / 22 / 24 → KV-6 / 7 / 8 bandı)
//   Şartlı         5 > 4 > 3 > 2                        (Şartlı 1: ilk koşu sınıfı, ayrı ölçülür)
//   Handikap       H22 > H21 > H17 > H16 > H15 > H14 > H13 > altı
//   Maiden / Satış Maiden > Satış 4 > 3 > 2 > 1
//
// /DHÖW, /DHÖ, /DHT, /Dişi, /Y1, /Y2, /H1.. ekleri yalnız katılım/binici/puan aralığı şartıdır;
// sınıf seviyesini değiştirmez. Listede olmayan tür (ör. Şartlı 19) tahmin edilmez: seviye null.
// Saf modül: DOM / ağ / saat yok.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceClassHierarchy = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'race-class-hierarchy-1.0.0';
  // En üstten en alta. Dizideki yer = basamak.
  const ORDER = Object.freeze([
    'G1', 'G2', 'G3', 'A2/A3', 'KV-9', 'KV-8', 'KV-7', 'KV-6',
    'Şartlı 5', 'Şartlı 4', 'Şartlı 3', 'Şartlı 2',
    'Handikap 22', 'Handikap 21', 'Handikap 17', 'Handikap 16', 'Handikap 15', 'Handikap 14', 'Handikap 13', 'Handikap 12 ve altı',
    'Maiden', 'Satış 4', 'Satış 3', 'Satış 2', 'Satış 1'
  ]);
  const NAMED_KV = Object.freeze({ 21: 6, 22: 7, 23: 7, 24: 8 });
  const ENTRY_LABEL = 'Şartlı 1';

  function fold(value) {
    return String(value ?? '')
      .replace(/[İIı]/g, 'i')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/(\d)(?=[a-z])/g, '$1 ');
  }

  function textOf(value) {
    if (typeof value === 'string') return value;
    const program = value?.program || {};
    return [value?.raceType, value?.type, value?.raceCategory, value?.title, program.raceType, program.raceCategory, program.title]
      .find((entry) => typeof entry === 'string' && entry.trim()) || '';
  }

  function labelOf(text) {
    const number = (pattern) => {
      const match = text.match(pattern);
      return match ? Number(match[1]) : null;
    };
    const kv = number(/\b(?:kv|kisa vade(?: handikap)?)\s*[-–/]?\s*(\d{1,2})\b/);
    if (kv !== null) {
      const band = kv >= 6 && kv <= 9 ? kv : NAMED_KV[kv];
      return band ? `KV-${band}` : null;
    }
    if (/\bkisa vade\b|\bkv\b/.test(text)) return 'KV-6';
    const satis = number(/\bsatis\s*[-–]?\s*(\d)\b/);
    if (satis !== null) return satis >= 1 && satis <= 4 ? `Satış ${satis}` : null;
    if (/\bsatis\b|\bselling\b|\bclaiming\b/.test(text)) return 'Satış 1';
    if (/\bmaiden\b|\bbakire\b/.test(text)) return 'Maiden';
    const group = number(/\b(?:grup|group|g)\s*[-–]?\s*([123])\b/);
    if (group !== null) return `G${group}`;
    const conditional = number(/\bsartli\s*[-–]?\s*(\d{1,2})\b/);
    if (conditional !== null) return conditional === 1 ? ENTRY_LABEL : conditional <= 5 ? `Şartlı ${conditional}` : null;
    const handicap = number(/\b(?:handikap|handicap|h)\s*[-–]?\s*(\d{1,2})\b/);
    if (handicap !== null) {
      if (handicap >= 22) return 'Handikap 22';
      if (handicap >= 18) return handicap === 21 ? 'Handikap 21' : 'Handikap 17';
      return handicap >= 13 ? `Handikap ${handicap}` : 'Handikap 12 ve altı';
    }
    if (/\b(?:acik|open)\b|\ba\s*[-–]?\s*[23]\b/.test(text)) return 'A2/A3';
    return null;
  }

  // { label, level, entry }: level büyüdükçe koşu güçlüdür; Şartlı 1 Maiden basamağında sayılır.
  function classify(value) {
    const text = fold(textOf(value).split(',')[0]);
    const label = labelOf(text);
    if (!label) return { label: '', level: null, entry: false };
    if (label === ENTRY_LABEL) return { label, level: ORDER.length - ORDER.indexOf('Maiden'), entry: true };
    return { label, level: ORDER.length - ORDER.indexOf(label), entry: false };
  }

  // Önceki koşudan bugünküne geçiş. steps: kaç basamak (düşüş ve çıkışta pozitif).
  function transition(previous, target) {
    const from = classify(previous);
    const to = classify(target);
    if (from.level === null || to.level === null || to.entry) return null;
    const difference = to.level - from.level;
    const direction = difference < 0 ? 'drop' : difference > 0 ? 'rise' : 'same';
    return {
      direction,
      steps: Math.abs(difference),
      from: from.label,
      to: to.label,
      label: direction === 'drop' ? 'Sınıf düşüyor' : direction === 'rise' ? 'Sınıf çıkıyor' : 'Aynı sınıf'
    };
  }

  // Arşiv ölçümü (06.09–06.12.2026, 8.920 geçiş): kazanma sayısı / AGF beklentisi.
  const ARCHIVE_RATIO = Object.freeze({ drop: 0.97, same: 0.95, rise: 1.13 });

  // Yorum cümlesi. movement: class-history `classMovementForHorse` çıktısı.
  function describe(movement) {
    if (!movement || movement.direction === 'aynı seviye' || !movement.fromType || !movement.toType) return null;
    const place = Number(movement.lastPlace);
    const drop = movement.direction === 'düşüş';
    const path = `${movement.fromType} → ${movement.toType}${movement.steps ? `, ${movement.steps} basamak` : ''}`;
    if (drop) {
      const held = place >= 1 && place <= 4;
      return {
        id: 'class_drop',
        tone: held ? 'good' : 'info',
        text: held
          ? `sınıf düşüyor (${path}); üst sınıfta ${place}. olmuştu, bugün daha kolay grup`
          : `sınıf düşüyor (${path}) ama üst sınıfta tabela yapamadı; yalnız sınıf avantajına güvenilmez`
      };
    }
    return {
      id: 'class_rise',
      tone: 'warn',
      text: place === 1
        ? `sınıf çıkıyor (${path}); son koşusunu kazanıp daha sert gruba geliyor`
        : `sınıf çıkıyor (${path}); bugün daha sert rakiplerle karşılaşıyor`
    };
  }

  return { VERSION, ORDER, ENTRY_LABEL, ARCHIVE_RATIO, classify, transition, describe };
});
