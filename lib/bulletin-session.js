// Bülten Odaklı (bulletin-first) oturum katmanı: bülten kimliği, oturum sıfırlama ve
// piyasa (AGF/Ganyan) bekleniyor durumu. Saf modül: DOM, ağ ve depolama erişimi yoktur;
// girdiyi değiştirmez, her çağrıda yeni bir çıktı üretir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceBulletinSession = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const PENDING_LABEL = 'AGF/Ganyan Bekleniyor (Veri Eksik Modu)';
  // TJK henüz açıklanmamış ganyanı 999.99 gibi bir yer tutucuyla basar; bu değer piyasa
  // verisi sayılmaz. Gerçek oranlar bu eşiğin çok altındadır.
  const ODDS_SENTINEL = 900;

  function fold(value) {
    return String(value == null ? '' : value)
      .toLocaleUpperCase('tr-TR')
      .replace(/İ/g, 'I')
      .replace(/Ş/g, 'S')
      .replace(/Ğ/g, 'G')
      .replace(/Ü/g, 'U')
      .replace(/Ö/g, 'O')
      .replace(/Ç/g, 'C')
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim();
  }

  function idSegment(value) {
    return fold(value).replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  }

  function dateSegment(date) {
    const text = String(date || '').trim();
    const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) return `${iso[3]}-${iso[2]}-${iso[1]}`;
    const dotted = text.match(/^(\d{2})[./](\d{2})[./](\d{4})$/);
    if (dotted) return `${dotted[1]}-${dotted[2]}-${dotted[3]}`;
    return 'TARIH-YOK';
  }

  // Örn. { date: '2026-12-18', city: 'Cranbourne' } → '18-12-2026-CRANBOURNE'
  function identity(metadata) {
    const source = metadata && typeof metadata === 'object' ? metadata : {};
    const date = dateSegment(source.date);
    const city = idSegment(source.city) || 'BULTEN';
    return Object.freeze({
      id: `${date}-${city}`,
      date: String(source.date || ''),
      city: String(source.city || '')
    });
  }

  function isActive(activeId, candidateId) {
    const active = String(activeId || '').trim();
    return active.length > 0 && active === String(candidateId || '').trim();
  }

  function publishedAgf(value) {
    const agf = Number(value);
    return Number.isFinite(agf) && agf > 0;
  }

  function publishedOdds(value) {
    const odds = Number(value);
    return Number.isFinite(odds) && odds > 0 && odds < ODDS_SENTINEL;
  }

  // Kartın tamamında kullanılabilir piyasa verisi yoksa analiz durmaz; "veri eksik modu"
  // etiketiyle sıfırdan devam eder (eski bültene dönülmez).
  function marketStatus(races) {
    const list = Array.isArray(races) ? races : [];
    let horses = 0;
    let agfHorses = 0;
    let oddsHorses = 0;
    for (const race of list) {
      const field = Array.isArray(race?.horses) ? race.horses : [];
      for (const horse of field) {
        horses += 1;
        if (publishedAgf(horse?.agf)) agfHorses += 1;
        if (publishedOdds(horse?.odds)) oddsHorses += 1;
      }
    }
    const pending = horses > 0 && agfHorses === 0 && oddsHorses === 0;
    return { pending, horses, agfHorses, oddsHorses, label: pending ? PENDING_LABEL : '' };
  }

  // Önceki bültene ait türetilmiş oturum alanlarının tamamı. Kalıcı kullanıcı hafızası
  // (tahmin geçmişi, sonuçlar, kupon kayıtları) bu listeye dahil değildir.
  function resetSession() {
    return {
      bulletinId: '',
      lastAnalyzedBulletin: '',
      lastAnalysis: [],
      lastCoupons: {},
      lastPoolCoupons: {},
      lastParsedRaces: [],
      lastWorkoutSummary: null,
      lastEstimateSummary: null,
      lastBulletinInspection: null,
      lastPreRaceCheck: '',
      lastRankingChangeWarning: '',
      analysisSnapshot: null,
      poolValueInputs: {},
      singleEvidenceCache: null
    };
  }

  function sessionHasBulletinData(session) {
    const value = session && typeof session === 'object' ? session : {};
    return Boolean(value.bulletinId || value.lastAnalyzedBulletin)
      || (Array.isArray(value.lastAnalysis) && value.lastAnalysis.length > 0)
      || (Array.isArray(value.lastParsedRaces) && value.lastParsedRaces.length > 0)
      || Object.keys(value.lastCoupons || {}).length > 0;
  }

  function stampBulletinId(analysis, bulletinId) {
    const id = String(bulletinId || '').trim();
    const list = Array.isArray(analysis) ? analysis : [];
    if (!id) return list;
    return list.map((entry) => (entry && entry.bulletinId === id ? entry : { ...entry, bulletinId: id }));
  }

  // Tüm analiz kayıtları aktif bültene aitse true. Eski kayıtlar (bulletinId taşımayan)
  // çağrıdan önce damgalanmalıdır; damgalanmamış kayıt "bilinmiyor" sayılıp reddedilir.
  function matchesActive(analysis, activeId) {
    const active = String(activeId || '').trim();
    if (!active) return false;
    const list = Array.isArray(analysis) ? analysis : [];
    if (!list.length) return false;
    return list.every((entry) => entry?.bulletinId === active);
  }

  return {
    PENDING_LABEL,
    ODDS_SENTINEL,
    fold,
    idSegment,
    dateSegment,
    identity,
    isActive,
    publishedAgf,
    publishedOdds,
    marketStatus,
    resetSession,
    sessionHasBulletinData,
    stampBulletinId,
    matchesActive
  };
});
