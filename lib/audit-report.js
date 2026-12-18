// ============================================================================
// MODÜL 5 — ÇİFT KATMANLI DENETİM RAPORU (window.RaceAuditReport)
// ----------------------------------------------------------------------------
// Alt robotların yerel kalkanları (parser / analiz / kupon) ile Baş Orkestratör
// kalkanının durumunu tek, makine-okunur raporda toplar. Saf modül; DOM'a yazmaz.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceAuditReport = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'audit-report-1.0.0';
  const SIGNAL_PASS = 'LOCAL_GUARD_PASS';
  const SIGNAL_FAIL = 'LOCAL_GUARD_FAIL';

  function signalOf(guard) {
    if (!guard) return null;
    const signal = guard.signal || guard.report?.signal;
    if (signal) return signal;
    return guard.ok === false ? SIGNAL_FAIL : SIGNAL_PASS;
  }

  function detailsOf(guard) {
    if (!guard) return { errors: [], repairs: [], stats: null };
    const report = guard.report || guard;
    return {
      errors: Array.isArray(report.errors) ? report.errors.slice() : (Array.isArray(report.failures) ? report.failures.map((failure) => failure.message) : []),
      repairs: Array.isArray(report.repairs) ? report.repairs.slice() : [],
      stats: report.stats || null
    };
  }

  function layer(key, label, guard, required = true) {
    const signal = signalOf(guard);
    const ok = signal === null ? !required : signal === SIGNAL_PASS;
    const details = detailsOf(guard);
    return {
      key,
      label,
      required,
      present: Boolean(guard),
      ok,
      signal: signal || (required ? SIGNAL_FAIL : null),
      errors: details.errors,
      repairs: details.repairs,
      stats: details.stats
    };
  }

  function build({ parser = null, analysis = null, coupon = null, master = null } = {}) {
    const layers = [
      layer('parser', 'Bülten Ayrıştırıcı Yerel Kalkanı', parser, true),
      layer('analysis', 'Alt Analiz & Puanlama Yerel Kalkanı', analysis, true),
      layer('coupon', 'Kupon Mühendisliği Yerel Kalkanı', coupon, true),
      layer('master', 'Baş Orkestratör Birleşik Kalkanı', master, true)
    ];
    const failed = layers.filter((entry) => !entry.ok);
    // v320.0: 1 at/ayak "güvenli yedek mod" kaldırıldı. Onarımlar yetmezse plan AGF
    // sırasına göre korunur ve sonuç UYARI olarak raporlanır; kupon daraltılmaz.
    const degraded = Boolean(master?.degraded);
    const ok = failed.length === 0;
    const badge = ok
      ? { key: 'pass', label: 'Çift Katmanlı Kalkan: GEÇTİ' }
      : degraded
        ? { key: 'warn', label: 'Kalkan: UYARI (plan korundu)' }
        : { key: 'fail', label: 'Kalkan: REDDEDİLDİ' };
    return {
      version: VERSION,
      ok,
      signal: ok ? SIGNAL_PASS : SIGNAL_FAIL,
      safeFallback: false,
      degraded,
      badge,
      layers,
      failedLayers: failed.map((entry) => entry.key),
      repairs: layers.flatMap((entry) => entry.repairs.map((repair) => `${entry.label}: ${repair}`)),
      errors: layers.flatMap((entry) => entry.errors.map((error) => `${entry.label}: ${error}`))
    };
  }

  function lines(report) {
    if (!report) return [];
    const rows = report.layers.map((entry) => {
      const status = entry.present ? (entry.ok ? 'PASS' : 'FAIL') : (entry.required ? 'EKSİK' : 'ATLANDI');
      return `${entry.label}: ${status}`;
    });
    const header = `Çift Katmanlı Denetim Raporu · ${report.badge?.label || (report.ok ? 'GEÇTİ' : 'REDDEDİLDİ')}`;
    const repairs = report.repairs?.length ? [`Onarımlar (${report.repairs.length}): ${report.repairs.slice(0, 6).join(' · ')}`] : [];
    const errors = report.errors?.length ? [`Hatalar (${report.errors.length}): ${report.errors.slice(0, 6).join(' · ')}`] : [];
    return [header, ...rows, ...repairs, ...errors];
  }

  return { VERSION, SIGNAL_PASS, SIGNAL_FAIL, build, lines };
});
