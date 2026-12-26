// ============================================================================
// v322.0 — MESAFE VE KİLO TAKİP MİKRO-ROBOTU (window.RaceDistanceWeight)
// ----------------------------------------------------------------------------
// Salt-okur arşiv geçmişinden (atın önceki doğrulanmış startları) mevcut koşuya
// göre iki değişimi hesaplar:
//   * kilo farkı  (+/- kg)  → önceki arşiv yarışına göre ağırlaştı mı, hafifledi mi,
//   * mesafe farkı (+/- m)  → mesafe uzadı mı, kısaldı mı,
//   * birleşik durum        → mesafe uzarken kilo artışı "yük binmesi" (dezavantaj),
//                             mesafe kısalırken kilo düşüşü "rahatlama" (avantaj).
// Arşiv kaydı yoksa veya ilk kez koşuyorsa "Arşiv Verisi Yok / İlk Koşu" döner.
//
// KIRMIZI ÇİZGİ: bu modül YALNIZ bilgi rozeti üretir. Puanlama ağırlıkları,
// sıralama, kupon matematiği, KURAL A bütçe dağıtımı ve birim fiyat DEĞİŞMEZ.
// Saf modül: DOM, ağ, depolama, Math.random ve saat YOKTUR (deterministik).
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceDistanceWeight = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'distance-weight-1.0.0';
  // Ölçüm gürültüsü: 0,25 kg altı kilo ve 50 m altı mesafe farkı "değişmedi" sayılır
  // (arşivde sıklet ve mesafe yuvarlanmış tutulur; bu tolerans uydurma fark üretmez).
  const WEIGHT_TOLERANCE_KG = 0.25;
  const DISTANCE_TOLERANCE_M = 50;
  const MAX_STARTS = 50;
  const NO_ARCHIVE_LABEL = 'Arşiv Verisi Yok / İlk Koşu';

  function num(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function positive(value) {
    const number = num(value);
    return number !== null && number > 0 ? number : null;
  }

  function round1(value) {
    return Math.round(Number(value) * 10) / 10;
  }

  // En yeni start önce olacak şekilde sıralar (girdi dizisi DEĞİŞTİRİLMEZ).
  function sortStarts(starts) {
    return (Array.isArray(starts) ? starts : [])
      .filter((start) => start && typeof start === 'object')
      .slice(0, MAX_STARTS)
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }

  // Kıyas tabanı: önce hem mesafesi hem kilosu olan en yeni start; yoksa her alan
  // kendi en yeni geçerli değerinden okunur (eksik alan uydurulmaz, null kalır).
  function baselineOf(sorted) {
    const withBoth = sorted.find((start) => positive(start.distance) !== null && positive(start.weight) !== null) || null;
    const withWeight = sorted.find((start) => positive(start.weight) !== null) || null;
    const withDistance = sorted.find((start) => positive(start.distance) !== null) || null;
    const primary = withBoth || withWeight || withDistance || null;
    return {
      primary,
      distance: withDistance ? positive(withDistance.distance) : null,
      weight: withWeight ? positive(withWeight.weight) : null,
      distanceDate: withDistance ? String(withDistance.date || '') : '',
      weightDate: withWeight ? String(withWeight.date || '') : ''
    };
  }

  function weightLabelOf(delta) {
    if (delta === null) return null;
    if (delta === 0) return 'değişmedi';
    return `${delta > 0 ? '+' : '-'}${Math.abs(delta).toFixed(1)} kg`;
  }

  function distanceLabelOf(delta) {
    if (delta === null) return null;
    if (delta === 0) return 'aynı mesafe';
    return `${delta > 0 ? '+' : '-'}${Math.abs(delta)} m ${delta > 0 ? 'uzadı' : 'kısaldı'}`;
  }

  // Birleşik yansıma: kilo ve mesafe aynı yönde ağırlaşıyorsa dezavantaj,
  // aynı yönde hafifliyorsa avantaj, zıt yönde ise dengeli (nötr) sayılır.
  function effectOf(weightDelta, distanceDelta) {
    const heavier = weightDelta !== null && weightDelta > 0;
    const lighter = weightDelta !== null && weightDelta < 0;
    const longer = distanceDelta !== null && distanceDelta > 0;
    const shorter = distanceDelta !== null && distanceDelta < 0;
    if (weightDelta === null && distanceDelta === null) {
      return { key: 'unknown', label: 'Kıyaslanabilir geçmiş yok', tone: '' };
    }
    if (weightDelta === 0 && distanceDelta === 0) {
      return { key: 'same', label: 'Kilo ve mesafe değişmedi', tone: '' };
    }
    if (weightDelta === null && distanceDelta === 0) {
      return { key: 'same-distance', label: 'Mesafe değişmedi', tone: '' };
    }
    if (weightDelta === 0 && distanceDelta === null) {
      return { key: 'same-weight', label: 'Kilo değişmedi', tone: '' };
    }
    if (longer && heavier) return { key: 'load', label: 'Yük binmesi (dezavantaj)', tone: 'warn' };
    if (shorter && lighter) return { key: 'relief', label: 'Rahatlama (avantaj)', tone: 'good' };
    if (longer && lighter) return { key: 'mixed', label: 'Mesafe uzadı, kilo düştü (dengeli)', tone: '' };
    if (shorter && heavier) return { key: 'mixed', label: 'Mesafe kısaldı, kilo arttı (dengeli)', tone: '' };
    if (longer) return { key: 'longer', label: 'Mesafe uzadı, kilo aynı', tone: 'warn' };
    if (shorter) return { key: 'shorter', label: 'Mesafe kısaldı, kilo aynı', tone: 'good' };
    if (heavier) return { key: 'heavier', label: 'Kilo arttı, mesafe aynı', tone: 'warn' };
    if (lighter) return { key: 'lighter', label: 'Kilo düştü, mesafe aynı', tone: 'good' };
    return { key: 'same', label: 'Kilo ve mesafe değişmedi', tone: '' };
  }

  function badgeOf(effect, weightLabel, distanceLabel) {
    if (effect.key === 'same') return effect.label;
    const parts = [];
    if (weightLabel) parts.push(`Kilo ${weightLabel}`);
    if (distanceLabel) parts.push(`Mesafe ${distanceLabel}`);
    parts.push(effect.label);
    return parts.join(' · ');
  }

  /**
   * @param {{ current?: {distance?: number, weight?: number, date?: string}, starts?: Array }} input
   * @returns {object} saf, deterministik takip kaydı
   */
  function evaluate(input = {}) {
    const currentDistance = positive(input?.current?.distance);
    const currentWeight = positive(input?.current?.weight);
    const currentDate = String(input?.current?.date || '').slice(0, 10);
    const allStarts = sortStarts(input?.starts);
    const starts = currentDate
      ? allStarts.filter((start) => String(start.date || '').slice(0, 10) < currentDate)
      : allStarts;
    if (!starts.length) {
      return {
        version: VERSION,
        status: 'no-archive',
        hasHistory: false,
        starts: 0,
        current: { distance: currentDistance, weight: currentWeight },
        baseline: null,
        weightDelta: null,
        distanceDelta: null,
        weightLabel: null,
        distanceLabel: null,
        effect: { key: 'no-archive', label: NO_ARCHIVE_LABEL, tone: '' },
        badge: NO_ARCHIVE_LABEL,
        detail: 'Bu at için yarış tarihinden önceki doğrulanmış arşiv kaydı yok; kilo/mesafe değişimi hesaplanmaz.'
      };
    }
    const baseline = baselineOf(starts);
    const weightDeltaRaw = currentWeight !== null && baseline.weight !== null ? round1(currentWeight - baseline.weight) : null;
    const distanceDeltaRaw = currentDistance !== null && baseline.distance !== null ? Math.round(currentDistance - baseline.distance) : null;
    const weightDelta = weightDeltaRaw !== null && Math.abs(weightDeltaRaw) < WEIGHT_TOLERANCE_KG ? 0 : weightDeltaRaw;
    const distanceDelta = distanceDeltaRaw !== null && Math.abs(distanceDeltaRaw) < DISTANCE_TOLERANCE_M ? 0 : distanceDeltaRaw;
    const weightLabel = weightLabelOf(weightDelta);
    const distanceLabel = distanceLabelOf(distanceDelta);
    const effect = effectOf(weightDelta, distanceDelta);
    const status = weightDelta === null && distanceDelta === null ? 'no-comparison' : 'ok';
    const baselineDate = baseline.primary ? String(baseline.primary.date || '') : '';
    const sameDate = baseline.distanceDate === baseline.weightDate;
    const detailParts = [];
    if (baselineDate) {
      detailParts.push(sameDate
        ? `Kıyas: ${baselineDate} arşiv koşusu`
        : `Kıyas: kilo ${baseline.weightDate || '—'} / mesafe ${baseline.distanceDate || '—'}`);
    }
    if (weightLabel) detailParts.push(`kilo ${weightLabel}`);
    if (distanceLabel) detailParts.push(`mesafe ${distanceLabel}`);
    detailParts.push(effect.label);
    return {
      version: VERSION,
      status,
      hasHistory: true,
      starts: starts.length,
      current: { distance: currentDistance, weight: currentWeight },
      baseline: baseline.primary ? {
        date: baselineDate,
        weightDate: baseline.weightDate,
        distanceDate: baseline.distanceDate,
        distance: baseline.distance,
        weight: baseline.weight
      } : null,
      weightDelta,
      distanceDelta,
      weightLabel,
      distanceLabel,
      effect,
      badge: status === 'ok' ? badgeOf(effect, weightLabel, distanceLabel) : 'Kıyas yok (geçmişte kilo/mesafe yok)',
      detail: status === 'ok'
        ? detailParts.join(' · ')
        : 'Arşiv kaydı var ancak kilo veya mesafe alanı yok; değişim hesaplanmaz (uydurma değer yazılmaz).'
    };
  }

  return {
    VERSION,
    WEIGHT_TOLERANCE_KG,
    DISTANCE_TOLERANCE_M,
    NO_ARCHIVE_LABEL,
    evaluate,
    weightLabelOf,
    distanceLabelOf,
    effectOf
  };
});
