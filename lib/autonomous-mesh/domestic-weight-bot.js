// v322.0 — Robot 1B: Yerli Sıklet, Apranti ve Tempo Robotu.
// Yalnız yerli yarışta çalışır. 60.5+ kg ağır kilolu favorinin yanına 50-54 kg
// bandındaki dereceli (EİD) rakibi ve takı/tempo avantajlı adayı ±4 içinde korur.
// Saf modül: rastgelelik / ağ / DOM / depolama / saat YOKTUR.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceMeshDomesticWeight = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const ID = 'domestic-weight';
  const VERSION = 'v322.0';
  const CAP = 4;

  function number(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function isDomestic(race) {
    const code = String(race?.countryCode || '').trim().toLocaleUpperCase('tr-TR');
    if (code && code !== 'TR') return false;
    const currency = String(race?.currency || '').trim();
    if (/[$£€]/.test(currency)) return false;
    return true;
  }

  function hasBestTime(horse) {
    return Boolean(String(horse?.bestTime || horse?.bestTimeRaw || '').trim()) || number(horse?.features?.timeFit) !== null;
  }

  function adjust(horse, race, ctx = {}) {
    if (!isDomestic(race)) return { delta: 0, labels: [] };
    const weight = number(horse?.weight);
    const agf = number(horse?.agf);
    const maxAgf = number(ctx?.maxAgf);
    const timeFit = number(horse?.features?.timeFit);
    const labels = [];
    let delta = 0;

    // Ağır sıkletli favori: 60.5+ kg ve sahanın en yüksek AGF'sine yakın.
    if (weight !== null && weight >= 60.5 && agf !== null && (maxAgf === null || agf >= maxAgf * 0.85)) {
      delta -= 1.5;
      labels.push('Ağır sıklet riski (60.5+ kg favori)');
    }

    // Hafif rakip: 50-54 kg + dereceli (EİD) + güçlü zaman figürü.
    if (weight !== null && weight >= 50 && weight <= 54 && hasBestTime(horse)) {
      const strength = timeFit !== null ? timeFit : 55;
      if (strength >= 55 && (maxAgf === null || maxAgf >= 25)) {
        delta += 2;
        labels.push('Hafif sıklet + dereceli rakip (50-54 kg)');
      }
    }

    // Apranti / takı-tempo avantajı: düşük kilo + apranti işareti.
    const jockey = String(horse?.jockey || '').toLocaleUpperCase('tr-TR');
    if (weight !== null && weight <= 54 && /AP\b|APRANTI/.test(jockey)) {
      delta += 1;
      labels.push('Apranti kilo avantajı');
    }

    const bounded = Math.max(-CAP, Math.min(CAP, delta));
    return bounded ? { delta: bounded, labels } : { delta: 0, labels: [] };
  }

  return { id: ID, version: VERSION, CAP, isDomestic, adjust };
});
