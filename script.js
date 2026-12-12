(() => {
  const startInput = document.getElementById('historyFrom');
  const endInput = document.getElementById('historyTo');
  const importButton = document.getElementById('importHistoryButton');
  const stopButton = document.getElementById('stopHistoryButton');
  const backtestButton = document.getElementById('backtestButton');
  const backtestStartInput = document.getElementById('backtestFrom');
  const backtestEndInput = document.getElementById('backtestTo');
  const backtestScopeInput = document.getElementById('backtestScope');
  const status = document.getElementById('historyStatus');
  const progress = document.getElementById('historyProgress');
  const summary = document.getElementById('historySummary');
  const backtestSummary = document.getElementById('backtestSummary');
  if (!backtestButton || !backtestSummary) return;

  const today = new Date();
  const archiveWindowStart = new Date(today);
  archiveWindowStart.setDate(archiveWindowStart.getDate() - 365);
  const toIsoDate = (date) => {
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 10);
  };
  const earliestDate = toIsoDate(archiveWindowStart);
  if (startInput && endInput) {
    startInput.min = earliestDate;
    endInput.min = earliestDate;
    startInput.value = earliestDate;
    endInput.value = toIsoDate(today);
    startInput.max = endInput.value;
    endInput.max = endInput.value;
  }
  if (backtestStartInput && backtestEndInput) {
    backtestStartInput.min = earliestDate;
    backtestEndInput.min = earliestDate;
    backtestStartInput.value = earliestDate;
    backtestEndInput.value = toIsoDate(today);
    backtestStartInput.max = backtestEndInput.value;
    backtestEndInput.max = backtestEndInput.value;
  }

  let stopRequested = false;
  let importing = false;

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle('error', isError);
  }

  function renderMetric(label, value) {
    const item = document.createElement('div');
    item.className = 'stat';
    const title = document.createElement('span');
    title.textContent = label;
    const strong = document.createElement('strong');
    strong.textContent = value;
    item.append(title, strong);
    return item;
  }

  async function loadSummary() {
    try {
      const response = await window.RaceRobotRecovery.createRecoveryFetch()('/api/history/', { headers: { Accept: 'application/json' } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Arşiv bilgisi alınamadı.');
      const auditedCount = Number(data.qualitySummary?.auditedCount || 0);
      const needsReview = Number(data.qualitySummary?.needsReview || 0);
      const raceCount = Number(data.raceCount || 0);
      const analysisEligible = Number(data.qualitySummary?.analysisEligible ?? raceCount);
      const domesticCount = Number(data.scopeCounts?.domestic ?? raceCount);
      const foreignCount = Number(data.scopeCounts?.foreign ?? 0);
      summary.replaceChildren(
        renderMetric('Arşiv kayıtlı koşu', `${raceCount.toLocaleString('tr-TR')} kayıtlı · ${analysisEligible.toLocaleString('tr-TR')} analiz`),
        renderMetric('Yerli / yabancı', `${domesticCount.toLocaleString('tr-TR')} yerli · ${foreignCount.toLocaleString('tr-TR')} yabancı`),
        renderMetric('İlk kayıt', data.firstDate || '—'),
        renderMetric('Son kayıt', data.lastDate || '—'),
        renderMetric('Arşiv kalite kayıtları', auditedCount ? `${needsReview} inceleme / ${auditedCount} denetim` : 'Henüz denetim yok')
      );
      const foreignNote = foreignCount
        ? ` ${foreignCount.toLocaleString('tr-TR')} yabancı pist koşusu arşivde; yabancı satırlar yalnızca istendiğinde okunur ve model eğitimine girmez.`
        : ' Neon arşivinde yabancı pist kaydı yok; yabancı kayıtlar AI Studio köprüsünden okunur.';
      setStatus(raceCount && data.lastDate ? `Mevcut arşivdeki son kayıt: ${data.lastDate}. ${analysisEligible} koşu analiz/geri test için uygun; ${needsReview} koşu kalite incelemesi bekliyor.${foreignNote}` : 'Neon geçmiş arşivi şu anda boş.');
      return true;
    } catch (error) {
      setStatus(error.message || 'Neon arşivi yüklenemedi.', true);
      return false;
    }
  }

  const MAX_IMPORT_DAYS = 366;
  function eachDate(from, to) {
    const dates = [];
    const cursor = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T00:00:00Z`);
    if (!Number.isFinite(cursor.getTime()) || !Number.isFinite(end.getTime()) || end < cursor) return dates;
    while (cursor <= end && dates.length <= MAX_IMPORT_DAYS) {
      dates.push(cursor.toISOString().slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return dates;
  }

  if (importButton && startInput && endInput && stopButton) importButton.addEventListener('click', async () => {
    if (importing) return;
    const dates = eachDate(startInput.value, endInput.value);
    if (!dates.length || dates.length > MAX_IMPORT_DAYS) {
      setStatus('Başlangıç ve bitiş tarihlerini kontrol edin; aralık bir yılı aşamaz.', true);
      return;
    }

    importing = true;
    let firebaseApi = null;
    let signedIn = false;
    try {
      firebaseApi = await window.RaceRobotFirebaseReady;
      signedIn = Boolean(firebaseApi?.ok && await firebaseApi.getIdToken());
    } catch { /* The user can still use the local analysis tools while signed out. */ }
    if (!signedIn) {
      importing = false;
      setStatus('Geçmiş arşivi otomatik içe aktarma kapalıdır. Yeni bültenleri kendiniz ekleyin.', true);
      return;
    }
    stopRequested = false;
    importButton.disabled = true;
    stopButton.disabled = false;
    progress.max = dates.length;
    progress.value = 0;
    let savedRaces = 0;
    let alreadyCompleteDays = 0;
    let completed = 0;
    let failures = 0;

    for (const date of dates) {
      if (stopRequested) break;
      let accessToken = null;
      try { accessToken = await firebaseApi.getIdToken(); } catch { /* Expired sessions are handled below. */ }
      if (!accessToken) {
        stopRequested = true;
        setStatus('Oturum sona erdi. Yeniden giriş yapıp içe aktarmayı tekrar başlatın.', true);
        break;
      }
      try {
        const response = await fetch('/api/history/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ date })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Gün içe aktarılamadı.');
        savedRaces += Number(data.savedRaces || 0);
        if (data.alreadyComplete) alreadyCompleteDays += 1;
        if (data.warnings?.length) failures += 1;
      } catch {
        failures += 1;
      }
      completed += 1;
      progress.value = completed;
      setStatus(`${completed}/${dates.length} gün işlendi · ${savedRaces} yeni/güncellenmiş koşu · ${alreadyCompleteDays} gün zaten eksiksiz · ${failures} gün uyarılı/başarısız.`);
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    importing = false;
    importButton.disabled = false;
    stopButton.disabled = true;
    const stopped = stopRequested && completed < dates.length;
    const finalStatus = `${stopped ? 'İçe aktarma durduruldu' : 'İçe aktarma tamamlandı'}: ${completed}/${dates.length} gün, ${savedRaces} yeni/güncellenmiş koşu, ${alreadyCompleteDays} gün zaten eksiksiz, ${failures} uyarılı/başarısız gün.`;
    const summaryLoaded = await loadSummary();
    setStatus(`${finalStatus}${summaryLoaded ? '' : ' Neon arşiv özeti yenilenemedi.'}`, !summaryLoaded);
  });

  if (stopButton) stopButton.addEventListener('click', () => {
    stopRequested = true;
    setStatus('Devam eden gün tamamlanınca içe aktarma duracak.');
  });

  backtestButton.addEventListener('click', async () => {
    backtestButton.disabled = true;
    backtestSummary.textContent = 'Geriye dönük test hesaplanıyor…';
    try {
      const query = new URLSearchParams({ from: backtestStartInput.value, to: backtestEndInput.value, scope: backtestScopeInput?.value || 'domestic', limit: '2000' });
      const response = await window.RaceRobotRecovery.createRecoveryFetch({ timeoutMs: 125000, maxRetries: 0 })(`/api/backtest?${query}`, { headers: { Accept: 'application/json' } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Test çalıştırılamadı.');
      const metrics = document.createElement('div');
      metrics.className = 'stats';
      metrics.append(
        renderMetric('Kapsam', `${data.scope === 'foreign' ? 'Yabancı' : data.scope === 'all' ? 'Tümü' : 'Yerli'}${data.sampled ? ` · en yeni ${Number(data.sampleLimit || data.storedRaces || 0).toLocaleString('tr-TR')} örneklem` : ''}`),
        renderMetric('Değerlendirilen koşu', Number(data.evaluatedRaces || 0).toLocaleString('tr-TR')),
        renderMetric('Puanlı ilk 3 ile gerçek ilk 3 çakışması', data.topThreeHitRaceRate == null ? '—' : `${data.topThreeHitRaceRate}%`),
        renderMetric('Puanlı ilk 3 içindeki gerçek ilk 3 at ortalaması', data.averageTopThreeHits == null ? '—' : String(data.averageTopThreeHits)),
        renderMetric('Kazanan modelin 1. sırasında', data.winnerHitRate == null ? '—' : `${data.winnerHitRate}%`),
        renderMetric('Rastgele seçim referansı', data.randomPickHitRate == null ? '—' : `${data.randomPickHitRate}%`),
        renderMetric('Kazanan ilk 3 sıramızda', data.winnerTopThreeRankRate == null ? '—' : `${data.winnerTopThreeRankRate}%`),
        renderMetric('Kazananın ortalama sırası', data.averageWinnerRank == null ? '—' : String(data.averageWinnerRank)),
        renderMetric('Piyasa favorisi birinci', data.marketFavoriteHitRate == null ? '—' : `${data.marketFavoriteHitRate}%`),
        renderMetric('Sabit model ROI', data.returnMetrics?.fixed?.roi == null ? 'Ölçülemedi' : `${data.returnMetrics.fixed.roi}%`),
        renderMetric('Piyasa favorisi ROI', data.returnMetrics?.favorite?.roi == null ? 'Ölçülemedi' : `${data.returnMetrics.favorite.roi}%`),
        renderMetric('Öğrenilmiş model ROI', data.returnMetrics?.automatic?.roi == null ? 'Ölçülemedi' : `${data.returnMetrics.automatic.roi}%`),
        renderMetric('ROI fiyatı olan koşu', `${data.returnMetrics?.fixed?.pricedRaces || 0} / ${data.returnMetrics?.fixed?.races || 0}`),
        renderMetric('Sürpriz adayları kazananı yakaladı', data.surpriseCandidateHitRate == null ? '—' : `${data.surpriseCandidateHitRate}%`)
      );
      const validation = data.validation || {};
      const validationTitle = document.createElement('h3');
      validationTitle.textContent = 'Son %20 tarih diliminde tek seçim eşiği denemesi';
      const validationNote = document.createElement('p');
      validationNote.className = 'sub';
      validationNote.textContent = validation.from
        ? `Son tarih dilimi (${validation.from} – ${validation.to || '—'}) ağırlık güncellemesinde kullanılmadı; yalnızca eşik karşılaştırmasıdır. ${validation.races || 0} koşu. Model lideri: ${validation.baselineTop1HitRate ?? '—'}%, piyasa favorisi: ${validation.marketFavoriteHitRate ?? '—'}%. Model piyasa kıyasını geçmediyse yüksek puan tek başına güvenilir seçim sayılmamalı. 30’dan az tek seçim adayı yetersiz örnektir. Test varsayılan ortak modeli kullanır; kullanıcıya özel öğrenilmiş ağırlıkları veya kupon getirisini temsil etmez.`
        : 'En az 5 ayrı yarış tarihi olmadığından zamana göre ayrılmış doğrulama dilimi oluşturulmadı; eşik sonucu gösterilemiyor.';
      const thresholdList = document.createElement('ul');
      for (const item of validation.thresholds || []) {
        const row = document.createElement('li');
        const validationLabel = item.validated ? ' · doğrulandı (genel liderden iyi)' : item.enoughCandidates ? ' · genel lider isabetini geçmedi' : ' · örnek yetersiz (<30)';
        row.textContent = `${item.scoreGap} puan farkı + %${item.independentCoverageMinimum} bağımsız kapsam: ${item.candidates} tek seçim · ${item.wins} kazanan · isabet ${item.winRate ?? '—'}%${validationLabel}`;
        thresholdList.append(row);
      }
      if (!thresholdList.childElementCount) {
        const row = document.createElement('li');
        row.textContent = 'Bu aralık için eşik denemesi yapılabilecek yeterli tarih verisi yok.';
        thresholdList.append(row);
      }
      const validationBlock = document.createElement('section');
      validationBlock.append(validationTitle, validationNote, thresholdList);
      const automaticValidation = data.automaticModelValidation || {};
      const holdout = automaticValidation.finalHoldout;
      const formatHoldout = (metric) => metric
        ? `ilk sıra %${metric.hitRate == null ? '—' : (metric.hitRate * 100).toFixed(1)} · ilk-3 %${metric.topThreeRate == null ? '—' : (metric.topThreeRate * 100).toFixed(1)} · düşük sıra kazanan %${metric.lowRankWinnerRate == null ? '—' : (metric.lowRankWinnerRate * 100).toFixed(1)} · Brier ${metric.brier?.toFixed(3) ?? '—'} · ROI ${metric.roi == null ? 'ölçülemedi' : `${metric.roi.toFixed(1)}%`} (${metric.pricedRaces || 0} oranlı koşu)`
        : 'ölçülemedi';
      const automaticValidationBlock = document.createElement('section');
      const automaticValidationTitle = document.createElement('h3');
      automaticValidationTitle.textContent = 'Doğrulanmış otomatik model — ileri tarih karşılaştırması';
      const automaticValidationNote = document.createElement('p');
      automaticValidationNote.className = 'sub';
      automaticValidationNote.textContent = automaticValidation.available
        ? `${automaticValidation.from} – ${automaticValidation.to || '—'} arasında ${Number(automaticValidation.races || 0).toLocaleString('tr-TR')} koşu. Otomatik model lider isabeti: ${automaticValidation.modelTop1HitRate ?? '—'}%; piyasa favorisi: ${automaticValidation.marketFavoriteHitRate ?? '—'}%. Aynı koşulardaki Brier skoru: temel ${automaticValidation.baselineBrier?.toFixed(3) ?? '—'}, öğrenilmiş ${automaticValidation.learnedBrier?.toFixed(3) ?? '—'}; düşük değer daha iyi olasılık kalibrasyonu demektir. Eğitim raporu: ${automaticValidation.trainingReport?.trainingRaces ?? '—'} eğitim / ${automaticValidation.trainingReport?.validationRaces ?? '—'} doğrulama koşusu, ${automaticValidation.contextModelCount || 0} bağlam modeli. Bu doğrulama dilimi model ağırlıklarının eğitiminde kullanılmadı. Bağımsız son holdout (${automaticValidation.holdoutFrom || '—'} – ${automaticValidation.holdoutTo || '—'}): aday ${formatHoldout(automaticValidation.trainingReport?.promotionEvaluation?.learned)}, sabit ${formatHoldout(automaticValidation.trainingReport?.promotionEvaluation?.fixed)}, korunan ${formatHoldout(automaticValidation.trainingReport?.promotionEvaluation?.protected)}. Son model: ${formatHoldout(holdout?.learned)}. Terfi kapısı: ${automaticValidation.trainingReport?.promotionGate ? (automaticValidation.trainingReport.promotionGate.passed ? 'geçti' : 'geçmedi') : 'henüz raporlanmadı'}${automaticValidation.trainingReport?.promotionGate?.reasons?.length ? ` — ${automaticValidation.trainingReport.promotionGate.reasons.join(' ')}` : ''}.`
        : automaticValidation.reason || 'Henüz ileri tarih diliminde doğrulanmış otomatik model bulunmuyor.';
      automaticValidationBlock.append(automaticValidationTitle, automaticValidationNote);
      const walkForward = data.walkForwardValidation || {};
      const walkForwardBlock = document.createElement('section');
      const walkForwardTitle = document.createElement('h3');
      walkForwardTitle.textContent = 'Walk-forward: sabit model / otomatik model / piyasa';
      const walkForwardNote = document.createElement('p');
      walkForwardNote.className = 'sub';
      const walkForwardModels = walkForward.byModel || {};
      const comparedModels = walkForward.byModelComparable || walkForwardModels;
      const comparisonSample = walkForward.byModelComparable
        ? `Karşılaştırma ortak örneklemde: ${Number(walkForward.comparableRaces || 0).toLocaleString('tr-TR')} yarış (AGF'si tam olan koşular). Tam örneklem ${Number(walkForward.races || 0).toLocaleString('tr-TR')} yarış; piyasa modelleri AGF eksik koşularda ölçülemez.`
        : '';
      const formatProbabilityMetrics = (metric) => metric && metric.races
        ? `${metric.races} yarış · ilk seçim %${(metric.topOneHitRate * 100).toFixed(1)} · Brier ${metric.brier.toFixed(3)} · log-loss ${metric.logLoss.toFixed(3)} · kalibrasyon hatası ${metric.calibrationError.toFixed(3)}`
        : 'ölçüm için yeterli veri yok';
      const walkForwardMetricsText = `Sabit: ${formatProbabilityMetrics(comparedModels.fixed)}. Otomatik: ${formatProbabilityMetrics(comparedModels.learned)}. Normalize AGF piyasası: ${formatProbabilityMetrics(comparedModels.market)}. Otomatik + AGF kalibrasyonu: ${formatProbabilityMetrics(comparedModels.marketBlend)}. Piyasa ağırlıklı (deneme): ${formatProbabilityMetrics(comparedModels.marketHeavy)}. Piyasa + model artığı (deneme): ${formatProbabilityMetrics(comparedModels.marketResidual)}.`;
      walkForwardNote.textContent = walkForward.validated
        ? `${walkForward.from} – ${walkForward.to} arasında ${walkForward.folds} tarih dilimi ve ${walkForward.races} geleceğe dönük yarış. ${comparisonSample} Düşük Brier, log-loss ve kalibrasyon hatası daha iyidir. ${walkForwardMetricsText}`
        : `${walkForward.reason || 'Walk-forward doğrulaması için yeterli veri yok.'} ${walkForward.folds || 0} tarih dilimi, ${walkForward.races || 0} yarış; aşağıdaki ölçümler keşif amaçlıdır, modeli terfi ettirmek için kanıt sayılmaz. ${comparisonSample} ${walkForwardMetricsText}`;
      const plRanking = walkForward.plackettLuceRankingComparable || walkForward.plackettLuceRanking || {};
      const formatRankingMetrics = (metric) => metric?.races
        ? `${metric.races} yarış · NDCG@3 ${metric.ndcgAt3.toFixed(3)} · sıralı ilk-3 log-loss ${metric.topThreeSequenceLogLoss?.toFixed(3) ?? '—'}`
        : 'tam sıralama verisi yetersiz';
      const plRankingNote = document.createElement('p');
      plRankingNote.className = 'sub';
      plRankingNote.textContent = `Plackett–Luce gölge kıyası (mevcut kazanma olasılıklarını at gücü kabul eder; ana tahmini değiştirmez). NDCG@3 yüksek, sıralı ilk-3 log-loss düşük olması daha iyidir. Sabit: ${formatRankingMetrics(plRanking.fixed)}. Otomatik: ${formatRankingMetrics(plRanking.learned)}. Piyasa: ${formatRankingMetrics(plRanking.market)}. Piyasa ağırlıklı (deneme): ${formatRankingMetrics(plRanking.marketHeavy)}. Piyasa + model artığı (deneme): ${formatRankingMetrics(plRanking.marketResidual)}.`;
      const calibrationList = document.createElement('ul');
      for (const [modelName, metric] of Object.entries(comparedModels)) {
        const row = document.createElement('li');
        const bins = (metric?.calibration || []).map((bin) => `${Math.round(bin.lower * 100)}–${Math.round(bin.upper * 100)}%: tahmin ${(bin.meanPredicted * 100).toFixed(1)}%, gerçekleşen ${(bin.observedRate * 100).toFixed(1)}% (${bin.count} at)`).join(' · ');
        const modelLabels = { fixed: 'Sabit model', learned: 'Otomatik model', marketBlend: 'Otomatik + AGF', market: 'AGF piyasası', marketHeavy: 'Piyasa ağırlıklı (deneme)', marketResidual: 'Piyasa + model artığı (deneme)' };
        row.textContent = `${modelLabels[modelName] || modelName} kalibrasyonu: ${bins || 'yetersiz veri'}`;
        calibrationList.append(row);
      }
      const signalTitle = document.createElement('h3');
      signalTitle.textContent = 'Tekil sinyaller — ileri tarih ölçümü';
      const signalNote = document.createElement('p');
      signalNote.className = 'sub';
      signalNote.textContent = 'Her sinyal aynı walk-forward test tarihleri üzerinde, diğer sinyallerden bağımsız ölçülür. Sonuçlar keşif/kalibrasyon raporudur; tek başına model ağırlıklarını değiştirmez.';
      const signalList = document.createElement('ul');
      const featureLabels = { rating: 'HP', form: 'Son form', market: 'AGF/oran', pedigree: 'Pedigri kalitesi', dosageDistanceFit: 'Dosaj mesafe uyumu', groupFit: 'Grup', classHistory: 'Sınıf kalitesi', timeFit: 'Geçmiş derece', rivalFit: 'Rakip geçmişi', venueFit: 'Hipodrom', weatherFit: 'Hava', trackFit: 'Pist', jockeyFit: 'Jokey/antrenör', jockeyPairFit: 'At-jokey uyumu', jockeyVenueFit: 'Jokey × hipodrom (deneme)', distanceFit: 'Geçmiş mesafe', restFit: 'Dinlenme', weightFit: 'Sıklet', tackFit: 'Takı geçmişi', speed: 'Temel hız', workoutFit: 'İdman', marketMovementFit: 'Anlık piyasa hareketi' };
      for (const [feature, metric] of Object.entries(walkForward.signalEvaluation || {})) {
        const row = document.createElement('li');
        const verdict = metric.validated
          ? metric.beatsBaseline === false
            ? ' · yeterli örnek ancak temel modelin altında; ağırlık verilmemeli'
            : metric.beatsBaseline === true
              ? ' · yeterli örnek ve temel modelin üzerinde'
              : ' · yeterli örnek'
          : ' · keşif / örnek yetersiz';
        row.append(document.createTextNode(`${featureLabels[feature] || feature}: ${metric.races ? `${metric.races} yarış · lider %${(metric.topOneHitRate * 100).toFixed(1)} · temel model %${(Number(metric.baselineTopOneHitRate) * 100).toFixed(1)} · Brier ${metric.brier.toFixed(3)} · log-loss ${metric.logLoss.toFixed(3)} · kalibrasyon hatası ${metric.calibrationError.toFixed(3)}` : 'ölçüm için veri yok'} · dışlanan ${metric.excludedRaces || 0}${verdict}`));
        if (metric.calibration?.length) {
          const calibrationDetails = document.createElement('details');
          const calibrationSummary = document.createElement('summary');
          calibrationSummary.textContent = 'Kalibrasyon dilimleri';
          const calibrationBins = document.createElement('ul');
          for (const bin of metric.calibration) {
            const calibrationRow = document.createElement('li');
            calibrationRow.textContent = `${Math.round(bin.lower * 100)}–${Math.round(bin.upper * 100)}% olasılık dilimi: tahmin ${(bin.meanPredicted * 100).toFixed(1)}%, gerçekleşen ${(bin.observedRate * 100).toFixed(1)}% (${bin.count} at)`;
            calibrationBins.append(calibrationRow);
          }
          calibrationDetails.append(calibrationSummary, calibrationBins);
          row.append(calibrationDetails);
        }
        signalList.append(row);
      }
      walkForwardBlock.append(walkForwardTitle, walkForwardNote, plRankingNote, calibrationList, signalTitle, signalNote, signalList);
      const archiveQuality = data.archiveDataQuality || {};
      const provenance = document.createElement('p');
      provenance.className = 'sub';
      const featureCoverage = Object.entries(archiveQuality.featureCoverage || {}).map(([key, value]) => `${featureLabels[key] || key} ${value.present}/${value.total} (%${value.rate ?? '—'})`).join(' · ');
      const sourceFieldCoverage = Object.entries(archiveQuality.sourceFieldCoverage || {}).map(([key, value]) => `${featureLabels[key] || key} ${value.present}/${value.total}`).join(' · ');
      provenance.textContent = `Arşiv kaynağı: ${archiveQuality.trustedTjkRaces || 0}/${archiveQuality.races || 0} TJK bağlantısı doğrulandı; ${archiveQuality.unverifiedSourceRaces || 0} kaydın kaynağı doğrulanamadı. Arşiv tarih aralığı ${archiveQuality.from || '—'} – ${archiveQuality.to || '—'} (${archiveQuality.distinctDates || 0} gün). Gerçek puanlama girdisi kullanılabilirliği: ${featureCoverage || 'ölçülemedi'}; ham bülten alanı varlığı: ${sourceFieldCoverage || 'ölçülemedi'}. Ham alanın bulunması, ilgili geçmişe dayalı puanın üretilebildiği anlamına gelmez.`;
      const note = document.createElement('p');
      note.className = 'sub';
      const qualityIssueLabels = {
        program_missing_or_incomplete: 'eksik koşu programı',
        runner_identity_invalid: 'geçersiz at numarası',
        results_missing: 'eksik sonuç',
        result_identity_invalid: 'geçersiz sonuç at numarası',
        finish_position_invalid: 'geçersiz bitiriş sırası',
        result_runner_not_in_program: 'programda olmayan sonuç atı',
        duplicate_runner_numbers: 'yinelenen program at numarası',
        duplicate_result_numbers: 'yinelenen sonuç at numarası',
        winner_count_invalid: 'tek kazanan doğrulanamadı'
      };
      const qualityExclusionSummary = Object.entries(data.qualityExclusionReasons || {})
        .map(([issue, count]) => `${qualityIssueLabels[issue] || issue}: ${count}`)
        .join(' · ');
      note.textContent = `Tek günlük veya küçük örnek sonuçları genellemez. Kaydedilmiş ${Number(data.storedRaces || 0).toLocaleString('tr-TR')} koşudan ${Number(data.qualityExcludedRaces || 0).toLocaleString('tr-TR')} kalite denetimini geçemediği, ${Number(data.omittedRaces || 0).toLocaleString('tr-TR')} tanesi de gerekli program/sonuç eşleşmesi olmadığı için test dışı kaldı.${qualityExclusionSummary ? ` Dışlama nedenleri (bir kayıtta birden çok neden olabilir): ${qualityExclusionSummary}.` : ''} Ana metrikler yalnızca kalite denetimini geçen kayıtları kullanır; doğrulanmış otomatik model, ağırlıkların eğitiminde kullanılmamış ayrı tarih diliminde yukarıda ayrıca karşılaştırılır. ${data.method} ${data.returnMetrics?.basis || ''}`;
      const rankBreakdown = document.createElement('section');
      const rankTitle = document.createElement('h3');
      rankTitle.textContent = 'Kazananın model sıralamasındaki yeri';
      const rankNote = document.createElement('p');
      rankNote.className = 'sub';
      rankNote.textContent = 'Bu ölçüm, en yüksek puanlı seçimimizin dışında kazananların ne sıklıkta kaldığını gösterir. Sıralama puanı kazanma olasılığı değildir.';
      const rankList = document.createElement('ul');
      const rankLabels = [
        ...Array.from({ length: 6 }, (_, index) => [String(index + 1), `${index + 1}. sıra`]),
        ['7+', '7. sıra ve sonrası']
      ];
      for (const [key, label] of rankLabels) {
        const row = document.createElement('li');
        const count = key === '7+'
          ? Object.entries(data.exactWinnerRankCounts || {}).reduce((total, [rank, value]) => total + (Number(rank) >= 7 ? Number(value) || 0 : 0), 0)
          : Number(data.exactWinnerRankCounts?.[key] || 0);
        const rate = data.evaluatedRaces ? (count / data.evaluatedRaces * 100).toFixed(1) : '0.0';
        row.textContent = `${label}: ${count} koşu (%${rate})`;
        rankList.append(row);
      }
      rankBreakdown.append(rankTitle, rankNote, rankList);
      const probabilityCalibration = data.probabilityCalibration;
      if (probabilityCalibration?.races) {
        const calibrationNote = document.createElement('p');
        calibrationNote.className = 'sub';
        calibrationNote.textContent = `Olasılık kalibrasyonu (${probabilityCalibration.method}, shrink ${probabilityCalibration.shrink}): liderin ortalama tahmini %${probabilityCalibration.averageLeaderProbability}, gerçek lider isabeti %${probabilityCalibration.observedTop1Rate}; Brier ${probabilityCalibration.brier}, log-loss ${probabilityCalibration.logLoss}. ${probabilityCalibration.note}`;
        rankBreakdown.append(calibrationNote);
      }
      const contextRankBreakdown = document.createElement('section');
      const contextRankTitle = document.createElement('h3');
      contextRankTitle.textContent = '4. ve altı sıradaki kazananlar — tarih ve yarış bağlamı';
      const contextRankNote = document.createElement('p');
      contextRankNote.className = 'sub';
      contextRankNote.textContent = `Kazananın model sırası ay bazında ve hipodrom, mesafe, pist kırılımlarında izlenir. 4. sıra ve altı “düşük sıralı” sayılır; ${data.winnerRankContext?.minimumSample || 30} koşudan az gruplar küçük örnek olarak işaretlenir. Bu geçmiş rapor başarı garantisi değildir.`;
      const contextRankList = document.createElement('ul');
      const contextDimensions = [
        ['byMonth', 'Aylık trend'],
        ['byCountry', 'Ülke'],
        ['byCity', 'Hipodrom'],
        ['byDistanceBand', 'Mesafe'],
        ['bySurface', 'Pist']
      ];
      for (const [dimension, label] of contextDimensions) {
        const groups = data.winnerRankContext?.[dimension] || [];
        const visibleGroups = dimension === 'byMonth' ? groups.slice(-12) : groups;
        for (const group of visibleGroups) {
          const row = document.createElement('li');
          const sampleNote = group.sufficientSample ? '' : ' · küçük örnek';
          row.textContent = `${label} · ${group.context}: düşük sıra ${group.lowRankWinners}/${group.races} (%${group.lowRankWinnerRate}) · kazanan ilk 3’te %${group.topThreeWinnerRate} · lider isabeti %${group.leaderHitRate}${sampleNote}`;
          contextRankList.append(row);
        }
      }
      if (!contextRankList.childElementCount) {
        const row = document.createElement('li');
        row.textContent = 'Bağlam kırılımı için henüz eşleşmiş yarış yok.';
        contextRankList.append(row);
      }
      contextRankBreakdown.append(contextRankTitle, contextRankNote, contextRankList);
      const forwardContextBreakdown = document.createElement('section');
      const forwardContextTitle = document.createElement('h3');
      forwardContextTitle.textContent = 'Walk-forward düşük sıra izleme';
      const forwardContextNote = document.createElement('p');
      forwardContextNote.className = 'sub';
      forwardContextNote.textContent = 'Bu bölüm her test tarihinden önce eğitilen otomatik modelin yalnızca sonraki yarışlardaki sıralamasını gösterir; eğitimde görülen sonuçlar dahil edilmez.';
      const forwardContextList = document.createElement('ul');
      const learnedContexts = walkForward.winnerRankContextByModel?.learned || {};
      for (const [dimension, label] of contextDimensions) {
        const groups = learnedContexts[dimension] || [];
        const visibleGroups = dimension === 'byMonth' ? groups.slice(-12) : groups;
        for (const group of visibleGroups) {
          const row = document.createElement('li');
          row.textContent = `${label} · ${group.context}: düşük sıra ${group.lowRankWinners}/${group.races} (%${group.lowRankWinnerRate}) · kazanan ilk 3’te %${group.topThreeWinnerRate}${group.sufficientSample ? '' : ' · küçük örnek'}`;
          forwardContextList.append(row);
        }
      }
      if (!forwardContextList.childElementCount) {
        const row = document.createElement('li');
        row.textContent = 'Walk-forward testinde bağlama göre sıralama ölçülecek kadar veri bulunmuyor.';
        forwardContextList.append(row);
      }
      forwardContextBreakdown.append(forwardContextTitle, forwardContextNote, forwardContextList);
      const sixLegProxy = data.sixLegPoolProxy || {};
      const sixLegBlock = document.createElement('section');
      const sixLegTitle = document.createElement('h3');
      sixLegTitle.textContent = '6/6 geçmiş kontrolü';
      const sixLegNote = document.createElement('p');
      sixLegNote.className = 'sub';
      sixLegNote.textContent = `${sixLegProxy.basis || 'Tarihsel altılı başlangıç verisi bulunmuyor.'} Tam eşleşen ${sixLegProxy.completePools || 0} gün/hipodrom grubu ve ${sixLegProxy.incompleteGroups || 0} eksik grup.`;
      const sixLegList = document.createElement('ul');
      const sixLegRows = [
        `Altı ayakta da model lideri kazandı: ${sixLegProxy.perfectLeaderPools || 0}/${sixLegProxy.completePools || 0} (${sixLegProxy.perfectLeaderPoolRate ?? '—'}%)`,
        `Altı kazananın tamamı puanlı ilk 3 içindeydi: ${sixLegProxy.perfectTopThreePools || 0}/${sixLegProxy.completePools || 0} (${sixLegProxy.perfectTopThreePoolRate ?? '—'}%)`,
        `Tek ayakta lider isabeti: ${sixLegProxy.leaderLegHitRate ?? '—'}% · Kazanan ilk 3 sırada: ${sixLegProxy.topThreeLegHitRate ?? '—'}%`
      ];
      for (const text of sixLegRows) {
        const item = document.createElement('li');
        item.textContent = text;
        sixLegList.append(item);
      }
      for (const pool of sixLegProxy.pools || []) {
        const item = document.createElement('li');
        item.textContent = `${pool.date} · ${pool.city}: lider ${pool.leaderHits}/6, ilk-3 ${pool.topThreeHits}/6 · kazanan sıraları ${pool.ranks.join(', ')}`;
        sixLegList.append(item);
      }
      sixLegBlock.append(sixLegTitle, sixLegNote, sixLegList);
      const sixLegPlan = data.sixLegPlanEvaluation || null;
      const sixLegPlanBlock = document.createElement('section');
      if (sixLegPlan) {
        const planTitle = document.createElement('h3');
        planTitle.textContent = '6/6 avcısı · bütçeli geçmiş test';
        const planNote = document.createElement('p');
        planNote.className = 'sub';
        planNote.textContent = sixLegPlan.note || 'Dengeli ve 6/6 avcısı kupon planları aynı arşiv pool’larında karşılaştırılır. Ödeme/ROI bu testte yoktur.';
        const planList = document.createElement('ul');
        for (const pool of sixLegPlan.results || []) {
          const poolItem = document.createElement('li');
          poolItem.textContent = `${pool.label}: ${pool.pools} tamamlanmış pool`;
          planList.append(poolItem);
          if (pool.oracle) {
            const oracleItem = document.createElement('li');
            const feasible = (pool.oracle.byBudget || []).map((row) => `${row.budget} TL: ${row.feasiblePools}/${row.pools}`).join(' · ');
            oracleItem.textContent = `Oracle üst sınırı (tüm kazananları kapsamak için en az kolon): ${feasible} pool · medyan ${pool.oracle.medianColumns ?? '—'} kolon. ${pool.oracle.note || ''}`;
            planList.append(oracleItem);
            if (Array.isArray(pool.oracle.details) && pool.oracle.details.length) {
              const oracleDetails = document.createElement('details');
              const oracleSummary = document.createElement('summary');
              oracleSummary.textContent = 'Oracle kolon detayları — küçük kurgu hedefleri';
              const oracleList = document.createElement('ul');
              for (const detail of pool.oracle.details) {
                const row = document.createElement('li');
                row.textContent = `${detail.date} · ${detail.city}: kazanan sıraları ${detail.winnerRanks.join(', ')} → ${detail.columns} kolon (${detail.cost} TL)`;
                oracleList.append(row);
              }
              oracleDetails.append(oracleSummary, oracleList);
              planList.append(oracleDetails);
            }
          }
          for (const row of pool.byBudget || []) {
            const balanced = row.balanced || {};
            const hunter = row.sixHunter || {};
            const item = document.createElement('li');
            item.textContent = `${row.budget} TL · Dengeli: 6/6 ${balanced.sixOfSix ?? 0}/${balanced.pools ?? 0}, 5/6 ${balanced.fiveOfSix ?? 0}, 4/6 ${balanced.fourOfSix ?? 0}, ort. ${balanced.averageHits ?? '—'} ayak · 6/6 avcısı: 6/6 ${hunter.sixOfSix ?? 0}/${hunter.pools ?? 0}, 5/6 ${hunter.fiveOfSix ?? 0}, 4/6 ${hunter.fourOfSix ?? 0}, ort. ${hunter.averageHits ?? '—'} ayak`;
            planList.append(item);
          }
        }
        sixLegPlanBlock.append(planTitle, planNote, planList);
      } else {
        sixLegPlanBlock.hidden = true;
      }
      const breakdown = document.createElement('section');
      const breakdownTitle = document.createElement('h3');
      breakdownTitle.textContent = 'Yarış türüne göre';
      const breakdownList = document.createElement('ul');
      for (const group of data.byRaceType || []) {
        const item = document.createElement('li');
        item.textContent = `${group.raceType} · ${group.races} koşu · İlk 3 isabeti ${group.topThreeHitRaceRate}% · Kazanan ${group.winnerHitRate}%`;
        breakdownList.append(item);
      }
      if (!breakdownList.childElementCount) {
        const item = document.createElement('li');
        item.textContent = 'Henüz yarış türü bazında değerlendirilecek yeterli eşleşme yok.';
        breakdownList.append(item);
      }
      breakdown.append(breakdownTitle, breakdownList);
      backtestSummary.replaceChildren(metrics, provenance, validationBlock, automaticValidationBlock, walkForwardBlock, note, rankBreakdown, contextRankBreakdown, forwardContextBreakdown, sixLegBlock, sixLegPlanBlock, breakdown);
    } catch (error) {
      backtestSummary.textContent = error.message || 'Geriye dönük test çalıştırılamadı.';
    } finally {
      backtestButton.disabled = false;
    }
  });
})();
const STORAGE_KEY = "race-analysis-v1";
const BASE_WEIGHTS = window.RaceScoring.BASE_WEIGHTS;
const MIN_SINGLE_COVERAGE = window.CouponOptimizer.MIN_SINGLE_COVERAGE;
  const MODEL_VERSION = window.RaceModelVersion.MODEL_VERSION;
  const PERSONAL_LEARNING_SOURCE = "user-bulletins-reviewed-v2";
  const MODEL_MIN_RACES = 30;
const TRAINING_WINDOW_RACES = 2000;
let scoreCache = new WeakMap();
let sireProfileDatabase = { profiles: {} };
let sireProfileIndex = window.RaceSireProfiles?.createIndex(sireProfileDatabase) || new Map();
const sireProfileIndexReady = fetch("/aygir_veritabani.json", { cache: "no-cache" })
  .then((response) => {
    if (!response.ok) throw new Error("Aygır veri tabanı yüklenemedi.");
    return response.json();
  })
  .then((database) => {
    sireProfileDatabase = database;
    sireProfileIndex = window.RaceSireProfiles?.createIndex(database) || new Map();
    scoreCache = new WeakMap();
    return sireProfileDatabase;
  })
  .catch(() => sireProfileDatabase);
let classHistoryArchive = new Map();
let raceRelationArchive = new Map();
let pedigreeHistoryArchive = new Map();
let pedigreeDosageIndex = new Map();
  let raceContextArchive = new Map();
  let analysisSnapshot = null;
  let syncedRaceHistoryRows = [];
  let personalArchiveRaceCount = 0;
  async function queueUnknownPedigreeNames(races) {
    if (!firebaseAccount || !databaseSyncReady || !firebaseSdk?.queueUnknownAncestors || !window.RaceSireProfiles) return 0;
    await sireProfileIndexReady;
    const unknown = window.RaceSireProfiles.collectUnknownAncestors(sireProfileIndex, races);
    return unknown.length ? firebaseSdk.queueUnknownAncestors(firebaseAccount, unknown) : 0;
  }
  function rebuildHistoricalIndexes() {
    const personalRows = window.PersonalRaceArchive.buildArchive(state.bulletins, (text) => window.RaceParser.parseRaces(text));
    const trustedOfficialRows = syncedRaceHistoryRows.filter((row) => window.RaceContextPerformance.trustedHistoricalSource(row));
    const officialKeys = new Set(trustedOfficialRows.map((row) => `${String(row.race_date || row.raceDate || "").slice(0, 10)}|${normalize(row.city || "")}|${Number(row.race_no ?? row.raceNo)}`));
    const archive = [...trustedOfficialRows, ...personalRows.filter((row) => !officialKeys.has(`${String(row.race_date || "").slice(0, 10)}|${normalize(row.city || "")}|${Number(row.race_no)}`))];
    classHistoryArchive = window.RaceClassHistory.createIndex(archive);
    raceRelationArchive = window.RaceRelations.createIndex(archive);
    raceContextArchive = window.RaceContextPerformance.createIndex(archive);
    pedigreeHistoryArchive = window.RacePedigreeHistory.createIndex(archive);
    pedigreeDosageIndex = window.RacePedigreeDosage?.createIndex(state.memoryNotes, sireProfileDatabase) || new Map();
    personalArchiveRaceCount = personalRows.length;
    const runners = archive.flatMap((row) => Array.isArray(row.program?.runners) ? row.program.runners : []);
    const pedigreeRows = runners.filter((runner) => String(runner.sire || runner.damSire || runner.dam || "").trim()).length;
    const jockeyRows = runners.filter((runner) => String(runner.jockey || "").trim()).length;
    const signalStatus = $("externalSignalStatus");
    if (signalStatus) {
      signalStatus.textContent = `Kapsam: ${syncedRaceHistoryRows.length.toLocaleString("tr-TR")} ortak arşiv koşusu · ${personalRows.length.toLocaleString("tr-TR")} kişisel bülten/sonuç koşusu · arşivde ${pedigreeRows.toLocaleString("tr-TR")} soy bilgili ve ${jockeyRows.toLocaleString("tr-TR")} jokey bilgili at kaydı. Bu alanlarda eşleşmeyen veya eksik veri tahmin edilmez.`;
    }
    scoreCache = new WeakMap();
    return personalRows;
  }
  function captureAnalysisSnapshot() {
    return {
      raceContextArchive,
      classHistoryArchive,
      raceRelationArchive,
      pedigreeHistoryArchive,
      pedigreeDosageIndex,
      sireProfileIndex,
      activeModel: window.RaceModelSelection.resolveActiveModel({
        sharedModel: sharedAutomaticModel,
        expectedVersion: sharedModelVersion,
        personalWeights: state.modelWeights,
        personalContextWeights: state.contextWeights,
        featureKeys: Object.keys(BASE_WEIGHTS)
      })
    };
  }
const MEMORY_NOTE_CATEGORIES = Object.freeze({ analysis: "At analizi / NotebookLM", gallop: "Galop / sprint", pedigree: "Soy kütüğü / orijin", race: "Koşu / hipodrom notu", general: "Genel not" });
const MAX_MEMORY_NOTE_CHARACTERS = 50000;
const DEFAULT_STATE = { version: 3, predictions: [], outcomes: [], coupons: [], bulletins: [], memoryNotes: [], formulaLabRuns: [], modelWeights: { ...BASE_WEIGHTS }, lastGoodModelWeights: { ...BASE_WEIGHTS }, modelWeightVersions: [], contextWeights: {} };

function normalizeState(saved) {
  const { profiles: _legacyProfiles, shadowComparisons: _legacyShadowComparisons, ...savedState } = saved && typeof saved === "object" ? saved : {};
  const hasPersonalLearningState = savedState.learningSource === PERSONAL_LEARNING_SOURCE;
  const modelWeights = { ...BASE_WEIGHTS, ...(hasPersonalLearningState ? savedState.modelWeights || {} : {}) };
  const hasWeightHistory = hasPersonalLearningState && Array.isArray(savedState.modelWeightVersions) && savedState.modelWeightVersions.length > 0;
  const modelWeightVersions = hasWeightHistory ? savedState.modelWeightVersions.slice(-20) : [];
  return {
    ...DEFAULT_STATE,
    ...savedState,
    version: 3,
    predictions: Array.isArray(savedState.predictions) ? savedState.predictions : [],
    outcomes: Array.isArray(savedState.outcomes) ? savedState.outcomes : [],
    coupons: Array.isArray(savedState.coupons) ? savedState.coupons : [],
    bulletins: Array.isArray(savedState.bulletins) ? savedState.bulletins : [],
    memoryNotes: Array.isArray(savedState.memoryNotes) ? savedState.memoryNotes : [],
    formulaLabRuns: Array.isArray(savedState.formulaLabRuns) ? savedState.formulaLabRuns : [],
    modelWeights,
    learningSource: PERSONAL_LEARNING_SOURCE,
    trainingReport: hasPersonalLearningState ? savedState.trainingReport || null : null,
    lastGoodModelWeights: hasPersonalLearningState ? { ...BASE_WEIGHTS, ...(savedState.lastGoodModelWeights || savedState.modelWeights || {}) } : { ...BASE_WEIGHTS },
    modelWeightVersions,
    contextWeights: hasPersonalLearningState && savedState.contextWeights && typeof savedState.contextWeights === "object" ? savedState.contextWeights : {}
  };
}
function loadLegacyState() {
  try { return normalizeState(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null")); }
  catch { return normalizeState(null); }
}
function openStateDatabase() {
  return new Promise((resolve) => {
    if (!window.indexedDB) { resolve(null); return; }
    const request = indexedDB.open("race-analysis-memory", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("app", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}
const ARCHIVE_CACHE_DB = "race-analysis-archive";
const ARCHIVE_CACHE_STORE = "snapshot";
const ARCHIVE_CACHE_KEY = "domestic";
const ARCHIVE_CACHE_VERSION = 2;
const ARCHIVE_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
let archiveCacheDbPromise = null;
function openArchiveCacheDatabase() {
  if (archiveCacheDbPromise) return archiveCacheDbPromise;
  archiveCacheDbPromise = new Promise((resolve) => {
    if (!window.indexedDB) { resolve(null); return; }
    const request = indexedDB.open(ARCHIVE_CACHE_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(ARCHIVE_CACHE_STORE)) {
        request.result.createObjectStore(ARCHIVE_CACHE_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
  return archiveCacheDbPromise;
}
async function readArchiveCache() {
  const database = await openArchiveCacheDatabase();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const request = database.transaction(ARCHIVE_CACHE_STORE, "readonly").objectStore(ARCHIVE_CACHE_STORE).get(ARCHIVE_CACHE_KEY);
      request.onsuccess = () => {
        const value = request.result;
        if (!value || value.version !== ARCHIVE_CACHE_VERSION || !Array.isArray(value.rows) || !value.rows.length) {
          resolve(null);
          return;
        }
        if (!Number.isFinite(value.savedAt) || Date.now() - value.savedAt > ARCHIVE_CACHE_MAX_AGE_MS) {
          resolve(null);
          return;
        }
        resolve(value);
      };
      request.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
function writeArchiveCache({ rows, quality, foreignSummary }) {
  return openArchiveCacheDatabase().then((database) => {
    if (!database) return false;
    return new Promise((resolve) => {
      try {
        const transaction = database.transaction(ARCHIVE_CACHE_STORE, "readwrite");
        transaction.objectStore(ARCHIVE_CACHE_STORE).put({
          id: ARCHIVE_CACHE_KEY,
          version: ARCHIVE_CACHE_VERSION,
          savedAt: Date.now(),
          quality: quality || "",
          rows,
          foreignSummary: foreignSummary || null
        });
        transaction.oncomplete = () => resolve(true);
        transaction.onerror = () => resolve(false);
      } catch { resolve(false); }
    });
  }).catch(() => false);
}
async function restoreState() {
  stateDb = await openStateDatabase();
  if (!stateDb) return loadLegacyState();
  const stored = await new Promise((resolve) => {
    const request = stateDb.transaction("app", "readonly").objectStore("app").get("current");
    request.onsuccess = () => resolve(request.result?.value || null);
    request.onerror = () => resolve(null);
  });
  if (stored) return normalizeState(stored);
  const legacy = loadLegacyState();
  try {
    const transaction = stateDb.transaction("app", "readwrite");
    transaction.objectStore("app").put({ id: "current", value: legacy });
  } catch { /* The legacy copy remains available as a fallback. */ }
  return legacy;
}
function renderDraftConflictNotice(draft) {
  const target = $("bultenUyariAlani");
  if (!target) return;
  target.querySelector(".draft-conflict-notice")?.remove();
  const versions = Array.isArray(draft?.conflictVersions) ? draft.conflictVersions : [];
  if (!versions.length) return;
  const notice = document.createElement("section");
  notice.className = "alert draft-conflict-notice";
  notice.setAttribute("role", "alert");
  const title = document.createElement("strong");
  title.textContent = "Aynı bülten taslağı başka bir sekmede de düzenlendi. Her iki sürüm korundu; aşağıdan alternatif sürümü geri yükleyebilirsiniz.";
  notice.append(title);
  versions.forEach((version, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.draftConflictIndex = String(index);
    const excerpt = String(version.text || "").replace(/\s+/g, " ").slice(0, 72) || "Metin içermeyen taslak";
    button.textContent = `Geri yükle: ${excerpt}${excerpt.length >= 72 ? "…" : ""}`;
    notice.append(button);
  });
  target.append(notice);
}
function restoreBulletinDraftInputs() {
  const savedProgramDraft = state.bulletins.find((item) => item.id === "draft-program");
  const savedResultDraft = state.bulletins.find((item) => item.id === "draft-result");
  if (savedProgramDraft) {
    $("hamBultenInput").value = savedProgramDraft.text || "";
    if (savedProgramDraft.budget) $("butceInput").value = savedProgramDraft.budget;
    if (savedProgramDraft.unit) {
      $("birimInput").value = savedProgramDraft.unit;
      const metadata = window.RaceParser?.parseBulletinMetadata?.(savedProgramDraft.text || "") || {};
      const venueText = [metadata.city, metadata.country].filter(Boolean).join(" · ");
      const foreign = Boolean(metadata.countryCode && String(metadata.countryCode).toLocaleUpperCase("tr-TR") !== "TR");
      const auto = window.CouponOptimizer?.isRecommendedUnitPrice?.(venueText, savedProgramDraft.unit, { foreign }) === true;
      $("birimInput").dataset.auto = auto ? "true" : "false";
    }
    syncVenueFromBulletin(savedProgramDraft.text || "");
  }
  renderDraftConflictNotice(savedProgramDraft);
  if (savedResultDraft) {
    $("sonucluBultenInput").value = savedResultDraft.text || "";
    if (savedResultDraft.date) $("resultsDateInput").value = savedResultDraft.date;
    if (savedResultDraft.city) $("resultsCityInput").value = savedResultDraft.city;
    if (savedResultDraft.image) void applySavedResultDraftImage();
  }
}
function applyLateStartupRestore(restoredState, revisionAtFallback) {
  const localChangesExist = localStateRevision !== revisionAtFallback;
  state = localChangesExist
    ? mergeAccountMemory(state, restoredState)
    : normalizeState(restoredState);
  if (localChangesExist) state.localUpdatedAt = new Date().toISOString();
  else restoreBulletinDraftInputs();
  if (state.predictions.length) lastAnalysis = latestPredictionRun(state.predictions);
  restoreLatestPredictionTarget();
  restoreStoredAnalysis();
  updateMemory();
  renderTrainingReport();
  renderCouponHistory();
  if (localChangesExist) {
    void persistStateLocally().then((saved) => {
      if (!saved) showMessage($("ogrenmeLogAlani"), "Gecikmeli hafıza birleştirildi ancak kalıcı kayıt doğrulanamadı; yedeği indirin.", "error");
    });
  }
  const appStatus = $("appStatus");
  if (appStatus) {
    appStatus.textContent = "● Yerel hafıza yüklendi";
    window.setTimeout(() => {
      if (appStatus.textContent === "● Yerel hafıza yüklendi") appStatus.textContent = "● Hazır";
    }, 5000);
  }
}
let state = normalizeState(null);
let stateDb = null;
let localStateRevision = 0;
let lastPersistedRevision = 0;
let memoryBroadcastChannel = null;
const memoryTabId = window.crypto?.randomUUID?.() || `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
let databaseMemoryVersion = null;
  let sharedAutomaticModel = null;
  let sharedModelVersion = null;
  let latestModelTrainingRun = null;
function modelRefreshRunText(run = latestModelTrainingRun) {
  if (!run) return "zamanlanmış yenileme kaydı yok";
  const status = run.metrics?.status;
  const accepted = run.accepted === true || run.metrics?.accepted === true;
  const label = status === "completed"
    ? accepted ? "tamamlandı ve doğrulamayla kabul edildi" : "tamamlandı; yeni ağırlık kabul edilmedi"
    : status === "failed" ? "başarısız" : status === "running" ? "çalışıyor" : "eski kayıt";
  const date = new Date(run.trainedAt);
  const timestamp = Number.isNaN(date.getTime()) ? "zaman bilinmiyor" : date.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });
  const version = run.modelVersion === MODEL_VERSION ? "mevcut sürüm" : "önceki sürüm";
  const eligible = Number(run.sampleCounts?.eligible);
  const eligibleText = Number.isFinite(eligible) ? ` · ${eligible} arşiv koşusu tarandı` : "";
  const reason = run.metrics?.reason ? ` · ${run.metrics.reason}` : "";
  return `${label} · ${timestamp} · ${version}${eligibleText}${reason}${run.metrics?.failureCode ? ` · ${run.metrics.failureCode}` : ""}`;
}
function sharedModelReportText() {
  const model = sharedAutomaticModel;
  if (!model) return `Ortak otomatik model raporu henüz alınmadı. Son iş: ${modelRefreshRunText()}.`;
  const report = model.report || {};
  const validation = model.lastAcceptedValidation;
  const status = validation
    ? `geçmiş yarış arşivinde ileri-tarih doğrulaması bulunan ortak model (${validation.from}–${validation.to || "—"}; sürüm eşleşiyorsa yeni analizlerde kullanılır)`
    : "henüz kabul edilmiş ileri-tarih doğrulaması yok; kişisel model/temel ağırlıklar kullanılır";
  const scores = typeof report.baselineBrier === "number" && Number.isFinite(report.baselineBrier)
    && typeof report.validationBrier === "number" && Number.isFinite(report.validationBrier)
    ? `Brier temel ${report.baselineBrier.toFixed(4)} / rapor ${report.validationBrier.toFixed(4)}`
    : "Brier doğrulaması henüz yok";
  return `Ortak model: ${model.model || "model adı yok"} · ${status} · ${Number(model.trainedRaceCount || 0).toLocaleString("tr-TR")} eğitim verili koşu · ${Number(report.trainingRaces || 0)} eğitim / ${Number(report.validationRaces || 0)} doğrulama · ${scores} · ${Object.keys(model.contextWeights || {}).length} bağlam modeli · son model güncellemesi ${model.refreshedAt || "bilinmiyor"} · son zamanlanmış iş ${modelRefreshRunText()}.`;
}
let lastAnalysis = [];
let lastFeatureCoverage = null;
let lastCoupons = {};
let lastAnalyzedBulletin = "";
let lastParsedRaces = [];
let lastPreRaceCheck = "";
let analysisReasoningCache = new Map();
let analysisReasoningSequence = 0;
let analysisTableCache = new Map();
let analysisTableSequence = 0;
let analysisRenderToken = 0;
let analysisInProgress = false;
let resultComparisonInProgress = false;
let resultsVenueTouched = false;
let deferredInstallPrompt = null;
let singleEvidenceCache = null;
let firebaseSdk = null;
let firebaseAccount = null;
let databaseSyncReady = false;
let databaseMemoryUpdatedAt = null;
let lastDatabaseSyncSucceeded = null;
  let databaseSaveTimer = null;
  let bulletinSaveTimer = null;
  let databaseSyncChain = Promise.resolve();
const $ = (id) => document.getElementById(id);
// Keep the shell inert only while the stored memory is restored. A watchdog guarantees the UI
// can never stay permanently unresponsive if startup throws before the restore completes.
const shellElement = document.querySelector(".shell");
shellElement?.setAttribute("inert", "");
window.setTimeout(() => shellElement?.removeAttribute("inert"), 4000);
const recoveryDiagnostics = [];
function recordRecoveryDiagnostic(type, detail = {}) {
  recoveryDiagnostics.push({ type, path: detail.path || null, attempts: detail.attempts || 0, status: detail.status || null, at: new Date().toISOString() });
  if (recoveryDiagnostics.length > 20) recoveryDiagnostics.shift();
}
window.RaceRobotDiagnostics = Object.freeze({ recent: () => recoveryDiagnostics.map((entry) => ({ ...entry })) });
function showRecoveryStatus(message, isError) {
  const status = $("appStatus");
  if (!status) return;
  window.clearTimeout(showRecoveryStatus.timer);
  status.textContent = message;
  status.classList.toggle("error", isError);
  status.title = isError ? "Geçici servis sorunu. Yerel analiz ve kayıtlar kullanılabilir; sonra yeniden deneyin." : "";
  showRecoveryStatus.timer = window.setTimeout(() => {
    if (status.textContent !== message) return;
    status.textContent = isError ? "● Yerel mod" : "● Hazır";
    status.classList.remove("error");
    status.title = isError ? "Çevrimdışı özellikler kullanılabilir; bağlantı gelince yeniden denenecek." : "";
  }, isError ? 8000 : 5000);
}
window.addEventListener("racerobot:recovery-succeeded", (event) => {
  recordRecoveryDiagnostic("recovered", event.detail);
  showRecoveryStatus("● Bağlantı toparlandı", false);
});
window.addEventListener("racerobot:recovery-failed", (event) => {
  recordRecoveryDiagnostic("recovery-exhausted", event.detail);
  const path = String(event.detail?.path || "");
  const optionalArchive = /^\/api\/(?:race-history|history|backtest|shadow-signals|model-memory)(?:\/|$)/.test(path);
  if (optionalArchive) {
    showRecoveryStatus("● Arşiv servisi geçici olarak kullanılamıyor; yerel analiz çalışır", false);
    return;
  }
  showRecoveryStatus("● Servis geçici olarak kullanılamıyor", true);
});
window.addEventListener("error", () => recordRecoveryDiagnostic("runtime-error"));
window.addEventListener("unhandledrejection", () => recordRecoveryDiagnostic("unhandled-rejection"));
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const MEMORY_WRITE_SLOW_NOTICE_MS = 8000;
// A slow IndexedDB write is not a failure. Only a transaction that is still open after this
// watchdog is aborted and reported; the old 45 s deadline rejected legitimate large memories.
const MEMORY_WRITE_GIVE_UP_MS = 180000;
const MEMORY_WRITE_COALESCE_MS = 120;
let lastLocalWriteToken = null;
let localWriteTimer = null;
let localWriteDirty = false;
let localWriteInFlight = null;
let localWriteFlushRequested = false;
let localWriteWaiters = [];
const isArchiveOutcome = (item) => /^(tjk|arc):/.test(String(item?.sourceKey || ""));
function compactStateForStorage(nextState) {
  return window.RaceMemoryCompact?.compactStateForStorage
    ? window.RaceMemoryCompact.compactStateForStorage(nextState)
    : nextState;
}
// One user action can request several saves (archive record, draft removal, outcome, final
// state). Coalescing keeps one full-memory write in flight and folds the rest into a single
// follow-up write with the newest state instead of writing the whole memory four times.
function persistStateLocally(options = {}) {
  return new Promise((resolve) => {
    localWriteWaiters.push({ resolve, refreshViews: options.refreshViews === true });
    localWriteDirty = true;
    if (!localWriteInFlight && !localWriteTimer) {
      localWriteTimer = window.setTimeout(runLocalWrite, MEMORY_WRITE_COALESCE_MS);
    }
  });
}
function runLocalWrite() {
  localWriteTimer = null;
  if (localWriteInFlight || !localWriteDirty) return;
  localWriteDirty = false;
  const waiters = localWriteWaiters;
  localWriteWaiters = [];
  const refreshViews = waiters.some((waiter) => waiter.refreshViews);
  localWriteInFlight = writeLocalState({ refreshViews }).catch(() => false);
  localWriteInFlight.then((saved) => {
    localWriteInFlight = null;
    waiters.forEach((waiter) => waiter.resolve(saved));
    if (!localWriteDirty || localWriteTimer) return;
    if (localWriteFlushRequested) {
      localWriteFlushRequested = false;
      runLocalWrite();
    } else {
      localWriteTimer = window.setTimeout(runLocalWrite, MEMORY_WRITE_COALESCE_MS);
    }
  });
}
function flushLocalWrite() {
  localWriteFlushRequested = true;
  if (localWriteTimer) {
    window.clearTimeout(localWriteTimer);
    localWriteTimer = null;
  }
  runLocalWrite();
}
function writeLocalState({ refreshViews = true } = {}) {
  if (stateDb) {
    return new Promise((resolve) => {
      let settled = false;
      let mergedState = null;
      let wroteOwnRevisionOnly = true;
      let transactionRef = null;
      const token = `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const revisionAtWrite = localStateRevision;
      let slowNoticeId = null;
      let giveUpId = null;
      const clearTimers = () => {
        window.clearTimeout(slowNoticeId);
        window.clearTimeout(giveUpId);
      };
      const finish = (saved) => {
        if (settled) return;
        settled = true;
        clearTimers();
        if (saved && mergedState) {
          // Assigning the merged state is enough to know whether another tab contributed:
          // the merge only ran when the stored copy was not our own last write.
          const storedOutcomes = Array.isArray(mergedState.outcomes) ? mergedState.outcomes : [];
          const ephemeralOutcomes = Array.isArray(state.outcomes) ? state.outcomes.filter(isArchiveOutcome) : [];
          const resolved = revisionAtWrite === localStateRevision
            ? mergedState
            : mergeAccountMemory(state, mergedState);
          // The stored memory never contains the official archive projection; keep this
          // session's copy so the comparison panels do not lose it after a save.
          state = { ...resolved, outcomes: [...storedOutcomes.filter((item) => !isArchiveOutcome(item)), ...ephemeralOutcomes] };
          lastPersistedRevision = revisionAtWrite;
          if (refreshViews && !wroteOwnRevisionOnly) refreshMemoryViews();
          memoryBroadcastChannel?.postMessage({ type: "memory-updated", source: memoryTabId });
        }
        resolve(saved);
      };
      slowNoticeId = window.setTimeout(() => {
        if (!settled) showMessage($("ogrenmeLogAlani"), "Tarayıcı hafızası yavaş yazıyor; kayıt sürüyor ve korunuyor, sayfayı kapatmayın.", "warning");
      }, MEMORY_WRITE_SLOW_NOTICE_MS);
      giveUpId = window.setTimeout(() => {
        if (settled) return;
        try { transactionRef?.abort(); } catch { /* The abort handler reports the failure. */ }
        finish(false);
      }, MEMORY_WRITE_GIVE_UP_MS);
      try {
        const transaction = stateDb.transaction("app", "readwrite");
        transactionRef = transaction;
        const store = transaction.objectStore("app");
        const currentRequest = store.get("current");
        currentRequest.onsuccess = () => {
          // IndexedDB clones the value on put, so the extra JSON round trip only blocked the
          // main thread for large memories (pasted result texts and stored images).
          const outgoingState = normalizeState(compactStateForStorage(state));
          const storedRecord = currentRequest.result;
          const storedState = storedRecord?.value;
          wroteOwnRevisionOnly = !storedState || storedRecord?.token === lastLocalWriteToken;
          mergedState = wroteOwnRevisionOnly ? outgoingState : mergeAccountMemory(outgoingState, normalizeState(storedState));
          // A copy written before v147 still holds the archive projection; the merge would put
          // it back, so the stored value is filtered again after merging.
          mergedState = { ...mergedState, outcomes: (Array.isArray(mergedState.outcomes) ? mergedState.outcomes : []).filter((item) => !isArchiveOutcome(item)) };
          store.put({ id: "current", value: mergedState, token });
        };
        currentRequest.onerror = () => transaction.abort();
        transaction.oncomplete = () => {
          lastLocalWriteToken = token;
          finish(true);
        };
        transaction.onabort = transaction.onerror = () => {
          showMessage($("ogrenmeLogAlani"), "Tarayıcı hafızasına yazılamadı; kayıt bu sekmede korunuyor. Yedeği indirip saklayın.", "error");
          finish(false);
        };
      } catch {
        showMessage($("ogrenmeLogAlani"), "Tarayıcı hafızasına erişilemiyor. Yedeği indirin.", "error");
        finish(false);
      }
    });
  }
  const writeLegacyState = () => {
    try {
      const persistedState = loadLegacyState();
      state = mergeAccountMemory(state, persistedState);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(compactStateForStorage(state)));
      lastPersistedRevision = localStateRevision;
      memoryBroadcastChannel?.postMessage({ type: "memory-updated", source: memoryTabId });
      return true;
    } catch {
      showMessage($("ogrenmeLogAlani"), "Tarayıcı depolaması dolu veya kullanılamıyor. Yedeği indirip saklayın.", "error");
      return false;
    }
  };
  if (navigator.locks?.request) {
    return navigator.locks.request("race-robot-memory-write", writeLegacyState).catch(() => false);
  }
  return Promise.resolve(writeLegacyState());
}
function setFirebaseStatus(message, isError = false) {
  const status = $("firebaseMemoryStatus");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("error", isError);
}
function mergeMemoryRecords(remoteRecords, localRecords, keyOf) {
  return window.RaceMemoryMerge.mergeMemoryRecords(remoteRecords, localRecords, keyOf);
}
// The draft is already in memory, but a tab closed inside the 120 ms coalescing window must
// still try to persist it.
window.addEventListener("pagehide", () => flushLocalWrite());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushLocalWrite();
});
function mergePredictionHistory(existing, incoming) {
  return window.RaceLearningEvaluation.mergePredictions(existing, incoming);
}
function mergeAccountMemory(localState, remoteState) {
  const localTime = Date.parse(localState.localUpdatedAt || "") || 0;
  const remoteTime = Date.parse(remoteState.localUpdatedAt || "") || 0;
  const latest = remoteTime > localTime ? remoteState : localState;
  const localBulletins = localState.bulletins || [];
  const localDraftIds = new Set(localBulletins.filter((item) => item.status === "draft").map((item) => item.id));
  const mergedBulletins = mergeMemoryRecords(
    (remoteState.bulletins || []).filter((item) => item.status !== "draft"),
    localBulletins,
    (item) => item.id || JSON.stringify(item)
  ).filter((item) => item.status !== "draft" || localDraftIds.has(item.id));
  return normalizeState({
    ...latest,
    predictions: mergePredictionHistory(remoteState.predictions, localState.predictions),
    outcomes: mergeMemoryRecords(remoteState.outcomes, localState.outcomes, (item) => item.sourceKey || `${String(item.at || "").slice(0, 10)}:${item.city || ""}:${item.raceNo}:${item.winner}`),
    coupons: mergeMemoryRecords(remoteState.coupons, localState.coupons, (item) => item.id || JSON.stringify(item)),
    bulletins: mergedBulletins,
    memoryNotes: mergeMemoryRecords(remoteState.memoryNotes, localState.memoryNotes, (item) => item.id || JSON.stringify(item))
  });
}
function readPersistedState() {
  if (!stateDb) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = stateDb.transaction("app", "readonly").objectStore("app").get("current");
      request.onsuccess = () => resolve(request.result?.value ? normalizeState(request.result.value) : null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
function refreshMemoryViews() {
  if (state.predictions.length) lastAnalysis = latestPredictionRun(state.predictions);
  restoreLatestPredictionTarget();
  restoreStoredAnalysis();
  updateMemory();
  renderTrainingReport();
}
function initializeMemoryBroadcastChannel() {
  if (!("BroadcastChannel" in window)) return;
  memoryBroadcastChannel = new BroadcastChannel("race-robot-memory-v1");
  memoryBroadcastChannel.addEventListener("message", async ({ data }) => {
    if (data?.type !== "memory-updated" || data.source === memoryTabId) return;
    const revisionAtRead = localStateRevision;
    const storedState = await readPersistedState();
    if (!storedState) return;
    const hadPendingLocalChanges = revisionAtRead !== lastPersistedRevision;
    const previousState = JSON.stringify(state);
    state = mergeAccountMemory(state, storedState);
    if (previousState === JSON.stringify(state)) return;
    localStateRevision += 1;
    if (hadPendingLocalChanges) void saveState();
    else {
      lastPersistedRevision = localStateRevision;
      restoreBulletinDraftInputs();
    }
    renderDraftConflictNotice(state.bulletins.find((item) => item.id === "draft-program"));
    refreshMemoryViews();
  });
  window.addEventListener("storage", (event) => {
    if (stateDb || event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      const incoming = normalizeState(JSON.parse(event.newValue));
      state = mergeAccountMemory(state, incoming);
      refreshMemoryViews();
    } catch { /* Ignore malformed data from another tab and keep this tab's state. */ }
  });
}
function queueDatabaseMemorySync(immediate = false) {
  if (!firebaseAccount || !databaseSyncReady || !firebaseSdk) return Promise.resolve(null);
  clearTimeout(databaseSaveTimer);
  const account = firebaseAccount;
  let snapshot = JSON.parse(JSON.stringify(state));
  let resolveSync;
  const completion = new Promise((resolve) => { resolveSync = resolve; });
  const sync = () => {
    databaseSyncChain = databaseSyncChain.then(async () => {
      if (!databaseSyncReady || firebaseAccount?.uid !== account.uid || snapshot.localUpdatedAt !== state.localUpdatedAt) return false;
      let cloudSnapshot = await prepareMemoryImagesForDatabase(snapshot, account);
      if (firebaseAccount?.uid !== account.uid || snapshot.localUpdatedAt !== state.localUpdatedAt) return false;
      state = { ...state, bulletins: cloudSnapshot.bulletins };
      if (!(await persistStateLocally())) throw new Error("Yerel hafıza yazılamadı; bulut eşitlemesi durduruldu.");
      snapshot = JSON.parse(JSON.stringify(state));
      cloudSnapshot = await prepareMemoryImagesForDatabase(snapshot, account);
      let expectedUpdatedAt = databaseMemoryUpdatedAt;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (!databaseSyncReady || firebaseAccount?.uid !== account.uid || snapshot.localUpdatedAt !== state.localUpdatedAt) return false;
        try {
          const updatedAt = await firebaseSdk.saveMemory(account, cloudSnapshot, expectedUpdatedAt);
          if (firebaseAccount?.uid !== account.uid) return false;
          databaseMemoryUpdatedAt = updatedAt;
          lastDatabaseSyncSucceeded = true;
          setFirebaseStatus(`Hafıza Neon veritabanı ve bu cihazla eşitlendi: ${account.email || account.uid}`);
          return true;
        } catch (error) {
          if (error?.status !== 409 || !error.payload) throw error;
          expectedUpdatedAt = error.payload.updatedAt || null;
          databaseMemoryUpdatedAt = expectedUpdatedAt;
          const remoteMemory = normalizeState(error.payload.memory);
          const mergedSnapshot = mergeAccountMemory(cloudSnapshot, remoteMemory);
          state = mergeAccountMemory(state, mergedSnapshot);
          const previousTimestamp = Date.parse(state.localUpdatedAt || "") || 0;
          state.localUpdatedAt = new Date(Math.max(Date.now(), previousTimestamp + 1)).toISOString();
          localStateRevision += 1;
          if (!(await persistStateLocally())) throw new Error("Çakışan kayıtlar birleştirildi ancak cihaz hafızasına yazılamadı.");
          refreshMemoryViews();
          snapshot = JSON.parse(JSON.stringify(state));
          cloudSnapshot = await prepareMemoryImagesForDatabase(snapshot, account);
          state = { ...state, bulletins: cloudSnapshot.bulletins };
          if (!(await persistStateLocally())) throw new Error("Birleştirilen kayıt cihaz hafızasına yazılamadı.");
          snapshot = JSON.parse(JSON.stringify(state));
          if (attempt === 2) throw new Error("Diğer sekmede kayıt sürerken eşitleme tamamlanamadı; birleştirilmiş veriler bu cihazda korundu.");
        }
      }
      return false;
    }).catch((error) => {
      lastDatabaseSyncSucceeded = false;
      setFirebaseStatus(error?.message || "Neon eşitlemesi başarısız. Bu cihazdaki kayıt korunuyor; bağlantıyı kontrol edin.", true);
      return false;
    });
    databaseSyncChain.then(resolveSync);
  };
  if (immediate) sync();
  else databaseSaveTimer = window.setTimeout(sync, 900);
  return completion;
}
function firebasePasswordAuthMessage(error) {
  const code = error?.code || "";
  if (code === "auth/weak-password") return "Şifre en az 6 karakter olmalıdır.";
  if (code === "auth/email-already-in-use") return "Bu e-posta zaten kayıtlı; şifreyle giriş yapın.";
  if (code === "auth/invalid-email") return "Geçerli bir e-posta adresi girin.";
  if (code === "auth/missing-password") return "Şifre girin.";
  if (code === "auth/too-many-requests") return "Çok fazla deneme yapıldı; biraz sonra tekrar deneyin.";
  if (code === "auth/operation-not-allowed") return "E-posta/şifre girişi Firebase’de etkin değil.";
  if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found"].includes(code)) return "E-posta veya şifre hatalı.";
  return `Giriş tamamlanamadı (${code || "bilinmeyen-hata"}).`;
}

async function initializeFirebaseMemory() {
  const api = await window.RaceRobotFirebaseReady;
  if (!api?.ok) {
    setFirebaseStatus("Hesap servisine şu an ulaşılamıyor. Yerel analiz ve kayıtlar çalışmaya devam ediyor.", true);
    return;
  }
  firebaseSdk = api;
  const authForm = $("firebaseAuthForm");
  const emailInput = $("firebaseEmail");
  const submitButton = authForm?.querySelector('button[type="submit"]');
  const emailLinkInUrl = api.isEmailSignInLink(window.location.href);
  const savedEmail = window.sessionStorage.getItem("firebaseEmailForSignIn") || "";
  if (savedEmail) emailInput.value = savedEmail;
  if (emailLinkInUrl) submitButton.textContent = "Giriş bağlantısını doğrula";
  authForm?.querySelectorAll("input, button").forEach((element) => { element.disabled = false; });
  authForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = emailInput.value.trim();
    try {
      if (api.isEmailSignInLink(window.location.href)) {
        await api.completeEmailSignIn(email, window.location.href);
        window.sessionStorage.removeItem("firebaseEmailForSignIn");
        window.history.replaceState({}, document.title, window.location.pathname);
        setFirebaseStatus("Giriş başarılı; hafızanız otomatik eşitleniyor…");
      } else {
        await api.sendEmailSignInLink(email, `${window.location.origin}${window.location.pathname}`);
        window.sessionStorage.setItem("firebaseEmailForSignIn", email);
        setFirebaseStatus("E-posta kutunuzu kontrol edin. Bağlantıyı açınca giriş ve eşitleme otomatik tamamlanır.");
      }
    } catch {
      setFirebaseStatus("Giriş bağlantısı gönderilemedi veya doğrulanamadı. E-postayı ve Firebase e-posta bağlantısı ayarını kontrol edin.", true);
    }
  });

  const passwordInput = $("firebasePassword");
  async function handlePasswordAuth(mode) {
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (!email || !password) {
      setFirebaseStatus("E-posta ve şifre girin.", true);
      return;
    }
    const signInButton = $("firebasePasswordSignIn");
    const signUpButton = $("firebasePasswordSignUp");
    const buttons = [signInButton, signUpButton].filter(Boolean);
    buttons.forEach((button) => { button.disabled = true; });
    setFirebaseStatus(mode === "signIn" ? "Şifreyle giriş yapılıyor…" : "Hesap oluşturuluyor…");
    try {
      if (mode === "signIn") await api.signInWithPassword(email, password);
      else await api.createUserWithPassword(email, password);
      setFirebaseStatus(mode === "signIn" ? "Giriş yapıldı; hafızanız eşitleniyor…" : "Hesap oluşturuldu; hafızanız eşitleniyor…");
    } catch (error) {
      setFirebaseStatus(firebasePasswordAuthMessage(error), true);
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  }
  $("firebasePasswordSignIn")?.addEventListener("click", () => handlePasswordAuth("signIn"));
  $("firebasePasswordSignUp")?.addEventListener("click", () => handlePasswordAuth("signUp"));

  $("firebaseSignOutButton")?.addEventListener("click", async () => {
    if (!firebaseAccount || !databaseSyncReady) return;
    try {
      if (!(await queueDatabaseMemorySync(true))) throw new Error("Son eşitleme tamamlanmadı.");
      await api.signOut();
      firebaseAccount = null;
      databaseSyncReady = false;
      databaseMemoryUpdatedAt = null;
      state = normalizeState(null);
      lastAnalysis = [];
      persistStateLocally();
      window.location.reload();
    } catch {
      setFirebaseStatus("Son eşitleme tamamlanmadı; veri kaybını önlemek için oturum açık bırakıldı.", true);
    }
  });
  api.onAuthStateChanged(async (user) => {
    if (user) localStateRevision += 1;
    firebaseAccount = user || null;
    databaseSyncReady = false;
    databaseMemoryUpdatedAt = null;
    $("firebaseSignOutButton").hidden = !user;
    $("firebaseAuthForm").hidden = Boolean(user) && !(emailLinkInUrl && !savedEmail);
    if (!user) {
      if (emailLinkInUrl && !savedEmail) {
        setFirebaseStatus("Bağlantıyı açtığınız e-posta adresini girip doğrulama düğmesine basın.");
      } else if (emailLinkInUrl) {
        setFirebaseStatus("E-posta bağlantısı doğrulanıyor…");
      } else {
        setFirebaseStatus("Google, e-posta bağlantısı veya e-posta/şifre ile giriş yapınca kişisel hafızanız Neon veritabanına otomatik eşitlenir.");
      }
      return;
    }
    setFirebaseStatus("Neon kişisel hafızası okunuyor…");
    try {
      const loadedMemory = await api.loadMemory(user);
      if (firebaseAccount?.uid !== user.uid) return;
      databaseMemoryUpdatedAt = loadedMemory.updatedAt || null;
      const remoteMemory = loadedMemory.memory;
      const localMemory = state.firebaseOwnerUid && state.firebaseOwnerUid !== user.uid ? normalizeState(null) : state;
      singleEvidenceCache = null;
      state = remoteMemory ? mergeAccountMemory(localMemory, remoteMemory) : normalizeState(localMemory);
      state.firebaseOwnerUid = user.uid;
      state.localUpdatedAt = new Date().toISOString();
      if (state.predictions?.length) lastAnalysis = latestPredictionRun(state.predictions);
      restoreLatestPredictionTarget();
      persistStateLocally();
      updateMemory();
      databaseSyncReady = true;
      const cloudMemory = await prepareMemoryImagesForDatabase(JSON.parse(JSON.stringify(state)), user);
      state = { ...state, bulletins: cloudMemory.bulletins };
      await persistStateLocally();
      if (!(await queueDatabaseMemorySync(true))) throw new Error("İlk Neon eşitlemesi tamamlanamadı; cihaz kayıtları korundu.");
      try {
        const savedRaces = state.bulletins
          .filter((bulletin) => bulletin.kind === "program" && bulletin.status === "saved" && bulletin.analysisStatus === "complete")
          .flatMap((bulletin) => window.RaceParser.parseRaces(bulletin.text));
        const queuedAncestors = await queueUnknownPedigreeNames(savedRaces);
        if (queuedAncestors) setFirebaseStatus(`${queuedAncestors} bilinmeyen aygır/anne-babası adı kişisel hafızaya eklendi.`);
      } catch {
        setFirebaseStatus("Hafıza eşitlendi ancak bilinmeyen pedigri adları kuyruğa eklenemedi.", true);
      }
      applySavedResultDraftImage();
      setFirebaseStatus(`Kişisel analiz hafızası Neon veritabanında hesabınızla eşitlendi: ${user.email || user.uid}`);
    } catch {
      databaseSyncReady = false;
      setFirebaseStatus("Neon verisi okunamadı. Bu cihazdaki kayıtlar korundu; bağlantı açılınca yeniden eşitleyin.", true);
    }
  });
  if (emailLinkInUrl && savedEmail) {
    api.completeEmailSignIn(savedEmail, window.location.href).then(() => {
      window.sessionStorage.removeItem("firebaseEmailForSignIn");
      window.history.replaceState({}, document.title, window.location.pathname);
    }).catch(() => {
      setFirebaseStatus("Bağlantı doğrulanamadı. E-posta adresinizi girip yeniden deneyin.", true);
    });
  }
}
async function saveState({ updateViews = true } = {}) {
  localStateRevision += 1;
  singleEvidenceCache = null;
  state.localUpdatedAt = new Date().toISOString();
  lastDatabaseSyncSucceeded = null;
  const localSaved = await persistStateLocally({ refreshViews: false });
  if (!localSaved) return false;
  if (updateViews) refreshMemoryViews();
  if (firebaseAccount && databaseSyncReady) void queueDatabaseMemorySync(true);
  return true;
}
function imageForMemory(image) {
  if (!image) return image;
  const { dataUrl, ...metadata } = image;
  return metadata.pathname ? metadata : image;
}
async function uploadResultImage(image, user = firebaseAccount) {
  if (!image?.dataUrl || !user || !firebaseSdk) return image;
  const controller = new AbortController();
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = window.setTimeout(() => {
      controller.abort();
      reject(new Error("Görsel eşitlemesi zaman aşımına uğradı; yerel kopya korundu."));
    }, 12000);
  });
  const upload = (async () => {
    const idToken = await firebaseSdk.getIdToken();
    if (!idToken) throw new Error("Firebase oturumu doğrulanamadı.");
    if (controller.signal.aborted) throw new Error("Görsel eşitlemesi zaman aşımına uğradı; yerel kopya korundu.");
    const response = await fetch("/api/result-image", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ image: image.dataUrl })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.pathname) throw new Error(result.error || "Görsel Blob hafızasına yüklenemedi.");
    return { name: image.name || "sonuc.jpg", type: "image/jpeg", savedAt: image.savedAt || new Date().toISOString(), pathname: result.pathname };
  })();
  try {
    return await Promise.race([upload, timeout]);
  } finally {
    window.clearTimeout(timeoutId);
  }
}
async function prepareMemoryImagesForDatabase(memory, user) {
  const bulletins = [];
  for (const bulletin of memory.bulletins || []) {
    if (!bulletin.image?.dataUrl) {
      bulletins.push(bulletin);
      continue;
    }
    try {
      bulletins.push({ ...bulletin, image: await uploadResultImage(bulletin.image, user) });
    } catch {
      bulletins.push(bulletin);
    }
  }
  return window.RaceMemoryCompact.cloudMemory({ ...memory, bulletins });
}
async function loadResultImageData(image) {
  if (image?.dataUrl) return image.dataUrl;
  if (!image?.pathname || !firebaseSdk) return "";
  const idToken = await firebaseSdk.getIdToken();
  if (!idToken) return "";
  const response = await window.RaceRobotRecovery.createRecoveryFetch()(`/api/result-image?pathname=${encodeURIComponent(image.pathname)}`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (!response.ok) throw new Error("Kaydedilmiş görsele erişilemedi.");
  const blob = await response.blob();
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Kaydedilmiş görsel okunamadı."));
    reader.readAsDataURL(blob);
  });
}
async function applySavedResultDraftImage() {
  const savedImage = state.bulletins.find((item) => item.id === "draft-result")?.image;
  if (!savedImage) return;
  try {
    const dataUrl = await loadResultImageData(savedImage);
    if (!dataUrl) return;
    storedResultImage = { ...savedImage, dataUrl };
    $("resultsImagePreview").src = dataUrl;
    $("resultsImagePreview").hidden = false;
    $("readResultsImageButton").disabled = false;
    setResultImageStatus("Kaydedilmiş fotoğraf hafızadan yüklendi; OCR’ı yeniden çalıştırabilirsiniz.");
  } catch (error) {
    setResultImageStatus(error.message || "Kaydedilmiş fotoğraf yüklenemedi.", true);
  }
}
function resultsContextKey(date, city) {
  return `${date}|${normalize(city || "")}`;
}
function renderResultsContextOptions(selectedDate = $("resultsDateInput")?.value, selectedCity = $("resultsCityInput")?.value, prefill = true, preferDraft = true) {
  const select = $("resultsContextInput");
  if (!select) return;
  const contexts = new Map();
  for (const prediction of state.predictions) {
    if (!prediction.date || !prediction.city) continue;
    const key = resultsContextKey(prediction.date, prediction.city);
    const context = contexts.get(key) || { date: prediction.date, city: prediction.city, races: new Set(), latestAt: "", hasPrediction: false, hasProgram: false };
    if (prediction.no !== undefined) context.races.add(Number(prediction.no));
    context.hasPrediction = true;
    if (String(prediction.predictionCreatedAt || "") > context.latestAt) context.latestAt = String(prediction.predictionCreatedAt || "");
    contexts.set(key, context);
  }
  for (const bulletin of state.bulletins) {
    if (bulletin.kind !== "program" || bulletin.status !== "saved" || bulletin.analysisStatus !== "complete" || !bulletin.date || !bulletin.city) continue;
    const key = resultsContextKey(bulletin.date, bulletin.city);
    const context = contexts.get(key) || { date: bulletin.date, city: bulletin.city, races: new Set(), latestAt: "", hasPrediction: false, hasProgram: false };
    // This select is rebuilt after every result save; reparsing each saved program bulletin
    // here froze the result screen once a month of bulletins existed.
    const cachedRaces = window.PersonalRaceArchive?.parseBulletinCached
      ? window.PersonalRaceArchive.parseBulletinCached(bulletin, (text) => window.RaceParser.parseRaces(text))
      : window.RaceParser.parseRaces(bulletin.text);
    for (const race of cachedRaces) context.races.add(Number(race.no));
    context.hasProgram = true;
    if (String(bulletin.savedAt || "") > context.latestAt) context.latestAt = String(bulletin.savedAt || "");
    contexts.set(key, context);
  }
  const sortedContexts = [...contexts.entries()].sort((a, b) => b[1].date.localeCompare(a[1].date) || b[1].latestAt.localeCompare(a[1].latestAt));
  const selectedKey = selectedDate && selectedCity ? resultsContextKey(selectedDate, selectedCity) : "";
  const draftVenue = resultVenueFromText($("sonucluBultenInput")?.value || "");
  const draftCity = draftVenue.city;
  const draftKey = draftCity ? resultsContextKey(draftVenue.date || selectedDate || "", draftCity) : "";
  const draftForeign = Boolean(draftVenue.countryCode && draftVenue.countryCode.toLocaleUpperCase("tr-TR") !== "TR");
  const useDraftVenue = preferDraft && Boolean(draftKey) && selectedKey !== draftKey;
  const distrustSelected = preferDraft && draftForeign && !draftKey && !resultsVenueTouched;
  select.replaceChildren();
  const option = (key, label, date = "", city = "") => {
    const element = document.createElement("option");
    element.value = key;
    element.textContent = label;
    element.dataset.date = date;
    element.dataset.city = city;
    return element;
  };
  if (distrustSelected) select.append(option("", "Hipodrom bültenden algılanamadı · seçin", "", ""));
  if (selectedKey && !contexts.has(selectedKey)) {
    const dateLabel = new Date(`${selectedDate}T00:00:00`).toLocaleDateString("tr-TR");
    select.append(option(selectedKey, `${selectedCity} · ${dateLabel} · eşleşen arşiv kaydı yok`, selectedDate, selectedCity));
  }
  if (draftKey && !contexts.has(draftKey) && draftKey !== selectedKey) {
    const dateLabel = draftVenue.date ? new Date(`${draftVenue.date}T00:00:00`).toLocaleDateString("tr-TR") : "tarih bültende yok";
    select.append(option(draftKey, `${draftCity} · ${dateLabel} · bültenden algılandı`, draftVenue.date || selectedDate || "", draftCity));
  }
  if (!sortedContexts.length && !selectedKey && !draftKey) {
    select.append(option("", "Henüz kayıtlı bülten veya analiz yok"));
  }
  for (const [key, context] of sortedContexts) {
    const dateLabel = new Date(`${context.date}T00:00:00`).toLocaleDateString("tr-TR");
    const raceCount = context.races.size;
    const sourceLabel = context.hasPrediction && context.hasProgram ? " · tahmin + bülten" : context.hasProgram ? " · bülten arşivi" : " · tahmin arşivi";
    select.append(option(key, `${context.city} · ${dateLabel}${raceCount ? ` · ${raceCount} koşu` : ""}${sourceLabel}`, context.date, context.city));
  }
  if (useDraftVenue) {
    select.value = draftKey;
    if (prefill) {
      if (draftVenue.date) $("resultsDateInput").value = draftVenue.date;
      $("resultsCityInput").value = draftCity;
    }
  } else if (distrustSelected) {
    select.value = "";
    if (prefill) $("resultsCityInput").value = "";
  } else if (selectedKey) select.value = selectedKey;
  else if (sortedContexts.length && !draftForeign) {
    const fallback = sortedContexts.find(([, context]) => context.date === selectedDate) || sortedContexts[0];
    select.value = fallback[0];
    if (prefill) {
      $("resultsDateInput").value = fallback[1].date;
      $("resultsCityInput").value = fallback[1].city;
    }
  }
  const selected = select.selectedOptions[0];
  const archiveButton = $("loadArchivedResultsButton");
  const contextHelp = $("resultsContextHelp");
  if (archiveButton) archiveButton.disabled = !selected?.dataset.date || !selected?.dataset.city;
  if (contextHelp) contextHelp.textContent = sortedContexts.length
    ? "Tarih ve hipodromu tahmin arşivinden veya kaydedilmiş normal bültenden seçin; sonuç yanlış gün ya da şehirle eşleştirilmez."
    : "Bu cihazda tahmin veya analiz edilmiş normal bülten kaydı yok. Başka cihazdaki hafıza için aynı hesapla giriş yapın veya yedeği yükleyin.";
}
function formatArchivedResults(races) {
  return races.map((race) => {
    if (window.RaceArchiveNumbering?.suspected(race)) return "";
    const rows = (Array.isArray(race.results?.runners) ? race.results.runners : []).map((runner) => {
      const number = Number(runner.horseNumber ?? runner.no);
      const place = Number(runner.finishPosition);
      const name = String(runner.name || "").replace(/[\t\r\n]+/g, " ").trim();
      if (!Number.isSafeInteger(number) || number < 1 || !Number.isSafeInteger(place) || place < 1 || !name) return "";
      return `${number}\t${name}\t${place}`;
    }).filter(Boolean);
    if (!rows.length) return "";
    const raceNo = Number(race.race_no ?? race.raceNo);
    if (!Number.isSafeInteger(raceNo) || raceNo < 1) return "";
    return `${raceNo}. Koşu arşiv sonucu\nAt No\tAt Adı\tSıra\n${rows.join("\n")}`;
  }).filter(Boolean).join("\n\n");
}
async function loadArchivedResults() {
  const button = $("loadArchivedResultsButton");
  const status = $("archivedResultsStatus");
  const date = $("resultsDateInput").value;
  const city = $("resultsCityInput").value.trim();
  if (!date || !city) {
    status.textContent = "Önce kayıtlı bir analiz seçin.";
    return;
  }
  button.disabled = true;
  status.textContent = "Kayıtlı arşivdeki sonuçlar aranıyor…";
  try {
    const query = new URLSearchParams({ date, city, compact: "1" });
    const response = await window.RaceRobotRecovery.createRecoveryFetch()(`/api/race-history?${query}`, { headers: { Accept: "application/json" }, cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Kayıtlı arşiv okunamadı.");
    const races = Array.isArray(data) ? data : [];
    const suspectedRaces = races.filter((race) => window.RaceArchiveNumbering?.suspected(race));
    const usableRaces = races.filter((race) => !window.RaceArchiveNumbering?.suspected(race));
    const resultText = formatArchivedResults(usableRaces);
    if (!resultText) {
      status.textContent = suspectedRaces.length
        ? `${suspectedRaces.length} koşu şüpheli at numarası nedeniyle yüklenmedi; arşivi yeniden içe aktarın.`
        : `${city} · ${new Date(`${date}T00:00:00`).toLocaleDateString("tr-TR")} için kayıtlı arşiv sonucu bulunamadı. Sonuç tablosunu kendiniz yapıştırabilir veya fotoğrafını yükleyebilirsiniz.`;
      return;
    }
    $("sonucluBultenInput").value = resultText;
    saveBulletinDraft("result", { text: resultText, date, city });
    const raceCount = usableRaces.filter((race) => Array.isArray(race.results?.runners) && race.results.runners.length > 0).length;
    const suspectedNote = suspectedRaces.length
      ? ` ${suspectedRaces.length} koşu şüpheli at numarası nedeniyle yüklenmedi; arşivi yeniden içe aktarın.`
      : "";
    status.textContent = `${raceCount} koşu sonucu mevcut arşivden yüklendi; tahminlerle karşılaştırmak için hafızaya alın.${suspectedNote}`;
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : "Kayıtlı arşiv okunamadı.";
  } finally {
    button.disabled = false;
  }
}
function restoreLatestPredictionTarget() {
  const resultDraft = state.bulletins.find((item) => item.id === "draft-result");
  const latestPrediction = [...state.predictions].sort((a, b) => `${a.date || ""}${a.predictionCreatedAt || ""}`.localeCompare(`${b.date || ""}${b.predictionCreatedAt || ""}`)).at(-1);
  if (!latestPrediction?.date || resultDraft?.text) {
    renderResultsContextOptions();
    return;
  }
  if (resultDraft?.date && resultDraft.date >= latestPrediction.date) {
    renderResultsContextOptions();
    return;
  }
  const latestHasResult = state.bulletins.some((item) => item.kind === "result" && item.status === "saved"
    && item.date === latestPrediction.date && normalize(item.city || "") === normalize(latestPrediction.city || ""));
  if (latestHasResult) {
    const keepEmpty = !$("sonucluBultenInput")?.value.trim();
    if (keepEmpty) {
      $("resultsDateInput").value = "";
      $("resultsCityInput").value = "";
    }
    renderResultsContextOptions(undefined, undefined, !keepEmpty);
    return;
  }
  $("resultsDateInput").value = latestPrediction.date;
  $("resultsCityInput").value = latestPrediction.city || "";
  renderResultsContextOptions();
}
function latestPredictionRun(predictions) {
  const items = Array.isArray(predictions) ? predictions : [];
  if (!items.length) return [];
  const latest = [...items].sort((a, b) => `${a.date || ""}${a.predictionCreatedAt || ""}`.localeCompare(`${b.date || ""}${b.predictionCreatedAt || ""}`)).at(-1);
  return items.filter((item) => latest.runId
    ? item.runId === latest.runId
    : item.date === latest.date && normalize(item.city || "") === normalize(latest.city || ""));
}
function restoreStoredAnalysis() {
  // A background memory refresh must not replace or cancel the analysis the user just started.
  if (analysisInProgress) return;
  const latestPrediction = [...state.predictions].sort((a, b) => `${a.date || ""}${a.predictionCreatedAt || ""}`.localeCompare(`${b.date || ""}${b.predictionCreatedAt || ""}`)).at(-1);
  if (!latestPrediction) return;

  const archivedBulletin = state.bulletins
    .filter((item) => item.kind === "program" && item.status === "saved" && item.text
      && item.date === latestPrediction.date && normalize(item.city || "") === normalize(latestPrediction.city || ""))
    .sort((a, b) => String(b.analyzedAt || b.savedAt || "").localeCompare(String(a.analyzedAt || a.savedAt || "")))[0];
  const draft = state.bulletins.find((item) => item.id === "draft-program" && item.text?.trim());
  if (draft && draft.text.trim() !== archivedBulletin?.text?.trim()) return;
  const source = archivedBulletin || state.bulletins.find((item) => item.id === "draft-program" && item.text
    && item.date === latestPrediction.date && normalize(item.city || "") === normalize(latestPrediction.city || ""));
  if (!source) return;

  const parsed = parseRaces(source.text);
  if (!parsed.races.length) return;
  const predictionsForRun = state.predictions.filter((item) => latestPrediction.runId
    ? item.runId === latestPrediction.runId
    : item.date === latestPrediction.date && normalize(item.city || "") === normalize(latestPrediction.city || ""));
  const currentRun = lastAnalysis[0];
  const sameRun = latestPrediction.runId
    ? currentRun?.runId === latestPrediction.runId
    : currentRun?.date === latestPrediction.date && normalize(currentRun?.city || "") === normalize(latestPrediction.city || "");
  if (sameRun && $("kosuSonucAlani")?.childElementCount) return;
  scoreCache = new WeakMap();
  analysisSnapshot = null;
  // Keep the restored analysis eligible for coupon recalculation instead of disabling it.
  lastAnalyzedBulletin = String(source.text || "").trim();
  lastParsedRaces = parsed.races;
  lastCoupons = {};
  lastOpenedCoupon = null;
  lastAnalysis = predictionsForRun;
  $("analysisEmptyState")?.remove();
  renderAnalysis(parsed.races);
  renderKurguCoupons();
}
function compactResultsTools() {
  const panel = $("panel-ogrenme");
  const cards = [...panel.querySelectorAll(":scope > .panel-detail-content > .card")].slice(2);
  if (!cards.length) return;
  const details = document.createElement("details");
  details.className = "card results-tools";
  const summary = document.createElement("summary");
  summary.textContent = "Diğer araçlar · arşiv, kupon ve geriye dönük test";
  const content = document.createElement("div");
  content.className = "results-tools-content";
  cards.forEach((card) => content.append(card));
  details.append(summary, content);
  panel.append(details);
}
function saveBulletinDraft(kind, details = {}) {
  localStateRevision += 1;
  const id = `draft-${kind}`;
  const existing = state.bulletins.find((item) => item.id === id) || {};
  const draft = {
    ...existing,
    id,
    kind,
    status: "draft",
    text: String(details.text ?? existing.text ?? ""),
    date: String(details.date ?? existing.date ?? ""),
    city: String(details.city ?? existing.city ?? ""),
    budget: String(details.budget ?? existing.budget ?? $("butceInput")?.value ?? ""),
    unit: String(details.unit ?? existing.unit ?? $("birimInput")?.value ?? ""),
    analystNotes: String(details.analystNotes ?? existing.analystNotes ?? $("analystSignalInput")?.value ?? ""),
    updatedAt: new Date().toISOString(),
    ...(details.image ? { image: imageForMemory(details.image) } : existing.image ? { image: imageForMemory(existing.image) } : {})
  };
  state.bulletins = [...state.bulletins.filter((item) => item.id !== id), draft];
  clearTimeout(bulletinSaveTimer);
  bulletinSaveTimer = window.setTimeout(() => saveState({ updateViews: false }), 650);
  return draft;
}
function archiveBulletin(kind, details = {}) {
  const draftId = `draft-${kind}`;
  const draft = state.bulletins.find((item) => item.id === draftId);
  const recordId = window.crypto?.randomUUID?.() || `bulletin-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const previousRecord = state.bulletins.find((item) => item.id === recordId);
  const record = {
    ...(previousRecord || {}),
    ...(draft || {}),
    ...details,
    ...(details.image ? { image: imageForMemory(details.image) } : {}),
    id: recordId,
    kind,
    status: "saved",
    savedAt: new Date().toISOString()
  };
  state.bulletins = [...state.bulletins.filter((item) => item.id !== draftId && item.id !== recordId), record];
  clearTimeout(bulletinSaveTimer);
  saveState();
  return record;
}
function showMessage(target, text, type = "") {
  target.setAttribute("role", type === "error" ? "alert" : "status");
  target.setAttribute("aria-live", type === "error" ? "assertive" : "polite");
  target.innerHTML = `<div class="alert ${type}">${escapeHtml(text)}</div>`;
  target.scrollIntoView({ behavior: "auto", block: "nearest" });
}
function renderSystemSpecStatus() {
  const card = $("systemSpec");
  if (!card || !window.RaceSystemSpec) return;
  const result = window.RaceSystemSpec.verify({
    scoring: window.RaceScoring,
    coupon: window.CouponOptimizer,
    calibration: window.RaceProbabilityCalibration,
    pipeline: window.RacePipeline
  });
  let line = $("systemSpecStatus");
  if (!line) {
    line = document.createElement("p");
    line.id = "systemSpecStatus";
    line.className = "hint";
    line.setAttribute("role", "status");
    (card.querySelector(".spec-body") || card).append(line);
  }
  const passed = result.checks.filter((check) => check.ok).length;
  line.textContent = `${window.RaceSystemSpec.describe()} Canlı kontrol: ${passed}/${result.checks.length} geçti${result.ok ? "" : " · uyumsuzluk var"}.`;
}

function renderDeterministicModelInventory() {
  const summary = $("deterministicInventorySummary");
  const list = $("modelFeatureList");
  if (!summary || !list || !window.RaceScoring?.BASE_WEIGHTS) return;
  const weights = window.RaceScoring.BASE_WEIGHTS;
  const labels = window.RaceScoring.FEATURE_LABELS || {};
  const features = Object.keys(weights);
  const filled = lastFeatureCoverage instanceof Set ? lastFeatureCoverage : null;
  const coverageNote = filled
    ? ` · bu bültende ${filled.size}/${features.length} ölçüt dolu`
    : "";
  summary.textContent = `1 deterministik sıralama motoru · ${features.length} ağırlıklı analiz ölçütü${coverageNote} · 1 günlük arşiv öğrenme görevi · 1 altılı bütçe optimizasyonu. Ayrı veya üretken yapay zekâ ajanı kullanılmaz.`;
  list.replaceChildren(...features.map((feature) => {
    const item = document.createElement("li");
    const empty = filled && !filled.has(feature);
    item.textContent = `${labels[feature] || feature}${empty ? " · bu bültende boş" : ""}`;
    return item;
  }));
}
function setTab(name, { focus = false, scroll = true } = {}) {
  const target = document.getElementById(`panel-${name}`);
  const tabs = [...document.querySelectorAll('.section-nav [role="tab"]')];
  if (!target || !tabs.length) return;
  document.querySelectorAll(".panel").forEach((panel) => {
    const active = panel === target;
    panel.classList.toggle("active", active);
    if (panel instanceof HTMLDetailsElement) panel.open = active;
  });
  tabs.forEach((tab) => {
    const selected = tab.getAttribute("aria-controls") === target.id;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected && focus) tab.focus();
  });
  if (scroll) window.scrollTo({ top: 0, behavior: "auto" });
}
function normalize(text) { return text.toLocaleUpperCase("en-US").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "I"); }
function currentLocalDate() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter((part) => part.type !== "literal").map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function parseNumber(value) {
  const text = String(value ?? "").trim().replace(/\s/g, "");
  if (!text) return null;
  const normalized = text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text;
  const result = Number(normalized);
  return Number.isFinite(result) ? result : null;
}
function renderBulletinPreview(parsed) {
  const area = $("bultenOnizleme");
  if (!area) return;
  const races = (parsed?.races || []).filter((race) => race.horses?.length);
  if (!races.length) { area.innerHTML = ""; return; }
  const total = races.reduce((sum, race) => sum + race.horses.length, 0);
  const shown = races.slice(0, 3);
  const cell = (value) => (value === null || value === undefined || value === "" ? "–" : escapeHtml(String(value)));
  const tables = shown.map((race) => {
    const rows = race.horses.map((horse) => `<tr><td>${cell(horse.horseNumber ?? horse.bulletinRowNumber ?? horse.no)}</td><td>${cell(horse.name)}</td><td>${cell(horse.weight)}</td><td>${cell(horse.handicapPoints)}</td><td>${cell(horse.s20)}</td><td>${cell(horse.form)}</td><td>${cell(horse.agf)}</td></tr>`).join("");
    return `<p class="race-title">${cell(race.no)}. koşu · ${race.horses.length} at</p><div class="table-scroll"><table><thead><tr><th>At No</th><th>At Adı</th><th>Sıklet</th><th>HP</th><th>s20</th><th>Son 6</th><th>AGF</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }).join("");
  const more = races.length > shown.length ? `<p class="sub">İlk ${shown.length} koşu gösteriliyor; toplam ${races.length} koşu.</p>` : "";
  area.innerHTML = `<section class="card bulletin-preview" aria-labelledby="bulletinPreviewTitle"><h3 id="bulletinPreviewTitle">Okunan bülten · görsel kontrol</h3><p class="sub">${races.length} koşu · ${total} at. Sütunların doğru yere oturduğunu kontrol edin; boş hücreler bültende olmayan alanlardır.</p>${tables}${more}</section>`;
}
function parseRaces(text, options = {}) {
  const detailed = window.RaceParser.parseRacesDetailed(text, options);
  const races = detailed.races.map((race) => {
    const raceType = normalize(race.raceType || "");
    const type = window.RaceClassHistory.classTypeLabel(race.raceType || race.raceCategory || race.title || "");
    const horses = race.horses.map((horse) => ({
      ...horse,
      number: horse.horseNumber ?? horse.no,
      hp: horse.handicapPoints,
      last6: horse.form || "",
      place: Number(horse.rank) > 0 ? Number(horse.rank) : null
    }));
    const placed = horses.filter((horse) => Number.isInteger(horse.place) && horse.place > 0);
    return {
      ...race,
      type,
      raceTypeCategory: window.RaceClassHistory.raceTypeCategory(race.raceType || race.title || ""),
      horses,
      finished: race.status === "finished" || (placed.length >= 2 && placed.some((horse) => horse.place === 1)),
      inProgress: race.status === "in-progress"
    };
  });
  const structuralWarnings = detailed.warnings || [];
  const parserNotes = detailed.notes || [];
  const warnings = [...new Set([
    ...structuralWarnings,
    ...parserNotes,
    ...(races.length ? window.BulletinQuality.auditRaces(races) : ["Koşu ve at satırı bulunamadı. Bülteni sekme ayrımları korunacak şekilde yeniden kopyalayın."])
  ])];
  return { races, warnings, blockingWarnings: structuralWarnings };
}
function scoreRace(race, options = {}) {
  const cached = scoreCache.get(race);
  if (cached) return cached;
  const snapshot = options.snapshot || null;
  const contextArchive = snapshot?.raceContextArchive || raceContextArchive;
  const classArchive = snapshot?.classHistoryArchive || classHistoryArchive;
  const relationArchive = snapshot?.raceRelationArchive || raceRelationArchive;
  const pedigreeArchive = snapshot?.pedigreeHistoryArchive || pedigreeHistoryArchive;
  const dosageIndex = snapshot?.pedigreeDosageIndex || pedigreeDosageIndex;
  const sireIndex = snapshot?.sireProfileIndex || sireProfileIndex;
  const cutoff = String(race.date || race.raceDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const horses = Array.isArray(race.horses) ? race.horses : [];
  const horseDetailKey = (horse) => {
    const number = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
    const name = normalize(horse?.name || "");
    return Number.isSafeInteger(number) && number > 0 ? `no:${number}|${name}` : `name:${name}`;
  };
  const horseHistoryDetails = new Map();
  const historicalSignals = horses.map((horse) => {
    const context = window.RaceContextPerformance.scoreForHorse(contextArchive, horse.name, {
      date: cutoff, city: race.city, country: race.country, countryCode: race.countryCode, surface: race.surface, weather: race.weather,
      trackCondition: race.trackCondition, surfaceChange: race.surfaceChange,
      distance: race.distance, jockey: horse.jockey, trainer: horse.trainer, weight: horse.weight, tack: horse.tack
    }, cutoff);
    const classMovement = window.RaceClassHistory.classMovementForHorse(classArchive, horse.name, race.type || race.raceType, cutoff);
    const recentStarts = window.RaceContextPerformance.findHorseStarts(contextArchive, horse.name, cutoff)
      .filter((start) => start.date < cutoff)
      .slice(0, 3);
    const archiveFormScore = recentStarts.length
      ? Math.round(recentStarts.reduce((sum, start) => sum + Math.max(0, 10 - Math.min(10, Number(start.place) || 10)), 0) / recentStarts.length * 10)
      : null;
    const headToHead = window.RaceRelations.headToHeadAgainstField(race, horse, relationArchive, cutoff);
    const classHistoryScore = window.RaceClassHistory.scoreForHorse(classArchive, horse.name, race.type || race.raceType, cutoff);
    const groupFit = window.RaceClassHistory.groupFitForHorse(classArchive, horse.name, cutoff);
    const rivalFit = window.RaceRelations.scoreAgainstField(race, horse, relationArchive, cutoff);
    const pair = window.RaceRelations.scoreHorseJockeyPair(relationArchive, horse, race.raceType || race.type, cutoff);
    const pedigreeFit = window.RacePedigreeHistory.scoreForHorse(pedigreeArchive, horse, race, cutoff);
    const pedigreeDosage = window.RacePedigreeDosage?.evaluateHorse(dosageIndex, horse, race) || null;
    const dosageFit = Number.isFinite(Number(pedigreeDosage?.pedigreeScore)) ? Number(pedigreeDosage.pedigreeScore) : null;
    const combinedPedigreeFit = pedigreeFit !== null && dosageFit !== null
      ? Math.round((pedigreeFit * 0.65 + dosageFit * 0.35) * 10) / 10
      : pedigreeFit ?? dosageFit;
    horseHistoryDetails.set(horseDetailKey(horse), {
      classMovement,
      timedStarts: Number(context.timedStarts) || 0,
      recentTime: context.recentTime || null,
      recentStarts,
      headToHead,
      historicalStarts: Number(context.historicalStarts) || 0,
      pedigreeArchiveFit: pedigreeFit,
      pedigreeDosage,
      combinedPedigreeFit
    });
    return {
      pedigreeFit: pedigreeFit, dosageDistanceFit: dosageFit, classHistoryScore, groupFit, rivalFit,
      formScore: String(horse.form || "").trim() ? null : archiveFormScore,
      venueFit: context.venueFit, weatherFit: context.weatherFit, trackFit: context.trackFit,
      jockeyFit: context.jockeyFit, jockeyPairFit: pair?.score ?? null,
      jockeyVenueFit: context.jockeyVenueFit ?? null,
      distanceFit: context.distanceFit, daysSinceLastRace: context.restDays,
      weightFit: context.weightFit, tackFit: context.tackFit, timePace: context.timePace
    };
  });
  const activeModel = snapshot?.activeModel || window.RaceModelSelection.resolveActiveModel({
    sharedModel: sharedAutomaticModel,
    expectedVersion: sharedModelVersion,
    personalWeights: state.modelWeights,
    personalContextWeights: state.contextWeights,
    featureKeys: Object.keys(BASE_WEIGHTS)
  });
  const ranked = window.RaceScoring.analyzeBulletinRace(race, historicalSignals, {
    modelWeights: activeModel.modelWeights,
    contextWeights: activeModel.contextWeights,
    sireProfileScore: (horse, context) => window.RaceSireProfiles?.scoreForHorse(sireIndex, horse, context) ?? null
  }).map((horse) => {
    const details = horseHistoryDetails.get(horseDetailKey(horse)) || { classMovement: null, timedStarts: 0, recentTime: null, pedigreeArchiveFit: null, pedigreeDosage: null };
    const dnaMatched = Boolean(details.pedigreeDosage?.matched);
    const archiveSource = details.pedigreeArchiveFit !== null && details.pedigreeArchiveFit !== undefined
      ? "Arşiv soy hattı"
      : horse.pedigreeSource === "Veri yok" || horse.pedigreeSource === "Arşiv soy hattı" ? null : horse.pedigreeSource;
    const source = dnaMatched ? (archiveSource ? `${archiveSource} + soy yatkınlığı` : "Soy yatkınlığı profili") : horse.pedigreeSource;
    return { ...horse, ...details, pedigreeSource: source };
  });
  const tempoProxy = window.RaceTempoProxy?.tempoProxy?.(ranked) || null;
  ranked.forEach((horse) => { horse.tempoProxy = tempoProxy; });
  const displayRanked = activeModel.source === "shared-validated" ? ranked : window.RaceScoring.sortByMarketRank(ranked);
  if (activeModel.source !== "shared-validated") displayRanked.marketFirst = true;
  scoreCache.set(race, displayRanked);
  return displayRanked;
}
async function enrichWithWorkouts(races, date, city) {
  if (!window.RaceWorkout || !date || !city || !Array.isArray(races) || !races.length) return 0;
  try {
    const response = await fetch(`/api/workouts?date=${encodeURIComponent(date)}&city=${encodeURIComponent(city)}`, {
      headers: { Accept: "application/json" }
    });
    if (!response.ok) return 0;
    const payload = await response.json();
    return window.RaceWorkout.enrichRaces(races, payload.rows || []);
  } catch {
    return 0;
  }
}

async function analyzeRaces(races, onProgress, snapshot = analysisSnapshot) {
  const results = [];
  for (let index = 0; index < races.length; index += 1) {
    results.push(scoreRace(races[index], { snapshot }));
    onProgress?.(index + 1, races.length);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return results;
}

function reasoningMeta(horse) {
  const reasoning = horse.reasoning;
  const stabilityScore = Number(reasoning?.rankStability) || 0;
  return {
    stabilityScore,
    stability: stabilityScore >= 75 ? "Daha kararlı" : stabilityScore >= 50 ? "Duyarlı" : "Veri yetersiz"
  };
}
function reasoningBodyMarkup(horse) {
  const reasoning = horse.reasoning;
  if (!reasoning) return "";
  const formatDrivers = (items) => items.length
    ? items.map((driver) => `${escapeHtml(driver.label)} (${Number(driver.value).toFixed(0)})`).join(" · ")
    : "Belirgin sinyal yok";
  const risks = reasoning.riskFlags.length
    ? `<ul>${reasoning.riskFlags.map((risk) => `<li>${escapeHtml(risk)}</li>`).join("")}</ul>`
    : "<p>Bu karşılaştırmada belirgin bir veri uyarısı yok.</p>";
  const { stabilityScore } = reasoningMeta(horse);
  const coupledNote = horse.isCoupled ? " Eküri sıralaması grup olasılığını toplar; gerekçe en güçlü üyeye aittir." : "";
  const evidence = Array.isArray(reasoning.evidence) && reasoning.evidence.length
    ? `<ul>${reasoning.evidence.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
    : "<p>Pedigri, idman veya sıklet için doğrulanmış sinyal yok; bu alanlarda neden-sonuç iddiası üretilmedi.</p>";
  const bd = horse.breakdown;
  const fmt = (value) => Number.isFinite(Number(value)) && value !== null ? Number(value).toFixed(1) : "—";
  const breakdownNote = bd ? `<p><strong>Skor dökümü:</strong> AGF ${fmt(bd.agf)} · HP ${fmt(bd.hp)} · Form ${fmt(bd.form)} · Orijin/Pist ${fmt(bd.originTrack)} · En iyi derece ${fmt(bd.bestTime)} · Toplam ${fmt(bd.total)}</p>` : "";
  const proxy = horse.tempoProxy;
  const proxyLabel = proxy ? `Tempo vekili: ${proxy.label} (hız dağılımı)${proxy.label === "dağınık" ? " · geniş kurgu önerilir" : ""}` : "Dengeli / stil verisi yok";
  const paceLabel = reasoning.paceScenario === "high" ? "Yüksek tempo" : reasoning.paceScenario === "low" ? "Düşük tempo" : proxyLabel;
  const paceExtra = reasoning.paceScenario === "balanced" && proxy ? "stil verisi yok; önde giden sayısı hesaplanmadı" : `${Number(reasoning.frontRunnerCount) || 0} önde giden at tespit edildi`;
  const dynamicLabel = reasoning.dynamicWeightMode === "uzak-vade" ? "orijin-idman-derece önceliği" : reasoning.dynamicWeightMode === "son-dakika" ? "AGF ve piyasa hareketi önceliği" : "standart ağırlıklar";
  return `<p>${escapeHtml(reasoning.summary)}${coupledNote}</p>${breakdownNote}<p><strong>Tempo senaryosu:</strong> ${paceLabel} · ${paceExtra}. <strong>Ağırlık modu:</strong> ${dynamicLabel}.</p>${evidence}<p><strong>Olumlu:</strong> ${formatDrivers(reasoning.positiveDrivers)}<br><strong>Karşı sinyal:</strong> ${formatDrivers(reasoning.counterSignals)}</p><p><strong>Sıra dayanıklılığı:</strong> %${stabilityScore} · temel ağırlıklarla sıra ${reasoning.baseRank}; piyasa sinyali çıkarılınca sıra ${reasoning.withoutMarketRank}. Bu değer senaryo sırası uyumunu veri kapsamıyla birlikte sınırlar; tek başına kazanma olasılığı veya kesin oran değildir.</p>${risks}`;
}
function reasoningMarkup(horse) {
  if (!horse.reasoning) return "";
  const { stabilityScore, stability } = reasoningMeta(horse);
  const reasoningKey = `r${analysisReasoningSequence++}`;
  analysisReasoningCache.set(reasoningKey, horse);
  return `<details class="horse-reasoning" data-reasoning-key="${reasoningKey}"><summary>Karar gerekçesi · ${stability} (%${stabilityScore})</summary><div class="horse-reasoning-body" data-reasoning-body></div></details>`;
}
function loadReasoningDetails(details) {
  if (!details || details.dataset.reasoningLoaded === "1") return;
  const horse = analysisReasoningCache.get(details.dataset.reasoningKey);
  const body = details.querySelector("[data-reasoning-body]");
  if (!horse || !body) return;
  body.innerHTML = reasoningBodyMarkup(horse);
  details.dataset.reasoningLoaded = "1";
}
function loadAnalysisTable(details) {
  if (!details || details.dataset.tableLoaded === "1") return;
  const ranked = analysisTableCache.get(details.dataset.analysisTableKey);
  const body = details.querySelector("[data-analysis-table-body]");
  if (!ranked || !body) return;
  body.innerHTML = analysisTableMarkup(ranked);
  details.dataset.tableLoaded = "1";
}
function formatHistoricalPace(timePace) {
  const pace = Number(timePace);
  if (!Number.isFinite(pace) || pace <= 0) return "Geçmiş derece verisi yok";
  const minutes = Math.floor(pace / 60);
  const seconds = (pace % 60).toFixed(2).padStart(5, "0");
  return `Yakın geçmiş ortalaması ${minutes}:${seconds}/km`;
}
function formatClassMovement(movement) {
  if (!movement) return "Karşılaştırılabilir sınıf geçmişi yok";
  const direction = movement.direction === "yükseliş" ? "Üst sınıfa geçiş" : movement.direction === "düşüş" ? "Alt sınıfa geçiş" : "Aynı sınıf seviyesi";
  return `${direction}: ${movement.fromType} → ${movement.toType} (${movement.date})`;
}
function formatLatestRaceTime(recentTime) {
  if (!recentTime?.finishTime) return "En yakın doğrulanmış derece yok";
  const distance = Number.isFinite(Number(recentTime.distance)) ? `${Number(recentTime.distance)} m` : "mesafe bilinmiyor";
  const surface = String(recentTime.surface || "pist bilinmiyor");
  return `Son doğrulanmış derece ${recentTime.finishTime} · ${distance} ${surface} · ${recentTime.date}`;
}
function horseStrategyMarkup(horse) {
  const numeric = (value) => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
  const starts = Array.isArray(horse.recentStarts) ? horse.recentStarts : [];
  const rivals = Array.isArray(horse.headToHead) ? horse.headToHead : [];
  const historicalStarts = Number(horse.historicalStarts) || 0;
  const potential = [horse, ...(Array.isArray(horse.members) ? horse.members : [])]
    .filter((member, index, all) => member?.signal === "Sürpriz adayı"
      && all.findIndex((item) => item === member) === index)
    .sort((a, b) => (Number(b.performanceScore) - Number(b.marketScore)) - (Number(a.performanceScore) - Number(a.marketScore)))[0] || null;
  const dna = horse.pedigreeDosage || null;
  const hasDna = Boolean(dna && (dna.matched || dna.sireMatched || dna.damsireMatched));
  if (!starts.length && !rivals.length && !horse.classMovement && !potential && !hasDna) return "";
  const summaryBits = [];
  if (historicalStarts) summaryBits.push(`${historicalStarts} doğrulanmış start`);
  if (horse.classMovement) summaryBits.push(horse.classMovement.direction);
  if (rivals.length) summaryBits.push(`${rivals.length} rövanş rakibi`);
  if (potential) summaryBits.push("bülten potansiyeli");
  if (hasDna) summaryBits.push("Soy yatkınlığı");
  const startMarkup = starts.map((start) => {
    const place = numeric(start.place) ? `${Number(start.place)}.` : "sıra yok";
    const distance = numeric(start.distance) ? `${Number(start.distance)} m` : "mesafe yok";
    const surface = start.surface ? ` ${escapeHtml(start.surface)}` : "";
    const jockey = start.jockeyName ? ` · jokey ${escapeHtml(start.jockeyName)}` : "";
    const margin = numeric(start.marginLengths) ? ` · ${Number(start.marginLengths).toFixed(2)} boy` : "";
    const raceLabel = start.raceNo ? ` · ${Number(start.raceNo)}. koşu` : "";
    return `<li>${escapeHtml(start.date)} · ${escapeHtml(start.cityName || "hipodrom yok")}${raceLabel} · ${place} · ${distance}${surface}${jockey}${margin}</li>`;
  }).join("");
  const rivalMarkup = rivals.map((rival) => {
    const record = [
      `${rival.meetings} karşılaşma`,
      rival.ahead ? `${rival.ahead} önde` : "",
      rival.behind ? `${rival.behind} geride` : "",
      rival.tied ? `${rival.tied} eşit` : ""
    ].filter(Boolean).join(" · ");
    const margin = numeric(rival.averageMarginAdvantage)
      ? ` · ortalama ${Number(rival.averageMarginAdvantage) > 0 ? "+" : ""}${Number(rival.averageMarginAdvantage).toFixed(2)} boy`
      : "";
    const last = rival.lastMeeting
      ? ` · son ${escapeHtml(rival.lastMeeting.date)}: ${Number(rival.lastMeeting.selfPlace)}. / ${Number(rival.lastMeeting.rivalPlace)}.`
      : "";
    return `<li><strong>${escapeHtml(rival.name)}</strong> — ${record}${last}${margin}</li>`;
  }).join("");
  const tactical = [];
  if (horse.classMovement?.direction === "yükseliş") tactical.push("Sınıf yükseltiyor; önceki sınıf performansı hedef sınıfa göre ayarlanır.");
  if (horse.classMovement?.direction === "düşüş") tactical.push("Sınıf düşürüyor; önceki sınıf performansı hedef sınıfa göre ayarlanır.");
  const aheadRivals = rivals.filter((rival) => rival.ahead > rival.behind).length;
  const behindRivals = rivals.filter((rival) => rival.behind > rival.ahead).length;
  if (aheadRivals) tactical.push(`${aheadRivals} bugünkü rakip karşısında geçmişte önde.`);
  if (behindRivals) tactical.push(`${behindRivals} bugünkü rakip karşısında geçmişte geride; rövanş koşusu.`);
  if (rivals.some((rival) => rival.tied)) tactical.push("En az bir rakip karşısında geçmişte eşit bitiriş var.");
  const tacticalMarkup = tactical.length ? `<p>${tactical.map(escapeHtml).join(" ")}</p>` : "";
  const potentialEdge = potential && numeric(potential.performanceScore) && numeric(potential.marketScore)
    ? Number(potential.performanceScore) - Number(potential.marketScore)
    : null;
  const potentialMarkup = potential
    ? `<p><strong>Bülten potansiyeli:</strong> ${escapeHtml(potential.name || "İsimsiz at")}${numeric(potential.number) ? ` (#${Number(potential.number)})` : ""} ${historicalStarts ? "doğrulanmış geçmişine ek olarak" : "doğrulanmış arşiv geçmişi olmasa da"} bülten sinyalleriyle izleniyor${potentialEdge !== null ? `; bağımsız performans puanı piyasa sinyalinden ${potentialEdge >= 0 ? "+" : ""}${potentialEdge.toFixed(1)} yukarıda` : ""}. Kupon optimizasyonunda ek kapsama adayı olarak değerlendirilebilir; kazanma garantisi değildir.</p>`
    : "";
  const profileBits = [
    ["Pist", horse.features?.trackFit],
    ["Geçmiş mesafe", horse.features?.distanceFit],
    ["Dosaj mesafe", horse.features?.dosageDistanceFit],
    ["Derece", horse.features?.timeFit],
    ["Dinlenme", horse.features?.restFit]
  ].filter(([, value]) => numeric(value)).map(([label, value]) => `${label} ${Number(value).toFixed(0)}/100`);
  const paceScenario = horse.reasoning?.paceScenario;
  if (paceScenario) profileBits.push(`Tempo ${paceScenario === "high" ? "yüksek" : paceScenario === "low" ? "düşük" : "dengeli"}`);
  const profileMarkup = profileBits.length ? `<p><strong>Uyum profili:</strong> ${profileBits.join(" · ")}. Pist/geçmiş mesafe/derece yalnızca doğrulanmış geçmişten; dosaj mesafe ise pedigree DI/CD tahmininden gelir.</p>` : "";
  const extremeStayer = hasDna && (Number(dna.di) === 0 || Number(dna.cd) <= -0.75);
  const dnaBits = hasDna ? [
    dna.cdClass ? `CD sınıfı ${escapeHtml(dna.cdClass)}` : "",
    numeric(dna.di) ? `DI ${Number(dna.di).toFixed(2)}` : "",
    numeric(dna.cd) ? `CD ${Number(dna.cd).toFixed(2)}` : "",
    numeric(dna.dp) ? `DP ${Math.round(Number(dna.dp))}` : "",
    numeric(dna.idealDistance) ? `ideal mesafe ${Math.round(Number(dna.idealDistance))} m` : "",
    numeric(dna.distanceSuitability) ? `pedigree mesafe uyumu %${Number(dna.distanceSuitability).toFixed(1)}` : "",
    numeric(dna.surfaceDistanceAdjustment) && Number(dna.surfaceDistanceAdjustment) > 0 ? `sentetik/ağır çim düzeltmesi +${Math.round(Number(dna.surfaceDistanceAdjustment))} m` : "",
    numeric(dna.dataCoverage) ? `veri kapsamı %${Math.round(Number(dna.dataCoverage))}` : "",
    dna.lowConfidence ? "düşük güven" : ""
  ].filter(Boolean) : [];
  const dnaLabel = dna.matched ? (extremeStayer ? "Aşırı stayer profili" : "Dosaj / mesafe profili") : "Tahmini dosaj profili";
  const dnaNote = !dna.matched
    ? "DI/CD hesaplanamadı; pedigree kaydı eksik. Bu at için mesafe yorumu yapılmamalı."
    : extremeStayer
      ? "Aşırı stayer profili; kısa mesafede uygunluk düşük."
      : "Bu profil baba/kısrak babası DI/CD puanlarından türetilir; kesin sonuç değildir.";
  const dnaMarkup = hasDna ? `<p><strong>${dnaLabel}:</strong> ${dnaBits.join(" · ") || "kayıt sınırlı"}. ${dna.source ? `Kaynak: ${escapeHtml(dna.source)}. ` : ""}${dnaNote}</p>` : "";
  return `<details class="horse-reasoning horse-strategy"><summary>At geçmişi / strateji · ${escapeHtml(summaryBits.join(" · ") || "doğrulanmış kayıt")}</summary><div class="horse-reasoning-body horse-strategy-body">${profileMarkup}${dnaMarkup}${horse.classMovement ? `<p><strong>Sınıf:</strong> ${escapeHtml(formatClassMovement(horse.classMovement))}</p>` : ""}${potentialMarkup}${startMarkup ? `<p><strong>Son doğrulanmış startlar</strong></p><ul>${startMarkup}</ul>` : ""}${rivalMarkup ? `<p><strong>Bugünkü rakiplerle geçmiş</strong></p><ul>${rivalMarkup}</ul>` : "<p>Bugünkü rakiplerle doğrulanmış geçmiş karşılaşma yok.</p>"}${tacticalMarkup}<p>Geçmiş kayıtlar yalnızca doğrulanmış arşivden gelir; puan etkisi sınırlıdır ve kesin sonuç tahmini değildir.</p></div></details>`;
}
function analysisTableMarkup(ranked) {
  const marketFirstNote = ranked.marketFirst
    ? `<p class="hint">Paylaşılan model doğrulanmadığı için bu tablo <strong>piyasa (AGF/oran) sırasına</strong> göre dizildi. "PUAN" sütunu modelin ikincil görüşüdür; tek başına sıralama kanıtı değildir.</p>`
    : "";
  const leaderConfidence = window.RaceScoring.leaderConfidence(ranked);
  const confidenceNote = leaderConfidence.leader
    ? `<p class="hint">Model lideri #${Number.isSafeInteger(leaderConfidence.leader.number) ? leaderConfidence.leader.number : "—"} ${escapeHtml(leaderConfidence.leader.name || "İsimsiz at")}: lider farkı ${leaderConfidence.gap.toFixed(1)} puan, bağımsız kapsam %${leaderConfidence.coverage} → <strong>${leaderConfidence.label}</strong>. ${leaderConfidence.level === "low" ? "Piyasa favorisi daha güvenli; geniş ayakta 3-4 at kapsamı düşünün." : `Son validasyonda bu eşik ${leaderConfidence.level === "high" ? "37 koşuda %45.9" : "63 koşuda %39.7"} isabet etti; yine de garanti değil.`}</p>`
    : "";
  const featureColumns = [
    { key: "form", label: "Form", value: (horse) => horse.features.form === null ? "—" : horse.features.form.toFixed(1) },
    { key: "market", label: "Piyasa", value: (horse) => horse.features.market === null ? "—" : horse.features.market.toFixed(1) },
    { key: "pedigree", label: "Pedigri kalitesi", value: (horse) => horse.features.pedigree === null ? "—" : `${horse.features.pedigree.toFixed(1)} · ${escapeHtml(horse.pedigreeSource || "kaynak yok")}` },
    { key: "dosageDistanceFit", label: "Dosaj mesafe", value: (horse) => horse.features.dosageDistanceFit === null ? "—" : horse.features.dosageDistanceFit.toFixed(1) },
    { key: "rivalFit", label: "Rakip geçmişi", value: (horse) => horse.features.rivalFit === null ? "—" : horse.features.rivalFit.toFixed(1) },
    { key: "jockeyFit", label: "Jokey/antrenör performansı", value: (horse) => horse.features.jockeyFit === null ? "—" : horse.features.jockeyFit.toFixed(1) },
    { key: "jockeyPairFit", label: "At-jokey uyumu", value: (horse) => horse.features.jockeyPairFit === null ? "—" : horse.features.jockeyPairFit.toFixed(1) },
    { key: "distanceFit", label: "Geçmiş mesafe", value: (horse) => horse.features.distanceFit === null ? "—" : horse.features.distanceFit.toFixed(1) },
    { key: "weightFit", label: "Kilo", value: (horse) => horse.features.weightFit === null ? "—" : horse.features.weightFit.toFixed(1) },
    { key: "groupFit", label: "Grup gücü", value: (horse) => horse.features.groupFit === null ? "—" : horse.features.groupFit.toFixed(1) },
    { key: "timeFit", label: "Derece uyumu", value: (horse) => horse.features.timeFit === null ? "—" : horse.features.timeFit.toFixed(1) }
  ];
  const visibleFeatures = featureColumns.filter((column) => ranked.some((horse) => horse.features && horse.features[column.key] !== null && horse.features[column.key] !== undefined));
  const headers = ["Sıra", "At no", "At adı", "Genel", "Model %", "İkili %", ...visibleFeatures.map((column) => column.label), "HP", "AGF", "Oran", "Son 6"];
  const rawProbabilities = ranked.map((horse) => Number(horse.theoreticalProbability));
  const calibratedProbabilities = window.RaceProbabilityCalibration?.calibrate?.(rawProbabilities) || rawProbabilities;
  const secondPlaceProbabilities = window.RaceHarville?.secondPlace?.(calibratedProbabilities) || [];
  const rows = ranked.map((horse, index) => {
    const modelProbability = Number(calibratedProbabilities[index]);
    const secondProbability = Number(secondPlaceProbabilities[index]);
    const cells = [
      index + 1,
      Number.isSafeInteger(horse.number) && horse.number > 0 ? horse.number : "—",
      escapeHtml(horse.name),
      horse.score.toFixed(1),
      Number.isFinite(modelProbability) ? `%${(modelProbability * 100).toFixed(1)}` : "—",
      Number.isFinite(secondProbability) ? `%${(secondProbability * 100).toFixed(1)}` : "—",
      ...visibleFeatures.map((column) => column.value(horse)),
      horse.hp === null ? "—" : horse.hp,
      horse.agf === null ? "—" : `%${horse.agf}`,
      horse.odds === null ? "—" : horse.odds,
      escapeHtml(horse.last6 || "—")
    ];
    return `<tr${index === 0 ? ' class="leader-row"' : ""}>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
  }).join("");
  return `${marketFirstNote}${confidenceNote}<p class="hint">Bülten HP, form, AGF/oran verileri; varsa yalnızca yarış tarihinden önceki doğrulanmış arşivden pist, hava, jokey/antrenör geçmişi, jokey-at uyumu, mesafe, kilo, takı, rakip ve soy hattı sinyalleri birlikte değerlendirilir. Eksik eşleşmeler puanlanmaz; veri yoksa alan bilinmiyor kalır. AGF ve oran uyuşmazsa piyasa etkisi düşürülür. Model %, γ=1,3 ile keskinleştirilmiş kalibre olasılıktır (arşivde kalibrasyon hatası 2,13 → 1,18 puan); İkili % ise Harville formülüyle ikinci olma olasılığıdır (arşivde 18,6 tahmin / 18,6 gerçek). İkisi de yalnızca gösterimdir; puanı, sıralamayı ve kuponu değiştirmez.</p><div class="analysis-table-wrap" role="region" aria-label="Atların detaylı analiz tablosu" tabindex="0"><table class="analysis-table"><thead><tr>${headers.map((label) => `<th scope="col">${label}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
}
function distanceDosageMarkup(ranked) {
  const horses = [...new Map((Array.isArray(ranked) ? ranked : [])
    .flatMap((unit) => Array.isArray(unit.members) && unit.members.length ? unit.members : [unit])
    .filter((horse) => horse && horse.pedigreeDosage)
    .map((horse) => [`${horse.number ?? horse.name}`, horse])).values()]
    .sort((a, b) => Number(a.number || 999) - Number(b.number || 999));
  if (!horses.length) return "";
  const rows = horses.map((horse) => {
    const dna = horse.pedigreeDosage;
    const points = dna.points && ['B', 'I', 'C', 'S', 'P'].every((key) => Number.isFinite(Number(dna.points[key])))
      ? `B${dna.points.B} I${dna.points.I} C${dna.points.C} S${dna.points.S} P${dna.points.P}`
      : "—";
    const di = Number.isFinite(Number(dna.di)) ? Number(dna.di).toFixed(2) : "—";
    const cd = Number.isFinite(Number(dna.cd)) ? Number(dna.cd).toFixed(3) : "—";
    const ideal = Number.isFinite(Number(dna.idealDistance)) ? `${Math.round(Number(dna.idealDistance))} m` : "—";
    const fit = Number.isFinite(Number(dna.distanceSuitability)) ? `%${Number(dna.distanceSuitability).toFixed(1)}` : "—";
    const status = !dna.matched
      ? "DI/CD hesaplanamadı"
      : Number(dna.di) === 0 || Number(dna.cd) <= -0.75
        ? "Aşırı stayer profili"
        : dna.lowConfidence
          ? "Tahmini · düşük güven"
          : (dna.status || "Tahmini");
    const coverage = Number.isFinite(Number(dna.dataCoverage)) ? `%${Math.round(Number(dna.dataCoverage))}` : "—";
    return `<tr><td>${Number.isSafeInteger(horse.number) && horse.number > 0 ? horse.number : "—"}</td><td>${escapeHtml(horse.name || "İsimsiz at")}</td><td>${points}</td><td>${di}</td><td>${cd}</td><td>${ideal}</td><td>${fit}</td><td>${status}</td><td>${coverage}</td></tr>`;
  }).join("");
  return `<details class="analysis-details distance-dosage"><summary>Mesafe / dozaj analizi · DI-CD ve pedigree uygunluğu</summary><p class="hint">Bu tablo pedigree DI/CD tahminidir; aynı pist ve mesafedeki tarihsel performans değildir. Uygunluk yüzdesi, atın pedigree ideal mesafesi ile koşu mesafesi arasındaki farka göre hesaplanır; düşük güven, sentetik/ağır çim ve 2 yaş düzeltmeleri uygulanır. Eksik pedigree ve düşük DP puanı güveni düşürür; “aşırı stayer” profili kısa mesafede risklidir.</p><div class="analysis-table-wrap" role="region" aria-label="Mesafe ve dozaj analizi" tabindex="0"><table class="analysis-table"><thead><tr><th scope="col">At no</th><th scope="col">At adı</th><th scope="col">DP (B/I/C/S/P)</th><th scope="col">DI</th><th scope="col">CD</th><th scope="col">İdeal mesafe</th><th scope="col">Uygunluk</th><th scope="col">Durum</th><th scope="col">Pedigree kapsamı</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
}
function consensusRankingMarkup(ranked, extraMarkup = "") {
  if (!window.RaceConsensus?.consensusRanks) return "";
  const rows = window.RaceConsensus.consensusRanks(ranked);
  if (rows.length < 2) return "";
  const body = rows.map((row) => {
    const horse = row.unit || {};
    const number = Number.isSafeInteger(horse.number) && horse.number > 0 ? horse.number : "—";
    const pct = Number.isFinite(row.modelProbability) ? `%${(row.modelProbability * 100).toFixed(1)}` : "—";
    const consensus = row.consensus === null ? "—" : row.consensus.toFixed(1);
    const note = row.surpriseCandidate ? "Sürpriz adayı" : row.marketOnly ? "Piyasa güçlü, model zayıf" : "—";
    return `<tr><td>${number}</td><td>${escapeHtml(horse.name || "İsimsiz at")}</td><td>${row.modelRank ?? "—"}</td><td>${row.marketRank ?? "—"}</td><td>${row.formRank ?? "—"}</td><td>${row.classRank ?? "—"}</td><td>${consensus}</td><td>${pct}</td><td>${horse.agf === null || horse.agf === undefined ? "—" : `%${horse.agf}`}</td><td>${note}</td></tr>`;
  }).join("");
  return `<details class="analysis-details consensus-ranking"><summary>Değer / konsensüs sıralaması · model, piyasa, form ve sınıf ortalaması</summary><p class="hint">Konsensüs, piyasa dışı model sırası, piyasa sırası, form sırası ve sınıf sırasının ortalamasıdır; düşük olan daha güçlüdür. “Sürpriz adayı”, model ilk 3'te olup piyasa sırası 4+ ve AGF ≤10 olan attır; “Piyasa güçlü, model zayıf” ise piyasa ilk 3'te olup model sırası 6+ olan attır. Bu tablo teşhis amaçlıdır; puanı, kuponu veya varsayılan sıralamayı değiştirmez.</p><div class="analysis-table-wrap" role="region" aria-label="Değer ve konsensüs sıralaması" tabindex="0"><table class="analysis-table"><thead><tr><th scope="col">At no</th><th scope="col">At adı</th><th scope="col">Model sırası</th><th scope="col">Piyasa sırası</th><th scope="col">Form sırası</th><th scope="col">Sınıf sırası</th><th scope="col">Konsensüs</th><th scope="col">Model %</th><th scope="col">AGF</th><th scope="col">Not</th></tr></thead><tbody>${body}</tbody></table></div>${extraMarkup}</details>`;
}
const SECOND_OPINION_LIMIT = 8;
function secondOpinionMarkup(ranked, race) {
  if (!window.RaceSecondOpinion?.speedRanking) return "";
  const distance = Number(race?.distance) || null;
  if (!distance) return "";
  const cutoff = String(race?.date || race?.raceDate || "").slice(0, 10);
  const surface = String(race?.surface || "");
  const units = (Array.isArray(ranked) ? ranked : [])
    .map((horse) => ({ number: Number(horse?.number) || null, name: String(horse?.name || "") }))
    .filter((unit) => unit.name);
  if (units.length < 2) return "";
  const startsFor = (name) => {
    const starts = window.RaceContextPerformance?.findHorseStarts?.(raceContextArchive, name, cutoff) || [];
    return cutoff ? starts.filter((start) => String(start.date || "") < cutoff) : starts;
  };
  const opinion = window.RaceSecondOpinion.speedRanking(units, { distance, surface, startsFor });
  if (opinion.covered < 2) return "";
  const rows = opinion.horses.slice(0, SECOND_OPINION_LIMIT).map((horse) => {
    const shift = horse.shift;
    const note = shift >= 3 ? `model ${shift} sıra yukarıda` : shift <= -3 ? `model ${Math.abs(shift)} sıra aşağıda` : "—";
    return `<tr><td>${horse.speedRank}</td><td>${horse.number ?? "—"}</td><td>${escapeHtml(horse.name)}</td><td>${horse.puan ?? "—"}</td><td>${horse.modelRank}</td><td>${horse.band}</td><td>${note}</td></tr>`;
  }).join("");
  const missing = opinion.missing.length
    ? `<p class="hint">${opinion.missing.length} at için yeterli mesafe/derece verisi yok (${opinion.missing.map((horse) => `#${horse.number ?? "—"}`).join(", ")}).</p>`
    : "";
  return `<details class="analysis-details second-opinion"><summary>Mesafe/derece ikinci görüşü · piyasadan bağımsız sıralama (${opinion.covered}/${opinion.total} at)</summary><p class="hint">Her atın <strong>aynı pistte, ${distance} m'ye ±${opinion.band} m yakın</strong> koşularındaki en iyi iki derecesinden hesaplanır (düşük süre = iyi). Puan 100-95-90… ölçeğindedir. Arşivde 849 koşuda model sırasıyla %50 harmanlandığında kazananı ilk 3'te bulma oranı %58,2'den %65,3'e çıktı (test döneminde %55,6 → %61,2, p=0,009). Bu tablo <strong>teşhis amaçlıdır</strong>; puanı, kuponu veya varsayılan sıralamayı değiştirmez.</p><div class="analysis-table-wrap" role="region" aria-label="Mesafe ve derece sıralaması" tabindex="0"><table class="analysis-table"><thead><tr><th scope="col">Sıra</th><th scope="col">At no</th><th scope="col">At adı</th><th scope="col">Puan</th><th scope="col">Model sırası</th><th scope="col">Bant</th><th scope="col">Not</th></tr></thead><tbody>${rows}</tbody></table></div>${missing}</details>`;
}
function valueFlagMarkup(ranked, race) {
  if (!window.RaceSecondOpinion?.distanceWinners) return "";
  const distance = Number(race?.distance) || null;
  if (!distance) return "";
  const cutoff = String(race?.date || race?.raceDate || "").slice(0, 10);
  const startsFor = (name) => {
    const starts = window.RaceContextPerformance?.findHorseStarts?.(raceContextArchive, name, cutoff) || [];
    return cutoff ? starts.filter((start) => String(start.date || "") < cutoff) : starts;
  };
  const list = window.RaceSecondOpinion.distanceWinners(ranked, { distance, surface: String(race?.surface || ""), startsFor });
  if (!list.length) return "";
  const items = list.map((horse) => `#${horse.number ?? "—"} ${escapeHtml(horse.name)} (AGF %${horse.agf}, ${horse.wins} galibiyet)`).join(" · ");
  return `<p class="hint value-flag">⚑ <strong>Piyasa görmüyor · mesafe galibi:</strong> ${items}. Bu atlar AGF %8 altında, ucuz atların ortalamasının <strong>1,8 katı</strong> kazanıyor (arşivde %7,3'e karşı %4,0) ama saha ortalamasının (%9,5) altında; kupon kuralı değil, geniş ayakta tercih sırasıdır.</p>`;
}
const MARKET_SNAPSHOT_KEY = "yaris-robotu:market-snapshots";
const MARKET_SNAPSHOT_LIMIT = 400;
const MARKET_SNAPSHOT_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
let marketSnapshotStore = null;
function loadMarketSnapshots() {
  if (marketSnapshotStore) return marketSnapshotStore;
  marketSnapshotStore = {};
  try {
    const raw = window.localStorage?.getItem(MARKET_SNAPSHOT_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object") marketSnapshotStore = parsed;
  } catch {
    marketSnapshotStore = {};
  }
  return marketSnapshotStore;
}
function saveMarketSnapshots() {
  try {
    const store = loadMarketSnapshots();
    const now = Date.now();
    const entries = Object.entries(store)
      .filter(([, entry]) => Number(entry?.last?.takenAt) > now - MARKET_SNAPSHOT_MAX_AGE_MS)
      .sort((a, b) => Number(b[1]?.last?.takenAt || 0) - Number(a[1]?.last?.takenAt || 0))
      .slice(0, MARKET_SNAPSHOT_LIMIT);
    marketSnapshotStore = Object.fromEntries(entries);
    window.localStorage?.setItem(MARKET_SNAPSHOT_KEY, JSON.stringify(marketSnapshotStore));
  } catch {
    // A full or blocked localStorage only costs the movement history, never the analysis.
  }
}
// The first reading of a race is the baseline; every later reading of the same race is
// compared against it, so re-pasting the bulletin near post time measures the market move.
function recordMarketMovement(race) {
  const module = window.RaceMarketMovement;
  if (!module?.snapshotRace) return null;
  const snapshot = module.snapshotRace(race, {
    date: race.date || lastAnalysis?.[0]?.date || "",
    city: race.city || lastAnalysis?.[0]?.city || ""
  });
  if (!snapshot) return null;
  const store = loadMarketSnapshots();
  const existing = store[snapshot.key];
  if (!existing?.first) {
    store[snapshot.key] = { first: snapshot, last: snapshot };
    saveMarketSnapshots();
    return null;
  }
  const movement = module.compareSnapshots(existing.first, snapshot);
  store[snapshot.key] = { first: existing.first, last: snapshot };
  saveMarketSnapshots();
  return movement;
}
function marketMovementMarkup(race) {
  const module = window.RaceMarketMovement;
  if (!module?.describe) return "";
  const movement = recordMarketMovement(race);
  if (!movement || !movement.changed) return "";
  const clock = (value) => {
    const date = new Date(Number(value));
    return Number.isFinite(date.getTime())
      ? `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
      : "—";
  };
  const text = module.describe(movement, (value) => Number(value).toFixed(2).replace(".", ","));
  if (!text) return "";
  return `<p class="hint market-movement">Piyasa hareketi (${clock(movement.from)} → ${clock(movement.to)}): ${escapeHtml(text)}. Bültendeki AGF/oran iki okuma arasında değişti; bu satır yalnızca teşhistir, puanı ve kuponu değiştirmez.</p>`;
}
function buildRaceMarkup(race, repeatedJockeyCount) {
    const contextLabels = [race.weather && `Hava: ${race.weather}`, race.trackCondition && `Pist: ${race.trackCondition}`, race.surfaceChange && `Pist değişikliği: ${race.surfaceChange}`].filter(Boolean).map(escapeHtml).join(" · ");
    const locationLabel = [race.city, race.country].filter(Boolean).join(" · ");
    const distanceLabel = Number.isFinite(Number(race.distance)) && Number(race.distance) > 0 ? `${escapeHtml(race.distance)} m` : "Mesafe belirtilmedi";
    const heading = `<h3>${race.no}. Koşu${race.time ? ` · ${escapeHtml(race.time)}` : ""}${locationLabel ? ` · ${escapeHtml(locationLabel)}` : ""} · ${distanceLabel} ${escapeHtml(race.surface)} <span class="muted">· ${escapeHtml(race.raceTypeCategory || race.type)}${contextLabels ? ` · ${contextLabels}` : ""}</span></h3>`;
    if (race.finished) {
      const winner = race.horses.find((horse) => Number(horse.rank) === 1);
      const resultSummary = winner ? `resmî sonuç: ${escapeHtml(winner.name)} birinci` : "sonuç sırası okunamadı";
      return `<article class="race">${heading}<p class="alert">Sonuçlu koşu · ${resultSummary}. Bu ayak için tahmin gösterilmiyor.</p></article>`;
    }
    if (race.inProgress) return `<article class="race">${heading}<p class="alert">Yarış devam ediyor · sonuç bekleniyor. Bu ayak için tahmin gösterilmiyor.</p></article>`;
    const ranked = window.RaceEkuri.selectionUnits(scoreRace(race, { snapshot: analysisSnapshot }));
    const leaderGap = ranked.length > 1 ? Number((ranked[0].score - ranked[1].score).toFixed(1)) : 0;
    const lowEvidenceLeader = Boolean(ranked[0] && (ranked[0].confidence === "Düşük" || Number(ranked[0].independentCoverage) < MIN_SINGLE_COVERAGE));
    const singleNote = lowEvidenceLeader
      ? `Güvenilir tek at belirlemek için bağımsız veri yetersiz (kapsam %${ranked[0].independentCoverage}). İlk sıra yalnızca mevcut verilerin göreli sıralamasıdır; güçlü seçim veya kazanma olasılığı değildir.`
      : ranked.length > 1
        ? `Lider farkı ${leaderGap} puan · bültendeki kullanılabilir sinyal kapsamı %${ranked[0].coverage}. Yalnızca yarış öncesi doğrulanmış arşiv verileri kullanılır. Bu göreli puan farkı kazanma olasılığı değildir.`
        : "Bültende tek koşabilir at bulundu; bu, kazanma garantisi veya olasılık tahmini değildir.";
    const potentialHorses = [...new Map(ranked
      .flatMap((unit) => Array.isArray(unit.members) && unit.members.length ? unit.members : [unit])
      .filter((horse) => horse?.signal === "Sürpriz adayı")
      .map((horse) => [`${horse.number ?? horse.name}`, horse])).values()].slice(0, 3);
    const potentialNote = potentialHorses.length
      ? `<p class="hint">Bülten potansiyeli: ${potentialHorses.map((horse) => `#${Number.isSafeInteger(horse.number) && horse.number > 0 ? horse.number : "?"} ${escapeHtml(horse.name || "isimsiz at")}`).join(" · ")}. Arşiv geçmişi olmasa da HP, form ve piyasa ayrışması nedeniyle izlenir; kupon optimizasyonunda ek kapsama adayı olabilir. Kazanma garantisi değildir.</p>`
      : "";
    const ekuriCounts = new Map();
    for (const horse of race.horses) {
      const group = window.RaceEkuri.normalizeGroup(horse.couplingGroup);
      if (group) ekuriCounts.set(group, (ekuriCounts.get(group) || 0) + 1);
    }
    const ekuriPairCount = [...ekuriCounts.values()].filter((count) => count > 1).length;
    const regionalModelNote = race.countryCode && ranked.some((horse) => !horse.countryContextAvailable)
      ? "Ülke/hipodrom için doğrulanmış ayrı model verisi bulunmadığından genel model kullanılıyor."
      : "";
    const relationshipNote = `<details class="analysis-note"><summary>Veri kapsamı ve eküri notu</summary><p class="hint historical-summary">Bu analiz bülten verilerini, varsa yarış tarihinden önceki doğrulanmış geçmişi (at/jokey, pist, mesafe, sıklet, takı, rakip ve soy hattı) birlikte değerlendirir. Eşleşme yoksa alan bilinmiyor bırakılır. ${repeatedJockeyCount ? `${repeatedJockeyCount} jokey bültende birden fazla ayakta görünüyor.` : "Bültende ayaklar arasında tekrarlanan jokey yok."} Eküri yalnızca bültendeki açık eküri kodu aynı olan atlarda uygulanır; ${ekuriPairCount ? `${ekuriPairCount} eküri grubu bulundu.` : "bu bültende açık eküri kodu bulunmadı."} Eksik değerler bilinmiyor olarak bırakılır; geçmiş kayıtlarla tamamlanmaz.${regionalModelNote ? ` ${regionalModelNote}` : ""}</p></details>`;
    let metricTable = "";
    if (ranked.length) {
      const analysisTableKey = `t${analysisTableSequence++}`;
      analysisTableCache.set(analysisTableKey, ranked);
      metricTable = `<details class="analysis-details" data-analysis-table-key="${analysisTableKey}"><summary>Detaylı analiz tablosu</summary><div data-analysis-table-body></div></details>`;
    }
    return `<article class="race">${heading}<p class="hint">${singleNote}</p>${valueFlagMarkup(ranked, race)}${potentialNote}${relationshipNote}${ranked.length ? ranked.map((horse, index) => `<div class="horse"><strong class="horse-number"><small>AT NO</small>${Number.isSafeInteger(horse.number) && horse.number > 0 ? horse.number : "—"}</strong><span class="horse-info"><strong>${escapeHtml(horse.name || "İsimsiz at")}</strong>${index === 0 ? ` <small class="leader-label">${lowEvidenceLeader ? "Sıra lideri · düşük güven" : "Lider"}</small>` : ""}${horse.isCoupled ? `<small>Eküri · ${horse.members.map((member) => `#${member.number} ${escapeHtml(member.name)}`).join(" + ")}</small>` : ""}<small>${escapeHtml(horse.signal || "Sinyal yok")}</small><small>Bağımsız model puanı ${Number.isFinite(horse.performanceScore) ? horse.performanceScore.toFixed(1) : "—"} · piyasa desteği ${Number.isFinite(horse.marketScore) ? `${horse.marketScore.toFixed(1)}/100` : "veri yok"} · piyasa hariç model sırası #${horse.reasoning?.withoutMarketRank || "—"} · piyasa sırası #${horse.marketRank || "—"}</small><small>Veri güveni: ${escapeHtml(horse.confidence || "Düşük")} · kapsam %${Number(horse.coverage) || 0} · bağımsız veri %${Number(horse.independentCoverage) || 0}</small><small>${horse.missingSignals?.length ? `Eksik sinyal: ${horse.missingSignals.map(escapeHtml).join(", ")}` : "Kullanılabilir sinyal grupları mevcut"}${horse.marketConflict ? " · AGF ve oran ayrışıyor; piyasa etkisi otomatik azaltıldı" : ""}</small><small>Sınıf kalitesi ${horse.features.classHistory === null ? "—" : horse.features.classHistory.toFixed(1)} · ${escapeHtml(formatClassMovement(horse.classMovement))}</small><small>${escapeHtml(formatLatestRaceTime(horse.recentTime))} · ${escapeHtml(formatHistoricalPace(horse.timePace))}${horse.timedStarts ? ` · ${horse.timedStarts} eşleşen start` : ""}</small><small>Soy hattı ${horse.features.pedigree === null ? "verisi yok" : `${horse.features.pedigree.toFixed(1)} · ${escapeHtml(horse.pedigreeSource || "kaynak belirtilmedi")}`}</small></span>${reasoningMarkup(horse)}${horseStrategyMarkup(horse)}<span class="score"><small>PUAN</small>${horse.score.toFixed(1)}</span><small class="horse-meta">${horse.agf === null ? "AGF yok" : `AGF %${horse.agf}`}${horse.odds === null ? " · Oran yok" : ` · Oran ${horse.odds}`}${horse.hp === null ? " · HP yok" : ` · HP ${horse.hp}`}${Number.isFinite(horse.daysSinceLastRace) ? ` · KGS ${horse.daysSinceLastRace} gün` : " · KGS yok"}</small></div>`).join("") : "<p class=muted>Koşabilir at bulunamadı.</p>"}${distanceDosageMarkup(ranked)}${consensusRankingMarkup(ranked, marketMovementMarkup(race))}${secondOpinionMarkup(ranked, race)}${metricTable}</article>`;
}
function yieldToBrowser() {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}
function featureCoverageOf(races) {
  const filled = new Set();
  const weights = window.RaceScoring?.BASE_WEIGHTS;
  if (!weights) return null;
  const keys = Object.keys(weights);
  for (const race of Array.isArray(races) ? races : []) {
    let scored = [];
    if (race && !race.finished && !race.inProgress) {
      try {
        scored = scoreRace(race, { snapshot: analysisSnapshot });
      } catch {
        scored = [];
      }
    }
    for (const horse of scored.length ? scored : race?.horses || []) {
      for (const key of keys) if (Number.isFinite(horse?.features?.[key])) filled.add(key);
    }
  }
  return filled;
}
function formulaMedian(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted.length % 2 ? sorted[Math.floor(sorted.length / 2)] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
}

const FORMULA_LAB_MAX_RUNS = 400;
let formulaLabRunTimer = null;
let formulaLabSaveTimer = null;

function formulaLabNumber(id, fallback) {
  const raw = $(id)?.value;
  if (raw === null || raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}
function formulaLabParams() {
  return {
    beta: formulaLabNumber("formulaBenterBeta", 0.9),
    kelly: formulaLabNumber("formulaKellyFraction", 0.25),
    beyer: formulaLabNumber("formulaBeyerK", 0.18),
    weights: {
      rating: formulaLabNumber("formulaRatingWeight", 0),
      form: formulaLabNumber("formulaFormWeight", 0),
      market: formulaLabNumber("formulaMarketWeight", 0),
      timeFit: formulaLabNumber("formulaTimeWeight", 0),
      classHistory: formulaLabNumber("formulaClassWeight", 0),
      jockeyFit: formulaLabNumber("formulaJockeyWeight", 0),
      weightFit: formulaLabNumber("formulaWeightFit", 0)
    }
  };
}
function formulaLabRecordLookup() {
  return new Map((Array.isArray(state.formulaLabRuns) ? state.formulaLabRuns : []).map((run) => [run.key, run]));
}
// The lab records its own top picks so a later result paste can score them. The record keeps an
// existing evaluation when the bulletin is re-analysed with different parameters.
function recordFormulaLabRaces(races, params) {
  if (!Array.isArray(races) || !races.length) return false;
  const records = formulaLabRecordLookup();
  let changed = false;
  for (const race of races) {
    const key = FormulaLab.runKey(race.date, race.city, race.no);
    if (!key) continue;
    const picks = FormulaLab.topPicks(race.rows, 3);
    if (!picks.length) continue;
    const existing = records.get(key);
    // Once a race is scored, its record is frozen: re-tuning β or the weights after the result
    // must not rewrite the picks that were actually scored (that would be hindsight).
    if (existing?.evaluated) continue;
    const same = existing
      && JSON.stringify(existing.picks) === JSON.stringify(picks)
      && JSON.stringify(existing.params) === JSON.stringify(params);
    if (same) continue;
    records.set(key, {
      ...(existing || {}),
      key,
      date: String(race.date || "").slice(0, 10),
      city: String(race.city || ""),
      raceNo: Number(race.no),
      at: new Date().toISOString(),
      params,
      picks
    });
    changed = true;
  }
  if (!changed) return false;
  state.formulaLabRuns = [...records.values()]
    .sort((left, right) => String(left.at || "").localeCompare(String(right.at || "")))
    .slice(-FORMULA_LAB_MAX_RUNS);
  return true;
}
function scheduleFormulaLabSave() {
  window.clearTimeout(formulaLabSaveTimer);
  formulaLabSaveTimer = window.setTimeout(() => { void saveState({ updateViews: false }); }, 1000);
}
function evaluateFormulaLabRun(date, city, raceNo, winner) {
  const key = FormulaLab.runKey(date, city, raceNo);
  if (!key || !Array.isArray(state.formulaLabRuns)) return false;
  let changed = false;
  state.formulaLabRuns = state.formulaLabRuns.map((run) => {
    if (run.key !== key) return run;
    const result = FormulaLab.evaluateRun(run, winner?.number, new Date().toISOString());
    if (!result) return run;
    changed = true;
    return { ...run, ...result, winnerName: String(winner?.name || run.winnerName || "") };
  });
  return changed;
}
function formulaLabRecordSummaryText() {
  const runs = Array.isArray(state.formulaLabRuns) ? state.formulaLabRuns : [];
  const summary = FormulaLab.summarizeRuns(runs);
  if (!summary.total) {
    const missingKey = Array.isArray(lastAnalysis) && lastAnalysis.length
      && lastAnalysis.every((race) => !String(race.date || "").trim() || !String(race.city || "").trim());
    return missingKey
      ? "Formül laboratuvarı kaydı: bültende tarih/hipodrom okunamadığı için koşular izlemeye alınamadı; tablo yine hesaplanır."
      : "Formül laboratuvarı kaydı: bülten analiz edilince koşular otomatik kaydedilir; sonuç girdikçe isabet burada izlenir.";
  }
  const percent = (hits) => summary.evaluated ? ` (%${(hits / summary.evaluated * 100).toFixed(1)})` : "";
  const currentDate = String(lastAnalysis?.[0]?.date || "").slice(0, 10);
  const currentCity = normalize(lastAnalysis?.[0]?.city || "");
  const current = currentDate ? runs.filter((run) => run.date === currentDate && normalize(run.city || "") === currentCity) : [];
  const currentEvaluated = current.filter((run) => run.evaluated === true).length;
  const currentText = current.length ? ` · bu bültende ${current.length} koşu kayıtlı${currentEvaluated ? ` (${currentEvaluated} sonuçlandı)` : ""}` : "";
  return `Formül laboratuvarı kaydı: ${summary.total} koşu izlendi · ${summary.evaluated} sonuçlandı · Benter lideri ${summary.top1Hits}/${summary.evaluated}${percent(summary.top1Hits)} · ilk-3 ${summary.top3Hits}/${summary.evaluated}${percent(summary.top3Hits)}${currentText}.`;
}
function updateFormulaLabRecordLine() {
  const target = $("formulaLabRecord");
  if (target) target.textContent = formulaLabRecordSummaryText();
}

function renderFormulaLab() {
  const output = $("formulaLabOutput");
  if (!output) return;
  updateFormulaLabRecordLine();
  if (!lastAnalysis?.length || !lastParsedRaces?.length) {
    output.innerHTML = '<p class="hint">Önce bülteni yapıştırıp analizi başlatın.</p>';
    return;
  }
  const params = formulaLabParams();
  const beta = params.beta;
  const fraction = params.kelly;
  const weightCoefficient = params.beyer;
  const customWeights = params.weights;
  const races = lastAnalysis.map((race) => {
    const parsed = lastParsedRaces.find((item) => Number(item.no) === Number(race.no));
    if (!parsed) return null;
    const byNumber = new Map((parsed.horses || []).filter((horse) => !horse.scratched).map((horse) => [Number(horse.number), horse]));
    const horses = (race.horses || []).filter((horse) => byNumber.has(Number(horse.number)));
    if (horses.length < 2) return null;
    const odds = horses.map((horse) => Number(byNumber.get(Number(horse.number)).odds) || 0);
    const agf = horses.map((horse) => Number(byNumber.get(Number(horse.number)).agf) || 0);
    const model = horses.map((horse) => Number(horse.modelShare) || 0);
    const customScores = horses.map((horse) => Number(RaceScoring?.weightedFeatureScore?.(horse.features, customWeights)?.score));
    const weightSum = Object.values(customWeights).reduce((sum, value) => sum + value, 0);
    const custom = weightSum > 0 && customScores.every((value) => Number.isFinite(value))
      ? FormulaLab.softmax(customScores, 10)
      : model;
    const market = FormulaLab.marketProbabilities(odds, agf);
    const blended = FormulaLab.benter(custom, market, beta);
    // The analysis table shows the gamma-calibrated probability; the lab must use the same scale
    // so "Model %" is comparable, not a second, sharper number with the same label.
    const modelDisplay = window.RaceProbabilityCalibration?.calibrate?.(model) || model;
    const second = window.RaceHarville?.secondPlace?.(blended) || [];
    const times = horses.map((horse) => FormulaLab.parseTime(byNumber.get(Number(horse.number)).bestTime)).filter((value) => Number.isFinite(value) && value > 0);
    const par = times.length ? formulaMedian(times) : null;
    const distance = Number(race.distance) || Number(parsed.distance) || null;
    const rows = horses.map((horse, index) => {
      const source = byNumber.get(Number(horse.number));
      const beyer = par && distance ? FormulaLab.beyer(FormulaLab.parseTime(source.bestTime), Number(source.weight), distance, par, weightCoefficient) : null;
      const fairOdds = market[index] > 0 ? 1 / market[index] : null;
      const kelly = FormulaLab.kelly(blended[index], fairOdds, fraction);
      return { number: horse.number, name: horse.name, model: modelDisplay[index] * 100, custom: custom[index] * 100, market: market[index] * 100, blended: blended[index] * 100, benter: blended[index] * 100, top2: (blended[index] + (second[index] || 0)) * 100, kelly, beyer };
    }).sort((a, b) => b.blended - a.blended);
    return { no: race.no, date: race.date, city: race.city, rows };
  }).filter(Boolean);
  if (!races.length) {
    output.innerHTML = '<p class="hint">Formül için yeterli at/AGF/oran verisi yok.</p>';
    return;
  }
  if (recordFormulaLabRaces(races, params)) scheduleFormulaLabSave();
  updateFormulaLabRecordLine();
  const records = formulaLabRecordLookup();
  const marketMissing = races.every((race) => race.rows.every((row) => !(row.market > 0)));
  const marketNote = marketMissing
    ? '<p class="hint">Bu bültende AGF/oran yok; Benter sütunu özel modele eşitlenir.</p>'
    : '';
  output.innerHTML = marketNote + races.map((race) => {
    const record = records.get(FormulaLab.runKey(race.date, race.city, race.no));
    const tracking = record?.evaluated
      ? ` · kayıt: kazanan #${record.winnerNumber} ${escapeHtml(record.winnerName || "")} · lider ${record.top1Hit ? "✓" : "✗"} · ilk-3 ${record.top3Hit ? "✓" : "✗"}`
      : record ? " · kayıt izleniyor" : "";
    return `<h3>${race.no}. Koşu${tracking}</h3><table class="formula-lab-table"><thead><tr><th>At</th><th>Model %</th><th>Özel %</th><th>Piyasa %</th><th>Benter %</th><th>İlk-2 %</th><th>Kelly</th><th>Beyer</th></tr></thead><tbody>${race.rows.map((row) => `<tr><td>${row.number} ${escapeHtml(row.name)}</td><td>${row.model.toFixed(1)}</td><td>${row.custom.toFixed(1)}</td><td>${row.market.toFixed(1)}</td><td>${row.blended.toFixed(1)}</td><td>${row.top2.toFixed(1)}</td><td>${row.kelly === null ? '–' : row.kelly.toFixed(3)}</td><td>${row.beyer === null ? '–' : row.beyer.toFixed(1)}</td></tr>`).join('')}</tbody></table>`;
  }).join('');
}

async function renderAnalysis(races, targetId = "kosuSonucAlani") {
  const target = $(targetId);
  lastFeatureCoverage = featureCoverageOf(races);
  renderDeterministicModelInventory();
  const repeatedJockeyCount = window.RaceRelations.repeatedJockeysAcrossLegs(races);
  const renderToken = ++analysisRenderToken;
  analysisReasoningCache.clear();
  analysisReasoningSequence = 0;
  analysisTableCache.clear();
  analysisTableSequence = 0;
  target.innerHTML = "";
  target.setAttribute("aria-busy", "true");
  try {
    for (const race of races) {
      if (renderToken !== analysisRenderToken) return;
      try {
        target.insertAdjacentHTML("beforeend", buildRaceMarkup(race, repeatedJockeyCount));
      } catch (error) {
        console.error("Race render failed:", race?.no, error);
        target.insertAdjacentHTML("beforeend", `<article class="race"><p class="alert error">${escapeHtml(String(race?.no || "—"))}. koşu görüntülenemedi; diğer koşular etkilenmedi.</p></article>`);
      }
      await yieldToBrowser();
    }
  } finally {
    if (renderToken === analysisRenderToken) target.removeAttribute("aria-busy");
  }
  if (renderToken === analysisRenderToken) renderFormulaLab();
}
function couponLegsForRaces(races, listFirst = document.getElementById("listOrderToggle")?.checked !== false) {
  const marketFirst = analysisSnapshot?.activeModel?.source !== "shared-validated";
  return races.map((race) => {
    const ranked = window.RaceEkuri.selectionUnits(scoreRace(race, { snapshot: analysisSnapshot }));
    const countryCode = String(race.countryCode || race.country || "").toLocaleUpperCase("tr-TR");
    const foreignContext = Boolean(countryCode && !["TR", "TÜRKİYE", "TURKIYE", "TURKEY"].includes(countryCode));
    return window.RacePipeline.buildCouponLeg(race, ranked, { foreignContext, marketFirst, listFirst });
  });
}
function buildCoupon(races, budget, unit, mode = "auto") {
  const audit = window.BulletinQuality.auditCouponPool(races);
  if (!audit.ok) {
    if (audit.code === "finished-race" || audit.code === "race-in-progress") {
      const analysisOnly = window.CouponOptimizer.buildAnalysisOnlyPool(races, (race) => window.RaceEkuri.selectionUnits(scoreRace(race, { snapshot: analysisSnapshot })));
      return { incompleteStarted: true, races, analysisOnly, finishedNos: audit.finishedNos || [], inProgressNos: audit.inProgressNos || [] };
    }
    return { error: audit.error };
  }
  const marketFirst = analysisSnapshot?.activeModel?.source !== "shared-validated";
  const listFirst = document.getElementById("listOrderToggle")?.checked !== false;
  const breakMode = document.getElementById("breakModeToggle")?.checked !== false;
  const openLegs = couponLegsForRaces(races, listFirst);
  if (openLegs.some(({ ranked }) => !ranked.length)) return { error: "Açık ayaklardan birinde koşabilir at bulunamadı." };
  if (!Number.isFinite(unit) || unit <= 0) return { error: "Kolon birim fiyatı 0'dan büyük olmalı; Kupon ayarları bölümündeki “Kolon birim fiyatı (TL)” alanını doldurun." };
  const picks = window.RacePipeline.legsToPicks(openLegs);
  const smallSixMode = document.getElementById("smallSixMode")?.value || "form";
  const surpriseCount = smallSixMode === "form+surprise4" ? 4 : 2;
  const planned = window.RacePipeline.planCoupon(picks, budget, unit, mode, { smallSix: smallSixMode, surpriseCount, breakMode });
  if (!planned.ok) return { error: planned.error };
  const { plan, selectedMode, modeReason, modeSelection } = planned;
  const columns = plan.columns;
  const maxColumns = plan.maxColumns;
  const budgetExceeded = plan.budgetExceeded;

  for (const pick of picks) {
    pick.budgetNarrowed = plan.budgetNarrowed;
    pick.excludedHorses = pick.ranked.slice(pick.count).flatMap((unit) => unit.members || [unit]);
  }
  const longshotSingles = window.CouponOptimizer.findLongshotSingles(picks);
  const smallKurgu = window.RaceSmallKurgu?.options(picks, unit, budget) || [];
  return { picks, columns, total: plan.total, budget: plan.referenceBudget, maxColumns, budgetNarrowed: plan.budgetNarrowed, budgetCoverageLimited: plan.budgetCoverageLimited, budgetExceeded, finishedNos: [], mode: plan.mode || selectedMode, autoMode: mode === "auto", modeReason, modeMetrics: modeSelection.metrics || null, coverageByLeg: plan.coverageByLeg || null, marketCoverageByLeg: plan.marketCoverageByLeg || null, sixLegProbability: plan.sixLegProbability || null, marketFirst, listFirst, breakMode: Boolean(plan.breakMode), marketFloorApplied: picks.some((pick) => pick.marketFloorApplied), longshotSingles, longshotSingleCount: longshotSingles.length, wildcardApplied: Boolean(plan.wildcardApplied), wildcardByLeg: plan.wildcardByLeg || [], surpriseApplied: Boolean(plan.surpriseApplied), surpriseByLeg: plan.surpriseByLeg || [], smallKurgu, smallSixMode };
}
function formatAgf(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? `%${number}` : "—";
}
function formatOdds(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number.toFixed(2) : "—";
}
function singleRecommendationsMarkup(coupon) {
  const candidates = window.CouponOptimizer.rankSingleCandidates(coupon.picks || []);
  if (!candidates.length) return "";
  const items = candidates.map(({ pick, leader, score, eligible, rank }) => {
    const label = eligible
      ? rank === 1 ? "💎 Önerilen 1. Tek" : rank <= 3 ? `🎯 Önerilen ${rank}. Tek` : `Önerilen ${rank}. Tek`
      : rank === 1 ? "💎 En güçlü tek aday" : `Tek aday ${rank}`;
    const number = Number.isSafeInteger(leader.number) && leader.number > 0 ? `#${leader.number}` : "No belirtilmemiş";
    const agfText = formatAgf(leader.agf);
    const agf = agfText === "—" ? "AGF yok" : `AGF ${agfText}`;
    const status = eligible ? "Tek adayı" : "Çoklu ayak · tek değil";
    return `<li><strong>${label}</strong> · ${pick.no}. koşu ${number} ${escapeHtml(leader.name || "İsimsiz at")} <small>${status} · Tek güven ${score.toFixed(1)} · ${agf}</small></li>`;
  }).join("");
  return `<details class="coupon-singles" open><summary>Tek önerileri · Tek güven skoru</summary><p class="hint">Tek güven = (1.-2. fark) × 2.5 + (1.-3. fark) × 1.0 + AGF × 0.4. Yalnızca doğrulanmış/güvenli ayaklar tek adayıdır; diğerleri çoklu ayağa bırakılır. Kazanma garantisi değildir.</p><ol>${items}</ol></details>`;
}

function smallKurguMarkup(coupon) {
  const plans = Array.isArray(coupon.smallKurgu) ? coupon.smallKurgu : [];
  if (!plans.length || !window.RaceSmallKurgu) return "";
  const best = window.RaceSmallKurgu.recommended(plans);
  const rows = plans.map((plan) => {
    const legs = plan.legs.map((leg) => `${leg.no}. ayak ${leg.count} at`).join(" · ");
    const highlight = best && best.key === plan.key ? ' class="small-kurgu-best"' : "";
    return `<tr${highlight}><td><strong>${escapeHtml(plan.label)}</strong><br><small>${escapeHtml(legs)}</small></td><td>${plan.columns}</td><td>${plan.total.toFixed(2)} TL</td><td>%${plan.archive.first.toFixed(1)} / %${plan.archive.second.toFixed(1)}</td><td>%${plan.archive.firstNear.toFixed(1)} / %${plan.archive.secondNear.toFixed(1)}</td><td>${plan.affordable ? "Bütçe içinde" : "Bütçe üstü"}</td></tr>`;
  }).join("");
  const recommendation = best
    ? `<p class="hint"><strong>Öneri:</strong> ${escapeHtml(best.label)} · ${best.columns} kolon · ${best.total.toFixed(2)} TL · tam %${best.archive.first.toFixed(1)} (1. Altılı) / %${best.archive.second.toFixed(1)} (2. Altılı)</p>`
    : "";
  return `<details class="small-kurgu" open><summary>Küçük kurgu · 2-6 ayak, 2-6 at (Altılı değil)</summary><p class="hint">Küçük bütçede 6/6 yerine daha sık kazanmak için seçilmiş ayaklarda 2-6 at. Ayaklar, seçilecek at sayısına göre AGF kapsamı en yüksek olandan seçilir. Oranlar 261 havuzluk arşiv taramasıdır (155 birinci / 106 ikinci havuz); garanti değildir. “1 eksik” bir ayak kaçınca kazanma oranıdır.</p>${recommendation}<div class="analysis-table-wrap"><table class="analysis-table"><thead><tr><th>Kurgu</th><th>Kolon</th><th>Tutar</th><th>Tam (1./2.)</th><th>1 eksik (1./2.)</th><th>Bütçe</th></tr></thead><tbody>${rows}</tbody></table></div><p class="hint">Sık kazanmak için <strong>2 ayak × 4-6 at</strong> (16-36 kolon) en yüksek tam isabeti verir; daha yüksek ikramiye için <strong>3 ayak × 3-4 at</strong> (27-64 kolon). 6/6 Altılı aşağıdaki ana kupondur.</p></details>`;
}

function formatCoupon(coupon, poolTitle) {
  if (coupon.error) return `<article class="card coupon-detail"><h3>${escapeHtml(poolTitle)}</h3><p class="coupon-intro">${escapeHtml(coupon.error)}</p></article>`;
  if (coupon.incompleteStarted) {
    const previewByRace = new Map((coupon.analysisOnly || []).map((leg) => [leg.no, leg]));
    const legs = coupon.races.map((race) => {
      const preview = previewByRace.get(Number(race.no));
      const winner = race.finished ? race.horses.find((horse) => Number(horse.rank) === 1) : null;
      const winnerNumber = Number(winner?.horseNumber ?? winner?.no);
      const status = race.finished
        ? winner
          ? Number.isSafeInteger(winnerNumber) && winnerNumber > 0
            ? `Sonuçlandı · kazanan #${winnerNumber} ${escapeHtml(winner.name)}`
            : `Sonuçlandı · kazanan ${escapeHtml(winner.name)} (1. sıra)`
          : "Sonuçlandı · bitiriş sırası okunamadı"
        : race.inProgress
          ? "Devam ediyor · sonuç bekleniyor; tahmin gösterilmiyor"
          : `Açık · analiz adayı (oynanamaz): ${(preview?.candidates || []).map((horse) => `#${Number.isSafeInteger(Number(horse.number)) && Number(horse.number) > 0 ? Number(horse.number) : "?"} ${escapeHtml(horse.name || "İsimsiz at")}`).join(" · ") || "yeterli aday yok"}`;
      return `<li class="coupon-leg"><strong>${race.no}. Koşu</strong><div class="coupon-horses"><span class="coupon-horse">${status}</span></div></li>`;
    }).join("");
    const blockedLabels = [
      ...coupon.finishedNos.map((number) => `${number}. koşu tamamlandı`),
      ...coupon.inProgressNos.map((number) => `${number}. koşu devam ediyor`)
    ];
    return `<article class="card coupon-detail"><header><h3>${escapeHtml(poolTitle)} · kupon oluşturulmadı</h3><p class="coupon-intro">Açık olmayan ayaklar: ${escapeHtml(blockedLabels.join(", "))}. Bu bölüm yalnızca başlamamış ayaklardaki ilk üç model adayını gösteren analiz özetidir; oynanabilir kupon, kolon veya tutar değildir. Başlamış/tamamlanmış koşular için tahmin sunulmaz. Geçerli kupon için altı ayağın da başlamamış olması gerekir.</p></header><ol class="coupon-legs">${legs}</ol></article>`;
  }
  if (coupon.completedOnly) return `<article class="card coupon-detail"><h3>${escapeHtml(poolTitle)}</h3><p class="coupon-intro">Koşular tamamlandı; kupon oluşturulmadı.</p></article>`;

  const sixHunter = coupon.mode === "sixHunter";
  const breakPlan = coupon.mode === "break";
  const sixHunterProbability = Number(coupon.sixLegProbability);
  const autoModeNote = coupon.autoMode
    ? `<p class="coupon-auto-mode">Sistem seçimi: <strong>${sixHunter ? "6/6 avcısı" : breakPlan ? "Kırılma kurgusu" : "Dengeli"}</strong> · ${escapeHtml(coupon.modeReason || "bütçe ve ayak yapısına göre otomatik.")}</p>`
    : "";
  const marketFirstNote = coupon.marketFirst && !coupon.listFirst
    ? `<p class="coupon-auto-mode">Piyasa öncelikli kupon: paylaşılan model doğrulanmadığı için her ayakta piyasa ilk 2 atı ile model ilk 2 atı birleştirilir; kalan sıra AGF/oran ile belirlenir.</p>`
    : "";
  const listOrderNote = coupon.listFirst
    ? `<p class="coupon-auto-mode">Liste sırası: ilk 3 seçim 16 sinyalli listeden, 4.+ seçimler piyasa (AGF/oran) sırasından. Arşivde 4/6+ 300 TL'de +4,5 puan (p=0,046), 600 TL'de +4,2 puan (5/5 kat pozitif). Kapatırsanız kupon piyasa öncelikli birleşime döner.</p>`
    : "";
  const breakNote = coupon.breakMode
    ? `<p class="coupon-auto-mode">Kırılma kurgusu: derişik ayaklar tek ata indirildi, kolonlar kırılma ayaklarına yığıldı. Arşivde 4/6+ 300 TL'de %48,1 → %56,0 (p=0,015, 5/5 tarih katı pozitif); 6/6 aynı seviyede. Formüller pusula; kesin kehanet değil. Kapatırsanız dengeli 2-at tabanına döner.</p>`
    : "";
  const marketCoverageNote = Array.isArray(coupon.marketCoverageByLeg) && coupon.marketCoverageByLeg.some((value) => Number.isFinite(value) && value < 60)
    ? `<p class="coupon-intro">Piyasa (AGF) kapsamı: ${coupon.marketCoverageByLeg.map((value, index) => `${index + 1}. ayak %${Number.isFinite(value) ? value : "—"}`).join(" · ")}. %60 altındaki ayaklarda 2 at piyasanın yarısından azını kapsıyor; bütçe izin veriyorsa 3-4 at seçin.</p>`
    : "";
  const wideLegCount = coupon.picks.filter((pick) => {
    const units = (pick.ranked || []).filter((unit) => Number(unit.agf) > 0);
    const total = units.reduce((sum, unit) => sum + Number(unit.agf), 0);
    const topThree = [...units].sort((a, b) => Number(b.agf) - Number(a.agf)).slice(0, 3).reduce((sum, unit) => sum + Number(unit.agf), 0);
    return total > 0 && topThree / total < 0.7;
  }).length;
  const poolQualityNote = wideLegCount >= 4
    ? `<p class="coupon-intro">Havuz kalitesi: ${wideLegCount} ayakta ilk-3 AGF payı %70'in altında (geniş ayak). Arşivde 4+ geniş ayaklı havuzlarda 4/6+ %45-49, en fazla 3 geniş ayaklı havuzlarda %63-65. Bu havuz daha zor; bütçeyi artırmadan 6/6 beklemeyin.</p>`
    : "";
  const formWildcards = coupon.wildcardByLeg.filter((entry) => entry.type !== "surprise");
  const surpriseWildcards = coupon.wildcardByLeg.filter((entry) => entry.type === "surprise");
  const formWildcardText = formWildcards.length
    ? `Form wildcard: ${formWildcards.map((entry) => `${entry.no}. ayak #${entry.number} ${escapeHtml(entry.name || "isimsiz at")} (form ${Number(entry.form).toFixed(1)})`).join(" · ")}.`
    : "";
  const surpriseWildcardText = surpriseWildcards.length
    ? `Sürpriz adayı: ${surpriseWildcards.map((entry) => `${entry.no}. ayak #${entry.number} ${escapeHtml(entry.name || "isimsiz at")} (puan ${Number(entry.score).toFixed(1)})`).join(" · ")}.`
    : "";
  const wildcardNote = (formWildcardText || surpriseWildcardText)
    ? `<p class="coupon-intro">${[formWildcardText, surpriseWildcardText, formWildcards.length ? "Form wildcard arşivi: 6/6 ~%3, 4/6+ ~%38-43." : "", surpriseWildcards.length ? "Sürpriz adayı arşivi: 300 TL'de 4/6+ ~%45 (standart ~%44); 6/6 değişmedi." : "", `Maliyet ${coupon.total.toFixed(2)} TL.`].filter(Boolean).join(" ")}</p>`
    : (coupon.smallSixMode === "form" || coupon.smallSixMode === "form+surprise" || coupon.smallSixMode === "form+surprise4")
      ? `<p class="coupon-intro">Form/Sürpriz wildcard: bu bütçede ek seçim yapılamadı. 6/6 için ortalama 213 TL (form) veya 960 TL (form + 2 sürpriz) gerekir; standart modda 6/6 ~%1.6, 4/6+ ~%31.</p>`
      : "";
  const widestIndex = Array.isArray(coupon.marketCoverageByLeg) && coupon.marketCoverageByLeg.length
    ? coupon.marketCoverageByLeg.reduce((best, value, index, array) => (Number.isFinite(value) && (best < 0 || value < array[best]) ? index : best), -1)
    : -1;
  const widestPick = widestIndex >= 0 ? coupon.picks[widestIndex] : null;
  const widestTarget = widestPick && Array.isArray(widestPick.ranked) ? Math.min(4, widestPick.ranked.length) : 0;
  const widestBudget = widestPick && widestTarget > (Number(widestPick.count) || 0) && coupon.columns > 0
    ? window.CouponOptimizer.requiredBudgetForPicks(coupon, widestIndex, widestTarget, coupon.total / coupon.columns)
    : null;
  const budgetForCoverageNote = widestBudget
    ? `<p class="coupon-intro">En geniş ayakta (${widestIndex + 1}. ayak) ${widestTarget} at için en az ${widestBudget.total.toFixed(2)} TL (${widestBudget.columns} kolon) gerekir; mevcut plan ${coupon.columns} kolon.</p>`
    : "";
  const unitPrice = coupon.columns > 0 ? coupon.total / coupon.columns : null;
  const coverageCosts = [4, 5, 6]
    .map((target) => window.CouponOptimizer.coverageCost(coupon, target, unitPrice))
    .filter(Boolean);
  const coverageCostNote = coverageCosts.length
    ? `<p class="coupon-intro">Kapsam maliyeti (tüm ayaklarda en az N at): ${coverageCosts.map((cost) => `${cost.target} → ${cost.columns} kolon / ${cost.total.toFixed(2)} TL`).join(" · ")}. Derin kazananları kapsamak için bütçe katlanır; 6/6 için her ayakta 5-6 at gerekebilir.</p>`
    : "";
  const expectationNote = `<p class="coupon-intro">6/6 düşük olasılıklı bir hedeftir; özellikle dar bütçede 5/6 veya 4/6 daha gerçekçi hedeftir. Kupon getirisi garanti değildir.</p>`;
  const sixHunterNote = sixHunter
    ? `<div class="alert">6/6 avcısı modu: piyasa favorileri bilinçli banko, düşük kapsamlı/kaotik ayaklar geniş tutuldu. ${couponProbabilityLabel(coupon, sixHunterProbability) || "Tahmini 6/6 —"}. Yüksek maliyet/varyans profili; banko tek-atlar doğrulanmış/güvenli tek-at değildir.</div>`
    : "";
  const longshotNote = coupon.longshotSingles?.length
    ? `<div class="alert">Uyarı: ${coupon.longshotSingles.map((entry) => `${entry.no}. koşu #${entry.number ?? "?"} ${escapeHtml(entry.name || "isimsiz at")} (piyasa sırası #${entry.marketRank})`).join(", ")} tek at seçildi ve piyasa sıralaması 4'ün dışında. Bu kupon piyasa koruması açısından güvenli değildir; bütçeyi artırıp kapsamı genişletin veya bu kuponu oynamayın.</div>`
    : "";
  const narrowedNote = coupon.budgetNarrowed && !coupon.budgetExceeded && !coupon.budgetCoverageLimited && !sixHunter
    ? `<div class="alert">Bütçe üst sınırına uymak için bazı ayaklarda daha az at seçildi; seçim sayısı tam kapsamın altında.</div>`
    : "";
  const warning = coupon.budgetExceeded
    ? `<div class="alert">Hesaplanan kupon bütçe üst sınırını aşıyor (${coupon.total.toFixed(2)} TL / ${coupon.budget.toFixed(2)} TL). Bu kupon bütçeye uygun değildir.</div>`
    : sixHunter
      ? sixHunterNote
      : coupon.budgetCoverageLimited
        ? `<div class="alert">Girilen bütçe tam kapsamı karşılamadığından kapsam bütçeye göre daraltıldı. Bu daha dar kapsamlı bir alternatiftir; tek-at seçimleri doğrulanmış/güvenli kabul edilmez. Tutar girilen üst sınırı aşmaz.</div>`
        : "";
  const lowConfidenceLegs = coupon.picks
    .filter((pick) => pick.ranked.length > 1 && pick.count > 1 && (pick.ranked[0]?.confidence === "Düşük" || Number(pick.ranked[0]?.independentCoverage) < MIN_SINGLE_COVERAGE))
    .map((pick) => `${pick.no}. koşu`);
  const lowConfidenceNote = lowConfidenceLegs.length
    ? `<p class="coupon-intro">Düşük güvenli ayaklarda tek atla daraltma yapılmadı; alternatifler korundu: ${lowConfidenceLegs.join(", ")}.</p>`
    : "";
  const completed = coupon.finishedNos?.length ? `<p class="coupon-intro">Koşulan ayaklar: ${coupon.finishedNos.map((no) => `${no}. koşu`).join(", ")}</p>` : "";
  const coverageNotes = coupon.picks.filter((pick) => pick.coverageCandidate).map((pick) => {
    const { number, name, modelRank } = pick.coverageCandidate;
    const included = pick.count > pick.coverageCandidateIndex;
    return `${pick.no}. koşu #${number ?? "?"} ${escapeHtml(name || "isimsiz at")} (model sırası #${modelRank}) ${included ? "ek kapsama adayı olarak kupona eklendi" : "bütçe nedeniyle ek kapsama dışında kaldı"}`;
  });
  const coverageNote = coverageNotes.length
    ? `<p class="coupon-intro">Bağımsız performans verisi piyasa sinyalinden ayrışan ek adaylar: ${coverageNotes.join(" · ")}. Bu etiket kazanma garantisi değildir.</p>`
    : "";
  const marketFavoriteNotes = coupon.picks
    .filter((pick) => pick.marketFavorite)
    .map((pick) => `${pick.no}. koşu #${pick.marketFavorite.number ?? "?"} ${escapeHtml(pick.marketFavorite.name || "isimsiz at")} (AGF ${formatAgf(pick.marketFavorite.agf)}, oran ${formatOdds(pick.marketFavorite.odds)}, model sırası #${pick.marketFavorite.modelRank}) piyasa favorisi olduğu için kupon sıralamasında korundu`);
  const marketFavoriteNote = marketFavoriteNotes.length
    ? `<p class="coupon-intro">Favori kontrolü: ${marketFavoriteNotes.join(" · ")}. AGF ve oran kazanma garantisi değildir.</p>`
    : "";
  const marketContenderNotes = coupon.picks
    .filter((pick) => pick.marketContender)
    .map((pick) => {
      const included = pick.count > pick.marketContenderIndex;
      return `${pick.no}. koşu #${pick.marketContender.number ?? "?"} ${escapeHtml(pick.marketContender.name || "isimsiz at")} (AGF ${formatAgf(pick.marketContender.agf)}, oran ${formatOdds(pick.marketContender.odds)}, AGF sırası #${pick.marketContender.agfRank || "—"}, oran sırası #${pick.marketContender.oddsRank || "—"}) ${included ? "ikinci/üçüncü piyasa adayı olarak kupona alındı" : "bütçe nedeniyle kapsam dışında kaldı"}`;
    });
  const marketContenderNote = marketContenderNotes.length
    ? `<p class="coupon-intro">Piyasa koruması: ${marketContenderNotes.join(" · ")}. Bu, modelin düşük AGF'li uzun atları tek başına öne çıkarmasını engeller; kazanma garantisi değildir.</p>`
    : "";
  const excludedPicks = coupon.picks.filter((pick) => pick.excludedHorses.length);
  const excludedNote = excludedPicks.length
    ? `<p class="coupon-intro">Bütçe nedeniyle alınmayan seçimler: ${excludedPicks.map((pick) => `${pick.no}. koşu: ${pick.excludedHorses.map((horse) => `${Number.isSafeInteger(horse.number) && horse.number > 0 ? `#${horse.number}` : "No belirtilmemiş"} ${escapeHtml(horse.name || "İsimsiz at")}`).join(", ")}`).join(" · ")}</p>`
    : "";
  const legs = coupon.picks.map((pick, legIndex) => {
    const selectedUnits = pick.ranked.slice(0, pick.count);
    const labels = selectedUnits.map((unit) => `<span class="coupon-horse">${Number.isSafeInteger(unit.number) && unit.number > 0 ? `#${unit.number}` : "No belirtilmemiş"} ${escapeHtml(unit.name)}</span>${unit.isCoupled ? `<small class="coupon-coupling-note">${unit.strongestEkuriSelection ? "Güçlü eküri önceliği · " : ""}Eküri ortağı: ${unit.members.slice(1).map((member) => `${Number.isSafeInteger(member.number) && member.number > 0 ? `#${member.number}` : "No belirtilmemiş"} ${escapeHtml(member.name)}`).join(", ")}. Eküri grubu tek seçimdir; gruptaki tüm atlar kapsanır ve ortak kazanırsa da bu seçim kazanır. Aynı ayakta sonraki bağımsız at ayrı seçim olarak eklenebilir.</small>` : ""}`).join("");
    return `<li class="coupon-leg"><strong>${legIndex + 1}. Ayak - Koşu ${pick.no} · <span class="difficulty-label difficulty-${escapeHtml(pick.difficulty?.key || "unknown")}">${escapeHtml(pick.difficulty?.label || "Belirsiz")}</span></strong><div class="coupon-horses">${labels}</div><details class="coupon-leg-detail"><summary>Ayak gerekçesi</summary><p class="coupon-leg-reason">${escapeHtml(window.CouponOptimizer.describeLegSelection(pick))}</p></details></li>`;
  }).join("");
  const couponIntro = sixHunter
    ? `6/6 avcısı · piyasa favorilerine banko, kaotik ayaklara geniş seçim. ${couponProbabilityLabel(coupon, sixHunterProbability) || "Tahmini 6/6 —"}; kazanç garantisi değildir.`
    : `Bütçe üst sınırı içinde model önerisi. Eküri grubu tek seçim sayılır; gerçek bahis yapılmaz.`;
  const detailNotes = `<p class="coupon-intro">Kupon, bütçe tam kapsamı karşılamadığında kapsam daraltılır ve tek-at seçimleri doğrulanmış/güvenli kabul edilmez. 0 bütçe tam kapsamlı öneri üretir.</p>${narrowedNote}${lastPreRaceCheck}${autoModeNote}${marketFirstNote}${listOrderNote}${breakNote}${marketCoverageNote}${poolQualityNote}${wildcardNote}${budgetForCoverageNote}${coverageCostNote}${expectationNote}${lowConfidenceNote}${completed}${marketFavoriteNote}${marketContenderNote}${coverageNote}${excludedNote}`;
  const extraSuggestions = `${smallKurguMarkup(coupon)}${sixHunter ? "" : singleRecommendationsMarkup(coupon)}`;
  return `<article class="card coupon-detail"><header><h3>${escapeHtml(poolTitle)}</h3><div class="coupon-total"><strong>${coupon.columns} kolon · ${coupon.total.toFixed(2)} TL</strong><span>${coupon.budget > 0 ? `Bütçe üst sınırı ${coupon.budget.toFixed(2)} TL` : "Bütçe sınırı yok"} · gerçek bahis yapılmaz</span></div><p class="coupon-intro">${couponIntro}</p></header>${longshotNote}${warning}<ol class="coupon-legs">${legs}</ol><details class="coupon-notes"><summary>Kupon gerekçesi, kapsam ve ek öneriler</summary>${detailNotes}${extraSuggestions}</details></article>`;
}
const POOL_KEYS = ["first", "second", "third", "fourth", "fifth", "sixth"];
const POOL_ORDINALS = ["Birinci", "İkinci", "Üçüncü", "Dördüncü", "Beşinci", "Altıncı"];
function getPoolKey(index) {
  return POOL_KEYS[index] || `pool${index + 1}`;
}
function getPoolLabel(poolKey) {
  const knownIndex = POOL_KEYS.indexOf(poolKey);
  if (knownIndex >= 0) return `${POOL_ORDINALS[knownIndex]} altılı`;
  const numberedPool = /^pool(\d+)$/.exec(poolKey);
  return numberedPool ? `Altılı ${numberedPool[1]}` : "Altılı";
}
function updateUnitPriceHint({ apply = false, venueText = "", foreign = false } = {}) {
  const input = $("birimInput");
  const hint = $("birimFiyatOneri");
  if (!input || !window.CouponOptimizer?.recommendedUnitPrice) return;
  const recommended = window.CouponOptimizer.recommendedUnitPrice(venueText, { foreign });
  if (hint) hint.textContent = `Önerilen birim: ${recommended.price.toFixed(2)} TL · ${recommended.label}`;
  if (apply && input.dataset.auto !== "false") {
    input.value = recommended.price.toFixed(2);
    input.dataset.auto = "true";
  }
}

function setVenueNotice(text, isError = false) {
  const notice = $("venueNotice");
  if (!notice) return;
  notice.textContent = text;
  notice.classList.toggle("error", Boolean(isError));
  notice.style.color = isError ? "var(--red)" : "";
}
// A Ctrl+A copy of the TJK program page lists every meeting of the day in the same order, so the
// first tab is not the open card. The venue is then resolved from the card content (its horse names
// against the per-venue workout list) instead of the menu.
let venueDetection = { key: "", candidates: [], city: "", hits: 0, total: 0, runnerUp: null, pending: null };

function bulletinFingerprint(text) {
  const value = String(text || "");
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) hash = (hash * 31 + value.charCodeAt(index)) % 2147483647;
  return `${value.length}:${hash}`;
}

function venueDetectionFor(text, metadata) {
  const key = bulletinFingerprint(text);
  if (venueDetection.key === key) return venueDetection;
  const candidates = (window.RaceVenueDetection?.domesticCandidates?.(text) || []).slice(0, 3);
  const record = { key, candidates, city: "", hits: 0, total: 0, runnerUp: null, pending: null };
  venueDetection = record;
  if (candidates.length < 2) return record;
  const horseNames = (window.RaceParser?.parseRacesDetailed?.(text)?.races || [])
    .flatMap((race) => (race.horses || []).map((horse) => horse.name))
    .filter(Boolean);
  const date = metadata?.date || "";
  if (!horseNames.length || !date) return record;
  record.pending = (async () => {
    const workoutsByCity = {};
    await Promise.all(candidates.map(async (city) => {
      try {
        const response = await fetch(`/api/workouts?date=${encodeURIComponent(date)}&city=${encodeURIComponent(city)}`, { headers: { Accept: "application/json" } });
        if (!response.ok) return;
        const payload = await response.json();
        if (Array.isArray(payload.rows)) workoutsByCity[city] = payload.rows;
      } catch {
        // An unreachable workout list only removes the evidence; the venue then stays unset.
      }
    }));
    const picked = window.RaceVenueDetection?.pickVenueByWorkouts?.({ horseNames, candidates, workoutsByCity });
    if (picked) Object.assign(record, { city: picked.city, hits: picked.hits, total: picked.total, runnerUp: picked.runnerUp });
    return record;
  })();
  return record;
}

function syncVenueFromBulletin(text) {
  if (!window.RaceParser?.parseBulletinMetadata) return;
  const metadata = window.RaceParser.parseBulletinMetadata(text);
  const venues = window.RaceParser.parseBulletinVenues?.(text) || [];
  const venueText = [metadata.city, metadata.country].filter(Boolean).join(" · ");
  const foreign = Boolean(metadata.countryCode && String(metadata.countryCode).toLocaleUpperCase("tr-TR") !== "TR");
  if (metadata.city) {
    setVenueNotice(`${venueText} otomatik algılandı.`);
    updateUnitPriceHint({ apply: true, venueText, foreign });
    return;
  }
  const record = venueDetectionFor(text, metadata);
  if (record.candidates.length > 1) {
    const describe = (detected) => {
      if (detected?.city) {
        setVenueNotice(`${detected.city} · hipodrom içerikten doğrulandı (idman listesinde ${detected.hits}/${detected.total} at eşleşti).`);
        updateUnitPriceHint({ apply: true, venueText: `${detected.city} · Türkiye`, foreign: false });
      } else {
        setVenueNotice("Bültende birden fazla hipodrom var; yarış kartından kesinleştirilemedi, analiz hipodrom etiketi olmadan başlar.");
      }
    };
    if (record.pending) {
      setVenueNotice("Bültende birden fazla hipodrom var; hipodrom içerikten doğrulanıyor…");
      record.pending.then((detected) => {
        if (!detected || detected.key !== venueDetection.key) return;
        describe(detected);
      }).catch(() => describe(null));
    } else {
      describe(record);
    }
    updateUnitPriceHint({ apply: true, venueText: record.city ? `${record.city} · Türkiye` : venueText, foreign: record.city ? false : foreign });
    return;
  }
  setVenueNotice(venues.length > 1 ? "Bültende birden fazla hipodrom var; yarış kartından otomatik belirlenemedi, analiz hipodrom etiketi olmadan başlar." : "");
  updateUnitPriceHint({ apply: true, venueText, foreign });
}

function resolveVenue(metadata, text) {
  if (metadata.city) return { city: metadata.city, country: metadata.country || "", countryCode: metadata.countryCode || "" };
  const record = venueDetection;
  if (record?.city && (!text || record.key === bulletinFingerprint(text))) {
    return { city: record.city, country: "Türkiye", countryCode: "TR" };
  }
  return { city: "", country: metadata.country || "", countryCode: metadata.countryCode || "" };
}

function couponContext() {
  const typedInput = $("hamBultenInput")?.value.trim() || "";
  const input = typedInput || lastAnalyzedBulletin;
  if (!input || input !== lastAnalyzedBulletin || !lastAnalysis.length) {
    return { error: "Önce güncel bülteni analiz edin; değiştirilen bülten için eski tahminlerden kupon üretilmez." };
  }
  const parsed = lastParsedRaces.length
    ? { races: lastParsedRaces, warnings: [], blockingWarnings: [] }
    : parseRaces(input);
  if (parsed.blockingWarnings.length) {
    return { error: `Bülten tam okunmadığı için altılı oluşturulmadı. ${parsed.blockingWarnings.join(" ")}` };
  }
  const metadata = window.RaceParser.parseBulletinMetadata(input);
  const venue = resolveVenue(metadata, input);
  const venueCandidates = window.RaceParser.parseBulletinVenues?.(input) || [];
  const venueAmbiguous = !venue.city && !parsed.races[0]?.city && venueCandidates.length > 1;
  const city = String(venue.city || parsed.races[0]?.city || "").slice(0, 80);
  const date = metadata.date || parsed.races[0]?.date || currentLocalDate();
  parsed.races.forEach((race) => {
    race.date = race.date || date;
    if (city) race.city = city;
    if (venue.country) race.country = venue.country;
    if (venue.countryCode) race.countryCode = venue.countryCode;
  });
  const sortedRaces = [...parsed.races].sort((a, b) => a.no - b.no);
  const poolPlan = typeof window.CouponOptimizer.getPoolPlan === "function"
    ? window.CouponOptimizer.getPoolPlan(sortedRaces, input)
    : window.CouponOptimizer.getPoolStarts(sortedRaces, input).map((start, index) => ({ start, ordinal: index + 1 }));
  if (!poolPlan.length) {
    return { error: "Bültenden altılı başlangıç koşusu belirlenemedi." };
  }
  return { input, parsed, metadata, venue, city, date, sortedRaces, poolPlan, venueAmbiguous };
}

function parseBudgetAmount(value) {
  const text = String(value ?? "").trim().replace(/\s/g, "");
  if (!text) return null;
  return parseNumber(text.includes(",") ? text : text.replace(/\.(?=\d{3}(\D|$))/g, ""));
}
function roundBudget(value) {
  return Math.round(value * 100) / 100;
}
function couponPickLine(coupon) {
  return (coupon.picks || []).map((pick) => {
    const units = (pick.ranked || []).slice(0, Math.max(1, Number(pick.count) || 1));
    const labels = units.map((unit) => {
      const numbers = [...new Set([unit.number, ...(Array.isArray(unit.members) ? unit.members.map((member) => member.number) : [])]
        .map((number) => Number(number))
        .filter((number) => Number.isSafeInteger(number) && number > 0))];
      return numbers.length ? numbers.map((number) => `#${number}`).join("+") : "?";
    });
    return `${pick.no}: ${labels.join(" ")}`;
  }).join(" · ");
}
let lastOpenedCoupon = null;
function kurguRecommendation(context, unit, userBudget = 0) {
  if (!context || context.error || !Array.isArray(context.poolPlan) || !context.poolPlan.length) return null;
  const pools = context.poolPlan.map(({ start, ordinal }) => {
    const poolKey = getPoolKey(ordinal - 1);
    const legs = context.sortedRaces.filter((race) => race.no >= start && race.no < start + 6);
    const complete = Array.from({ length: 6 }, (_, offset) => legs.some((race) => race.no === start + offset)).every(Boolean);
    if (!complete) return { start, ordinal, poolKey, complete: false };
    const openLegs = couponLegsForRaces(legs);
    if (openLegs.some(({ ranked }) => !ranked.length)) return { start, ordinal, poolKey, complete: false };
    const picks = window.RacePipeline.legsToPicks(openLegs);
    const lengths = picks.map((pick) => Math.max(1, pick.ranked.length));
    const safeCounts = lengths.map((length) => Math.min(length, 2));
    const robotCounts = [...safeCounts];
    let widest = -1;
    picks.forEach((pick, index) => {
      if (lengths[index] < 3) return;
      if (widest < 0) { widest = index; return; }
      const current = window.CouponOptimizer.marketCoverage(picks[widest].ranked, Math.min(2, lengths[widest]));
      const value = window.CouponOptimizer.marketCoverage(pick.ranked, Math.min(2, lengths[index]));
      const currentKnown = Number.isFinite(current);
      const valueKnown = Number.isFinite(value);
      if (valueKnown && (!currentKnown || value < current)) widest = index;
      else if (!valueKnown && !currentKnown && lengths[index] > lengths[widest]) widest = index;
    });
    if (widest >= 0) robotCounts[widest] = Math.min(lengths[widest], 3);
    const product = (counts) => counts.reduce((total, count) => total * count, 1);
    const safeColumns = product(safeCounts);
    const robotColumns = product(robotCounts);
    // The robot recommendation must never exceed the budget the user typed. When its natural
    // plan (2 picks per leg plus a 3rd on the widest leg) costs more, cap it to the budget so the
    // planner returns the best plan that still fits. Without this a typed 80 TL budget showed a
    // 96-column / 120 TL "Yarış Robotu önerisi" next to the within-budget 64-column coupon.
    const naturalRobotBudget = roundBudget(robotColumns * unit);
    const robotBudget = Number(userBudget) > 0
      ? Math.min(naturalRobotBudget, roundBudget(userBudget))
      : naturalRobotBudget;
    return {
      start, ordinal, poolKey, complete: true, legs, openLegs,
      safeColumns, robotColumns, robotStep: robotColumns > safeColumns, widestLeg: widest + 1,
      safeBudget: roundBudget(safeColumns * unit),
      robotBudget,
      naturalRobotBudget,
      robotCapped: robotBudget < naturalRobotBudget
    };
  });
  if (!pools.some((pool) => pool.complete)) return null;
  return { pools, unit };
}
function couponChoiceMarkup(coupon, label, source, poolKey, emptyMessage) {
  if (!coupon) {
    return `<article class="coupon-choice ${source}"><h4>${escapeHtml(label)}</h4><p class="muted">${escapeHtml(emptyMessage || "Kupon hesaplanmadı.")}</p></article>`;
  }
  if (coupon.error || coupon.completedOnly || coupon.incompleteStarted) {
    return `<article class="coupon-choice ${source}"><h4>${escapeHtml(label)}</h4><p class="muted">${escapeHtml(coupon.error || "Başlamış veya tamamlanmış ayak var; kupon üretilmedi.")}</p></article>`;
  }
  const probability = Number(coupon.sixLegProbability);
  const meta = [
    `${coupon.columns} kolon`,
    `${coupon.total.toFixed(2)} TL`,
    couponProbabilityLabel(coupon, probability),
    couponPayoutLabel(coupon),
    couponReturnLabel(coupon)
  ].filter(Boolean).join(" · ");
  const confidence = couponPoolConfidenceLabel(coupon);
  return `<article class="coupon-choice ${source}"><h4>${escapeHtml(label)}</h4><p class="coupon-choice-meta">${escapeHtml(meta)}</p>${confidence ? `<p class="coupon-choice-confidence">${escapeHtml(confidence)}</p>` : ""}<p class="coupon-choice-picks">${escapeHtml(couponPickLine(coupon))}</p>${couponCoverageGapLabel(coupon) ? `<p class="coupon-choice-gap">${escapeHtml(couponCoverageGapLabel(coupon))}</p>` : ""}<button class="btn ${source === "robot" ? "" : "secondary"}" type="button" data-coupon-pool="${poolKey}" data-coupon-source="${source}">Tam kuponu aç</button></article>`;
}
let poolValueInputs = {};
let lastPoolCoupons = {};
function poolValueMarkup(poolKey) {
  const saved = poolValueInputs[poolKey] || {};
  return `<details class="pool-value"><summary>Havuz ve devir · uzun vadeli beklenti (isteğe bağlı)</summary><p class="hint">TJK sonuç sayfasındaki <strong>Dağıtılacak Tutar</strong>ı girin. Havuzda önceki haftalardan devreden tutar varsa ayrı yazın. Devir yoksa beklenen getiri maliyetin %47.5'idir; devir varsa aynı kupon pozitife dönebilir.</p><div class="controls pool-value-controls"><label class="control"><small>Dağıtılacak tutar (TL)</small><input type="text" inputmode="decimal" autocomplete="off" data-pool-amount="${poolKey}" value="${saved.amount ? escapeHtml(saved.amount) : ""}"></label><label class="control"><small>Devreden tutar (TL)</small><input type="text" inputmode="decimal" autocomplete="off" data-pool-carry="${poolKey}" value="${saved.carry ? escapeHtml(saved.carry) : ""}"></label></div><div class="pool-value-result" role="status" aria-live="polite" data-pool-value-result="${poolKey}"></div></details>`;
}
function poolValueCouponLine(coupon, label, unit, amount, carryover) {
  if (!coupon || coupon.error || coupon.completedOnly || coupon.incompleteStarted) return "";
  const shares = window.RacePoolValue?.legSharesFromCoupon(coupon);
  if (!shares) return `<p class="hint">${escapeHtml(label)}: AGF tam olmadığı için havuz değeri hesaplanamıyor.</p>`;
  const value = window.RacePoolValue.computePoolValue({ legShares: shares, unit, pool: amount, carryover });
  if (!value.ok) {
    const reason = value.code === "too-many-columns"
      ? "kupon çok büyük (250.000 kolon üstü); havuz değeri hesaplanmadı"
      : value.code === "no-unit" ? "kolon birim fiyatı geçersiz" : "havuz değeri hesaplanamadı";
    return `<p class="hint">${escapeHtml(label)}: ${escapeHtml(reason)}.</p>`;
  }
  const evText = `${value.expectedValue >= 0 ? "+" : "−"}${Math.abs(value.expectedValue).toFixed(2)} TL`;
  const verdict = value.expectedValue > 0
    ? `<strong class="pool-value-positive">Pozitif beklenti${value.thin ? " · havuz seyrek/devirli" : ""}:</strong> bu havuzda oynamak uzun vadede kâr getirir.`
    : `<strong>Yapısal olarak negatif:</strong> devir yoksa uzun vadede maliyetin %${(100 * (1 - window.RacePoolValue.STAKE_TAKEOUT)).toFixed(1)}'i döner.`;
  const cardProbability = Number(coupon.sixLegProbability);
  const shownProbability = Number.isFinite(cardProbability) && cardProbability > 0 ? cardProbability : value.calibratedCoverage;
  return `<p class="pool-value-line"><strong>${escapeHtml(label)}</strong> · ${value.columns} kolon · ${value.cost.toFixed(2)} TL<br>tahmini 6/6 %${(shownProbability * 100).toFixed(2)} · havuzda beklenen kazanan kolon ~${value.expectedWinners.toFixed(0)} · en olası kombinasyonda kolona ~${formatTryAmount(value.payoutPerWinner)}<br>tahmini getiri ${value.expectedReturn.toFixed(2)} TL (maliyetin %${(value.ratio * 100).toFixed(1)}'i) · uzun vadeli fark ${evText}<br>${verdict}</p>`;
}
function renderPoolValueResult(poolKey) {
  const resultEl = document.querySelector(`[data-pool-value-result="${poolKey}"]`);
  if (!resultEl) return;
  const amountInput = document.querySelector(`[data-pool-amount="${poolKey}"]`);
  const carryInput = document.querySelector(`[data-pool-carry="${poolKey}"]`);
  poolValueInputs[poolKey] = { amount: amountInput?.value || "", carry: carryInput?.value || "" };
  const amount = parseNumber(amountInput?.value);
  const carryover = parseNumber(carryInput?.value) || 0;
  if (!Number.isFinite(amount) || amount <= 0) {
    resultEl.innerHTML = `<p class="hint">Dağıtılacak tutarı girince bu kuponun uzun vadeli beklentisi hesaplanır.</p>`;
    return;
  }
  const unit = parseNumber($("birimInput")?.value);
  const coupons = lastPoolCoupons[poolKey] || {};
  const lines = [["robot", "Yarış Robotu kuponu"], ["user", "Benim bütçem"]]
    .filter(([source]) => coupons[source])
    .map(([source, label]) => poolValueCouponLine(coupons[source], label, unit, amount, carryover))
    .filter(Boolean);
  resultEl.innerHTML = lines.length ? lines.join("") : `<p class="hint">Kupon hesaplanmadı.</p>`;
}
function couponProbabilityLabel(coupon, value) {
  if (!Number.isFinite(value) || value <= 0) return "";
  const coverages = Array.isArray(coupon?.marketCoverageByLeg) ? coupon.marketCoverageByLeg : [];
  const marketBased = coverages.length > 0 && coverages.every((entry) => Number.isFinite(entry) && entry > 0);
  return `${marketBased ? "piyasa bazlı" : "model kapsamına göre"} tahmini 6/6 %${(value * 100).toFixed(2)}`;
}
function formatTryAmount(value) {
  if (!Number.isFinite(value) || value <= 0) return "";
  if (value >= 1e6) return `${(value / 1e6).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} mn TL`;
  return `${Math.round(value).toLocaleString("tr-TR")} TL`;
}
function couponPayoutLabel(coupon) {
  const range = coupon?.payoutRange;
  const takeout = Number(window.CouponOptimizer?.STAKE_TAKEOUT);
  const columns = Number(coupon?.columns);
  const total = Number(coupon?.total);
  if (!range || !(takeout > 0 && takeout < 1) || !(columns > 0) || !(total > 0)) return "";
  const unit = total / columns;
  const low = unit * (1 - takeout) / Number(range.best);
  const high = unit * (1 - takeout) / Number(range.worst);
  if (!(low > 0) || !(high > 0) || high < low) return "";
  const payout = `tutarsa tahmini ikramiye ${formatTryAmount(low)}–${formatTryAmount(high)}`;
  // `low` is the payout when the most popular pick wins every leg. If even that is below the
  // coupon's own cost, a 6/6 loses money and the range alone reads like a profit.
  return low < total ? `${payout} · en iyi durumda bile maliyetin altında` : payout;
}
function couponReturnLabel(coupon) {
  const takeout = Number(window.CouponOptimizer?.STAKE_TAKEOUT);
  if (!Number.isFinite(takeout) || takeout <= 0 || takeout >= 1) return "";
  const cost = Number(coupon?.total);
  if (!Number.isFinite(cost) || cost <= 0) return "";
  const expected = cost * (1 - takeout);
  return `uzun vadeli beklenen getiri ~${expected.toFixed(2)} TL (maliyetin %${((1 - takeout) * 100).toFixed(1)}'i)`;
}
function couponPoolConfidenceLabel(coupon) {
  const picks = Array.isArray(coupon?.picks) ? coupon.picks : [];
  if (picks.length !== 6) return "";
  const legs = picks.map((pick) => pick?.ranked || []);
  return window.RacePoolConfidence?.label?.(legs, coupon?.total) || "";
}
function couponCoverageGapLabel(coupon) {
  const counts = Array.isArray(coupon?.counts) ? coupon.counts.map((value) => Number(value) || 0) : [];
  const columns = Number(coupon?.columns);
  const total = Number(coupon?.total);
  if (counts.length !== 6 || !(columns > 0) || !(total > 0)) return "";
  const target = 5;
  if (counts.every((count) => count >= target)) return "";
  const cost = window.CouponOptimizer?.coverageCost?.(coupon, target, total / columns);
  if (!cost || !(cost.columns > columns)) return "";
  return `Tam kapsam (her ayakta ${target} at): ${cost.columns.toLocaleString("tr-TR")} kolon · ${Math.round(cost.total).toLocaleString("tr-TR")} TL — bu bütçe ${columns} kolon.`;
}
function renderKurguCoupons() {
  const target = $("kurguCoupons");
  if (!target) return;
  if (!lastAnalyzedBulletin) {
    target.innerHTML = `<p class="muted">Bülten sekmesinde analizi başlatınca kuponlar burada görünür.</p>`;
    return;
  }
  if (!lastAnalysis.length) {
    target.innerHTML = `<p class="muted">Bültendeki koşuların tamamı koşulmuş ya da açık koşu bulunamadı; kupon üretilmedi. Sonuçları Sonuç sekmesinden ekleyebilirsiniz.</p>`;
    return;
  }
  const context = couponContext();
  if (context.error) {
    target.innerHTML = `<div class="alert">${escapeHtml(context.error)}</div>`;
    return;
  }
  const unit = parseNumber($("birimInput")?.value);
  if (!Number.isFinite(unit) || unit <= 0) {
    target.innerHTML = `<div class="alert">Bülten sekmesinde kolon birim fiyatını 0'dan büyük girin.</div>`;
    return;
  }
  const userBudget = parseBudgetAmount($("butceInput")?.value);
  // A zero or negative amount is not a budget: the planner reads 0 as "no limit" and would
  // build a full-coverage coupon labelled "0.00 TL". Treat it like an empty field instead.
  const hasUserBudget = userBudget !== null && userBudget > 0;
  const recommendation = kurguRecommendation(context, unit, hasUserBudget ? userBudget : 0);
  if (!recommendation) {
    target.innerHTML = `<div class="alert">Altılı havuzu için altı açık koşu bulunamadı; kupon üretilmedi.</div>`;
    return;
  }
  lastCoupons = {};
  lastPoolCoupons = {};
  const venueNote = context.venueAmbiguous
    ? `<p class="hint">Bültende birden fazla hipodrom var; kupon hipodrom etiketi olmadan oluşturuluyor.</p>`
    : "";
  target.innerHTML = venueNote + recommendation.pools.map((pool) => {
    const title = `${POOL_ORDINALS[pool.ordinal - 1] || `Altılı ${pool.ordinal}`} altılı · ${pool.start}–${pool.start + 5}. koşular`;
    if (!pool.complete) {
      return `<section class="kurgu-pool"><h3>${escapeHtml(title)}</h3><p class="muted">Bu altılı için altı açık koşu tamamlanmadı; kupon üretilmedi.</p></section>`;
    }
    const userCoupon = hasUserBudget ? buildCoupon(pool.legs, userBudget, unit) : null;
    const robotCoupon = buildCoupon(pool.legs, pool.robotBudget, unit);
    const robotLabel = pool.robotCapped && robotCoupon && !robotCoupon.error && !robotCoupon.completedOnly && !robotCoupon.incompleteStarted
      ? `Yarış Robotu önerisi · ${robotCoupon.total.toFixed(2)} TL · bütçenize göre`
      : `Yarış Robotu önerisi · ${pool.robotBudget.toFixed(2)} TL`;
    lastCoupons[pool.poolKey] = userCoupon || robotCoupon;
    lastPoolCoupons[pool.poolKey] = { user: userCoupon, robot: robotCoupon };
    return `<section class="kurgu-pool"><h3>${escapeHtml(title)}</h3><div class="coupon-choices">
      ${couponChoiceMarkup(userCoupon, hasUserBudget ? `Benim bütçem · ${userBudget.toFixed(2)} TL` : "Benim bütçem", "user", pool.poolKey, "Bülten sekmesinde kupon bütçesi girin.")}
      ${couponChoiceMarkup(robotCoupon, robotLabel, "robot", pool.poolKey, "")}
    </div>${poolValueMarkup(pool.poolKey)}</section>`;
  }).join("");
  recommendation.pools.forEach((pool) => { if (pool.complete) renderPoolValueResult(pool.poolKey); });
}
async function openFullCoupon(poolKey, source) {
  const target = $("kuponAlani");
  const status = $("couponCreateStatus");
  if (!target || !status) return;
  if ($("couponBuilderCard")) $("couponBuilderCard").hidden = false;
  if (!lastAnalyzedBulletin || !lastAnalysis.length) {
    showMessage(status, "Kupon için önce Bülten sekmesinde analizi başlatın.", "warning");
    return;
  }
  const context = couponContext();
  if (context.error) { showMessage(status, context.error, "error"); return; }
  const unit = parseNumber($("birimInput")?.value);
  if (!Number.isFinite(unit) || unit <= 0) { showMessage(status, "Bülten sekmesinde kolon birim fiyatını 0'dan büyük girin.", "error"); return; }
  const userBudgetValue = parseBudgetAmount($("butceInput")?.value);
  const recommendation = kurguRecommendation(context, unit, userBudgetValue !== null && userBudgetValue > 0 ? userBudgetValue : 0);
  const pool = recommendation?.pools.find((item) => item.poolKey === poolKey);
  if (!pool || !pool.complete) { showMessage(status, "Bu altılı için altı açık koşu bulunamadı.", "warning"); return; }
  const budget = source === "robot" ? pool.robotBudget : parseBudgetAmount($("butceInput")?.value);
  if (budget === null || budget <= 0) { showMessage(status, "Bülten sekmesinde kupon bütçesi girin.", "warning"); return; }
  const coupon = buildCoupon(pool.legs, budget, unit);
  lastCoupons[poolKey] = coupon;
  lastOpenedCoupon = { poolKey, source };
  const previousCoupons = state.coupons.map((record) => ({ ...record }));
  const saved = !coupon.error && !coupon.completedOnly && !coupon.incompleteStarted && saveGeneratedCoupon(poolKey, lastAnalysis[0]?.runId, { replace: true });
  const title = `${POOL_ORDINALS[pool.ordinal - 1] || `Altılı ${pool.ordinal}`} altılı · ${context.city ? `${context.city} · ` : ""}${pool.start}–${pool.start + 5}. koşular`;
  const banner = `<div class="coupon-source ${source}"><strong>${source === "robot" ? "Yarış Robotu kuponu" : "Kendi bütçen"}</strong><span>${budget.toFixed(2)} TL · ${source === "robot" ? (pool.robotCapped ? "bütçenize göre" : "robotun kendi önerisi") : "senin bütçen"}</span></div>`;
  target.hidden = false;
  target.innerHTML = banner + formatCoupon(coupon, title);
  if (saved) {
    const persisted = await saveState();
    if (!persisted) state.coupons = previousCoupons;
    renderCouponHistory();
  }
  showMessage(status, `${source === "robot" ? "Yarış Robotu kuponu" : "Kendi bütçeniz"} ${budget.toFixed(2)} TL için açıldı.`, "success");
  $("couponBuilderTitle")?.scrollIntoView({ behavior: "smooth", block: "start" });
}
async function analyze() {
  const button = $("analyzeButton");
  if (!button || button.disabled) return;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  const originalLabel = button.textContent;
  button.textContent = "Bülten okunuyor…";
  analysisInProgress = true;
  try {
    if ($("hamBultenInput")?.value.trim() && !archiveCacheLoaded) {
      button.textContent = "Geçmiş analiz verisi hazırlanıyor…";
      const archiveSync = requestHistoricalArchiveSync({ force: archiveSyncAttempted, deferOutcomes: true });
      const archiveTimedOut = await Promise.race([
        archiveSync.then(() => false),
        new Promise((resolve) => window.setTimeout(() => resolve(true), 2500))
      ]);
      if (archiveTimedOut) button.textContent = "Arşiv arka planda hazırlanıyor; analiz başlıyor…";
    }
    await runAnalysis((completed, total) => {
      button.textContent = `Koşular analiz ediliyor… ${completed}/${total}`;
    });
  } catch (error) {
    showMessage($("bultenUyariAlani"), error?.message || "Analiz tamamlanamadı. Girdi ve bağlantıyı kontrol edip tekrar deneyin.", "error");
  } finally {
    analysisInProgress = false;
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.textContent = originalLabel;
  }
}
function previousProgramFor(date, city, excludeId) {
  return state.bulletins
    .filter((item) => item.kind === "program" && item.status === "saved" && item.id !== excludeId && item.text
      && item.date === date && (!city || !item.city || item.city === city))
    .sort((a, b) => String(b.savedAt || b.updatedAt || "").localeCompare(String(a.savedAt || a.updatedAt || "")))[0] || null;
}
function preRaceCheckMarkup(races, text, previousProgram) {
  if (!window.PreRaceCheck) return "";
  const updateAt = window.PreRaceCheck.bulletinUpdateTime(text);
  // RaceParser.parseRaces returns an array directly (the app-level parseRaces wrapper returns { races }).
  const previousParsed = previousProgram ? window.RaceParser.parseRaces(previousProgram.text) : null;
  const previousRaces = Array.isArray(previousParsed) ? previousParsed : previousParsed?.races || [];
  const changes = previousProgram ? window.PreRaceCheck.comparePreRaceChanges(races, previousRaces) : null;
  const notices = window.PreRaceCheck.buildNotices({
    scratches: changes?.scratches || [],
    removed: changes?.removed || [],
    jockeyChanges: changes?.jockeyChanges || [],
    compared: changes?.compared || 0,
    updateAt,
    hasPrevious: Boolean(previousProgram)
  });
  if (!notices.length) return "";
  return `<section class="alert pre-race-check" role="status"><strong>Yarış öncesi son kontrol</strong><ul>${notices.map((notice) => `<li>${escapeHtml(notice)}</li>`).join("")}</ul></section>`;
}
async function runAnalysis(onProgress) {
  const runToken = analysisRenderToken;
  const input = $("hamBultenInput").value.trim();
  analysisSnapshot = null;
  lastAnalyzedBulletin = "";
  lastAnalysis = [];
  lastCoupons = {};
  lastParsedRaces = [];
  lastPreRaceCheck = "";
  const warning = $("bultenUyariAlani");
  warning.innerHTML = "";
  $("dogrulamaRaporuAlani").innerHTML = "";
  if ($("bultenOnizleme")) $("bultenOnizleme").innerHTML = "";
  $("kuponAlani").innerHTML = "";
  if ($("couponBuilderCard")) $("couponBuilderCard").hidden = true;
  $("kosuSonucAlani").innerHTML = "";
  lastOpenedCoupon = null;
  if ($("kurguCoupons")) $("kurguCoupons").innerHTML = `<p class="muted">Bülten sekmesinde analizi başlatınca kuponlar burada görünür.</p>`;
  if (!input) { showMessage(warning, "Önce analiz etmek istediğiniz bülteni yapıştırın.", "error"); return; }
  syncVenueFromBulletin(input);
  // The content check needs the workout lists of the candidate venues; wait for it briefly so the
  // scoring context is built with the right venue, then carry on without it if it is slow.
  const pendingVenue = venueDetection.key === bulletinFingerprint(input) ? venueDetection.pending : null;
  if (pendingVenue) await Promise.race([pendingVenue.catch(() => null), new Promise((resolve) => setTimeout(resolve, 2500))]);
  const metadata = window.RaceParser.parseBulletinMetadata(input);
  const venue = resolveVenue(metadata, input);
  const venueCandidates = window.RaceParser.parseBulletinVenues?.(input) || [];
  const venueAmbiguous = !venue.city && venueCandidates.length > 1;
  const couponCity = String(venue.city || "").slice(0, 80);
  const bulletinDate = metadata.date || "";
  const couponDate = bulletinDate || currentLocalDate();
  const archivedBulletin = archiveBulletin("program", { text: input, date: couponDate, city: couponCity, budget: $("butceInput")?.value || "", unit: $("birimInput")?.value || "" });
  const parsed = parseRaces(input);
  if (!parsed.races.length) {
    state.bulletins = state.bulletins.map((item) => item.id === archivedBulletin.id ? { ...item, analysisStatus: "parse-failed", analyzedAt: new Date().toISOString(), updatedAt: new Date().toISOString() } : item);
    const saved = await saveState();
    showMessage(warning, saved ? "Bülten metni kaydedildi ancak biçimi çözümlenemedi; eksik koşu veya at bilgisi tahmin edilmedi." : "Bülten metni çözümlenemedi ve hafızaya kaydedilemedi; yedeği indirin.", "error");
    return;
  }
  renderBulletinPreview(parsed);
  if (parsed.blockingWarnings.length) {
    state.bulletins = state.bulletins.map((item) => item.id === archivedBulletin.id ? {
      ...item,
      analysisStatus: "parse-incomplete",
      analyzedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      analyzedRaceCount: parsed.races.length,
      parseWarnings: parsed.blockingWarnings
    } : item);
    await saveState();
    const horseCount = parsed.races.reduce((total, race) => total + race.horses.length, 0);
    $("dogrulamaRaporuAlani").innerHTML = `<section class="card" role="alert"><h2>Bülten eksik okunmuş olabilir</h2><p>${parsed.races.length} koşu ve ${horseCount} at satırı çözümlendi.</p><ul>${parsed.blockingWarnings.map((message) => `<li>${escapeHtml(message)}</li>`).join("")}</ul><p>Bülteni kontrol edip eksik satırları düzelterek yeniden analiz edin. Eksik veriyle tahmin veya altılı oluşturulmadı.</p></section>`;
    showMessage(warning, "Okuma denetimi eksik veya hatalı at satırı buldu; güvenli olmak için analiz ve kupon üretimi durduruldu.", "error");
    $("analysisEmptyState")?.remove();
    setTab("analiz");
    return;
  }
  parsed.races.forEach((race) => {
    race.externalSignals = null;
    race.date = race.date || couponDate;
    if (couponCity) race.city = couponCity;
    if (venue.country) race.country = venue.country;
    if (venue.countryCode) race.countryCode = venue.countryCode;
  });
  lastParsedRaces = parsed.races;
  await enrichWithWorkouts(parsed.races, couponDate, couponCity);
  const previousProgram = previousProgramFor(couponDate, couponCity, archivedBulletin.id);
  lastPreRaceCheck = preRaceCheckMarkup(parsed.races, input, previousProgram);
  if (lastPreRaceCheck) warning.innerHTML = lastPreRaceCheck;
  scoreCache = new WeakMap();
  const runSnapshot = captureAnalysisSnapshot();
  analysisSnapshot = runSnapshot;
  const openRaces = parsed.races.filter((race) => !race.finished);
  const results = openRaces.length ? await analyzeRaces(openRaces, onProgress, runSnapshot) : [];
  if (runToken !== analysisRenderToken) return;
  const predictionCreatedAt = new Date().toISOString();
  const runId = window.crypto?.randomUUID?.() || `run-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  lastAnalysis = openRaces.map((race, index) => ({
    no: race.no,
    date: couponDate,
    city: couponCity,
    runId,
    predictionCreatedAt,
    country: race.country,
    countryCode: race.countryCode,
    surface: race.surface,
    type: race.type,
    distance: race.distance,
    modelVersion: MODEL_VERSION,
    horses: results[index].map((horse) => ({ number: horse.number, name: horse.name, couplingGroup: horse.couplingGroup || "", sire: horse.sire || "", dam: horse.dam || "", damSire: horse.damSire || "", jockey: horse.jockey || "", score: horse.score, modelShare: horse.modelShare, theoreticalProbability: horse.theoreticalProbability, features: horse.features, performanceScore: horse.performanceScore, marketScore: horse.marketScore, marketAgreement: horse.marketAgreement, marketConflict: horse.marketConflict, coverage: horse.coverage, independentCoverage: horse.independentCoverage, signal: horse.signal, paceScenario: horse.paceScenario, dynamicWeightMode: horse.dynamicWeightMode, reasoning: horse.reasoning }))
  }));
  state.predictions = mergePredictionHistory(state.predictions, lastAnalysis);
  state.bulletins = state.bulletins.map((item) => item.id === archivedBulletin.id ? {
    ...item,
    analysisStatus: "complete",
    analyzedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    analyzedRaceCount: parsed.races.length,
    predictionRaceCount: lastAnalysis.length
  } : item);
  clearTimeout(bulletinSaveTimer);
  const locallySaved = await saveState();
  if (locallySaved) {
    clearTimeout(bulletinSaveTimer);
    state.bulletins = state.bulletins.filter((item) => item.id !== "draft-program");
    await saveState();
  }
  if (locallySaved && firebaseAccount && databaseSyncReady) {
    void queueUnknownPedigreeNames(parsed.races)
      .then((queuedAncestors) => {
        if (queuedAncestors) setFirebaseStatus(`${queuedAncestors} bilinmeyen aygır/anne-babası adı kişisel hafızaya eklendi.`);
      })
      .catch(() => setFirebaseStatus("Bülten ve tahminler kaydedildi ancak bilinmeyen pedigri adları Neon kuyruğuna yazılamadı.", true));
  }
  $("analysisEmptyState")?.remove();
  const analyzeButton = $("analyzeButton");
  if (analyzeButton) analyzeButton.textContent = "Sonuçlar hazırlanıyor…";
  await renderAnalysis(parsed.races);
  const completedCount = parsed.races.filter((race) => race.finished).length;
  const memoryStatus = !locallySaved
    ? "HATA: Analiz üretildi ancak tarayıcı hafızasına yazma doğrulanamadı; yedeği hemen indirin."
    : firebaseAccount && databaseSyncReady
      ? lastDatabaseSyncSucceeded === true
        ? "Bülten ve tahminler Neon veritabanında hesabınızla saklandı."
        : lastDatabaseSyncSucceeded === false
          ? "Bu cihazdaki kayıt korundu ancak Neon eşitlemesi başarısız oldu; bağlantı düzelince yeniden eşitlenecek."
          : "Bülten ve tahminler bu cihaza kaydedildi; hesap eşitlemesi arka planda sürüyor."
      : "Bülten ve tahminler bu cihazda saklandı. Neon hesabına giriş yapınca diğer cihazlarla eşitlenir.";
  const statusMessage = openRaces.length
    ? `${openRaces.length} açık koşu analiz edildi; ${completedCount} koşulmuş ayak tahmin dışında bırakıldı. ${memoryStatus}`
    : `${completedCount} koşunun tamamı koşulmuş; tahmin üretilmedi. ${memoryStatus}`;
  const persistenceFailed = !locallySaved;
  const detectedDate = bulletinDate
    ? new Date(`${bulletinDate}T00:00:00`).toLocaleDateString("tr-TR")
    : `${new Date(`${couponDate}T00:00:00`).toLocaleDateString("tr-TR")} (bültende tarih bulunamadı; bugün kullanıldı)`;
  const horseCount = parsed.races.reduce((total, race) => total + race.horses.length, 0);
  const warningMarkup = parsed.warnings.length
    ? `<div class="alert"><strong>Okuma kontrolü</strong><ul>${parsed.warnings.map((message) => `<li>${escapeHtml(message)}</li>`).join("")}</ul></div>`
    : "";
  $("dogrulamaRaporuAlani").innerHTML = `<section class="card" aria-live="polite"><h2>Bülten okuma özeti</h2><p class="sub">${escapeHtml(couponCity || "Hipodrom bültende tanınmadı")} · ${escapeHtml(detectedDate)} · ${parsed.races.length} koşu · ${horseCount} at okundu.</p>${warningMarkup}</section>`;
  const dataHandlingMessage = "Eksik yarış ve at bilgileri uydurulmadı; seyrek veya çelişen sinyallerin etkisi otomatik azaltıldı.";
  const venueNote = venueAmbiguous ? " Bültende birden fazla hipodrom var; yarış kartından otomatik belirlenemedi, analiz hipodrom etiketi olmadan yapıldı." : "";
  showMessage(warning, `${statusMessage} ${dataHandlingMessage}${venueNote}`, persistenceFailed ? "error" : "success");
  lastCoupons = {};
  lastOpenedCoupon = null;
  lastAnalyzedBulletin = input;
  renderKurguCoupons();
  const couponReady = Object.values(lastCoupons).some((coupon) => !coupon.error && !coupon.completedOnly && !coupon.incompleteStarted);
  if (locallySaved && couponReady) {
    showMessage(warning, `${statusMessage} ${dataHandlingMessage} Kupon üretildi; bülten alanı düzenleme için korundu.`, "success");
  }
  // Kurgu is the landing tab: the coupon is the product, and the score table is a manual check.
  setTab("kurgu");
}

function softmaxScores(horses, weights) {
  return window.RaceScoring.softmaxScores(horses, weights);
}
// Validation scores the shipped probability model; softmax remains only the smooth gradient surrogate.
function fitModelWeights(races, referenceWeights, protectedWeights = referenceWeights) {
  if (races.length < MODEL_MIN_RACES) return null;
  const dates = [...new Set(races.map((race) => String(race.at || "").slice(0, 10)).filter(Boolean))].sort();
  if (dates.length < 5) return null;
  const validationStartIndex = Math.floor(dates.length * 0.8);
  const validationStartDate = dates[validationStartIndex];
  const training = races.filter((race) => String(race.at || "").slice(0, 10) < validationStartDate);
  const validation = races.filter((race) => String(race.at || "").slice(0, 10) >= validationStartDate);
  if (training.length < MODEL_MIN_RACES || validation.length < 5) return null;
  let candidate = { ...referenceWeights };
  for (let epoch = 0; epoch < 300; epoch++) {
    const gradient = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, 0]));
    for (const race of training) {
      const probabilities = softmaxScores(race.horses, candidate);
      race.horses.forEach((horse, index) => {
        const features = horse.features || {};
        const actual = horse.number === race.winner ? 1 : 0;
        const residual = (probabilities[index] - actual) / 12.5;
        const available = Object.entries(features).filter(([, value]) => Number.isFinite(value));
        const totalWeight = available.reduce((sum, [key]) => sum + candidate[key], 0);
        if (!totalWeight) return;
        const score = available.reduce((sum, [key, value]) => sum + value * candidate[key], 0) / totalWeight;
        for (const [key, value] of available) gradient[key] += residual * (value - score) / totalWeight;
      });
    }
    const rate = 0.08 / training.length;
    candidate = window.RaceScoring.projectWeights(Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, candidate[key] - rate * (gradient[key] + 0.15 * (candidate[key] - referenceWeights[key]))])));
  }
  const baselineBrier = window.RaceScoring.brierScore(validation, referenceWeights);
  const protectedBrier = window.RaceScoring.brierScore(validation, protectedWeights);
  const learnedBrier = window.RaceScoring.brierScore(validation, candidate);
  const updated = learnedBrier < baselineBrier * 0.98 && learnedBrier < protectedBrier;
  return { sampleSize: races.length, trainingRaces: training.length, validationRaces: validation.length, validationStartDate, baselineBrier, protectedBrier, validationBrier: updated ? learnedBrier : protectedBrier, updated, weights: updated ? candidate : protectedWeights };
}
function renderTrainingReport() {
  const target = $("trainingReportArea");
  if (!target) return;
  const report = state.trainingReport || {};
  const personalOutcomes = state.outcomes.filter((item) => window.RaceLearningEvaluation.isPersonalBulletinOutcome(item) && item.reviewedByUser === true);
  const unreviewedOutcomeCount = state.outcomes.filter((item) => window.RaceLearningEvaluation.isPersonalBulletinOutcome(item) && item.reviewedByUser !== true).length;
  const comparison = window.RaceLearningEvaluation.evaluateForwardComparison(personalOutcomes, BASE_WEIGHTS);
  if (!report.sampleSize && !comparison.validated) {
    target.textContent = `Öğrenme raporu: ${personalOutcomes.length.toLocaleString("tr-TR")} onaylı kişisel sonuç · ${unreviewedOutcomeCount.toLocaleString("tr-TR")} eski/onaysız kayıt eğitime alınmadı · ileri tarih kıyaslaması için en az 5 ayrı yarış tarihi gerekir. ${sharedModelReportText()}`;
    return;
  }
  const currentValidation = report.validationMethod === "fixed-forward-v1";
  const modelStatus = currentValidation ? report.updated ? "Yeni ağırlıklar sabit temel modele karşı ileri tarih doğrulamasını geçti ve etkinleştirildi." : report.verified ? "Yeni ağırlıklar doğrulama eşiğini geçmedi; son iyi ağırlıklar korundu." : `Doğrulama için yeterli veri yok (en az ${MODEL_MIN_RACES} yarış).` : "Kayıtlı model eski doğrulama yöntemiyle eğitilmiş; sonraki yeni sonuçlarda sabit temel ve son iyi modelle yeniden doğrulanacak.";
  const metrics = comparison.validated ? ["learned", "favorite", "fixed"].map((key) => {
    const item = comparison.byModel[key];
    return `${key === "learned" ? "tahmin anındaki model" : key === "favorite" ? "piyasa favorisi" : "sabit temel model"}: ${item.races ? `${item.wins}/${item.races} (%${(item.hitRate * 100).toFixed(1)})` : "ölçülemedi"}`;
  }).join(" · ") : "İleri tarih karşılaştırması için henüz yeterli tarih yok.";
  const segments = comparison.byContext.filter((item) => item.eligible).map((item) => `${item.name} (${item.kind === "surface" ? "zemin" : "yarış türü"}, n=${item.races})`).join(", ");
  target.textContent = `Öğrenme raporu: ${report.sampleSize || personalOutcomes.length} onaylı kişisel yarış · ${unreviewedOutcomeCount} eski/onaysız kayıt eğitime alınmadı · eğitim ${report.trainingRaces || 0} · doğrulama ${report.validationRaces || 0}${report.validationStartDate ? ` (${report.validationStartDate} sonrası)` : ""}. ${modelStatus} Brier temel: ${currentValidation && Number.isFinite(report.baselineBrier) ? report.baselineBrier.toFixed(4) : "—"} · doğrulama: ${currentValidation && Number.isFinite(report.validationBrier) ? report.validationBrier.toFixed(4) : "—"}. ${comparison.validated ? `Aynı son tarih dilimi (${comparison.startDate}–${comparison.endDate}, n=${comparison.races}): ${metrics}` : "İleri tarih kıyaslaması için beş ayrı tarihe yayılmış, yarış öncesinde kaydedilmiş sonuç bulunamadı"}. Yeterli örnekli zemin/tür: ${segments || `henüz yok (eşik ${comparison.minimumContextSample})`}. Sızıntıyı önlemek için TJK arşivinden sonradan puanlanan kayıtlar bu kıyasa dahil edilmez; yalnız yarış öncesi saklanan tahminler kullanılır. Ağırlık sürümü: ${(state.modelWeightVersions || []).at(-1)?.version || 0}. ${sharedModelReportText()}`;
}
function trainModel() {
  state.learningSource = PERSONAL_LEARNING_SOURCE;
  const eligibleOutcomes = state.outcomes.filter((item) => window.RaceLearningEvaluation.isPersonalBulletinOutcome(item) && item.reviewedByUser === true && Array.isArray(item.horses) && item.horses.length > 1 && item.horses.some((horse) => Number(horse.number) === Number(item.winner)));
  const races = window.RaceLearningEvaluation.latestOutcomePerRace(eligibleOutcomes).sort((a, b) => String(a.at || "").localeCompare(String(b.at || ""))).slice(-TRAINING_WINDOW_RACES);
  const globalFit = fitModelWeights(races, BASE_WEIGHTS, state.lastGoodModelWeights || state.modelWeights);
  const validatedAt = new Date().toISOString();
  let weightsChanged = false;
  if (globalFit?.updated) {
    state.modelWeights = { ...globalFit.weights };
    state.lastGoodModelWeights = { ...globalFit.weights };
    weightsChanged = true;
  }
  state.trainingReport = {
    sampleSize: races.length,
    trainingRaces: globalFit?.trainingRaces ?? 0,
    validationRaces: globalFit?.validationRaces ?? 0,
    validationStartDate: globalFit?.validationStartDate ?? null,
    minimum: MODEL_MIN_RACES,
    baselineBrier: globalFit?.baselineBrier ?? null,
    validationBrier: globalFit?.validationBrier ?? null,
    updated: Boolean(globalFit?.updated),
    verified: Boolean(globalFit),
    validationMethod: "fixed-forward-v1",
    validatedAt: globalFit ? validatedAt : null
  };
  const contexts = new Map();
  for (const race of races) {
    if (!race.surface || !race.type) continue;
    for (const key of window.RaceScoring.raceContextKeys(race)) {
      if (!contexts.has(key)) contexts.set(key, []);
      contexts.get(key).push(race);
    }
  }
  const contextWeights = {};
  const contextReports = {};
  for (const [key, contextRaces] of contexts) {
    const protectedContext = state.contextWeights?.[key] || state.modelWeights;
    const fit = fitModelWeights(contextRaces, BASE_WEIGHTS, protectedContext);
    if (!fit) continue;
    if (fit.updated) {
      contextWeights[key] = fit.weights;
      weightsChanged = true;
    }
    contextReports[key] = { sampleSize: fit.sampleSize, updated: fit.updated, validationBrier: fit.validationBrier };
  }
  state.contextWeights = { ...(state.contextWeights || {}), ...contextWeights };
  state.contextReports = { ...(state.contextReports || {}), ...contextReports };
  if (weightsChanged) {
    state.modelWeightVersions = [...(state.modelWeightVersions || []), {
      version: (state.modelWeightVersions?.at(-1)?.version || 0) + 1,
      weights: { ...state.modelWeights },
      contextWeights: { ...state.contextWeights },
      createdAt: validatedAt,
      baselineBrier: globalFit?.baselineBrier ?? null,
      validationBrier: globalFit?.validationBrier ?? null,
      validationStartDate: globalFit?.validationStartDate ?? null
    }].slice(-20);
  }
  renderTrainingReport();
}
function outcomeKey(item) {
  return window.RaceLearningEvaluation.identity(item);
}
const archiveOutcomeKey = (row, raceNo) => window.RaceMemoryCompact.archiveOutcomeKey(row, raceNo);
async function loadForeignArchiveSummary() {
  try {
    const response = await window.RaceRobotRecovery.createRecoveryFetch({ maxRetries: 0 })("/api/race-history?scope=foreign&summary=1", { headers: { Accept: "application/json" } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data || typeof data !== "object" || Array.isArray(data)) return null;
    return data;
  } catch {
    return null;
  }
}
function archiveRowToOutcome(row) {
  const program = row.program || {};
  const results = row.results || {};
  const runners = Array.isArray(program.runners) ? program.runners : [];
  const resultRunners = Array.isArray(results.runners) ? results.runners : [];
  const finishByNumber = new Map(resultRunners.map((runner) => [Number(runner.horseNumber ?? runner.no), Number(runner.finishPosition)]));
  const winners = resultRunners.filter((runner) => Number(runner.finishPosition) === 1);
  const winner = Number(winners[0]?.horseNumber ?? winners[0]?.no);
  const programNumbers = runners.map((runner) => Number(runner.horseNumber ?? runner.no));
  const resultNumbers = resultRunners.map((runner) => Number(runner.horseNumber ?? runner.no));
  if (winners.length !== 1 || !Number.isSafeInteger(winner) || winner < 1 || runners.length < 2
    || programNumbers.some((number) => !Number.isSafeInteger(number) || number < 1)
    || new Set(programNumbers).size !== programNumbers.length
    || resultNumbers.some((number) => !Number.isSafeInteger(number) || number < 1 || !programNumbers.includes(number))
    || new Set(resultNumbers).size !== resultNumbers.length
    || resultRunners.some((runner) => !Number.isSafeInteger(Number(runner.finishPosition)) || Number(runner.finishPosition) < 1)) return null;
  const title = String(program.title || "");
  const distanceAndSurface = title.match(/(\d{3,4})\s*(Kum|Çim|Sentetik)/i);
  const normalizedTitle = normalize(title);
  const surface = distanceAndSurface?.[2] || "Belirtilmemiş";
  const type = normalizedTitle.includes("HANDIKAP") ? "HANDIKAP" : normalizedTitle.includes("MAIDEN") || normalizedTitle.includes("SATIS") ? "MAIDEN / SATIŞ" : "DİĞER";
  const race = {
    no: Number(row.race_no),
    date: String(row.race_date || "").slice(0, 10),
    city: String(row.city || ""),
    weather: String(program.weather || ""),
    trackCondition: String(program.trackCondition || ""),
    surfaceChange: String(program.surfaceChange || ""),
    raceType: String(program.raceType || program.raceCategory || title),
    distance: Number.isFinite(Number(program.distance)) && Number(program.distance) > 0 ? Number(program.distance) : distanceAndSurface ? Number(distanceAndSurface[1]) : null,
    surface: String(program.surface || surface),
    type,
    horses: runners.map((runner) => {
      const form = String(runner.form || "").replace(/[^0-9]/g, "").slice(0, 6);
      const hp = Number(runner.handicapPoints);
      const agf = Number(runner.agf);
      const odds = Number(runner.odds);
      return {
        number: Number(runner.horseNumber ?? runner.no),
        name: String(runner.name || ""),
        couplingGroup: String(runner.couplingGroup || ""),
        hp: Number.isFinite(hp) && hp > 0 ? hp : null,
        agf: Number.isFinite(agf) && agf > 0 ? agf : null,
        odds: Number.isFinite(odds) && odds > 0 ? odds : null,
        last6: form,
        sire: String(runner.sire || ""),
        dam: String(runner.dam || ""),
        damSire: String(runner.damSire || ""),
        trainer: String(runner.trainer || ""),
        tack: Array.isArray(runner.tack) ? runner.tack : [],
        scratched: Boolean(runner.scratched)
      };
    })
  };
  const scored = scoreRace(race);
  const winningHorse = scored.find((horse) => horse.number === winner);
  if (!winningHorse) return null;
  const marketFavorite = scored.filter((horse) => horse.marketScore !== null).sort((a, b) => b.marketScore - a.marketScore)[0];
    const singleGap = scored.length > 1 ? scored[0].score - scored[1].score : 0;
    const singleCandidate = window.CouponOptimizer.isValidatedSingle(scored);
  return {
    raceNo: race.no,
    city: String(row.city || ""),
    sourceKey: archiveOutcomeKey(row, race.no),
    winner,
    winnerName: winningHorse.name,
    top3Hit: scored.slice(0, 3).some((horse) => horse.number === winner),
    top4Hit: scored.slice(0, 4).some((horse) => horse.number === winner),
    top1Hit: scored[0]?.number === winner,
    favoriteMiss: marketFavorite ? marketFavorite.number !== winner : null,
    singleGap,
    singleCandidate,
    singleHit: singleCandidate && scored[0].number === winner,
    surpriseHit: winningHorse.signal === "Sürpriz adayı",
    horses: scored.map((horse) => ({ number: horse.number, name: horse.name, score: horse.score, features: horse.features, performanceScore: horse.performanceScore, marketScore: horse.marketScore, coverage: horse.coverage, independentCoverage: horse.independentCoverage, signal: horse.signal })),
    surface,
    type,
    distance: race.distance,
    at: `${String(row.race_date || "").slice(0, 10)}T12:00:00.000Z`
  };
}
async function refreshRemoteMemory() {
  const target = $("cloudMemoryArea");
  if (!target) return;
  try {
    const response = await window.RaceRobotRecovery.createRecoveryFetch({ maxRetries: 0 })("/api/model-memory", { headers: { Accept: "application/json" } });
    const memory = await response.json();
    if (!response.ok) throw new Error(memory.error || "Neon hafızası alınamadı.");
  sharedAutomaticModel = memory.automaticModel && typeof memory.automaticModel === "object" ? memory.automaticModel : null;
  sharedModelVersion = typeof memory.model === "string" ? memory.model : null;
  latestModelTrainingRun = memory.latestTrainingRun || (Array.isArray(memory.recentTrainingRuns) ? memory.recentTrainingRuns[0] || null : null);
  scoreCache = new WeakMap();
  renderTrainingReport();
  const modelLearningStatus = $("modelLearningStatus");
  if (modelLearningStatus) {
    const completed = Number(memory.completedRaceCount || 0).toLocaleString("tr-TR");
    const eligible = Number(memory.analysisEligibleRaces ?? memory.completedRaceCount ?? 0).toLocaleString("tr-TR");
    const excluded = Number(memory.qualityExcludedRaces || 0).toLocaleString("tr-TR");
    const days = Number(memory.distinctRaceDays || 0);
    const freshness = latestModelTrainingRun?.modelVersion === MODEL_VERSION ? "Bu uygulama sürümünde" : "Önceki model sürümünde";
    const waiting = days < 18 ? ` Arşivde ${days}/18 ayrı yarış günü var; ileri-tarih eğitim ve doğrulama dilimleri henüz oluşmadığı için model ağırlıkları korunuyor.` : " Arşiv, ileri-tarih dilimleri için gereken ayrı gün eşiğini karşılıyor.";
    modelLearningStatus.textContent = `${eligible} analiz-edilebilir arşiv koşusu (${completed} kayıtlı, ${excluded} kalite dışı) · ${memory.firstDate || "—"}–${memory.lastDate || "—"}. Son zamanlanmış iş: ${modelRefreshRunText()} (${freshness}).${waiting}`;
  }
    const automated = sharedAutomaticModel;
    const activeModel = window.RaceModelSelection.resolveActiveModel({
      sharedModel: automated,
      expectedVersion: sharedModelVersion,
      personalWeights: state.modelWeights,
      personalContextWeights: state.contextWeights,
      featureKeys: Object.keys(BASE_WEIGHTS)
    });
    if (modelLearningStatus) {
      modelLearningStatus.textContent += activeModel.source === "shared-validated"
        ? ` Etkin tahmin/kurgu ağırlığı: doğrulanmış ortak model (${activeModel.validatedFrom}–${activeModel.validatedTo || "—"}).`
        : " Etkin tahmin/kurgu ağırlığı: kişisel model; kişisel öğrenme verisi yoksa temel ağırlıklar. Doğrulanmamış ortak model kullanılmıyor.";
    }
    const automatedStatus = activeModel.source === "shared-validated"
      ? ` · ileri-tarih doğrulamasını geçmiş ortak model yeni analizlerde etkin (${activeModel.validatedFrom}–${activeModel.validatedTo || "—"})`
      : automated?.report?.verified
        ? " · ortak aday model doğrulamayı geçemedi; kişisel model korunuyor"
        : " · henüz doğrulanmış ortak model yok; analiz kişisel model/temel ağırlıklarla sürüyor";
    const learnedContexts = Object.keys(automated?.contextWeights || {}).length;
  target.textContent = `Kalıcı Neon hafızası: ${Number(memory.analysisEligibleRaces ?? memory.completedRaceCount ?? 0).toLocaleString("tr-TR")} analiz-edilebilir arşiv koşusu (${Number(memory.completedRaceCount || 0).toLocaleString("tr-TR")} kayıtlı, ${Number(memory.qualityExcludedRaces || 0).toLocaleString("tr-TR")} kalite dışı) · ${memory.firstDate || "—"} – ${memory.lastDate || "—"}${automatedStatus}. Otomatik model yalnızca geçmiş resmî yarış sonuçlarıyla güncellenir; değişiklikler ileri tarih doğrulamasından geçmedikçe etkinleşmez. ${learnedContexts} doğrulanmış bağlam modeli ortak hafızada. Mevcut arşiv ve kayıtlar korunur; kişisel analiz geçmişi giriş yaptıysanız eşitlenir, aksi halde bu cihazda kalır.`;
    return memory;
  } catch {
    target.textContent = "Neon kalıcı hafızasına şu an ulaşılamıyor; bu cihazdaki kayıtlar korunuyor.";
    const modelLearningStatus = $("modelLearningStatus");
    if (modelLearningStatus) modelLearningStatus.textContent = "Ortak model öğrenme durumu şu an alınamıyor; bu cihazdaki kayıtlar korunuyor.";
    return null;
  }
}
function renderArchiveMetric(label, value) {
  const item = document.createElement("div");
  item.className = "stat";
  const title = document.createElement("span");
  title.textContent = label;
  const strong = document.createElement("strong");
  strong.textContent = value;
  item.append(title, strong);
  return item;
}
let archiveSummaryPromise = null;
let archiveSummaryLoaded = false;
function loadArchiveSummary() {
  if (archiveSummaryLoaded) return Promise.resolve(true);
  if (archiveSummaryPromise) return archiveSummaryPromise;
  archiveSummaryPromise = (async () => {
    const target = $("historySummary");
    const status = $("archiveStatus");
    if (!target) return false;
    try {
      const response = await window.RaceRobotRecovery.createRecoveryFetch()("/api/history/", { headers: { Accept: "application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Arşiv özeti alınamadı.");
      const auditedCount = Number(data.qualitySummary?.auditedCount || 0);
      const needsReview = Number(data.qualitySummary?.needsReview || 0);
      const raceCount = Number(data.raceCount || 0);
      const analysisEligible = Number(data.qualitySummary?.analysisEligible ?? raceCount);
      const domesticCount = Number(data.scopeCounts?.domestic ?? raceCount);
      const foreignCount = Number(data.scopeCounts?.foreign ?? 0);
      target.replaceChildren(
        renderArchiveMetric("Arşiv kayıtlı koşu", `${raceCount.toLocaleString("tr-TR")} kayıtlı · ${analysisEligible.toLocaleString("tr-TR")} analiz`),
        renderArchiveMetric("Yerli / yabancı", `${domesticCount.toLocaleString("tr-TR")} yerli · ${foreignCount.toLocaleString("tr-TR")} yabancı`),
        renderArchiveMetric("İlk kayıt", data.firstDate || "—"),
        renderArchiveMetric("Son kayıt", data.lastDate || "—"),
        renderArchiveMetric("Kalite incelemesi", auditedCount ? `${needsReview} inceleme / ${auditedCount} denetim` : "Henüz denetim yok")
      );
      const foreignNote = foreignCount
        ? ` ${foreignCount.toLocaleString("tr-TR")} yabancı pist koşusu arşivde; yabancı satırlar yalnızca o gün/hipodrom istendiğinde okunur ve model eğitimine girmez.`
        : " Neon arşivinde yabancı pist kaydı yok; yabancı kayıtlar AI Studio köprüsünden okunur.";
      if (status) status.textContent = `Arşiv özeti güncel: ${analysisEligible} analiz-edilebilir, ${needsReview} inceleme bekleyen koşu.${foreignNote} Geçmiş koşular analiz sırasında veya elle eşitleme isteğinde yüklenir.`;
      archiveSummaryLoaded = true;
      return true;
    } catch {
      target.textContent = "Arşiv özeti şu anda alınamadı; kayıtlı verileriniz değişmedi.";
      if (status) status.textContent = "Arşiv özeti alınamadı; kayıtlı verileriniz değişmedi.";
      return false;
    } finally {
      archiveSummaryPromise = null;
    }
  })();
  return archiveSummaryPromise;
}
let archiveSyncInProgress = false;
let archiveSyncPromise = null;
let archiveSyncAttempted = false;
let archiveCacheLoaded = false;
function requestHistoricalArchiveSync({ force = false, deferOutcomes = false } = {}) {
  if (archiveSyncPromise) return archiveSyncPromise;
  if (archiveCacheLoaded && !force) return Promise.resolve(true);
  archiveSyncAttempted = true;
  archiveSyncPromise = syncHistoricalArchive(deferOutcomes, { force }).finally(() => {
    archiveSyncPromise = null;
  });
  return archiveSyncPromise;
}
function runWhenIdle(callback, timeout = 1500) {
  return new Promise((resolve) => {
    const run = async () => {
      try { resolve(await callback()); } catch { resolve(undefined); }
    };
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(() => void run(), { timeout });
    } else {
      window.setTimeout(() => void run(), 0);
    }
  });
}
let archiveProjectionToken = 0;
let archiveProjectionChain = Promise.resolve();
function scheduleArchiveProjection(context, defer) {
  context.token = ++archiveProjectionToken;
  const run = () => context.token === archiveProjectionToken
    ? projectArchiveOutcomes(context).catch(() => false)
    : Promise.resolve(false);
  if (!defer) {
    archiveProjectionChain = archiveProjectionChain.then(run, run);
    return archiveProjectionChain;
  }
  const start = () => {
    // Never compete with an analysis that is still scoring: the coupon must paint first.
    if (analysisInProgress) { window.setTimeout(start, 200); return; }
    archiveProjectionChain = archiveProjectionChain.then(run, run);
  };
  window.setTimeout(start, 0);
  return Promise.resolve(true);
}
async function projectArchiveOutcomes({ usableArchive, foreignSummary, archiveFileQuality, archiveFromCache, suspectedCount, status }) {
  // Projecting 1.349 rows in one pass blocked the main thread for ~0.6 s on desktop and ~2.4 s on
  // a throttled phone, right after the coupon appeared. Yield every 100 rows so the UI can paint.
  const converted = [];
  for (let index = 0; index < usableArchive.length; index += 40) {
    for (const row of usableArchive.slice(index, index + 40)) {
      const outcome = archiveRowToOutcome(row);
      if (outcome) converted.push(outcome);
    }
    if (index + 40 < usableArchive.length) await new Promise((resolve) => window.setTimeout(resolve, 0));
    if (analysisInProgress) await new Promise((resolve) => window.setTimeout(resolve, 200));
  }
  // Official archive outcomes are a projection of the archive, not user history: they are
  // replaced wholesale on every sync so a changed archive can never leave a stale row.
  const previousTjkKeys = new Set(state.outcomes.filter(isArchiveOutcome).map(outcomeKey));
  let freshCount = 0;
  const mergedOutcomes = state.outcomes.filter((item) => !isArchiveOutcome(item));
  for (const item of converted) {
    if (!previousTjkKeys.has(outcomeKey(item))) freshCount += 1;
    mergedOutcomes.push(item);
  }
  const correctedCount = 0;
  state.outcomes = mergedOutcomes;
  state.archiveRaceCount = converted.length;
  state.archiveLatestDate = usableArchive.map((row) => String(row.race_date || "").slice(0, 10)).sort().at(-1) || "";
  state.archiveSyncedAt = new Date().toISOString();
  const domesticCount = usableArchive.length;
  state.archiveDomesticCount = domesticCount;
  state.archiveForeignCount = Number(foreignSummary?.total || 0);
  state.archiveForeignCountries = (foreignSummary?.countries || [])
    .map((row) => row.name || row.code || "Bilinmiyor")
    .filter(Boolean)
    .sort();
  state.archiveForeignVenues = (foreignSummary?.venues || []).map((row) => row.city).slice(0, 12);
  state.archiveForeignFirstDate = foreignSummary?.firstDate || "";
  const archiveChanged = freshCount > 0;
  // The projection runs after the coupon has painted. Persisting the memory and rebuilding the
  // large stats/history panels used to block the main thread for ~0.6 s desktop / ~2.5 s mobile
  // here; both now run in an idle slice, so the coupon stays interactive while they finish.
  const persistence = archiveChanged ? await runWhenIdle(() => persistCurrentMemory()) : null;
  if (archiveChanged) {
    await runWhenIdle(() => renderTrainingReport());
  } else {
    await runWhenIdle(() => { renderTrainingReport(); updateMemory(); });
  }
  if (status) {
    const foreignKnown = foreignSummary !== null;
    const foreignLabel = foreignKnown ? `${state.archiveForeignCount.toLocaleString("tr-TR")} yabancı` : "yabancı bilinmiyor";
    const scopeLine = ` (${domesticCount.toLocaleString("tr-TR")} yerli · ${foreignLabel})`;
    const bridge = foreignSummary?.sources?.bridge;
    const bridgeRaces = Number(foreignSummary?.bridgeTotal || 0);
    const neonForeign = Number(foreignSummary?.sources?.neon?.foreign || 0);
    const bridgeNote = !foreignSummary?.sources
      ? ""
      : !bridge || bridge.ok === false
        ? bridge?.configured === false
          ? " AI Studio köprüsü yapılandırılmadı; yabancı kayıtlar Neon'dan okunuyor."
          : ` AI Studio köprüsüne ulaşılamadı (${bridge?.error || "bilinmiyor"}); yabancı kayıtlar yalnızca Neon'dan okundu.`
        : bridgeRaces
          ? ` AI Studio köprüsü ${bridgeRaces.toLocaleString("tr-TR")} yabancı koşu döndürdü${bridge.truncated ? " (sayfalama sınırında, tümü okunmadı)" : ""}.`
          : " AI Studio köprüsünde de yabancı koşu bulunamadı.";
    const foreignNote = !foreignKnown
      ? " Yabancı arşiv özeti alınamadı; yabancı kayıt olup olmadığı doğrulanamadı."
      : state.archiveForeignCount
        ? ` Yabancı arşiv ${state.archiveForeignCount.toLocaleString("tr-TR")} koşu (${state.archiveForeignCountries.slice(0, 6).join(", ")}${state.archiveForeignCountries.length > 6 ? "…" : ""}); yabancı satırlar yalnızca o gün/hipodrom istendiğinde okunur, model eğitimine girmez.${neonForeign ? "" : bridgeNote}`
        : ` Neon arşivinde yabancı pist kaydı yok.${bridgeNote}`;
    const sourceLabel = archiveFromCache
      ? "Yerleşik arşiv önbelleğinden"
      : archiveFileQuality === "complete"
        ? "Yerleşik arşiv dosyasından"
        : archiveFileQuality
          ? "Yerleşik arşiv anlık görüntüsünden (kısmi)"
          : "Neon arşivinden";
    const snapshotNote = archiveFileQuality
      ? (archiveFileQuality === "complete"
        ? " Neon kapalı; yerleşik tam arşiv dosyası kullanıldı."
        : ` Neon kapalı; yerleşik anlık görüntü kısmi${suspectedCount ? ` (${suspectedCount.toLocaleString("tr-TR")} numaralandırma şüpheli koşu bağlama alınmadı)` : ""}.`)
      : "";
    const foreignForFile = archiveFileQuality
      ? " Yerleşik anlık görüntü yalnızca yerli koşuları taşır; yabancı arşiv Neon açılınca okunur."
      : foreignNote;
    status.textContent = `${sourceLabel} ${converted.length.toLocaleString("tr-TR")} sonuçlu koşu alındı${scopeLine}; ${freshCount.toLocaleString("tr-TR")} yeni koşu eklendi; ${correctedCount.toLocaleString("tr-TR")} eski sonuç düzeltildi. Son arşiv tarihi: ${state.archiveLatestDate || "bilinmiyor"}.${foreignForFile}${snapshotNote} ${state.trainingReport?.updated ? "Ayrılmış doğrulamada iyileşme görüldü; öğrenilmiş ağırlıklar etkin." : `Ağırlıklar ${MODEL_MIN_RACES} yarış ve ayrılmış doğrulama şartıyla güncellenir.`} ${persistence ? resultPersistenceNote(persistence) : "Kayıtlı sonuçlar zaten güncel; kişisel hafızada değişiklik yapılmadı."}`;
  }
  return { convertedCount: converted.length, freshCount, correctedCount, persistence };
}
async function syncHistoricalArchive(deferOutcomes = false, { force = false } = {}) {
  if (archiveSyncInProgress) return;
  archiveSyncInProgress = true;
  const status = $("archiveStatus");
  const refreshButton = $("refreshArchiveBtn");
  if (refreshButton) {
    refreshButton.disabled = true;
    refreshButton.textContent = "Eşitleniyor…";
  }
  if (status) status.textContent = "Mevcut geçmiş arşiv kontrol ediliyor…";
  try {
    await refreshRemoteMemory();
    // Only domestic rows are loaded as outcomes: they are the sample the model learns from and
    // the venue/horse history the analysis reads. Foreign meetings are millions of runners
    // behind them but play no part in scoring, so they are reported as a summary and read
    // row-by-row when a date or racecourse needs them (loadArchivedResults).
    let archive = [];
    // Vercel yanıt sınırı 4,5 MB: 500 satırlık sayfalar hem Neon hem dosya yedeği için güvenli.
    const pageSize = 500;
    let archiveFileQuality = "";
    let foreignSummary = null;
    let archiveFromCache = false;
    let archiveCacheSavedAt = 0;
    if (!force) {
      const cached = await readArchiveCache();
      if (cached) {
        archive = cached.rows;
        archiveFileQuality = cached.quality || "";
        foreignSummary = cached.foreignSummary || null;
        archiveFromCache = true;
        archiveCacheSavedAt = cached.savedAt;
      }
    }
    if (!archiveFromCache) {
      for (let offset = 0; ; offset += pageSize) {
        const response = await window.RaceRobotRecovery.createRecoveryFetch()(`/api/race-history?scope=domestic&limit=${pageSize}&offset=${offset}&compact=1`, { headers: { Accept: "application/json" } });
        const page = await response.json();
        if (!response.ok) throw new Error(page.error || "Arşiv hizmetine ulaşılamadı.");
        if (!Array.isArray(page)) throw new Error("Arşiv yanıt biçimi beklenmiyor.");
        const quality = response.headers.get("X-Archive-File-Quality");
        if (quality) archiveFileQuality = quality;
        archive.push(...page);
        if (page.length < pageSize) break;
      }
      foreignSummary = await loadForeignArchiveSummary();
      void writeArchiveCache({ rows: archive, quality: archiveFileQuality, foreignSummary });
    }
    // A snapshot can carry finish-order numbers; those rows must not feed the model context.
    const suspectedCount = archive.filter((row) => window.RaceArchiveNumbering?.suspected(row)).length;
    const usableArchive = archive.filter((row) => !window.RaceArchiveNumbering?.suspected(row));
    syncedRaceHistoryRows = usableArchive;
    rebuildHistoricalIndexes();
    archiveCacheLoaded = true;
    // Metadata the UI can show before the (expensive) outcome projection finishes. Scoring only
    // needs the rebuilt indexes above, so the analysis must not wait for this projection.
    state.archiveDomesticCount = usableArchive.length;
    state.archiveRaceCount = usableArchive.length;
    state.archiveLatestDate = usableArchive.map((row) => String(row.race_date || "").slice(0, 10)).sort().at(-1) || "";
    state.archiveSyncedAt = new Date(archiveFromCache ? archiveCacheSavedAt : Date.now()).toISOString();
    state.archiveForeignCount = Number(foreignSummary?.total || 0);
    state.archiveForeignCountries = (foreignSummary?.countries || [])
      .map((row) => row.name || row.code || "Bilinmiyor")
      .filter(Boolean)
      .sort();
    state.archiveForeignVenues = (foreignSummary?.venues || []).map((row) => row.city).slice(0, 12);
    state.archiveForeignFirstDate = foreignSummary?.firstDate || "";
    const projectionContext = { usableArchive, foreignSummary, archiveFileQuality, archiveFromCache, suspectedCount, status };
    if (deferOutcomes) {
      if (status) status.textContent = `${archiveFromCache ? "Yerleşik arşiv önbelleğinden" : "Yerleşik arşivden"} ${usableArchive.length.toLocaleString("tr-TR")} koşu alındı; sonuç özetleri arka planda hazırlanıyor.`;
      scheduleArchiveProjection(projectionContext, true);
      return true;
    }
    await scheduleArchiveProjection(projectionContext, false);
    return true;
  } catch {
    if (status) status.textContent = "Neon yarış arşivine şu an ulaşılamadı. Bu cihazdaki kayıtlar korunuyor; bağlantı kurulduğunda arşiv yeniden kontrol edilir.";
    return false;
  } finally {
    archiveSyncInProgress = false;
    if (refreshButton) {
      refreshButton.disabled = false;
      refreshButton.textContent = "Mevcut arşivi eşitle"
    }
  }
}
  let selectedResultImage = null;
  let storedResultImage = null;
  let resultImagePreviewUrl = null;
  let selectedAnalystImage = null;
  let analystImagePreviewUrl = null;
function setResultImageStatus(message, isError = false) {
  const status = $("resultsImageStatus");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("error", isError);
}
function readImageAsJpeg(file, { maxDimension = 1800, quality = 0.82, maxBytes = Infinity } = {}) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    const sourceUrl = URL.createObjectURL(file);
    image.onload = async () => {
      URL.revokeObjectURL(sourceUrl);
      const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
      let width = Math.max(1, Math.round(image.naturalWidth * scale));
      let height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (!context) return reject(new Error("Görsel dönüştürülemedi."));
      let blob = null;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        canvas.width = width;
        canvas.height = height;
        context.drawImage(image, 0, 0, width, height);
        blob = await new Promise((resolveBlob) => canvas.toBlob(resolveBlob, "image/jpeg", Math.max(0.38, quality - attempt * 0.035)));
        if (blob && blob.size <= maxBytes) break;
        width = Math.max(1, Math.round(width * 0.84));
        height = Math.max(1, Math.round(height * 0.84));
      }
      if (!blob || blob.size > maxBytes) return reject(new Error("Görsel hafızaya sığacak şekilde küçültülemedi."));
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Görsel okunamadı."));
      reader.readAsDataURL(blob);
    };
    image.onerror = () => { URL.revokeObjectURL(sourceUrl); reject(new Error("Bu görsel açılamadı.")); };
    image.src = sourceUrl;
  });
}
async function extractAnalystNotesFromImage() {
  if (!selectedAnalystImage) return;
  const button = $("readAnalystImageButton");
  button.disabled = true;
  button.textContent = "Görsel okunuyor…";
  $("analystImageStatus").textContent = "Gazete veya uzman tahminleri okunuyor…";
  $("analystImageStatus").classList.remove("error");
  try {
    const image = await readImageAsJpeg(selectedAnalystImage, { maxDimension: 1800, quality: 0.82, maxBytes: 3 * 1024 * 1024 });
    const response = await fetch("/api/result-image-ocr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image, mode: "notes" })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Görsel okunamadı. Daha net bir fotoğraf deneyin.");
    const recognizedText = String(payload.text || "").trim();
    if (!recognizedText || recognizedText === "[NO_EXPERT_NOTES]") {
      throw new Error("Görselde okunabilir uzman tahmini bulunamadı. Sonuç tablosuysa Sonuçları doğrula bölümünü kullanın.");
    }
    const textarea = $("analystSignalInput");
    textarea.value = [textarea.value.trim(), recognizedText].filter(Boolean).join("\n\n");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.focus();
    $("analystImageStatus").textContent = "OCR taslağı uzman notlarına eklendi. At numaralarını ve koşu etiketlerini kaynağıyla kontrol edin; notlar düzenlenebilir.";
  } catch (error) {
    $("analystImageStatus").textContent = error instanceof Error ? error.message : "Görsel işlenemedi. Yeniden deneyin.";
    $("analystImageStatus").classList.add("error");
  } finally {
    button.disabled = !selectedAnalystImage;
    button.textContent = "Görselden notları oku";
  }
}
async function extractResultsFromImage() {
  if (!selectedResultImage && !storedResultImage?.dataUrl) return;
  const button = $("readResultsImageButton");
  button.disabled = true;
  button.textContent = "Görsel okunuyor…";
  setResultImageStatus("Görsel küçültülüyor ve sonuç tablosu okunuyor…");
  try {
    const image = storedResultImage?.dataUrl || await readImageAsJpeg(selectedResultImage);
    const response = await fetch("/api/result-image-ocr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Görsel okunamadı. Daha net bir görüntü seçip tekrar deneyin.");
    const recognizedText = String(payload.text || "").trim();
    if (!recognizedText || recognizedText === "[NO_RACE_RESULTS]") {
      throw new Error("Görselde yarış sonuç tablosu bulunamadı. Site menüsü yerine yalnızca sonuç tablosunu içeren bir fotoğraf seçin.");
    }
    const recognizedRaces = window.RaceParser.parseRaces(recognizedText, { resultContext: true });
    const hasResultOrder = recognizedRaces.some((race) => race.horses.some((horse) => Number(horse.rank) > 0));
    if (!hasResultOrder) {
      throw new Error("OCR çıktısında doğrulanabilir at sırası bulunamadı; metin kutusu değiştirilmedi. Sonuç tablosunu kırpıp tekrar deneyin.");
    }
    const textarea = $("sonucluBultenInput");
    textarea.value = [textarea.value.trim(), recognizedText].filter(Boolean).join("\n\n");
    saveBulletinDraft("result", { text: textarea.value, date: $("resultsDateInput").value, city: $("resultsCityInput").value.trim(), ...(storedResultImage ? { image: storedResultImage } : {}) });
    textarea.focus();
    setResultImageStatus("Fotoğraf metne aktarıldı; kayıtlı tahminlerle otomatik karşılaştırılıyor.");
  } catch (error) {
    setResultImageStatus(error instanceof Error ? error.message : "Görsel işlenemedi. Lütfen yeniden deneyin.", true);
  } finally {
    button.disabled = !selectedResultImage && !storedResultImage?.dataUrl;
    button.textContent = "Görselden metni oku";
  }
}
function resultVenueFromText(text) {
  const metadata = window.RaceParser?.parseBulletinMetadata?.(String(text || "")) || {};
  return {
    date: String(metadata.date || ""),
    city: String(metadata.city || "").trim(),
    country: String(metadata.country || "").trim(),
    countryCode: String(metadata.countryCode || "").trim()
  };
}
function inferResultPredictionContext(races) {
  return window.ResultContext?.inferPredictionContext
    ? window.ResultContext.inferPredictionContext(state.predictions, races, { normalize, resultsContextKey })
    : null;
}
let resultVenueSyncTimer = null;
// Reading the venue runs the bulletin metadata parser over the whole pasted text (~45 ms for
// a 300 KB result page). That is fine once per paste, not once per keystroke.
function scheduleResultVenueSync() {
  clearTimeout(resultVenueSyncTimer);
  resultVenueSyncTimer = window.setTimeout(syncResultVenueFromText, 200);
}
function syncResultVenueFromText() {
  const text = $("sonucluBultenInput")?.value.trim() || "";
  if (!text) return;
  const venue = resultVenueFromText(text);
  const foreign = Boolean(venue.countryCode && venue.countryCode.toLocaleUpperCase("tr-TR") !== "TR");
  if (!venue.city) {
    if (foreign && !resultsVenueTouched && $("resultsCityInput")?.value.trim()) $("resultsCityInput").value = "";
    return;
  }
  if ($("resultsCityInput")?.value.trim() !== venue.city) $("resultsCityInput").value = venue.city;
  if (venue.date && $("resultsDateInput")?.value !== venue.date) $("resultsDateInput").value = venue.date;
}
async function persistCurrentMemory() {
  singleEvidenceCache = null;
  state.localUpdatedAt = new Date().toISOString();
  const localSaved = await persistStateLocally();
  const cloudEnabled = Boolean(firebaseAccount && databaseSyncReady);
  const cloudSaved = localSaved && cloudEnabled ? await queueDatabaseMemorySync(true) : null;
  updateMemory();
  return { localSaved, cloudEnabled, cloudSaved, saved: localSaved && (!cloudEnabled || cloudSaved === true) };
}
function resultPersistenceNote(persistence) {
  if (!persistence.localSaved) return "Tarayıcı hafızasına yazılamadı; yedeği indirip saklayın.";
  if (persistence.cloudEnabled && !persistence.cloudSaved) return "Cihaz kaydı korundu; hesap eşitlemesi tamamlanamadı ve bağlantı düzelince bir sonraki kayıtta yeniden denenecek.";
  return persistence.cloudSaved ? "Cihaza ve hesabınıza kaydedildi." : "Bu cihazda kaydedildi; başka cihazlarla eşitlemek için e-posta bağlantısıyla giriş yapın.";
}
function clearResultForm() {
  $("sonucluBultenInput").value = "";
  $("resultsDateInput").value = "";
  $("resultsCityInput").value = "";
  resultsVenueTouched = false;
  selectedResultImage = null;
  storedResultImage = null;
  $("resultsImagePreview").hidden = true;
  $("readResultsImageButton").disabled = true;
  if (resultImagePreviewUrl) URL.revokeObjectURL(resultImagePreviewUrl);
  resultImagePreviewUrl = null;
}
let memoryRetryTimer = null;
function scheduleMemoryRetry(attempt = 0) {
  if (attempt > 3) return;
  window.clearTimeout(memoryRetryTimer);
  memoryRetryTimer = window.setTimeout(async () => {
    const saved = await saveState({ updateViews: false });
    if (!saved) scheduleMemoryRetry(attempt + 1);
  }, 4000 * (attempt + 1));
}
async function persistResultAndClearDraft() {
  // The archived record stays in memory even when the write fails: reverting it dropped the
  // result the user had just pasted. The draft copy is removed so it cannot duplicate the record.
  state.bulletins = state.bulletins.filter((item) => item.id !== "draft-result");
  clearTimeout(bulletinSaveTimer);
  let persistence;
  try {
    persistence = await persistCurrentMemory();
  } catch (error) {
    scheduleMemoryRetry();
    throw error;
  }
  if (persistence.localSaved) clearResultForm();
  else scheduleMemoryRetry();
  return persistence;
}
async function saveResultForCorrection(submission, message, matchingStatus = "awaiting_structured_result") {
  const preserved = { ...submission, matchingStatus, matchingNote: message };
  state.bulletins = [...state.bulletins.filter((item) => item.id !== submission.id), preserved];
  const persistence = await persistResultAndClearDraft();
  if (persistence.localSaved) rebuildHistoricalIndexes();
  const statusMessage = persistence.localSaved
    ? matchingStatus === "program_matched_no_prediction"
      ? `Sonuç hafızaya kaydedildi ve normal bülten arşiviyle eşleşti. ${message} Sonuç arşivde saklandı; ekran temizlendi. ${resultPersistenceNote(persistence)}`
      : matchingStatus === "context_archive_only"
        ? `✅ Sonuç hafızaya ve kişisel arşive kaydedildi. ${message} Sonuç arşivde saklandı; ekran temizlendi. ${resultPersistenceNote(persistence)}`
        : `✅ Sonuç hafızaya kaydedildi. Ancak tahmin karşılaştırması yapılmadı: ${message} Sonuç arşivde saklandı; ekran temizlendi. ${resultPersistenceNote(persistence)}`
    : `❌ Sonuç hafızaya kaydedilemedi: ${message} Metin kaybolmaması için kutuda bırakıldı. ${resultPersistenceNote(persistence)}`;
  showMessage($("ogrenmeLogAlani"), statusMessage, persistence.localSaved ? "success" : "error");
  updateMemory();
}
async function compareResults() {
  const target = $("ogrenmeLogAlani");
  const resultText = $("sonucluBultenInput").value.trim();
  if (!resultText && !storedResultImage?.dataUrl && !storedResultImage?.pathname) {
    showMessage(target, "Arşivlemek için sonuç metni girin veya bir fotoğraf yükleyin.", "error");
    return;
  }
  if (!resultText) {
    showMessage(target, "Fotoğrafı arşivlemeden önce Görselden metni oku düğmesine basıp sonuçları metne aktarın.", "error");
    return;
  }
  let archivedSubmission = state.bulletins
    .filter((item) => item.kind === "result" && item.status === "saved" && item.text === resultText
      && String(item.date || "") === String($("resultsDateInput").value || "")
      && normalize(item.city || "") === normalize($("resultsCityInput").value.trim())
      && (!storedResultImage
      || item.image?.savedAt === storedResultImage.savedAt
      || (item.image?.pathname && item.image.pathname === storedResultImage.pathname)))
    .sort((a, b) => String(b.savedAt || b.updatedAt || "").localeCompare(String(a.savedAt || a.updatedAt || "")))[0];
  if (!archivedSubmission) {
    archivedSubmission = archiveBulletin("result", {
      text: resultText,
      date: $("resultsDateInput").value,
      city: $("resultsCityInput").value.trim(),
      matchingStatus: "awaiting_parse",
      ...(storedResultImage ? { image: storedResultImage } : {})
    });
  }
  const parsed = parseRaces(resultText, { resultContext: true });
  if (!parsed.races.length) {
    await saveState();
    const message = resultText
      ? "Sonuç bülteni ham metniyle arşivlendi; ancak koşu/at satırları okunamadı. Kayıt silinmedi ve model eğitimine katılmadı. TJK sonuç sayfasını sütun başlıklarıyla kopyalayın (S · At No · At İsmi · Derece) ya da kutudaki örnek tablo biçimini kullanın; metni düzenleyip yeniden deneyebilirsiniz."
      : "Fotoğrafı hafızaya almadan önce Görselden metni oku düğmesine basın ve sonuç tablosunun metne aktarıldığını doğrulayın.";
    showMessage(target, message, "warning");
    updateMemory();
    return;
  }
  archivedSubmission = { ...archivedSubmission, reviewedByUser: true, reviewedAt: new Date().toISOString() };
  state.bulletins = state.bulletins.map((item) => item.id === archivedSubmission.id ? archivedSubmission : item);
  const resultVenue = resultVenueFromText(resultText);
  const resultForeign = Boolean(resultVenue.countryCode && resultVenue.countryCode.toLocaleUpperCase("tr-TR") !== "TR");
  const inferredContext = inferResultPredictionContext(parsed.races);
  const selectedContext = $("resultsContextInput")?.selectedOptions[0];
  const manuallySelected = Boolean(selectedContext?.dataset.date && $("resultsContextInput").closest("details")?.open);
  const parseSavedRaces = (text) => window.RaceParser.parseRaces(text);
  const requestedDate = manuallySelected ? selectedContext.dataset.date : resultVenue.date || inferredContext?.date || $("resultsDateInput").value || archivedSubmission.date || "";
  const requestedCity = manuallySelected ? selectedContext.dataset.city : resultVenue.city || inferredContext?.city || $("resultsCityInput").value.trim() || archivedSubmission.city || "";
  // A result table often carries no date/venue line. The horse names are still enough to
  // find the saved program bulletin; that match supplies the date and venue, so the result
  // is recorded and can be learned even when no prediction was made for that race.
  let programContext = resultForeign && !requestedCity
    ? null
    : window.PersonalRaceArchive.findProgramContext(parsed.races, state.bulletins, parseSavedRaces, {
      date: requestedDate,
      city: requestedCity,
      resultBulletin: archivedSubmission
    });
  if (!programContext && !manuallySelected && !resultVenue.city && !resultForeign) {
    programContext = window.PersonalRaceArchive.findProgramContext(parsed.races, state.bulletins, parseSavedRaces, { resultBulletin: archivedSubmission });
  }
  const programVenue = Boolean(programContext?.date && programContext?.city);
  // The bulletin is the source of truth. A prefilled or inferred venue is only used when
  // the result text itself names one, a horse-name match confirms it, or the user
  // chose/touched the venue explicitly.
  const venueTrusted = manuallySelected || Boolean(resultVenue.city) || Boolean(inferredContext?.city) || resultsVenueTouched || programVenue;
  // A results page usually carries no venue line at all. The venue is never invented, but a
  // missing venue must not block the record: the result is still kept for horse and jockey
  // history, and only the venue-specific statistics are skipped.
  if (!venueTrusted) {
    archivedSubmission = { ...archivedSubmission, city: "" };
    state.bulletins = state.bulletins.map((item) => item.id === archivedSubmission.id ? archivedSubmission : item);
    await saveState();
  }
  const programRowsByRace = new Map((programContext?.rows || []).map((row) => [Number(row.race_no), row]));
  // A single unreadable row used to reject the whole race, and one repeated race number
  // rejected both copies, so a normal paste could end with "no verifiable race". The
  // verification keeps every race that carries a winner and reports what it dropped.
  const verification = window.RaceResultVerification.verifyParsedRaces(parsed.races.map((race) => {
    const verifiedRow = programRowsByRace.get(Number(race.no));
    if (verifiedRow) {
      return { ...race, horses: verifiedRow.results.runners.map((horse) => ({
        number: horse.horseNumber,
        name: horse.name,
        place: horse.finishPosition,
        odds: horse.odds,
        time: horse.time
      })) };
    }
    return { ...race, horses: (Array.isArray(race.horses) ? race.horses : []).map((horse) => ({
      number: horse.horseNumber ?? horse.number,
      name: horse.name,
      place: horse.rank ?? horse.place ?? null,
      odds: horse.odds,
      time: horse.bestTime ?? horse.time
    })) };
  }));
  const comparisonRaces = verification.races;
  const verificationNote = verification.summary ? ` ${verification.summary}` : "";
  const resultDate = manuallySelected ? selectedContext.dataset.date : resultVenue.date || programContext?.date || inferredContext?.date || requestedDate;
  const resolvedCity = manuallySelected ? selectedContext.dataset.city : venueTrusted ? (resultVenue.city || programContext?.city || inferredContext?.city || requestedCity) : "";
  const venueNote = resolvedCity ? "" : " Hipodrom bültenden okunamadı; kayıt at ve jokey geçmişi için tutuldu, hipodrom/pist istatistiklerine katılmadı.";
  const resultCity = normalize(resolvedCity);
  if (!resultDate) {
    const resultsHelp = state.predictions.length
      ? "Sonuç hafızaya işlendi; tahmin veya normal bülten arşiviyle kesin tarih/hipodrom eşleşmesi bulunamadı. Eşleşme belirsizse arşiv bağlamını elle seçin."
      : "Sonuç hafızaya işlendi; tahmin veya eşleşen normal bülten arşivi bulunamadı. Aynı hesapta bülten arşivini kontrol edin ya da doğru tarih ve hipodromu seçin.";
    await saveResultForCorrection(archivedSubmission, resultsHelp, "awaiting_match");
    return;
  }
  if (!comparisonRaces.length) {
    await saveResultForCorrection(archivedSubmission, `Sonuç bülteni ham metniyle arşivde tutuldu; tahmin karşılaştırması için bitiriş sırası okunabilen koşu bulunamadı.${verificationNote} Eşleşmeyen satırlar öğrenmeye katılmıyor.`, "awaiting_prediction_match");
    return;
  }
  $("resultsDateInput").value = resultDate;
  $("resultsCityInput").value = resolvedCity;
  renderResultsContextOptions(resultDate, resolvedCity, true, !manuallySelected);
  archivedSubmission = {
    ...archivedSubmission,
    date: resultDate,
    city: resolvedCity.trim(),
    matchingStatus: "awaiting_prediction_match",
    ...(programContext ? { matchedProgramBulletinId: programContext.bulletinId, matchedProgramRaceCount: programContext.matchedRaceCount } : {})
  };
  state.bulletins = state.bulletins.map((item) => item.id === archivedSubmission.id ? archivedSubmission : item);
  await saveState();
  const matchingPredictions = state.predictions.filter((item) => item.date === resultDate && normalize(item.city || "") === resultCity);
  if (!matchingPredictions.length) {
    const archivedRaceCount = comparisonRaces.length;
    const archivedHorseCount = comparisonRaces.reduce((sum, race) => sum + race.horses.length, 0);
    if (programContext?.rows.length) {
      const matchedMessage = `${programContext.matchedRaceCount}/${parsed.races.length} koşu normal bültenle tarih, hipodrom, koşu numarası ve at no+isim üzerinden doğrulandı. ${archivedRaceCount} koşu ve ${archivedHorseCount} at kişisel arşive eklendi; at, jokey, hipodrom, mesafe, pist ve yarış sonuçları sonraki kurgularda kullanılacak. Kayıtlı tahmin olmadığı için tahmin isabeti veya model ağırlığı güncellenmedi.${verificationNote}`;
      await saveResultForCorrection(archivedSubmission, matchedMessage, "program_matched_no_prediction");
    } else {
      const contextMessage = `Sonuç kişisel arşive eklendi: ${archivedRaceCount} koşu, ${archivedHorseCount} at. Bu atların, jokeylerin, hipodromun ve pistin geçmişi sonraki analizlerde kullanılacak. Kayıtlı tahmin olmadığı için isabet istatistiği ve model ağırlıkları değişmedi.${venueNote}${verificationNote}`;
      await saveResultForCorrection(archivedSubmission, contextMessage, "context_archive_only");
    }
    return;
  }
  let couponsWithNumberingMismatch = 0;
  for (const coupon of state.coupons) {
    if (coupon.date === resultDate && normalize(coupon.city || "") === resultCity) {
      const identity = window.CouponResults.detectCouponNumberingMismatch(coupon, comparisonRaces, {
        namesMatch: (left, right) => window.PersonalRaceArchive.namesCompatible(left, right, { minLength: 2 })
      });
      if (identity.mismatches.length) {
        coupon.numberingMismatch = { at: new Date().toISOString(), mismatches: identity.mismatches };
        couponsWithNumberingMismatch += 1;
        continue;
      }
      coupon.numberingMismatch = null;
      window.CouponResults.synchronizeCouponResults(coupon, comparisonRaces);
    }
  }
  const couponMismatchNote = couponsWithNumberingMismatch
    ? `${couponsWithNumberingMismatch} kuponun at numarası/isim eşleşmesi sonuçla uyuşmadığı için kupon isabeti ve kupon öğrenmesi güncellenmedi.`
    : "";
  const timestamp = new Date().toISOString();
  const outcomes = [];
  let racesWithoutWinner = 0;
  let racesWithoutPrediction = 0;
  let racesWithWinnerMismatch = 0;
  let formulaLabEvaluated = 0;
  for (const race of comparisonRaces) {
    const winners = race.horses.filter((horse) => horse.place === 1);
    const winner = winners.length === 1 ? winners[0] : null;
    const racePredictions = matchingPredictions.filter((item) => Number(item.no) === Number(race.no));
    if (!winner || !Number.isSafeInteger(Number(winner.number)) || Number(winner.number) < 1) { racesWithoutWinner += 1; continue; }
    // The formula lab records its own picks per race, so it is scored even when no model
    // prediction exists for that race.
    if (evaluateFormulaLabRun(resultDate, resolvedCity, race.no, winner)) formulaLabEvaluated += 1;
    if (!racePredictions.length) { racesWithoutPrediction += 1; continue; }
    for (const prediction of racePredictions) {
      const winningPredictionHorse = prediction.horses.find((horse) => Number(horse.number) === Number(winner.number));
      // The program shortens a name ("KADERİ") while the result page prints it in full
      // ("KADERİ GÜZEL"). The number already identifies the winner; a prefix/suffix variant is
      // the same horse, and rejecting it dropped ~2% of winners from learning.
      const winnerNameMismatch = Boolean(winningPredictionHorse && winner.name
        && normalize(winningPredictionHorse.name) !== normalize(winner.name)
        && !window.PersonalRaceArchive.namesCompatible(winningPredictionHorse.name, winner.name, { minLength: 2 }));
      if (winnerNameMismatch) {
        racesWithoutPrediction += 1;
        racesWithWinnerMismatch += 1;
        continue;
      }
      const rankedUnits = window.RaceEkuri.selectionUnits(prediction.horses);
      const effectiveWinner = winningPredictionHorse?.couplingGroup ? { ...winner, couplingGroup: winningPredictionHorse.couplingGroup } : winner;
      const top3 = rankedUnits.slice(0, 3);
      const fixedPickAudit = window.CouponResults.auditFixedPicks(rankedUnits, winner.number);
      const marketFavorite = prediction.horses.filter((horse) => horse.marketScore !== null).sort((a, b) => b.marketScore - a.marketScore)[0];
      const winnerPrediction = prediction.horses.find((horse) => window.RaceEkuri.sameSelection(horse, effectiveWinner));
      const singleGap = rankedUnits.length > 1 ? rankedUnits[0].score - rankedUnits[1].score : 0;
      const singleCandidate = window.CouponOptimizer.isValidatedSingle(rankedUnits);
      outcomes.push({
        reviewedByUser: true,
        city: prediction.city || "",
        raceNo: race.no,
        predictionRunId: prediction.runId || null,
        predictionCreatedAt: prediction.predictionCreatedAt || null,
        sourceKey: `${prediction.date || resultDate}:${prediction.city || ""}:${race.no}${prediction.runId ? `:${prediction.runId}` : ""}`,
        winner: winner.number,
        winnerName: winner.name,
        predictionAccuracy: {
          winnerProbability: Number.isFinite(Number(winnerPrediction?.modelShare)) ? Number(winnerPrediction.modelShare) : null,
          multiclassBrier: prediction.horses.every((horse) => Number.isFinite(Number(horse.modelShare)))
            ? prediction.horses.reduce((sum, horse) => sum + (Number(horse.modelShare) - Number(Number(horse.number) === Number(winner.number))) ** 2, 0)
            : null,
          predictedFirst: Number(prediction.horses[0]?.number) || null,
          winnerRank: prediction.horses.findIndex((horse) => Number(horse.number) === Number(winner.number)) + 1,
          surpriseWinner: winnerPrediction?.signal === "Sürpriz adayı",
          winnerEvidence: Array.isArray(winnerPrediction?.reasoning?.evidence) ? winnerPrediction.reasoning.evidence : [],
          featureSnapshot: winnerPrediction?.features || null
        },
        modelVersion: prediction.modelVersion === MODEL_VERSION ? MODEL_VERSION : "legacy-ensemble-v0",
        top3Hit: fixedPickAudit.top3Hit,
        top4Hit: fixedPickAudit.top4Hit,
        top1Hit: Boolean(top3[0] && window.RaceEkuri.sameSelection(top3[0], effectiveWinner)),
        favoriteMiss: marketFavorite ? !window.RaceEkuri.sameSelection(marketFavorite, effectiveWinner) : null,
        surpriseHit: winnerPrediction?.signal === "Sürpriz adayı",
        singleGap,
        singleCandidate,
        singleHit: singleCandidate && Boolean(rankedUnits[0] && window.RaceEkuri.sameSelection(rankedUnits[0], effectiveWinner)),
        // Training needs number, score, market and features; the reasoning text was 63% of the
        // record and is not read from a stored outcome.
        horses: window.RaceMemoryCompact.compactOutcomeHorses(prediction.horses),
        surface: prediction.surface,
        type: prediction.type,
        distance: prediction.distance,
        at: `${prediction.date || timestamp.slice(0, 10)}T12:00:00.000Z`
      });
    }
  }
  if (formulaLabEvaluated) renderFormulaLab();
  if (!outcomes.length) {
    const mismatchNote = `${racesWithWinnerMismatch ? ` Kazananın numarası aynı olsa da at adı ${racesWithWinnerMismatch} koşuda tahminle uyuşmadı; bu koşular isabet istatistiğine katılmadı.` : ""}${couponMismatchNote ? ` ${couponMismatchNote}` : ""}`;
    const archiveMatchNote = programContext?.rows?.length
      ? ` ${programContext.matchedRaceCount}/${parsed.races.length} koşu normal bültenle tarih, hipodrom, koşu numarası ve at no+isim üzerinden doğrulandı.`
      : "";
    const persistence = await persistResultAndClearDraft();
    if (persistence.localSaved) rebuildHistoricalIndexes();
    const note = resultPersistenceNote(persistence);
    const statusMessage = persistence.localSaved
      ? `✅ Sonuç kişisel arşive kaydedildi; at, jokey ve hipodrom geçmişi sonraki analizlerde kullanılacak. Tahminlerle güvenilir eşleşme kurulamadığı için isabet istatistiği ve model ağırlıkları güncellenmedi.${archiveMatchNote} ${racesWithoutWinner} koşuda birincilik tekil/doğrulanabilir değil, ${racesWithoutPrediction} koşu eşleşmedi.${mismatchNote} Sonuç arşivde saklandı; ekran temizlendi. ${note}`
      : `❌ Sonuç arşivlendi ancak kalıcı hafıza kaydı doğrulanamadı. ${racesWithoutWinner} koşuda birincilik tekil/doğrulanabilir değil, ${racesWithoutPrediction} koşu eşleşmedi.${mismatchNote} Metin kaybolmaması için kutuda bırakıldı. ${note}`;
    showMessage(target, statusMessage, persistence.localSaved ? "warning" : "error");
    updateMemory();
    return;
  }
  const merged = window.RaceLearningEvaluation.mergeOutcomes(state.outcomes, outcomes);
  state.outcomes = merged.outcomes;
  archivedSubmission = { ...archivedSubmission, matchingStatus: "matched", matchingNote: "Sonuçlar kayıtlı tahminlerle otomatik eşleştirildi.", matchedAt: new Date().toISOString() };
  state.bulletins = state.bulletins.map((item) => item.id === archivedSubmission.id ? archivedSubmission : item);
  const newLearningData = merged.added > 0 || merged.corrected > 0;
  if (newLearningData) trainModel();
  const persistence = await persistCurrentMemory();
  const locallySaved = persistence.localSaved;
  if (locallySaved) {
    rebuildHistoricalIndexes();
    state.bulletins = state.bulletins.filter((item) => item.id !== "draft-result");
    if (await saveState()) clearResultForm();
    else scheduleMemoryRetry();
  }
  const duplicates = outcomes.length - merged.added - merged.corrected;
  const winnerMismatchNote = racesWithWinnerMismatch ? `${racesWithWinnerMismatch} koşu kazanan at kimliği uyuşmadığı için dışarıda bırakıldı.` : "";
  const report = state.trainingReport || {};
  const learningDateCount = new Set(state.outcomes
    .filter((item) => window.RaceLearningEvaluation.isPersonalBulletinOutcome(item) && item.reviewedByUser === true)
    .map((item) => String(item.at || "").slice(0, 10))
    .filter(Boolean)).size;
  const learningStatus = !newLearningData
    ? "Bu sonuçlar daha önce öğrenme hafızasına alınmış; yeni eğitim yapılmadı ve model ağırlıkları değiştirilmedi."
    : report.updated
      ? "İleri tarih doğrulaması geçti; yeni model ağırlıkları etkinleştirildi."
      : report.verified
        ? "Yeni sonuçlar öğrenme arşivine eklendi; doğrulama eşiği geçilmediği için mevcut ağırlıklar korundu."
        : `Yeni sonuçlar öğrenme arşivine eklendi; model henüz güncellenmedi. Gerekli eşik: en az ${MODEL_MIN_RACES} eğitim yarışı, 5 ileri-tarih doğrulama yarışı ve 5 ayrı yarış günü. Şu an ${report.sampleSize || 0} uygun yarış / ${learningDateCount} ayrı gün var.`;
  const auditRaces = parsed.races.flatMap((race) => {
    const runs = matchingPredictions.filter((item) => Number(item.no) === Number(race.no)).sort((a, b) => String(a.predictionCreatedAt || "").localeCompare(String(b.predictionCreatedAt || "")));
    const winners = race.horses.filter((horse) => horse.place === 1);
    const winner = winners.length === 1 ? winners[0] : null;
    if (!winner || !runs.length) return [];
    const leaders = runs.map((run) => window.RaceEkuri.selectionUnits(run.horses)[0]).filter(Boolean);
    const latest = runs.at(-1);
    const latestRanking = window.RaceEkuri.selectionUnits(latest.horses);
    const winnerHorse = latest.horses.find((horse) => Number(horse.number) === Number(winner.number));
    const effectiveWinner = winnerHorse?.couplingGroup ? { ...winner, couplingGroup: winnerHorse.couplingGroup } : winner;
    const winnerRank = latestRanking.findIndex((horse) => window.RaceEkuri.sameSelection(horse, effectiveWinner)) + 1;
    const latestHit = Boolean(latestRanking[0] && window.RaceEkuri.sameSelection(latestRanking[0], effectiveWinner));
    const leaderNumbers = leaders.map((horse) => horse.members?.map((member) => member.number).join("+") || horse.number);
    const uniqueLeaders = new Set(leaderNumbers);
    const runPath = uniqueLeaders.size > 1 ? `lider değişti ${leaderNumbers.join(" → ")}` : `lider sabit #${leaderNumbers[0]}`;
    const time = latest.predictionCreatedAt ? new Date(latest.predictionCreatedAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) : "saat bilgisi yok";
    const latestLeader = latestRanking[0]?.members?.map((member) => member.number).join("+") || latestRanking[0]?.number || "yok";
    const comment = latestHit ? "İlk tercih kazandı." : winnerRank ? `İlk tercih #${latestLeader}; kazanan tahminde ${winnerRank}. sıradaydı.` : `İlk tercih #${latestLeader}; kazanan tahmin listesinde yoktu.`;
    const winnerPrediction = latestRanking.find((horse) => window.RaceEkuri.sameSelection(horse, effectiveWinner));
    const signalValue = (horse, key) => {
      const value = horse?.features?.[key];
      return Number.isFinite(Number(value)) && value !== null && value !== undefined ? Number(value).toFixed(1) : "veri yok";
    };
    const winnerSignals = winnerPrediction
      ? `Kazananın tahmin anındaki sinyalleri: pedigri ${signalValue(winnerPrediction, "pedigree")} · pist ${signalValue(winnerPrediction, "trackFit")} · jokey ${signalValue(winnerPrediction, "jockeyFit")} · at-jokey ${signalValue(winnerPrediction, "jockeyPairFit")}.`
      : "Kazananın tahmin anındaki sinyalleri bu eski kayıtta bulunmuyor.";
    return [`<div class="alert"><strong>${race.no}. koşu · ${latestHit ? "İsabet" : "Kaçan koşu"}</strong><br>Kazanan #${winner.number} ${escapeHtml(winner.name)} · ${comment}<br>${winnerSignals}<br>${runs.length} analiz · ${runPath} · son kayıt ${time}</div>`];
  }).join("");
  const leadersCorrect = outcomes.filter((item) => item.top1Hit).length;
  const evaluatedRaceNos = new Set(outcomes.map((item) => Number(item.raceNo)));
  const evaluatedRaceCount = evaluatedRaceNos.size;
  const stableRaceCount = parsed.races.filter((race) => evaluatedRaceNos.has(Number(race.no))).filter((race) => {
    const leaders = matchingPredictions.filter((item) => Number(item.no) === Number(race.no)).map((run) => {
      const leader = window.RaceEkuri.selectionUnits(run.horses)[0];
      return leader?.members?.map((member) => member.number).join("+") || leader?.number;
    }).filter(Boolean);
    return new Set(leaders).size <= 1;
  }).length;
  const outcomeDetails = `<details class="result-comparison-details"><summary>Koşu ayrıntılarını göster · ${evaluatedRaceCount} koşu</summary><section class="card"><h3>Karşılaştırma raporu</h3><p class="sub">${outcomes.length} tahmin sürümü · ${stableRaceCount}/${evaluatedRaceCount} koşuda model lideri sabit · ilk tercih ${leadersCorrect}/${outcomes.length}.</p><p class="sub">${merged.added} yeni · ${merged.corrected} düzeltilen · ${duplicates} yinelenen · ${racesWithoutWinner + racesWithoutPrediction} atlanan tahmin sonucu. ${escapeHtml(winnerMismatchNote)} ${couponMismatchNote ? `${escapeHtml(couponMismatchNote)} ` : ""}${escapeHtml(learningStatus)}</p>${auditRaces}</section></details>`;
  const unmatchedRaceNote = evaluatedRaceCount < parsed.races.length
    ? ` ${evaluatedRaceCount}/${parsed.races.length} koşu kayıtlı tahminle eşleşti; kalan ${parsed.races.length - evaluatedRaceCount} koşu kişisel arşive ve at/jokey geçmişine eklendi.`
    : "";
  const summaryText = locallySaved
    ? `✅ Sonuç hafızaya kaydedildi ve ${evaluatedRaceCount} koşu karşılaştırıldı · ilk tercih ${leadersCorrect}/${outcomes.length} tahmin sürümünde isabet etti.${unmatchedRaceNote} ${resultPersistenceNote(persistence)} ${couponMismatchNote ? `${couponMismatchNote} ` : ""}${learningStatus}`
    : `❌ Karşılaştırma tamamlandı ancak kalıcı hafıza kaydı doğrulanamadı. ${resultPersistenceNote(persistence)}`;
  showMessage(target, summaryText, locallySaved ? "success" : "error");
  target.insertAdjacentHTML("beforeend", outcomeDetails);
  renderTrainingReport();
  updateMemory();
}
async function handleCompareResults() {
  if (resultComparisonInProgress) return;
  resultComparisonInProgress = true;
  const button = $("learnButton");
  const target = $("ogrenmeLogAlani");
  if (button) {
    button.disabled = true;
    button.textContent = "Karşılaştırılıyor…";
  }
  target?.setAttribute("aria-busy", "true");
  showMessage(target, "Sonuç hafızaya alınıyor ve kayıtlı tahminlerle karşılaştırılıyor…");
  try {
    await compareResults();
  } catch {
    let persistence = { localSaved: false };
    try {
      persistence = await persistCurrentMemory();
    } catch {
      // The fallback save is best-effort; the user message below reports the real state.
    }
    const message = persistence.localSaved
      ? "Sonuç hafızaya işlendi. Otomatik karşılaştırma tamamlanamadı; girdiyi kontrol edip yeniden deneyin."
      : "Karşılaştırma tamamlanamadı ve hafıza kaydı doğrulanamadı. Girdiyi kontrol edip tekrar deneyin.";
    showMessage(target, message, "error");
  } finally {
    target?.removeAttribute("aria-busy");
    if (button) {
      button.disabled = false;
      button.textContent = "Sonucu hafızaya kaydet ve karşılaştır";
    }
    resultComparisonInProgress = false;
  }
}

const COUPON_STATUS_LABELS = { suggested: "Öneri · oynanmadı", pending: "Oynandı · sonuç bekleniyor", won: "Ödeme aldı", lost: "İsabetsiz", carryover: "Devretti" };
function createCouponId() {
  return window.crypto?.randomUUID?.() || `coupon-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
function saveGeneratedCoupon(poolKey, runId, options = {}) {
  const coupon = lastCoupons[poolKey];
  if (!coupon || coupon.error || coupon.completedOnly || coupon.incompleteStarted || !runId) return false;
  const payload = {
    cost: coupon.total,
    columns: coupon.columns,
    unit: parseNumber($("birimInput")?.value),
    mode: coupon.mode || "balanced",
    modelVersion: MODEL_VERSION,
    legs: coupon.picks.map((pick) => ({
      raceNo: pick.no,
      coverageCandidate: pick.coverageCandidate ? { ...pick.coverageCandidate, selected: pick.count > pick.coverageCandidateIndex } : null,
      horses: pick.ranked.slice(0, pick.count).flatMap((unit) => unit.members || [unit]).map((horse) => ({ number: horse.number, name: horse.name, modelShare: horse.modelShare, couplingGroup: horse.couplingGroup || "" }))
    })),
    finishedNos: coupon.finishedNos || [],
    createdAt: new Date().toISOString()
  };
  const existing = state.coupons.find((record) => record.analysisRunId === runId && record.poolType === poolKey);
  if (existing) {
    // Only an untouched suggestion can be replaced; a played coupon keeps its cost and legs.
    if (!options.replace || existing.status !== "suggested" || existing.payout !== null) return false;
    Object.assign(existing, payload);
    return true;
  }
  const date = lastAnalysis[0]?.date || currentLocalDate();
  const city = String(lastAnalysis[0]?.city || "").slice(0, 80);
  const record = {
    id: createCouponId(), analysisRunId: runId, date, city, poolType: poolKey, payout: null, status: "suggested",
    source: "Yarış Robotu", ...payload
  };
  state.coupons.unshift(record);
  state.coupons = state.coupons.slice(0, 500);
  return true;
}
async function addManualCoupon(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const cost = parseNumber($("manualCouponCost").value);
  const payout = parseNumber($("manualCouponPayout").value);
  const date = $("manualCouponDate").value;
  const status = $("manualCouponStatus").value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(cost) || cost <= 0 || !Number.isFinite(payout) || payout < 0 || !Object.hasOwn(COUPON_STATUS_LABELS, status)) {
    showMessage($("ogrenmeLogAlani"), "Tarih, pozitif kupon maliyeti, geçerli durum ve sıfır veya daha yüksek ödeme girin.", "error");
    return;
  }
  const record = {
    id: createCouponId(), date, city: $("manualCouponCity").value.trim().slice(0, 80),
    poolType: $("manualCouponPool").value, cost, payout: status === "pending" ? null : payout, status,
    source: "Harici kupon", columns: null, unit: null, legs: [], createdAt: new Date().toISOString()
  };
  state.coupons.unshift(record);
  state.coupons = state.coupons.slice(0, 500);
  const persisted = await saveState();
  if (!persisted) {
    state.coupons = state.coupons.filter((item) => item.id !== record.id);
    showMessage($("ogrenmeLogAlani"), "Kupon hafızaya yazılamadı; form içeriği korundu. Yedeği kontrol edip tekrar deneyin.", "error");
    return;
  }
  renderCouponHistory();
  showMessage($("ogrenmeLogAlani"), "Harici kupon kaydedildi. Durum elle girildi; ödeme veya bahis hesabı ile otomatik doğrulama yapılmaz.", "success");
  form.reset();
  $("manualCouponDate").value = currentLocalDate();
  $("manualCouponPayout").value = "0";
}
let savedPredictionIndex = { predictions: null, entries: new Map() };
function findSavedPrediction(date, city, raceNo) {
  const predictions = Array.isArray(state.predictions) ? state.predictions : [];
  if (savedPredictionIndex.predictions !== predictions) {
    const entries = new Map();
    for (const prediction of predictions) {
      const key = `${prediction.date}|${normalize(prediction.city || "")}|${Number(prediction.no)}`;
      const current = entries.get(key);
      if (!current || String(prediction.predictionCreatedAt || "").localeCompare(String(current.predictionCreatedAt || "")) > 0) entries.set(key, prediction);
    }
    savedPredictionIndex = { predictions, entries };
  }
  return savedPredictionIndex.entries.get(`${date}|${normalize(city || "")}|${Number(raceNo)}`) || null;
}
function renderCouponHistory() {
  const target = $("couponHistoryArea");
  const metrics = $("couponMetrics");
  if (!target || !metrics) return;
  const records = Array.isArray(state.coupons) ? state.coupons : [];
  const sixLegEvaluation = window.CouponResults.evaluateSixLegCoupons(records);
  const legDiagnostics = records.flatMap((record) => (record.legResults || []).map((result) => {
    const prediction = findSavedPrediction(record.date, record.city, result.raceNo);
    return window.CouponLearning.analyzePredictionResult(prediction, result.winnerNumber, record.legs?.find((leg) => Number(leg.raceNo) === Number(result.raceNo))?.horses?.map((horse) => horse.number) || []);
  }));
  const matchedLegDiagnostics = legDiagnostics.filter((item) => item.matched);
  const money = (value) => `${Number(value).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
  const metric = (label, value) => {
    const item = document.createElement("div");
    item.className = "stat";
    const title = document.createElement("span");
    title.textContent = label;
    const strong = document.createElement("strong");
    strong.textContent = value;
    item.append(title, strong);
    return item;
  };
  metrics.replaceChildren(
    metric("Kayıtlı kupon", records.length.toLocaleString("tr-TR")),
    metric("Tahminle eşleşen ayak sonucu", `${matchedLegDiagnostics.length} / ${legDiagnostics.length}`),
    metric("Model ilk 3 içinde · kupon isabeti", `${matchedLegDiagnostics.filter((item) => item.top3Hit).length} / ${matchedLegDiagnostics.length}`),
    metric("Altılı geçmiş testi · tamamlanan", `${sixLegEvaluation.evaluatedCoupons} / ${sixLegEvaluation.eligibleCoupons}`),
    metric("Altılı geçmiş testi · 6/6", sixLegEvaluation.sixOfSixRate === null ? "—" : `${sixLegEvaluation.sixOfSix} · %${sixLegEvaluation.sixOfSixRate}`),
    metric("Altılı geçmiş testi · 5/6", sixLegEvaluation.fiveOfSixRate === null ? "—" : `${sixLegEvaluation.fiveOfSix} · %${sixLegEvaluation.fiveOfSixRate}`),
    metric("Altılı başına ortalama isabet", sixLegEvaluation.averageHits === null ? "—" : `${sixLegEvaluation.averageHits} / 6`),
    metric("Ek kapsama adayı isabeti", sixLegEvaluation.coverageCandidateEvaluated ? `${sixLegEvaluation.coverageCandidateHits} / ${sixLegEvaluation.coverageCandidateEvaluated} · %${sixLegEvaluation.coverageCandidateHitRate} · kupon dışı ${sixLegEvaluation.coverageCandidateOutsideHits}` : "Henüz sonuç yok")
  );
  const sixLegTarget = $("sixLegEvaluation");
  if (sixLegTarget) {
    const note = document.createElement("p");
    note.className = "sub";
    const numberingMismatchNote = sixLegEvaluation.numberingMismatchCoupons
      ? ` ${sixLegEvaluation.numberingMismatchCoupons} kuponun at numarası/isim eşleşmesi sonuçla uyuşmadığı için oran hesabına katılmadı.`
      : "";
    note.textContent = (sixLegEvaluation.evaluatedCoupons
      ? `${sixLegEvaluation.eligibleCoupons} uygun sistem kuponunun ${sixLegEvaluation.evaluatedCoupons} tanesi sonuç bültenleriyle otomatik eşleşti; ${sixLegEvaluation.incompleteCoupons} eksik kayıt oran hesabına katılmadı.${sixLegEvaluation.evaluatedCoupons < 30 ? " Örneklem küçük; oranlar yalnızca ilk gözlemdir, güvenilir performans iddiası için daha fazla tamamlanmış kupon gerekir." : " Sonuçlar yalnızca tamamlanmış geçmiş kayıtlara dayanır; gelecekteki başarıyı garanti etmez."}`
      : `Henüz değerlendirilebilir sistem altılısı yok. Uygun kupon: ${sixLegEvaluation.eligibleCoupons}; sonuç bülteni eşleştikçe rapor otomatik güncellenir.`) + numberingMismatchNote;
    const budgetGroups = document.createElement("div");
    budgetGroups.className = "stats";
    for (const group of sixLegEvaluation.byBudget) {
      const item = document.createElement("div");
      item.className = "stat";
      const label = document.createElement("span");
      label.textContent = `${money(group.budget)} · ${group.coupons} kupon`;
      const value = document.createElement("strong");
      value.textContent = `6/6: %${group.sixOfSixRate} · 5/6: %${group.fiveOfSixRate} · ort. ${group.averageHits}/6`;
      item.append(label, value);
      budgetGroups.append(item);
    }
    sixLegTarget.replaceChildren(note, budgetGroups);
  }
  if (!records.length) {
    target.innerHTML = '<p class="muted">Henüz kupon kaydı yok. Analizler ve sonuç eşleşmeleri burada otomatik görünür.</p>';
    return;
  }
  const visibleRecords = records.slice(0, 50);
  target.innerHTML = visibleRecords.map((record) => {
    const pool = getPoolLabel(record.poolType);
    const date = escapeHtml(record.date || "Tarih yok");
    const venue = record.city ? ` · ${escapeHtml(record.city)}` : "";
    const ticket = record.columns ? `${record.columns} kolon · ${money(record.cost)}` : `Maliyet ${money(record.cost)} · seçim dökümü yok`;
    const legs = Array.isArray(record.legs) && record.legs.length ? `<p>Seçimler: ${record.legs.map((leg) => `${leg.raceNo}. ayak #${leg.horses.map((horse) => horse.number).join(", #")}`).join(" · ")}</p>` : "";
    const legEvaluation = window.CouponResults.evaluateCouponLegs(record.legs, record.legResults);
    const candidateSummary = legEvaluation.coverageCandidateEvaluated
      ? ` · ek aday ${legEvaluation.coverageCandidateHits}/${legEvaluation.coverageCandidateEvaluated} birincilik · kupon dışında yakalanan ${legEvaluation.coverageCandidateOutsideHits}`
      : "";
    const legSummary = legEvaluation.total ? `<p class="coupon-leg-summary">${legEvaluation.completed === legEvaluation.total ? `${legEvaluation.hits}/${legEvaluation.total} ayak tuttu` : `${legEvaluation.hits} isabet · ${legEvaluation.completed}/${legEvaluation.total} ayak sonucu eşleşti`}${legEvaluation.missedRaceNos.length ? ` · kaçan ayak: ${legEvaluation.missedRaceNos.join(", ")}` : ""}${candidateSummary}</p>` : "";
    const legLearningReport = (record.legResults || []).map((result) => {
      const prediction = findSavedPrediction(record.date, record.city, result.raceNo);
      const selected = record.legs?.find((leg) => Number(leg.raceNo) === Number(result.raceNo))?.horses?.map((horse) => horse.number) || [];
      const insight = window.CouponLearning.analyzePredictionResult(prediction, result.winnerNumber, selected);
      const categoryLabel = { "kupon-isabeti": "kupon isabeti", "model-top3-kupon-dışı": "model ilk 3\u2019te, kupona alınmamış", "model-sıralaması-geride": "model sıralaması geride", "tahmin-eşleşmedi": "kayıtlı tahmin eşleşmedi" }[insight.category];
      const context = insight.matched ? ` · ${escapeHtml(insight.surface)} / ${escapeHtml(insight.type)}${insight.distance ? ` / ${insight.distance} m` : ""}` : "";
      return `<p class="coupon-leg-learning">${Number(result.raceNo)}. ayak · kazanan #${Number(result.winnerNumber)} · ${insight.winnerRank ? `model sırası #${insight.winnerRank}` : "sıra yok"} · ${categoryLabel}${context}</p>`;
    }).join("");

    const status = COUPON_STATUS_LABELS[record.status] || "Durum belirtilmedi";
    const payout = Number.isFinite(Number(record.payout)) ? ` · ödeme ${money(Number(record.payout))}` : "";
    const numberingWarning = record.numberingMismatch
      ? `<p class="coupon-leg-learning">Bülten/sonuç numaralandırması uyuşmuyor: ${(record.numberingMismatch.mismatches || []).slice(0, 3).map((item) => `${item.raceNo}. ayak #${item.number} kupon “${escapeHtml(item.couponName || "?")}”, sonuç “${escapeHtml(item.resultName || "?")}”`).join(" · ")}. Bu kupon isabet ve öğrenme hesabına katılmadı.</p>`
      : "";
    return `<article class="coupon-record"><h3>${pool} · ${date}${venue}</h3><p>${escapeHtml(record.source || "Kupon")} · ${ticket} · ${escapeHtml(status)}${payout}</p>${legs}${numberingWarning}${legSummary}${legLearningReport}</article>`;
  }).join("") + (records.length > visibleRecords.length
    ? `<p class="sub">En yeni ${visibleRecords.length} kupon gösteriliyor; toplam ${records.length.toLocaleString("tr-TR")} kayıt var.</p>`
    : "");
}
function exportBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `yaris-analiz-yedek-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}
function importBackup(file) {
  if (!file || !window.confirm("Bu yedek mevcut tarayıcıdaki analiz geçmişinin üzerine yazılsın mı?")) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const imported = JSON.parse(String(reader.result || ""));
      if (!imported || typeof imported !== "object" || !Array.isArray(imported.outcomes) || !Array.isArray(imported.predictions)) throw new Error("Yedek dosyasının biçimi geçersiz.");
      const { profiles: _legacyProfiles, shadowComparisons: _legacyShadowComparisons, ...importedState } = imported;
      state = { ...DEFAULT_STATE, ...importedState, modelWeights: { ...BASE_WEIGHTS, ...(imported.modelWeights || {}) } };
      lastAnalysis = latestPredictionRun(state.predictions);
      rebuildHistoricalIndexes();
      saveState();
      showMessage($("ogrenmeLogAlani"), "Yedek bu tarayıcıya aktarıldı.", "success");
    } catch (error) {
      showMessage($("ogrenmeLogAlani"), error.message || "Yedek dosyası okunamadı.", "error");
    }
  };
  reader.readAsText(file);
}
function updateMemoryNoteCharacterCount() {
  const input = $("memoryNoteInput");
  const counter = $("memoryNoteCounter");
  if (input && counter) counter.textContent = `${input.value.length.toLocaleString("tr-TR")} / ${MAX_MEMORY_NOTE_CHARACTERS.toLocaleString("tr-TR")} karakter`;
}

function appendMemoryNoteDraft(text) {
  const input = $("memoryNoteInput");
  if (!input) return false;
  const combined = [input.value.trim(), String(text || "").trim()].filter(Boolean).join("\n\n");
  if (combined.length > MAX_MEMORY_NOTE_CHARACTERS) return false;
  input.value = combined;
  updateMemoryNoteCharacterCount();
  input.focus();
  return true;
}

function renderMemoryNotes() {
  const notes = Array.isArray(state.memoryNotes) ? state.memoryNotes.filter((note) => note && typeof note === "object") : [];
  const stats = $("memoryStats");
  const count = $("memoryNoteCount");
  const list = $("memoryNotesList");
  const categories = Object.entries(MEMORY_NOTE_CATEGORIES);
  const counts = Object.fromEntries(categories.map(([key]) => [key, notes.filter((note) => note.category === key).length]));
  if (stats) stats.innerHTML = categories.map(([key, label]) => `<div class="stat"><b>${counts[key]}</b><span>${escapeHtml(label)}</span></div>`).join("");
  if (count) count.textContent = notes.length.toLocaleString("tr-TR");
  if (!list) return;
  if (!notes.length) {
    list.innerHTML = '<p class="muted">Henüz kaydedilmiş not yok.</p>';
    return;
  }
  const visibleNotes = [...notes].sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""))).slice(0, 25);
  list.innerHTML = `${visibleNotes.map((note) => {
    const category = MEMORY_NOTE_CATEGORIES[note.category] || MEMORY_NOTE_CATEGORIES.general;
    const timestamp = Date.parse(note.createdAt || "");
    const date = Number.isFinite(timestamp) ? new Date(timestamp).toLocaleDateString("tr-TR") : "Tarih yok";
    return `<article class="memory-note"><div class="memory-note-heading"><strong>${escapeHtml(category)}</strong><time datetime="${escapeHtml(note.createdAt || "")}">${escapeHtml(date)}</time></div><details><summary>Notu görüntüle</summary><p class="memory-note-content">${escapeHtml(note.content || "")}</p></details><div class="memory-note-buttons"><button class="btn secondary" type="button" data-memory-action="use" data-memory-id="${escapeHtml(note.id || "")}">Uzman notlarına aktar</button><button class="btn secondary" type="button" data-memory-action="delete" data-memory-id="${escapeHtml(note.id || "")}" aria-label="${escapeHtml(category)} kaydını sil">Sil</button></div></article>`;
  }).join("")}${notes.length > visibleNotes.length ? `<p class="sub">Son ${visibleNotes.length} kayıt gösteriliyor; toplam ${notes.length.toLocaleString("tr-TR")} not var.</p>` : ""}`;
}

async function handleMemoryFile(file) {
  const status = $("memoryFileStatus");
  if (!file || !status) return;
  status.classList.remove("error");
  const extension = String(file.name || "").split(".").pop().toLowerCase();
  const isImage = /^image\/(jpeg|png|webp)$/i.test(file.type) || ["jpg", "jpeg", "png", "webp"].includes(extension);
  try {
    if (isImage) {
      if (file.size > 15 * 1024 * 1024) throw new Error("Fotoğraf en fazla 15 MB olabilir.");
      status.textContent = "Fotoğraf okunuyor; OCR metni yalnızca taslağa eklenecek…";
      const image = await readImageAsJpeg(file, { maxDimension: 1800, quality: 0.82, maxBytes: 3 * 1024 * 1024 });
      const response = await fetch("/api/result-image-ocr", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image, mode: "memory" }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Fotoğraf okunamadı. Daha net bir görsel deneyin.");
      if (!String(payload.text || "").trim()) throw new Error("Fotoğrafta okunabilir metin bulunamadı.");
      if (!appendMemoryNoteDraft(payload.text)) throw new Error("Metin 50.000 karakter sınırını aşacağı için eklenmedi.");
      status.textContent = `${file.name}: OCR metni taslağa eklendi. Kaydetmeden önce mutlaka kontrol edin; fotoğraf saklanmaz.`;
      return;
    }
    if (!["txt", "md", "csv", "json"].includes(extension)) throw new Error("Desteklenenler: TXT, Markdown, CSV, JSON ve JPG/PNG/WebP fotoğrafları.");
    if (file.size > 2 * 1024 * 1024) throw new Error("Metin dosyası en fazla 2 MB olabilir.");
    const text = await file.text();
    if (!text.trim()) throw new Error("Dosyada okunabilir metin bulunamadı.");
    if (!appendMemoryNoteDraft(text)) throw new Error("Metin 50.000 karakter sınırını aşacağı için eklenmedi.");
    status.textContent = `${file.name}: metin taslağa eklendi. Kaydetmeden önce içeriği kontrol edin.`;
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : "Dosya okunamadı.";
    status.classList.add("error");
  }
}

function initializeMemoryNotes() {
  $("memoryNoteInput")?.addEventListener("input", updateMemoryNoteCharacterCount);
  $("pasteMemoryButton")?.addEventListener("click", async () => {
    const status = $("memoryFileStatus");
    try {
      if (!navigator.clipboard?.readText) throw new Error("Bu tarayıcı panoya erişemiyor. Metni kopyalayıp alana uzun basarak yapıştırın.");
      const text = await navigator.clipboard.readText();
      if (!text.trim()) throw new Error("Panoda yapıştırılacak metin yok.");
      if (!appendMemoryNoteDraft(text)) throw new Error("Metin 50.000 karakter sınırını aşacağı için eklenmedi.");
      status.textContent = "Panodaki metin taslağa eklendi. Kaydetmeden önce kontrol edin.";
      status.classList.remove("error");
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Panodan metin alınamadı.";
      status.classList.add("error");
    }
  });
  $("chooseMemoryFileButton")?.addEventListener("click", () => $("memoryFileInput")?.click());
  $("memoryFileInput")?.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) handleMemoryFile(file);
  });
  $("saveMemoryNoteButton")?.addEventListener("click", async (event) => {
    const input = $("memoryNoteInput");
    const status = $("memoryNoteStatus");
    const button = event.currentTarget;
    const content = input?.value.trim() || "";
    status.classList.remove("error", "success");
    if (!content) {
      status.textContent = "Kaydetmeden önce bir not girin veya dosyadan aktarın.";
      status.classList.add("error");
      return;
    }
    const categoryValue = $("memoryNoteCategory")?.value || "general";
    const category = Object.hasOwn(MEMORY_NOTE_CATEGORIES, categoryValue) ? categoryValue : "general";
    const sourceUrl = content.match(/(?:kaynak|source)\s*[:=]\s*(https:\/\/[^\s"'<>]+)/i)?.[1] || "";
    const note = { id: window.crypto?.randomUUID?.() || `note-${Date.now()}-${Math.random().toString(36).slice(2)}`, category, content, sourceUrl, createdAt: new Date().toISOString() };
    const previousNotes = state.memoryNotes || [];
    button.disabled = true;
    button.textContent = "Hafızaya kaydediliyor…";
    status.textContent = "Not hafızaya kaydediliyor…";
    state.memoryNotes = [...previousNotes, note];
    try {
      const saved = await saveState();
      if (!saved) {
        state.memoryNotes = previousNotes;
        updateMemory();
        status.textContent = "Not kaydedilemedi; metin taslakta korundu. Yeniden deneyin.";
        status.classList.add("error");
        return;
      }
      rebuildHistoricalIndexes();
      input.value = "";
      updateMemoryNoteCharacterCount();
      const categoryLabel = MEMORY_NOTE_CATEGORIES[category] || MEMORY_NOTE_CATEGORIES.general;
      const savedLocation = firebaseAccount && databaseSyncReady
        ? lastDatabaseSyncSucceeded === true ? "Bu cihaz ve Neon hesabınızla eşitlendi." : "Bu cihazda kaydedildi; Neon eşitleme durumu yukarıda gösteriliyor."
        : "Bu cihazda kaydedildi. Diğer cihazlarla eşitlemek için e-posta bağlantısıyla giriş yapın.";
      status.textContent = `${categoryLabel} notu hafıza bankasına eklendi. ${savedLocation} Bu not algoritmayı eğitmez; model durumu bölümünde yalnızca doğrulanmış sonuç eğitimini görebilirsiniz.`;
      status.classList.add("success");
    } catch (error) {
      state.memoryNotes = previousNotes;
      updateMemory();
      status.textContent = "Not kaydedilemedi; metin taslakta korundu. Yeniden deneyin.";
      status.classList.add("error");
    } finally {
      button.disabled = false;
      button.textContent = "Hafızaya kaydet";
    }
  });
  $("memoryNotesList")?.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-memory-action]");
    if (!button) return;
    const note = (state.memoryNotes || []).find((item) => item.id === button.dataset.memoryId);
    if (!note) return;
    const status = $("memoryNoteStatus");
    if (button.dataset.memoryAction === "delete") {
      if (!window.confirm("Bu not hafıza bankasından silinsin mi?")) return;
      const previousNotes = state.memoryNotes;
      state.memoryNotes = previousNotes.filter((item) => item.id !== note.id);
      const saved = await saveState();
      if (!saved) state.memoryNotes = previousNotes;
      if (saved) rebuildHistoricalIndexes();
      updateMemory();
      status.textContent = saved ? firebaseAccount && databaseSyncReady && lastDatabaseSyncSucceeded !== true ? "Not bu cihazdan silindi; hesap eşitlemesi başarısız olabilir. Üstteki bağlantı durumunu kontrol edin." : "Not hafıza bankasından silindi ve cihaz kaydı güncellendi." : "Silme işlemi cihaz hafızasına kaydedilemedi; not korundu.";
      status.classList.toggle("error", !saved);
      return;
    }
    if (button.dataset.memoryAction === "use") {
      const input = $("analystSignalInput");
      if (!input) return;
      const label = MEMORY_NOTE_CATEGORIES[note.category] || MEMORY_NOTE_CATEGORIES.general;
      const block = `Hafıza notu (${label}):\n${note.content}`;
      input.value = [input.value.trim(), block].filter(Boolean).join("\n\n");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
      status.textContent = "Not uzman analiz notlarına aktarıldı; otomatik tahmin ağırlıklarını değiştirmez.";
      status.classList.remove("error");
    }
  });
  updateMemoryNoteCharacterCount();
  renderMemoryNotes();
}

function updateMemory() {
  const n = state.outcomes.length;
  let top3 = 0;
  let top1 = 0;
  let trainable = 0;
  let singleResults = 0;
  let singleHits = 0;
  let surpriseFeedbackCount = 0;
  const probabilityFeedback = [];
  for (const item of state.outcomes) {
    if (item.top3Hit) top3 += 1;
    if (item.top1Hit) top1 += 1;
    // Only a personal, reviewed prediction can change the weights; archive rows never do.
    if (window.RaceLearningEvaluation.isPersonalBulletinOutcome(item) && item.reviewedByUser === true
      && Array.isArray(item.horses) && item.horses.length > 1
      && item.horses.some((horse) => Number(horse.number) === Number(item.winner))) trainable += 1;
    if (item.singleCandidate) {
      singleResults += 1;
      if (item.singleHit) singleHits += 1;
    }
    if (item.predictionAccuracy?.surpriseWinner === true) surpriseFeedbackCount += 1;
    const brier = item.predictionAccuracy?.multiclassBrier;
    if (brier !== null && brier !== undefined && Number.isFinite(Number(brier))) probabilityFeedback.push(Number(brier));
  }
  const contextCount = Object.keys(state.contextWeights || {}).length;
  const report = state.trainingReport;
  const meanProbabilityBrier = probabilityFeedback.length ? probabilityFeedback.reduce((sum, value) => sum + value, 0) / probabilityFeedback.length : null;
  $("modelBadge").textContent = `Uyarlamalı model · v${state.version}`;
  $("statsArea").innerHTML = n
    ? `<div class="stats"><div class="stat"><b>${n}</b><span>ölçülen koşu</span></div><div class="stat"><b>%${Math.round(top3 / n * 100)}</b><span>ilk 3 içi isabet oranı</span></div><div class="stat"><b>%${Math.round(top1 / n * 100)}</b><span>model lideri isabeti</span></div></div><div class="meter" aria-label="İlk üç isabet oranı"><span style="width:${Math.round(top3 / n * 100)}%"></span></div><p class="hint">Kişisel karşılaştırmalar bu cihazdaki kayıtlarla, Neon resmi yarış arşiviyle birlikte değerlendirilir. ${trainable < MODEL_MIN_RACES ? `Ağırlık kalibrasyonu için ${MODEL_MIN_RACES} uygun yarış gerekir; şu an ${trainable} var.` : !report?.validatedAt ? "En az 5 ayrı tarihli eğitim/doğrulama ayrımı henüz oluşmadı; başlangıç ağırlıkları kullanılıyor." : report.updated ? `Ağırlıklar zamana göre ayrılmış doğrulama diliminde iyileşti (Brier ${report.baselineBrier.toFixed(3)} → ${report.validationBrier.toFixed(3)}; doğrulama ${report.validationRaces} koşu).` : "Ayrılmış tarih doğrulamasında en az %2 iyileşme görülmedi; başlangıç ağırlıkları korundu."} Tek seçim eşiği geçmişi: ${singleHits}/${singleResults}${singleResults < 30 ? " (örnek yetersiz: 30’dan az aday)" : ""}; doğrulanmış pist/koşu türü ağırlığı: ${contextCount}. ${meanProbabilityBrier === null ? "Henüz eşleşmiş analitik model sonucu yok." : `Eşleşmiş ${probabilityFeedback.length} yarışta çok sınıflı Brier ${meanProbabilityBrier.toFixed(3)} (düşük daha iyi); ${surpriseFeedbackCount} sürpriz kazananın tahmin anındaki özellik gerekçesi kaydedildi.`} Tahmin olasılığı garanti değildir.</p>`
    : `<p class="muted">Henüz ölçülmüş sonuç yok. Yüzde hesaplamak için tahminleri gerçek sonuçlarla karşılaştırın.</p>`;
  $("historyArea").innerHTML = n ? `<table class="table"><thead><tr><th>Hipodrom / koşu</th><th>Kazanan</th><th>İlk üç</th><th>Lider</th><th>Tarih</th></tr></thead><tbody>${state.outcomes.slice(-30).reverse().map((item) => `<tr><td>${escapeHtml(item.city || "Manuel")} · ${item.raceNo}</td><td>#${item.winner} ${escapeHtml(item.winnerName)}</td><td>${item.top3Hit ? "Evet" : "Hayır"}</td><td>${item.top1Hit ? "Evet" : "Hayır"}</td><td>${new Date(item.at).toLocaleDateString("tr-TR")}</td></tr>`).join("")}</tbody></table>` : `<p class="muted">Karşılaştırma geçmişi henüz yok.</p>`;
  renderMemoryNotes();
  renderCouponHistory();
}

function resetHistory() {
  const scope = "Bu tarayıcıdaki";
  if (!window.confirm(`${scope} bülten arşivi, hafıza notları, fotoğraflar, yarış sonuçları ve kupon sonuç kayıtları silinsin mi?`)) return;
  state = { ...DEFAULT_STATE, coupons: [] };
  rebuildHistoricalIndexes();
  analysisSnapshot = null;
  lastAnalyzedBulletin = "";
  lastAnalysis = [];
  lastCoupons = {};
  lastParsedRaces = [];
  analysisRenderToken += 1;
  analysisReasoningCache.clear();
  analysisTableCache.clear();
  saveState();
  $("ogrenmeLogAlani").innerHTML = "";
  showMessage($("ogrenmeLogAlani"), "Öğrenme geçmişi varsayılanlara döndürüldü.", "success");
}
document.addEventListener("DOMContentLoaded", async () => {
  const installButton = $("installAppBtn");
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    installButton.hidden = false;
  });
  installButton.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    deferredInstallPrompt = null;
    installButton.hidden = true;
  });
  window.addEventListener("appinstalled", () => { installButton.hidden = true; });
  renderSystemSpecStatus();

  const archiveSignalControls = $("archiveSignalControls");
  if (archiveSignalControls) {
    [$("refreshArchiveBtn"), $("archiveStatus")].filter(Boolean).forEach((element) => archiveSignalControls.append(element));
  }
  let restoreFailed = false;
  let restoreTimeout;
  let restorePromise;
  try {
    restorePromise = restoreState();
    const restoreResult = await Promise.race([
      restorePromise.then((restoredState) => ({ restoredState })),
      new Promise((resolve) => {
        restoreTimeout = window.setTimeout(() => resolve({ timedOut: true }), 1800);
      })
    ]);
    if (restoreResult.timedOut) {
      state = loadLegacyState();
      const revisionAtFallback = localStateRevision;
      void restorePromise
        .then((restoredState) => applyLateStartupRestore(restoredState, revisionAtFallback))
        .catch(() => {});
      restoreFailed = true;
    } else {
      state = restoreResult.restoredState;
    }
  } catch {
    state = loadLegacyState();
    restoreFailed = true;
  } finally {
    window.clearTimeout(restoreTimeout);
  }
  renderDeterministicModelInventory();
  initializeMemoryNotes();
  document.addEventListener("toggle", (event) => {
    const details = event.target;
    if (details?.matches?.("details.horse-reasoning")) loadReasoningDetails(details);
    if (details?.matches?.("details.analysis-details")) loadAnalysisTable(details);
  }, true);
  document.addEventListener("click", (event) => {
    const summary = event.target instanceof Element ? event.target.closest("summary") : null;
    const details = summary?.parentElement;
    if (details?.classList?.contains("horse-reasoning")) {
      window.setTimeout(() => loadReasoningDetails(details), 0);
    }
    if (details?.classList?.contains("analysis-details")) {
      window.setTimeout(() => loadAnalysisTable(details), 0);
    }
  });
  void initializeFirebaseMemory();
  // A stored memory that still carries the official archive projection (the pre-v147 layout)
  // is rewritten once, so the local copy shrinks and the cloud payload fits its 3.5 MB limit.
  if (state.outcomes.some(isArchiveOutcome)) {
    window.setTimeout(() => { if (state.outcomes.some(isArchiveOutcome)) void persistCurrentMemory(); }, 5000);
  }
  $("goToBulletinButton")?.addEventListener("click", () => setTab("bulten"));
  const todayLocal = currentLocalDate();
  $("resultsDateInput").value = todayLocal;
  $("manualCouponDate").value = todayLocal;
  restoreBulletinDraftInputs();
  restoreLatestPredictionTarget();
  restoreStoredAnalysis();
  $("resultsContextInput")?.addEventListener("change", () => {
    const selected = $("resultsContextInput").selectedOptions[0];
    if (!selected?.dataset.date) return;
    resultsVenueTouched = true;
    $("resultsDateInput").value = selected.dataset.date;
    $("resultsCityInput").value = selected.dataset.city || "";
    saveBulletinDraft("result", { text: $("sonucluBultenInput").value, date: $("resultsDateInput").value, city: $("resultsCityInput").value.trim() });
  });
  $("loadArchivedResultsButton")?.addEventListener("click", loadArchivedResults);
  $("bultenUyariAlani")?.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-draft-conflict-index]");
    if (!button) return;
    const index = Number(button.dataset.draftConflictIndex);
    const currentDraft = state.bulletins.find((item) => item.id === "draft-program");
    const selectedVersion = currentDraft?.conflictVersions?.[index];
    if (!selectedVersion) return;
    const resolvedAt = Date.now();
    const resolvedDraft = { ...selectedVersion, id: "draft-program", kind: "program", status: "draft", updatedAt: new Date(resolvedAt).toISOString(), conflictsResolvedAt: resolvedAt, conflictVersions: [] };
    state.bulletins = [...state.bulletins.filter((item) => item.id !== "draft-program"), resolvedDraft];
    $("hamBultenInput").value = resolvedDraft.text || "";
    if (resolvedDraft.budget) $("butceInput").value = resolvedDraft.budget;
    if (resolvedDraft.unit) {
      $("birimInput").value = resolvedDraft.unit;
      $("birimInput").dataset.auto = "false";
    }
    renderDraftConflictNotice(resolvedDraft);
    await saveState();
    showMessage($("bultenUyariAlani"), "Seçtiğiniz bülten sürümü geri yüklendi ve eşzamanlı düzenleme çözüldü.", "success");
  });
  let venueDetectTimer;
  const scheduleVenueDetection = (delay) => {
    clearTimeout(venueDetectTimer);
    venueDetectTimer = window.setTimeout(() => syncVenueFromBulletin($("hamBultenInput")?.value || ""), delay);
  };
  $("hamBultenInput")?.addEventListener("input", () => {
    const bulletinText = $("hamBultenInput").value;
    saveBulletinDraft("program", { text: bulletinText });
    scheduleVenueDetection(300);
  });
  let autoAnalyzeTimer;
  const tryAutoAnalyze = () => {
    const text = $("hamBultenInput")?.value.trim() || "";
    if (!text) return;
    if (analysisInProgress) {
      autoAnalyzeTimer = window.setTimeout(tryAutoAnalyze, 800);
      return;
    }
    if (text === lastAnalyzedBulletin) return;
    void analyze();
  };
  $("hamBultenInput")?.addEventListener("paste", () => {
    scheduleVenueDetection(0);
    clearTimeout(autoAnalyzeTimer);
    autoAnalyzeTimer = window.setTimeout(tryAutoAnalyze, 600);
  });
  syncVenueFromBulletin($("hamBultenInput")?.value || "");
  const invalidateAnalyzedCoupon = () => {
    analysisSnapshot = null;
    lastAnalyzedBulletin = "";
    lastCoupons = {};
    lastAnalysis = [];
    lastParsedRaces = [];
    analysisRenderToken += 1;
    analysisReasoningCache.clear();
    analysisTableCache.clear();
    $("kosuSonucAlani")?.replaceChildren();
    $("bultenOnizleme")?.replaceChildren();
    $("kuponAlani")?.replaceChildren();
    if ($("couponBuilderCard")) $("couponBuilderCard").hidden = true;
    renderKurguCoupons();
    lastOpenedCoupon = null;
    $("dogrulamaRaporuAlani")?.replaceChildren();
    const bulletinStatus = $("bultenUyariAlani");
    const hasDraftText = Boolean($("hamBultenInput")?.value.trim());
    if (hasDraftText) {
      bulletinStatus.textContent = "Bülten değişti; eski yarış kurgusu temizlendi. Yeni bülteni analiz edin.";
      bulletinStatus.setAttribute("role", "status");
      bulletinStatus.setAttribute("aria-live", "polite");
    } else {
      bulletinStatus.replaceChildren();
    }
    renderFormulaLab();
  };
  $("hamBultenInput")?.addEventListener("input", invalidateAnalyzedCoupon);
  let couponRecalcTimer;
  const refreshKurgu = () => {
    if (!lastAnalyzedBulletin || !lastAnalysis.length) return;
    renderKurguCoupons();
    if (lastOpenedCoupon) void openFullCoupon(lastOpenedCoupon.poolKey, lastOpenedCoupon.source);
  };
  $("butceInput")?.addEventListener("input", () => {
    saveBulletinDraft("program", { text: $("hamBultenInput").value, budget: $("butceInput").value });
    clearTimeout(couponRecalcTimer);
    couponRecalcTimer = setTimeout(refreshKurgu, 400);
  });
  $("birimInput")?.addEventListener("input", () => {
    $("birimInput").dataset.auto = "false";
    saveBulletinDraft("program", { text: $("hamBultenInput").value, unit: $("birimInput").value });
    clearTimeout(couponRecalcTimer);
    couponRecalcTimer = setTimeout(refreshKurgu, 400);
  });
  $("smallSixMode")?.addEventListener("change", refreshKurgu);
  $("listOrderToggle")?.addEventListener("change", refreshKurgu);
  $("breakModeToggle")?.addEventListener("change", refreshKurgu);
  $("kurguCoupons")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-coupon-pool][data-coupon-source]");
    if (!button) return;
    void openFullCoupon(button.dataset.couponPool, button.dataset.couponSource);
  });
  const onPoolValueInput = (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const poolKey = input.getAttribute("data-pool-amount") || input.getAttribute("data-pool-carry");
    if (!poolKey) return;
    renderPoolValueResult(poolKey);
  };
  $("kurguCoupons")?.addEventListener("input", onPoolValueInput);
  $("kurguCoupons")?.addEventListener("change", onPoolValueInput);
  $("sonucluBultenInput")?.addEventListener("input", () => {
      scheduleResultVenueSync();
      saveBulletinDraft("result", { text: $("sonucluBultenInput").value, date: $("resultsDateInput").value, city: $("resultsCityInput").value.trim() });
  });
  $("resultsDateInput")?.addEventListener("change", () => {
    saveBulletinDraft("result", { text: $("sonucluBultenInput").value, date: $("resultsDateInput").value, city: $("resultsCityInput").value.trim() });
  });
  $("resultsCityInput")?.addEventListener("input", () => {
    resultsVenueTouched = true;
    saveBulletinDraft("result", { text: $("sonucluBultenInput").value, date: $("resultsDateInput").value, city: $("resultsCityInput").value.trim() });
  });
  $("manualCouponForm")?.addEventListener("submit", addManualCoupon);
  $("analyzeButton")?.addEventListener("click", () => void analyze());
  $("clearButton")?.addEventListener("click", () => {
    $("hamBultenInput").value = "";
    saveBulletinDraft("program", { text: "" });
    $("bultenUyariAlani").innerHTML = "";
    $("couponCreateStatus")?.replaceChildren();
    invalidateAnalyzedCoupon();
  });
  $("chooseAnalystImageButton")?.addEventListener("click", () => $("analystImageInput")?.click());
  $("analystImageInput")?.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size > 15 * 1024 * 1024) {
      selectedAnalystImage = null;
      $("readAnalystImageButton").disabled = true;
      $("analystImagePreview").hidden = true;
      $("analystImageStatus").textContent = "JPG, PNG veya WebP biçiminde ve 15 MB’tan küçük bir görsel seçin.";
      $("analystImageStatus").classList.add("error");
      return;
    }
    selectedAnalystImage = file;
    $("readAnalystImageButton").disabled = false;
    const preview = $("analystImagePreview");
    if (analystImagePreviewUrl) URL.revokeObjectURL(analystImagePreviewUrl);
    analystImagePreviewUrl = URL.createObjectURL(file);
    preview.src = analystImagePreviewUrl;
    preview.hidden = false;
    $("analystImageStatus").textContent = "Görsel seçildi. Metni uzman notlarına aktarmak için görselden notları okuyun.";
    $("analystImageStatus").classList.remove("error");
  });
  $("readAnalystImageButton")?.addEventListener("click", extractAnalystNotesFromImage);
  $("chooseResultsImageButton")?.addEventListener("click", () => $("resultsImageInput")?.click());
  $("resultsImageInput")?.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size > 15 * 1024 * 1024) {
      selectedResultImage = null;
      storedResultImage = null;
      $("readResultsImageButton").disabled = true;
      $("resultsImagePreview").hidden = true;
      setResultImageStatus("JPG, PNG veya WebP biçiminde ve 15 MB’tan küçük bir görsel seçin.", true);
      return;
    }
    selectedResultImage = file;
    $("readResultsImageButton").disabled = true;
    const preview = $("resultsImagePreview");
    if (resultImagePreviewUrl) URL.revokeObjectURL(resultImagePreviewUrl);
    resultImagePreviewUrl = URL.createObjectURL(file);
    preview.src = resultImagePreviewUrl;
    preview.hidden = false;
    setResultImageStatus("Fotoğraf küçültülüyor ve hafızaya kaydediliyor…");
    try {
      const dataUrl = await readImageAsJpeg(file, { maxDimension: 1200, quality: 0.68, maxBytes: 450 * 1024 });
      storedResultImage = { name: file.name, type: "image/jpeg", dataUrl, savedAt: new Date().toISOString() };
      let blobSaved = false;
      if (firebaseAccount && databaseSyncReady) {
        try {
          storedResultImage = { ...storedResultImage, ...await uploadResultImage(storedResultImage, firebaseAccount), dataUrl };
          blobSaved = true;
        } catch { /* The local and Firebase copies remain available for a later Blob retry. */ }
      }
      saveBulletinDraft("result", { text: $("sonucluBultenInput").value, date: $("resultsDateInput").value, city: $("resultsCityInput").value.trim(), image: storedResultImage });
      $("readResultsImageButton").disabled = false;
      setResultImageStatus(blobSaved ? `${file.name} fotoğrafı özel Blob hafızasına kaydedildi.` : `${file.name} fotoğrafı bu cihazın hafızasına kaydedildi.`);
    } catch (error) {
      selectedResultImage = null;
      storedResultImage = null;
      setResultImageStatus(error instanceof Error ? error.message : "Fotoğraf hafızaya kaydedilemedi.", true);
    }
  });
  $("readResultsImageButton")?.addEventListener("click", extractResultsFromImage);
  $("learnButton")?.addEventListener("click", handleCompareResults);
  $("clearResultFormButton")?.addEventListener("click", () => {
    const hasContent = Boolean($("sonucluBultenInput")?.value.trim() || $("resultsCityInput")?.value.trim() || storedResultImage);
    clearResultForm();
    state.bulletins = state.bulletins.filter((item) => item.id !== "draft-result");
    clearTimeout(bulletinSaveTimer);
    void saveState({ updateViews: false });
    showMessage($("ogrenmeLogAlani"), hasContent ? "Sonuç formu temizlendi; arşivdeki kayıtlar silinmedi." : "Sonuç formu zaten boş.", "success");
  });
  $("exportBackupBtn").addEventListener("click", exportBackup);
  $("refreshArchiveBtn")?.addEventListener("click", () => void requestHistoricalArchiveSync({ force: true }));
  $("importBackupInput").addEventListener("change", (event) => {
    importBackup(event.target.files?.[0]);
    event.target.value = "";
  });
  $("resetBtn")?.addEventListener("click", resetHistory);
  const sectionNav = document.querySelector(".section-nav");
  sectionNav?.addEventListener("click", (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (!tab) return;
    const panelName = tab.getAttribute("aria-controls")?.replace(/^panel-/, "");
    if (panelName) setTab(panelName);
    if (panelName === "ogrenme") void loadArchiveSummary();
    if (panelName === "kurgu") renderKurguCoupons();
  });
  sectionNav?.addEventListener("keydown", (event) => {
    const currentTab = event.target.closest('[role="tab"]');
    if (!currentTab) return;
    const tabs = [...sectionNav.querySelectorAll('[role="tab"]')];
    const currentIndex = tabs.indexOf(currentTab);
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    else return;
    event.preventDefault();
    const panelName = tabs[nextIndex].getAttribute("aria-controls")?.replace(/^panel-/, "");
    if (panelName) setTab(panelName, { focus: true });
  });
  if (state.predictions?.length) lastAnalysis = latestPredictionRun(state.predictions);
  compactResultsTools();
  // Advanced memory tools belong at the bottom of the result tab, inside the collapsed
  // "Diğer araçlar" area, so the primary result-entry card stays first.
  const memoryPanel = $("panel-hafiza");
  const toolsContent = document.querySelector(".results-tools .results-tools-content");
  const learningContent = $("panel-ogrenme")?.querySelector(".panel-detail-content");
  if (memoryPanel && (toolsContent || learningContent)) {
    memoryPanel.classList.remove("panel", "panel-details");
    (toolsContent || learningContent).append(memoryPanel);
  }
  rebuildHistoricalIndexes();
  updateMemory();
  renderTrainingReport();
  $("appStatus").textContent = restoreFailed ? "● Yerel yedek kullanılıyor" : "● Hazır";
  if (restoreFailed) $("appStatus").title = "Ana hafıza yüklenemedi; tarayıcı yedeğiyle devam ediliyor.";
  initializeMemoryBroadcastChannel();
  document.querySelector(".shell")?.removeAttribute("inert");
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    const alreadyControlled = Boolean(navigator.serviceWorker.controller);
    if (alreadyControlled) {
      navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
    }
    navigator.serviceWorker.register("./service-worker.js", { updateViaCache: "none" })
      .then((registration) => {
        const checkForUpdate = () => { void registration.update().catch(() => {}); };
        checkForUpdate();
        window.addEventListener("online", checkForUpdate);
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") checkForUpdate();
        });
      })
      .catch(() => {});
  }
  const archiveStatus = $("archiveStatus");
  if (archiveStatus) archiveStatus.textContent = "Yarış geçmişi, bülten analizi başladığında veya elle eşitlediğinizde yüklenir.";
});

$("formulaLabRun")?.addEventListener("click", renderFormulaLab);
// The lab follows the pasted bulletin: it runs once the analysis finishes and re-runs shortly
// after a parameter change, so "Hesapla" is only a manual fallback.
document.querySelectorAll("#formulaLab input").forEach((input) => {
  input.addEventListener("input", () => {
    window.clearTimeout(formulaLabRunTimer);
    formulaLabRunTimer = window.setTimeout(renderFormulaLab, 300);
  });
});
updateFormulaLabRecordLine();
