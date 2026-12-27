// MESAFE / PİST GEÇİŞ VE FORM İVMESİ MİKRO-ROBOTU (window.RaceTransitionForm)
//
// Atın koşudan önceki kayıtlı startlarından okur: pist değişimi (çim/kum/sentetik), o pistte ya da bu
// uzunlukta/kısalıkta ilk kez koşması ve son 3 benzer koşusundaki derece yönü.
// Yalnız renksiz bilgi rozeti üretir; puana, sıralamaya ve kupona girmez. 1.990 yerli koşuda (20.258 at)
// hiçbir işaret AGF'nin bildiğinden fazlasını söylemedi (kazanma/AGF beklentisi 0,85-1,13; |z| <= 1,2).
// "İlk kez" yalnız eldeki kayıtlar için söylenir ve en az 3 kayıtlı start ister.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceTransitionForm = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'transition-form-1.0.0';
  const MIN_STARTS = 3;
  const NEW_DISTANCE_M = 200;
  const SAME_DISTANCE_M = 200;
  const TREND_STARTS = 3;
  // Son 3 derecede ilk ile son arasında en az bu kadar saniye/1000 m fark aranır.
  const TREND_MIN_PACE = 0.5;
  const SURFACE_NAMES = { kum: 'Kum', cim: 'Çim', sentetik: 'Sentetik' };

  function positive(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
  }

  function surfaceOf(value) {
    const text = String(value ?? '').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (/sentetik|synthetic|tapeta|polytrack|all weather/.test(text)) return 'sentetik';
    if (/cim|turf/.test(text)) return 'cim';
    if (/kum|dirt/.test(text)) return 'kum';
    return '';
  }

  // Arşiv startı ve yapıştırılan karşılaştırma tablosu satırı aynı biçime gelir; aynı koşu bir kez sayılır.
  function startsOf(starts, pasted, cutoff) {
    const byDate = new Map();
    for (const row of [...(Array.isArray(starts) ? starts : []), ...(Array.isArray(pasted) ? pasted : [])]) {
      const date = String(row?.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (cutoff && date >= cutoff) || byDate.has(date)) continue;
      const distance = positive(row.distance);
      const seconds = typeof row.time === 'number' ? positive(row.time) : null;
      byDate.set(date, {
        date, distance,
        surface: surfaceOf(row.surface),
        weight: positive(row.weight),
        pace: positive(row.timePace) ?? (seconds && distance ? seconds * 1000 / distance : null)
      });
    }
    return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
  }

  function trendOf(starts, surface, distance) {
    const comparable = starts.filter((start) => start.pace !== null && start.surface === surface && start.distance !== null
      && Math.abs(start.distance - distance) <= SAME_DISTANCE_M).slice(0, TREND_STARTS);
    if (comparable.length < TREND_STARTS) return null;
    const [last, middle, first] = comparable;
    const gain = Math.round((first.pace - last.pace) * 10) / 10;
    const rising = last.pace < middle.pace && middle.pace < first.pace && gain >= TREND_MIN_PACE;
    const falling = last.pace > middle.pace && middle.pace > first.pace && -gain >= TREND_MIN_PACE;
    if (!rising && !falling) return { direction: 'flat', gain, weightDelta: null };
    const weightDelta = last.weight !== null && first.weight !== null ? Math.round((last.weight - first.weight) * 10) / 10 : null;
    return { direction: rising ? 'up' : 'down', gain, weightDelta };
  }

  function evaluate({ current = {}, starts, pastedStarts } = {}) {
    const surface = surfaceOf(current.surface);
    const distance = positive(current.distance);
    const history = startsOf(starts, pastedStarts, String(current.date || '').slice(0, 10));
    const badges = [];
    if (!history.length) return { version: VERSION, starts: 0, badges, trend: null };
    const decimal = (value) => Math.abs(value).toFixed(1).replace('.', ',');

    const surfaced = history.filter((start) => start.surface);
    if (surface && surfaced.length) {
      if (surfaced.length >= MIN_STARTS && !surfaced.some((start) => start.surface === surface)) {
        badges.push({ key: 'first-surface', label: `${SURFACE_NAMES[surface]} pistte ilk kez`, detail: `Kayıtlı ${surfaced.length} startının hiçbiri bu pistte değil.` });
      } else if (surfaced[0].surface !== surface) {
        badges.push({ key: 'surface-change', label: `Pist ${SURFACE_NAMES[surfaced[0].surface]} → ${SURFACE_NAMES[surface]}`, detail: `Son startı ${surfaced[0].date} tarihinde ${SURFACE_NAMES[surfaced[0].surface]} pistteydi.` });
      }
    }
    const distances = history.map((start) => start.distance).filter((value) => value !== null);
    if (distance && distances.length >= MIN_STARTS) {
      const longest = Math.max(...distances);
      const shortest = Math.min(...distances);
      if (distance - longest >= NEW_DISTANCE_M) badges.push({ key: 'first-long', label: `İlk kez bu kadar uzun (en uzunu ${longest} m)`, detail: `Kayıtlı ${distances.length} startının en uzunu ${longest} m, bugün ${distance} m.` });
      else if (shortest - distance >= NEW_DISTANCE_M) badges.push({ key: 'first-short', label: `İlk kez bu kadar kısa (en kısası ${shortest} m)`, detail: `Kayıtlı ${distances.length} startının en kısası ${shortest} m, bugün ${distance} m.` });
    }
    const trend = surface && distance ? trendOf(history, surface, distance) : null;
    if (trend && trend.direction !== 'flat') {
      const up = trend.direction === 'up';
      const load = trend.weightDelta ? `, kilo ${trend.weightDelta > 0 ? '+' : '-'}${decimal(trend.weightDelta)} kg` : '';
      badges.push({ key: up ? 'form-up' : 'form-down', label: `Derece ivmesi ${up ? '↑' : '↓'} ${decimal(trend.gain)} sn/1000 m${load}`, detail: 'Aynı pistte ve benzer mesafedeki son 3 derecesi üst üste ' + (up ? 'iyileşti.' : 'kötüleşti.') });
    }
    return { version: VERSION, starts: history.length, badges, trend };
  }

  return { VERSION, evaluate, surfaceOf };
});
