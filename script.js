// Eksik değer (null / boş) 0 sayılmaz: Number(null) === 0 tuzağının tek kapısı.
function finiteOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
const FEATURE_LABELS = { rating: 'HP', form: 'Son form', market: 'AGF/oran', pedigree: 'Pedigri kalitesi', dosageDistanceFit: 'Dosaj mesafe uyumu', groupFit: 'Grup', classHistory: 'Sınıf kalitesi', timeFit: 'Geçmiş derece', rivalFit: 'Rakip geçmişi', venueFit: 'Hipodrom', weatherFit: 'Hava', trackFit: 'Pist', jockeyFit: 'Jokey/antrenör', jockeyPairFit: 'At-jokey uyumu', distanceFit: 'Geçmiş mesafe', restFit: 'Dinlenme', weightFit: 'Sıklet', tackFit: 'Takı geçmişi', speed: 'Temel hız', workoutFit: 'İdman', marketMovementFit: 'Anlık piyasa hareketi', s20Fit: 's20', drawFit: 'Kulvar' };
(() => {
  window.__appBootStart = performance.now();
  const backtestButton = document.getElementById('backtestButton');
  const backtestStartInput = document.getElementById('backtestFrom');
  const backtestEndInput = document.getElementById('backtestTo');
  const backtestScopeInput = document.getElementById('backtestScope');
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
  if (backtestStartInput && backtestEndInput) {
    backtestStartInput.min = earliestDate;
    backtestEndInput.min = earliestDate;
    backtestStartInput.value = earliestDate;
    backtestEndInput.value = toIsoDate(today);
    backtestStartInput.max = backtestEndInput.value;
    backtestEndInput.max = backtestEndInput.value;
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
      const calibrationList = document.createElement('ul');
      const modelLabels = { fixed: 'Sabit model', learned: 'Otomatik model', marketBlend: 'Otomatik + AGF', market: 'AGF piyasası' };
      for (const [modelName, metric] of Object.entries(comparedModels).filter(([name]) => Object.hasOwn(modelLabels, name))) {
        const row = document.createElement('li');
        const bins = (metric?.calibration || []).map((bin) => `${Math.round(bin.lower * 100)}–${Math.round(bin.upper * 100)}%: tahmin ${(bin.meanPredicted * 100).toFixed(1)}%, gerçekleşen ${(bin.observedRate * 100).toFixed(1)}% (${bin.count} at)`).join(' · ');
        row.textContent = `${modelLabels[modelName]} kalibrasyonu: ${bins || 'yetersiz veri'}`;
        calibrationList.append(row);
      }
      const signalTitle = document.createElement('h3');
      signalTitle.textContent = 'Tekil sinyaller — ileri tarih ölçümü';
      const signalNote = document.createElement('p');
      signalNote.className = 'sub';
      signalNote.textContent = 'Her sinyal aynı walk-forward test tarihleri üzerinde, diğer sinyallerden bağımsız ölçülür. Sonuçlar keşif/kalibrasyon raporudur; tek başına model ağırlıklarını değiştirmez.';
      const signalList = document.createElement('ul');
      for (const [feature, metric] of Object.entries(walkForward.signalEvaluation || {})) {
        const row = document.createElement('li');
        const verdict = metric.validated
          ? metric.beatsBaseline === false
            ? ' · yeterli örnek ancak temel modelin altında; ağırlık verilmemeli'
            : metric.beatsBaseline === true
              ? ' · yeterli örnek ve temel modelin üzerinde'
              : ' · yeterli örnek'
          : ' · keşif / örnek yetersiz';
        row.append(document.createTextNode(`${FEATURE_LABELS[feature] || feature}: ${metric.races ? `${metric.races} yarış · lider %${(metric.topOneHitRate * 100).toFixed(1)} · temel model %${(Number(metric.baselineTopOneHitRate) * 100).toFixed(1)} · Brier ${metric.brier.toFixed(3)} · log-loss ${metric.logLoss.toFixed(3)} · kalibrasyon hatası ${metric.calibrationError.toFixed(3)}` : 'ölçüm için veri yok'} · dışlanan ${metric.excludedRaces || 0}${verdict}`));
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
      walkForwardBlock.append(walkForwardTitle, walkForwardNote, calibrationList, signalTitle, signalNote, signalList);
      const archiveQuality = data.archiveDataQuality || {};
      const provenance = document.createElement('p');
      provenance.className = 'sub';
      const featureCoverage = Object.entries(archiveQuality.featureCoverage || {}).map(([key, value]) => `${FEATURE_LABELS[key] || key} ${value.present}/${value.total} (%${value.rate ?? '—'})`).join(' · ');
      const sourceFieldCoverage = Object.entries(archiveQuality.sourceFieldCoverage || {}).map(([key, value]) => `${FEATURE_LABELS[key] || key} ${value.present}/${value.total}`).join(' · ');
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
        planTitle.textContent = 'Kupon planları · bütçeli geçmiş test';
        const planNote = document.createElement('p');
        planNote.className = 'sub';
        planNote.textContent = sixLegPlan.note || 'Canlı kupon (koruma), Dengeli ve 6/6 avcısı planları aynı arşiv havuzlarında karşılaştırılır. Ödeme/ROI bu testte yoktur.';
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
              oracleSummary.textContent = 'Oracle kolon detayları';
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
            const guarded = row.guarded || {};
            const balanced = row.balanced || {};
            const hunter = row.sixHunter || {};
            const item = document.createElement('li');
            item.textContent = `${row.budget} TL · Eski kupon kurucusu (yedek): 6/6 ${guarded.sixOfSix ?? 0}/${guarded.pools ?? 0}, 5/6 ${guarded.fiveOfSix ?? 0}, 4/6 ${guarded.fourOfSix ?? 0}, ort. ${guarded.averageHits ?? '—'} ayak · Dengeli: 6/6 ${balanced.sixOfSix ?? 0}/${balanced.pools ?? 0}, 5/6 ${balanced.fiveOfSix ?? 0}, 4/6 ${balanced.fourOfSix ?? 0}, ort. ${balanced.averageHits ?? '—'} ayak · 6/6 avcısı: 6/6 ${hunter.sixOfSix ?? 0}/${hunter.pools ?? 0}, 5/6 ${hunter.fiveOfSix ?? 0}, 4/6 ${hunter.fourOfSix ?? 0}, ort. ${hunter.averageHits ?? '—'} ayak`;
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
// Sürüm geçişi: eski uygulama sürümünün türetilmiş (transient) alanları yeni sürümle
// çakışmasın diye bir kez sıfırlanır; kullanıcı hafızası ve öğrenilen ağırlıklar korunur.
// Değer CACHE_NAME ile aynı olmalı; lib/release-guards.test.js bunu zorunlu kılar.
const APP_VERSION = "v383.0";
const TRANSIENT_STATE_KEYS = ["archiveDomesticCount", "archiveForeignCount", "archiveForeignCountries", "archiveForeignFirstDate", "archiveForeignVenues", "archiveLatestDate", "archiveRaceCount", "archiveSyncedAt", "contextReports", "lastCouponSelfAudit"];
const BASE_WEIGHTS = window.RaceScoring.BASE_WEIGHTS;
const MIN_SINGLE_COVERAGE = window.CouponOptimizer.MIN_SINGLE_COVERAGE;
const featureFlags = window.RaceFeatureFlags?.resolve(window.RACE_FEATURE_FLAGS) || {};
// v346.2 — form yönü ±3 düzeltmesi ölçüm kapısını geçmedi; varsayılan kapalı (scoring.js okur).
window.RACE_FORM_TREND_BONUS = featureFlags.formTrendBonus === true;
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
let jockeyPairArchive = new Map();
let pedigreeHistoryArchive = new Map();
let pedigreeDamIndex = new Map();
let pedigreeDosageIndex = new Map();
let pedigreeSignalIndex = { nick: new Map(), dam: new Map() };
  let raceContextArchive = new Map();
  // Yarış bilgi tabanı + girilen sonuçlar: atların eski koşuları, pist sayaçları, isim oranları (lib/race-knowledge.js).
  let raceKnowledge = null;
  // Yerli uzun geçmiş katmanı + girilen sonuçlar (lib/long-history.js).
  let raceLongHistory = null;
  let analysisSnapshot = null;
  let syncedRaceHistoryRows = [];
  let personalArchiveRaceCount = 0;
  async function queueUnknownPedigreeNames(races) {
    if (!firebaseAccount || !databaseSyncReady || !firebaseSdk?.queueUnknownAncestors || !window.RaceSireProfiles) return 0;
    await sireProfileIndexReady;
    const unknown = window.RaceSireProfiles.collectUnknownAncestors(sireProfileIndex, races);
    return unknown.length ? firebaseSdk.queueUnknownAncestors(firebaseAccount, unknown) : 0;
  }
  // Hafıza sonradan da değişir (IndexedDB geç gelir, hesap ya da başka sekme birleşir). İndeksler hangi
  // kayıttan kurulduysa o tutulur; kayıt değiştiyse ilk analizden önce yeniden kurulur. Aksi hâlde sayfa
  // yenilenince öğrenilen sonuçlar hafızada durur ama olasılığa girmezdi.
  let indexedRaceArchive = null;
  function ensureHistoricalIndexes() {
    if (state.raceArchive !== indexedRaceArchive) rebuildHistoricalIndexes();
  }
  function rebuildHistoricalIndexes() {
    const steps = historicalIndexSteps();
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
  }
  // Açılışta aynı iş karelere bölünür (telefonda tek parça hâli saniyelerce kilitliyordu). İndeksler sonda birlikte
  // yazılır; araya başka bir kurulum girerse bu kurulum bırakılır, yarım ya da eski indeks hiç görünmez.
  async function rebuildHistoricalIndexesSliced() {
    const steps = historicalIndexSteps();
    while (!steps.next().done) await nextPaintSlice();
  }
  let indexBuildToken = 0;
  // İndekslerin son kurulduğu veri. Her kayıt hafızayı yeni nesnelerle birleştirir; içerik aynıysa indeks yeniden
  // kurulmaz. Tek analizde beş altı kez baştan kuruluyor, telefonda ekranı saniyelerce kilitliyordu (v372).
  let indexedSource = null;
  function* historicalIndexSteps() {
    const token = ++indexBuildToken;
    // v352 — KİŞİSEL AT VERİTABANI: okunan her sonuç koşusu kısa satır olarak kalıcı yazılır; ham
    // bülten FIFO ile çıkınca at, jokey ve pist geçmişi buradan okunmayı sürdürür.
    state.raceArchive = window.RaceMemoryFifo.updateRaceArchive(state.raceArchive, window.PersonalRaceArchive.buildArchive(state.bulletins, savedBulletinRaces), state.bulletins);
    const personalRows = state.raceArchive.map(window.RaceMemoryFifo.unpackRow);
    rotateMemory({ archiveFresh: true });
    const indexedFrom = state.raceArchive;
    const source = { rows: syncedRaceHistoryRows, sires: sireProfileDatabase, memory: JSON.stringify([state.raceArchive, state.memoryNotes]) };
    if (indexedSource && indexedRaceArchive && Object.keys(source).every((key) => source[key] === indexedSource[key])) {
      absorbPersonalResults(personalRows);
      indexedRaceArchive = indexedFrom;
      return personalRows;
    }
    const trustedOfficialRows = syncedRaceHistoryRows
      .filter((row) => window.RaceContextPerformance.trustedHistoricalSource(row))
      // v322.0 — şema/aykırı değer kontrolü: aralık dışı AGF/oran/kilo null'a çekilir (0'a değil).
      .map((row) => window.RaceArchiveValidation?.validateArchiveRow?.(row)?.sanitized || row);
    const officialKeys = new Set(trustedOfficialRows.map((row) => `${String(row.race_date || row.raceDate || "").slice(0, 10)}|${normalize(row.city || "")}|${Number(row.race_no ?? row.raceNo)}`));
    const archive = [...trustedOfficialRows, ...personalRows.filter((row) => !officialKeys.has(`${String(row.race_date || "").slice(0, 10)}|${normalize(row.city || "")}|${Number(row.race_no)}`))];
    const builders = [
      () => window.RaceClassHistory.createIndex(archive),
      () => window.RaceRelations.createIndex(archive),
      () => window.RaceJockeyPair?.createIndex(archive) || new Map(),
      () => window.RaceContextPerformance.createIndex(archive),
      () => window.RaceErrorBoundary.guard("raceKnowledge", () => window.RaceKnowledge.learn(archive, window.RaceKnowledgeData, window.RaceWinProbability), null),
      () => window.RaceErrorBoundary.guard("longHistory", () => window.RaceLongHistory?.open(window.RaceLongHistoryData, archive) || null, null),
      () => window.RacePedigreeHistory.createIndex(archive),
      () => window.RacePedigreeGuard?.createDamLineIndex(archive) || new Map(),
      () => window.RacePedigreeDosage?.createIndex(state.memoryNotes, sireProfileDatabase) || new Map(),
      () => window.RacePedigreeSignals?.createIndex(archive) || { nick: new Map(), dam: new Map() }
    ];
    const built = [];
    for (const build of builders) {
      built.push(build());
      yield;
      if (token !== indexBuildToken) return personalRows;
    }
    [classHistoryArchive, raceRelationArchive, jockeyPairArchive, raceContextArchive, raceKnowledge, raceLongHistory, pedigreeHistoryArchive, pedigreeDamIndex, pedigreeDosageIndex, pedigreeSignalIndex] = built;
    personalArchiveRaceCount = personalRows.length;
    const runners = archive.flatMap((row) => Array.isArray(row.program?.runners) ? row.program.runners : []);
    const pedigreeRows = runners.filter((runner) => String(runner.sire || runner.damSire || runner.dam || "").trim()).length;
    const jockeyRows = runners.filter((runner) => String(runner.jockey || "").trim()).length;
    const signalStatus = $("externalSignalStatus");
    if (signalStatus) {
      signalStatus.textContent = `Kapsam: ${syncedRaceHistoryRows.length.toLocaleString("tr-TR")} ortak arşiv koşusu · ${personalRows.length.toLocaleString("tr-TR")} kişisel bülten/sonuç koşusu · arşivde ${pedigreeRows.toLocaleString("tr-TR")} soy bilgili ve ${jockeyRows.toLocaleString("tr-TR")} jokey bilgili at kaydı. Bu alanlarda eşleşmeyen veya eksik veri tahmin edilmez.`;
    }
    scoreCache = new WeakMap();
    absorbPersonalResults(personalRows);
    indexedRaceArchive = indexedFrom;
    indexedSource = source;
    return personalRows;
  }
  // Ham pencere doluysa ilk giren kayıt çıkar; öğrenilmemiş sonuç asla çıkmaz.
  function rotateMemory(options) {
    const { state: next, evicted } = window.RaceMemoryFifo.rotate(state, options);
    if (next === state) return false;
    state = next;
    if (evicted.analyses.length || evicted.results.length) void persistStateLocally({ refreshViews: false });
    return true;
  }
  function captureAnalysisSnapshot() {
    ensureHistoricalIndexes();
    return {
      raceContextArchive,
      raceKnowledge,
      raceLongHistory,
      foreignForms,
      classHistoryArchive,
      raceRelationArchive,
      jockeyPairArchive,
      pedigreeHistoryArchive,
      pedigreeDamIndex,
      pedigreeDosageIndex,
      pedigreeSignalIndex,
      sireProfileIndex,
      activeModel: liveModel()
    };
  }
const MEMORY_NOTE_CATEGORIES = Object.freeze({ analysis: "At analizi / NotebookLM", gallop: "Galop / sprint", pedigree: "Soy kütüğü / orijin", race: "Koşu / hipodrom notu", general: "Genel not" });
const MAX_MEMORY_NOTE_CHARACTERS = 50000;
const DEFAULT_STATE = { version: 4, predictions: [], outcomes: [], coupons: [], bulletins: [], raceArchive: [], workoutArchive: [], memoryNotes: [], couponArchiveDomestic: [], couponArchiveForeign: [], modelWeights: { ...BASE_WEIGHTS }, lastGoodModelWeights: { ...BASE_WEIGHTS }, modelWeightVersions: [], contextWeights: {}, learningState: null, robotLedger: null, contextualMemory: null, lastDynamicsAudit: null };
const STATE_SCHEMA_VERSION = window.RaceStateSchema?.STATE_SCHEMA_VERSION || DEFAULT_STATE.version;
let stateRepairNotice = "";

// Bozuk/eski önbellek uygulamayı kilitlemez: şema modülü (Modül 0) her zaman güvenli bir durum
// döndürür; tek tek bozuk kayıtlar atılır, geri kalan veri korunur.
function normalizeState(saved) {
  const defaults = { ...DEFAULT_STATE, modelWeights: { ...BASE_WEIGHTS }, lastGoodModelWeights: { ...BASE_WEIGHTS } };
  const repair = window.RaceStateSchema
    ? window.RaceStateSchema.repairState(saved, defaults)
    : { state: { ...defaults, ...(saved && typeof saved === "object" ? saved : {}) }, repaired: false, reset: false, reasons: [] };
  // Yalnızca gerçekten bozuk/uyumsuz bir kayıt bulunduğunda bilgi ver; ilk açılışta sessiz kal.
  stateRepairNotice = !repair.repaired
    ? ""
    : repair.reset
      ? "Bozuk/uyumsuz hafıza kaydı güvenli varsayılanlarla sıfırlandı."
      : `Hafıza kaydı onarıldı (${repair.reasons.slice(0, 3).join(", ")}).`;
  // Kaldırılan modüllerin eski cihaz kaydı (gölge gözlem) okunmaz ve yeniden yazılmaz.
  const { profiles: _legacyProfiles, shadowComparisons: _legacyShadowComparisons, detective: _legacyObservation, ...savedState } = repair.state;
  const hasPersonalLearningState = savedState.learningSource === PERSONAL_LEARNING_SOURCE;
  const modelWeights = { ...BASE_WEIGHTS, ...(hasPersonalLearningState ? savedState.modelWeights || {} : {}) };
  const hasWeightHistory = hasPersonalLearningState && Array.isArray(savedState.modelWeightVersions) && savedState.modelWeightVersions.length > 0;
  const modelWeightVersions = hasWeightHistory ? savedState.modelWeightVersions.slice(-20) : [];
  // v290 sürüm geçişi: yalnızca türetilmiş (transient) alanları sıfırla; predictions/outcomes/
  // coupons/bulletins/modelWeights gibi kalıcı veriler korunur. Yeni kurulumda sessiz kal.
  const storedAppVersion = typeof savedState.appVersion === "string" ? savedState.appVersion : "";
  const hasSavedContent = Boolean(storedAppVersion)
    || ["predictions", "outcomes", "coupons", "bulletins", "memoryNotes"].some((key) => Array.isArray(savedState[key]) && savedState[key].length > 0);
  const appVersionChanged = storedAppVersion !== APP_VERSION && hasSavedContent;
  const migratedState = { ...savedState, appVersion: APP_VERSION };
  if (appVersionChanged) {
    for (const key of TRANSIENT_STATE_KEYS) delete migratedState[key];
    stateRepairNotice = `Uygulama ${APP_VERSION} sürümüne yükseltildi; eski türetilmiş veriler sıfırlandı, kullanıcı hafızası korundu.`;
  }
  return {
    ...DEFAULT_STATE,
    ...migratedState,
    version: STATE_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    predictions: Array.isArray(savedState.predictions) ? savedState.predictions : [],
    outcomes: Array.isArray(savedState.outcomes) ? savedState.outcomes : [],
    coupons: Array.isArray(savedState.coupons) ? savedState.coupons : [],
    bulletins: Array.isArray(savedState.bulletins) ? savedState.bulletins : [],
    memoryNotes: Array.isArray(savedState.memoryNotes) ? savedState.memoryNotes : [],
    modelWeights,
    learningSource: PERSONAL_LEARNING_SOURCE,
    trainingReport: hasPersonalLearningState ? savedState.trainingReport || null : null,
    lastGoodModelWeights: hasPersonalLearningState ? { ...BASE_WEIGHTS, ...(savedState.lastGoodModelWeights || savedState.modelWeights || {}) } : { ...BASE_WEIGHTS },
    modelWeightVersions,
    // Şema onarımı bağlam adaylarını (nesne oldukları için) sayı sanıp eliyordu; aday her yenilemede kayboluyordu.
    contextWeights: hasPersonalLearningState ? window.RaceModelSelection.keepCompleteContexts(saved.contextWeights, Object.keys(BASE_WEIGHTS)) : {}
  };
}
function loadLegacyState() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    return normalizeState(JSON.parse(raw || "null"));
  } catch (error) {
    // Okunamayan kaydın üzerine bir sonraki yazma boş hafıza yazıyordu; ham hâli bir kez kenara alınır.
    window.RaceErrorBoundary?.report?.("legacyStateRead", error);
    try { if (raw && !localStorage.getItem(`${STORAGE_KEY}:okunamadi`)) localStorage.setItem(`${STORAGE_KEY}:okunamadi`, raw); }
    catch (copyError) { window.RaceErrorBoundary?.report?.("legacyStateRescue", copyError); }
    return normalizeState(null);
  }
}
// Depolaması kapalı tarayıcıda `window.indexedDB` okumak ya da `open` çağırmak hata fırlatır; o zaman veritabanı yoktur.
function requestDatabase(name) {
  try { return window.indexedDB?.open(name, 1) || null; } catch { return null; }
}
function openStateDatabase() {
  return new Promise((resolve) => {
    const request = requestDatabase("race-analysis-memory");
    if (!request) { resolve(null); return; }
    request.onupgradeneeded = () => request.result.createObjectStore("app", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}
const ARCHIVE_CACHE_DB = "race-analysis-archive";
const ARCHIVE_CACHE_STORE = "snapshot";
const ARCHIVE_CACHE_KEY = "domestic";
// v351: 3 = resmî CSV'lerden yeniden kurulan arşiv; eski önbellekteki kaymış numaralar kullanılmaz.
// v373: 4 = satırda yaş grubu ve ırk (`ageGroup`) var; eski kopyada yoktu, güç puanı eksik kuruluyordu.
// v378: 5 = satırda Son 800 (`results.last800`) var.
const ARCHIVE_CACHE_VERSION = 5;
const ARCHIVE_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
let archiveCacheDbPromise = null;
function openArchiveCacheDatabase() {
  if (archiveCacheDbPromise) return archiveCacheDbPromise;
  archiveCacheDbPromise = new Promise((resolve) => {
    const request = requestDatabase(ARCHIVE_CACHE_DB);
    if (!request) { resolve(null); return; }
    // Yanıt vermeyen IndexedDB (gizli pencere, iOS) ağdan gelecek arşivi de bekletiyordu; önbelleksiz devam edilir.
    // Geç açılan veritabanı sonraki okuma ve yazmalarda yine kullanılır.
    window.setTimeout(() => resolve(null), 4000);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(ARCHIVE_CACHE_STORE)) {
        request.result.createObjectStore(ARCHIVE_CACHE_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      resolve(request.result);
      archiveCacheDbPromise = Promise.resolve(request.result);
    };
    request.onerror = () => resolve(null);
  });
  return archiveCacheDbPromise;
}
async function readArchiveCache({ allowStale = false } = {}) {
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
        if (!allowStale && !(Date.now() - value.savedAt <= ARCHIVE_CACHE_MAX_AGE_MS)) {
          resolve(null);
          return;
        }
        resolve(value);
      };
      request.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
// `partial`: sunucu Supabase'e ulaşamadığı için son günler eksik. Kopya F5 için saklanır ama süresi geçmiş sayılır;
// yeni analiz arşivi yeniden ister (eksik kopya 6 saat kullanılıyordu).
function writeArchiveCache({ rows, partial = false }) {
  return openArchiveCacheDatabase().then((database) => {
    if (!database) return false;
    return new Promise((resolve) => {
      try {
        const transaction = database.transaction(ARCHIVE_CACHE_STORE, "readwrite");
        transaction.objectStore(ARCHIVE_CACHE_STORE).put({
          id: ARCHIVE_CACHE_KEY,
          version: ARCHIVE_CACHE_VERSION,
          savedAt: partial ? 0 : Date.now(),
          rows
        });
        transaction.oncomplete = () => resolve(true);
        transaction.onerror = () => resolve(false);
      } catch { resolve(false); }
    });
  }).catch(window.RaceErrorBoundary.reported("archiveCacheWrite", false));
}
// v357.1 — puanlanmış arşiv koşuları ay ay saklanır: yeni gün yalnız kendi ayını yeniden yazdırır.
async function readArchiveOutcomeMonth(month) {
  const database = await openArchiveCacheDatabase();
  if (!database) return new Map();
  return new Promise((resolve) => {
    try {
      const request = database.transaction(ARCHIVE_CACHE_STORE, "readonly").objectStore(ARCHIVE_CACHE_STORE).get(`outcomes:${month}`);
      request.onsuccess = () => resolve(new Map(Array.isArray(request.result?.entries) ? request.result.entries : []));
      request.onerror = () => resolve(new Map());
    } catch { resolve(new Map()); }
  });
}
async function writeArchiveOutcomeMonth(month, entries) {
  const database = await openArchiveCacheDatabase();
  if (!database) return false;
  return new Promise((resolve) => {
    try {
      const transaction = database.transaction(ARCHIVE_CACHE_STORE, "readwrite");
      transaction.objectStore(ARCHIVE_CACHE_STORE).put({ id: `outcomes:${month}`, entries });
      transaction.oncomplete = () => resolve(true);
      transaction.onabort = transaction.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}
// Puanlamanın koşu satırı dışında okuduğu her şey; biri değişirse önbellek geçersizdir.
function archiveOutcomeSalt() {
  return JSON.stringify([
    APP_VERSION, MODEL_VERSION, activeEngineMode(), featureFlags, window.RACE_FORM_TREND_BONUS === true, window.RACE_FORM_TENTH === true, liveModel(),
    Object.keys(sireProfileDatabase.profiles || {}).length, state.memoryNotes || [],
    window.RaceAutonomousMesh?.health?.().wiredCount ?? 0
  ]);
}
async function restoreState() {
  stateDb = await openStateDatabase();
  if (!stateDb) return loadLegacyState();
  const stored = await new Promise((resolve) => {
    try {
      const request = stateDb.transaction("app", "readonly").objectStore("app").get("current");
      request.onsuccess = () => resolve(request.result?.value || null);
      request.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  if (stored) {
    const restored = normalizeState(stored);
    // Onarım/sıfırlama olduysa bozuk kaydı hemen temizle ki bir sonraki açılış da temiz olsun.
    if (stateRepairNotice) {
      try {
        const transaction = stateDb.transaction("app", "readwrite");
        transaction.objectStore("app").put({ id: "current", value: restored });
      } catch { /* okuma başarılı; yazma başarısız olsa da uygulama çalışır */ }
    }
    return restored;
  }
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
// BÜTÇE ANINDA YAZILIR: taslak 650 ms sonra ve IndexedDB'ye yazıldığı için bütçeyi yazıp hemen yenileyen
// kullanıcı eski bütçeyi buluyordu. Yazılan değer aynı anda localStorage'a da geçer; hangisi yeniyse o okunur.
const TYPED_BUDGET_KEY = "yaris-robotu:typed-budget:v1";
function rememberTypedBudget() {
  try { localStorage.setItem(TYPED_BUDGET_KEY, JSON.stringify({ budget: $("butceInput").value, at: new Date().toISOString() })); }
  catch { /* Depolama kapalı ya da dolu: taslak kaydı eskisi gibi çalışır. */ }
}
function savedBudget(record) {
  let typed = null;
  try { typed = JSON.parse(localStorage.getItem(TYPED_BUDGET_KEY) || "null"); } catch { /* bozuk kopya yok sayılır */ }
  const newest = state.bulletins.filter((item) => item.kind === "program").map((item) => String(item.updatedAt || item.savedAt || "")).sort().at(-1) || "";
  return typed && String(typed.at || "") > newest ? String(typed.budget ?? "") : record?.budget || "";
}
// TEMİZ BAŞLANGIÇ (v350): "Yarış bülteni" kutusu her açılışta ve yenilemede boş başlar. Önceki
// metin yalnız ekrana yazılmaz; arşiv kayıtları, tahminler ve öğrenme hafızası olduğu gibi durur.
// Kullanıcının bütçesi ve henüz kaydedilmemiş sonuç taslağı geri gelir.
function restoreBulletinDraftInputs() {
  const savedProgramDraft = state.bulletins.find((item) => item.id === "draft-program");
  const savedResultDraft = state.bulletins.find((item) => item.id === "draft-result");
  if (!$("butceInput").value) $("butceInput").value = savedBudget(savedProgramDraft);
  if (savedResultDraft) {
    $("sonucluBultenInput").value = savedResultDraft.text || "";
    if (savedResultDraft.date) $("resultsDateInput").value = savedResultDraft.date;
    if (savedResultDraft.city) $("resultsCityInput").value = savedResultDraft.city;
    if (savedResultDraft.image) void applySavedResultDraftImage();
  }
}
async function applyLateStartupRestore(restoredState, revisionAtFallback) {
  // v341 — AĞIR AÇILIŞI BEKLE: kuyruk yarıda iken analizi ikinci kez çizmek mükerrer puanlama
  // (v309 katmanı) ve mükerrer DOM üretiyordu. Söz çözülünce içerik imzası karşılaştırılır.
  const heavyPending = startupHeavyScheduled && !startupHeavyDone;
  if (heavyPending) await startupHeavyPromise;
  const localChangesExist = localStateRevision !== revisionAtFallback;
  state = localChangesExist
    ? mergeAccountMemory(state, restoredState)
    : normalizeState(restoredState);
  if (localChangesExist) state.localUpdatedAt = new Date().toISOString();
  else restoreBulletinDraftInputs();
  scheduleResultQueue();
  if (!analysisInProgress && !lastAnalyzedBulletin && state.predictions.length) lastAnalysis = latestPredictionRun(state.predictions);
  restoreLatestPredictionTarget();
  // v337 — ÇİFT AĞIR İŞ YOK: ağır açılış kuyruğu hâlâ çalışıyorsa panelleri o kuyruk zaten
  // güncel `state` ile çizer. İçerik imzası değişmediyse (IndexedDB kopyası yerel kopyayla aynı)
  // yeniden çizmek gereksizdir; ikinci 2,6 s'lik blok tam olarak buradan geliyordu.
  // v342 — ÖĞRENME HİDRASYONU BOŞTA: uzak hafıza okuması ve panel çizimi kullanıcının ilk
  // dokunuşuyla yarışmasın; içerik aynı, yalnız zamanlama değişti.
  if (startupHeavyScheduled && !startupHeavyDone) {
    scheduleIdleTask(() => { void hydrateLearningState(); }, 1500);
    markLateStartupRestoreStatus();
    return;
  }
  if (bootRenderedSignature && stateContentSignature() === bootRenderedSignature && !localChangesExist) {
    scheduleIdleTask(() => { void hydrateLearningState(); }, 1500);
    markLateStartupRestoreStatus();
    return;
  }
  ensureHistoricalIndexes();
  await nextPaintSlice();
  await (restoreStoredAnalysis({ startup: true }) || undefined);
  await nextPaintSlice();
  updateMemory();
  await nextPaintSlice();
  renderTrainingReport();
  await nextPaintSlice();
  renderCouponHistory();
  await nextPaintSlice();
  renderLearningCenter();
  scheduleIdleTask(() => { void hydrateLearningState(); }, 1500);
  if (localChangesExist) {
    void persistStateLocally().then((saved) => {
      if (!saved) showMessage($("ogrenmeLogAlani"), "Gecikmeli hafıza birleştirildi ancak kalıcı kayıt doğrulanamadı; yedeği indirin.", "error");
    });
  }
  markLateStartupRestoreStatus();
}
function markLateStartupRestoreStatus() {
  // v342 — HAZIR DURUMU KORUNUR: geç hafıza birleşmesi bitince durum metni "Hazır"dan
  // "Yerel hafıza yüklendi"ye çekiliyordu ve 5 s boyunca hazır görünmüyordu. Bilgi artık
  // yalnız ipucu (title) olarak yazılır; kullanıcı hazır durumunu kaybetmez.
  const appStatus = $("appStatus");
  if (appStatus) appStatus.title = "Yerel hafıza arka planda yüklendi; arayüz hazır.";
}
let state = normalizeState(null);
let stateDb = null;
let localStateRevision = 0;
let lastPersistedRevision = 0;
let memoryBroadcastChannel = null;
const memoryTabId = window.crypto?.randomUUID?.() || `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let sharedAutomaticModel = null;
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
    ? `geçmiş yarış arşivinde ileri-tarih doğrulaması bulunan ortak model (${validation.from}–${validation.to || "—"}; kör testten geçmeden canlı puana girmez)`
    : "henüz kabul edilmiş ileri-tarih doğrulaması yok; canlı puana girmez";
  const scores = typeof report.baselineBrier === "number" && Number.isFinite(report.baselineBrier)
    && typeof report.validationBrier === "number" && Number.isFinite(report.validationBrier)
    ? `Brier temel ${report.baselineBrier.toFixed(4)} / rapor ${report.validationBrier.toFixed(4)}`
    : "Brier doğrulaması henüz yok";
  return `Ortak model: ${model.model || "model adı yok"} · ${status} · ${Number(model.trainedRaceCount || 0).toLocaleString("tr-TR")} eğitim verili koşu · ${Number(report.trainingRaces || 0)} eğitim / ${Number(report.validationRaces || 0)} doğrulama · ${scores} · ${Object.keys(model.contextWeights || {}).length} bağlam modeli · son model güncellemesi ${model.refreshedAt || "bilinmiyor"} · son zamanlanmış iş ${modelRefreshRunText()}.`;
}
let lastAnalysis = [];
const DEFAULT_COUPON_BUDGET = 80;
let lastCoupons = {};
let lastDynamicsAudit = null;
let lastAnalyzedBulletin = "";
// Bülten Odaklı (bulletin-first) kimlik: Kurgu/Analiz/Sonuç yalnız bu kimlikle eşleşen
// veriyi gösterir. Yeni bülten yapıştırılınca veya analiz başlayınca ilk iş sıfırlanır.
let activeBulletinId = "";
function bulletinSession() {
  return window.RaceBulletinSession || null;
}
// Hipodrom çözülemediğinde iki farklı kart aynı kimliğe düşmesin: metin parmak izi kullanılır.
function bulletinCityToken(city, text) {
  const clean = String(city || "").trim();
  if (clean) return clean;
  const value = String(text || "");
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `KART-${(hash >>> 0).toString(36).toUpperCase()}`;
}
function bulletinIdentityFor(date, city) {
  const session = bulletinSession();
  const identity = session?.identity?.({ date, city });
  return identity || { id: `${String(date || "")}-${String(city || "")}`, date: String(date || ""), city: String(city || "") };
}
function resetBulletinSession() {
  const session = bulletinSession();
  const cleared = session ? session.resetSession() : {
    bulletinId: "", lastAnalyzedBulletin: "", lastAnalysis: [], lastCoupons: {}, lastPoolCoupons: {},
    lastParsedRaces: [], lastWorkoutSummary: null, lastBulletinInspection: null,
    lastPreRaceCheck: "", lastRankingChangeWarning: "", analysisSnapshot: null, poolValueInputs: {}, singleEvidenceCache: null
  };
  activeBulletinId = cleared.bulletinId;
  lastAnalyzedBulletin = cleared.lastAnalyzedBulletin;
  lastAnalysis = cleared.lastAnalysis;
  lastCoupons = cleared.lastCoupons;
  lastDynamicsAudit = null;
  state.lastDynamicsAudit = null;
  lastPoolCoupons = cleared.lastPoolCoupons;
  lastParsedRaces = cleared.lastParsedRaces;
  lastWorkoutSummary = cleared.lastWorkoutSummary;
  lastBulletinInspection = cleared.lastBulletinInspection;
  lastPreRaceCheck = cleared.lastPreRaceCheck;
  lastRankingChangeWarning = cleared.lastRankingChangeWarning;
  analysisSnapshot = cleared.analysisSnapshot;
  cardLock = null;
  poolValueInputs = cleared.poolValueInputs;
  singleEvidenceCache = cleared.singleEvidenceCache;
  // v322.0 — bülten değişince zamanlama/gerçeklik/köken kimlik raporları da sıfırlanır.
  lastRealityReport = null;
  lastResultIdentityLink = null;
  analysisRenderToken += 1;
  analysisReasoningCache.clear();
  analysisTableCache.clear();
  bulletinStatusCache = { key: "", inspection: null };
  venueDetection = { key: "", candidates: [], city: "", hits: 0, total: 0, runnerUp: null, pending: null };
  // v311 — çift katmanlı kalkan raporları da bültenle birlikte sıfırlanır.
  lastParserGuardReport = null;
  analysisGuardReports = new Map();
  resetV309Memo();
  // Önceki bültene ait hiçbir kart ekranda kalmaz.
  $("kosuSonucAlani")?.replaceChildren();
  $("bultenOnizleme")?.replaceChildren();
  $("dogrulamaRaporuAlani")?.replaceChildren();
  $("kurguCoupons")?.replaceChildren();
  clearStrategySummary();
  renderTrackerRobotBadge();
  renderRankingChangeWarning();
}
function showAnalysisEmptyState(visible) {
  if ($("analysisEmptyState")) $("analysisEmptyState").hidden = !visible;
}
function analysisBelongsToActiveBulletin() {
  const session = bulletinSession();
  if (!session || !activeBulletinId) return true;
  if (!lastAnalysis.length) return true;
  if (session.matchesActive(lastAnalysis, activeBulletinId)) return true;
  // Kayıttan/yedekten gelen eski tahminler kimlik taşımayabilir. Yalnız tarih+hipodrom
  // aktif bültenle birebir eşleşiyorsa benimsenir; aksi hâlde gösterim reddedilir.
  if (lastAnalysis.every((entry) => !entry?.bulletinId)) {
    const identity = bulletinIdentityFor(lastAnalysis[0]?.date, lastAnalysis[0]?.city);
    if (identity.id === activeBulletinId) {
      lastAnalysis = session.stampBulletinId(lastAnalysis, activeBulletinId);
      return true;
    }
  }
  return false;
}
// v309 — İZOLE SENDİKA MOTORU (8 robot + kalkan). Varsayılan aktif; tek tıkla v308'e döner.
// STRICT MEMOIZATION: 10.000 MC simülasyonu + robotlar YALNIZCA bülten parmak izi değişince çalışır.
// Bütçe, ayak seçimi veya sekme değişimi simülasyonu yeniden çalıştırmaz (0 ms).
const ENGINE_MODE_KEY = "yaris-robotu:engine-mode";
let engineMode = "v309";
let v309Memo = { key: null, results: new Map(), index: null, indexKey: null, stats: null };
function engineAvailable() {
  return Boolean(window.RaceV309 && typeof window.RaceV309.orchestrateRace === "function");
}
function activeEngineMode() {
  return engineMode === "v309" && engineAvailable() ? "v309" : "v308";
}
function v309Config() {
  return window.RaceV309?.configFor?.("v309.1") || null;
}
function v309BulletinKey() {
  const text = lastAnalyzedBulletin || "";
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `v309:${text.length}:${(hash >>> 0).toString(16)}:${Array.isArray(lastParsedRaces) ? lastParsedRaces.length : 0}`;
}
function resetV309Memo() {
  v309Memo.key = null;
  v309Memo.results = new Map();
  v309Memo.stats = null;
}
function v309Index() {
  const rows = Array.isArray(syncedRaceHistoryRows) ? syncedRaceHistoryRows : [];
  const first = rows[0]?.race_date || rows[0]?.date || "";
  const last = rows[rows.length - 1]?.race_date || rows[rows.length - 1]?.date || "";
  const key = `${rows.length}:${first}:${last}`;
  if (v309Memo.index && v309Memo.indexKey === key) return v309Memo.index;
  const index = window.RaceErrorBoundary?.guard("v309Index", () => window.RaceV309.buildIndex(rows), null) ?? null;
  v309Memo.index = index;
  v309Memo.indexKey = key;
  return index;
}
// Motor anahtarı arayüzde gizli (`.engine-row{display:none}`): kullanıcı v308 seçemez.
// Eski bir "v308" kaydı kalmış olsa bile varsayılan v309 korunur; v308 yolu kodda/testte duruyor.
const ENGINE_SWITCH_VISIBLE = false;
function readStoredEngineMode() {
  try {
    const stored = window.localStorage?.getItem(ENGINE_MODE_KEY);
    if (ENGINE_SWITCH_VISIBLE && (stored === "v308" || stored === "v309")) return stored;
    return "v309";
  } catch {
    return "v309";
  }
}
function syncEngineSwitch() {
  const mode = activeEngineMode();
  document.querySelectorAll("[data-engine]").forEach((button) => {
    const active = button.dataset.engine === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });
}
// Tek tıkla motor değişimi: simülasyon memoize olduğu için bülten aynıysa v309 sonuçları
// yeniden hesaplanmaz; yalnızca sıralama/kupon yeniden çizilir.
function setEngineMode(mode) {
  const next = mode === "v308" ? "v308" : "v309";
  if (!engineAvailable() && next === "v309") return;
  engineMode = next;
  try { window.localStorage?.setItem(ENGINE_MODE_KEY, next); } catch { /* yoksay */ }
  syncEngineSwitch();
  scoreCache = new WeakMap();
  resetV309Memo();
  if (Array.isArray(lastParsedRaces) && lastParsedRaces.length && lastAnalysis.length) {
    void renderAnalysis(lastParsedRaces);
    renderKurguCoupons();
  }
  const status = $("appStatus");
  if (status && engineMode) status.textContent = `● Hazır · Motor ${activeEngineMode()}`;
}
// v309 çekirdek aşaması: v308 yığınından (çekirdek + korumalar + ±4 tavan) SONRA çalışır.
// Hata olursa v308 sıralaması AYNEN kullanılır (non-destructive).
function applyV309Stage(race, ranked) {
  if (activeEngineMode() !== "v309" || !Array.isArray(ranked) || !ranked.length) return ranked;
  if (!v309Memo.key) v309Memo.key = v309BulletinKey();
  // v330 — ÇİFT AGF / HAVUZ AYRIMI: memo anahtarı yalnız bülten + koşu numarasıydı; AGF havuz
  // eşlemesi (1. vs 2. Altılı) sonrası aynı koşu için ESKİ v309 çıktısı dönüyordu. Anahtara
  // aktif AGF imzası eklenir; böylece her havuz kendi piyasa verisiyle hesaplanır.
  const agfSignature = window.RaceForeignRace?.poolAgfSignature
    ? window.RaceForeignRace.poolAgfSignature(ranked)
    : "";
  const memoKey = `${v309Memo.key}|${Number(race.no)}|${agfSignature}`;
  const cached = v309Memo.results.get(memoKey);
  if (cached) return cached;
  const output = runV309Stage(race, ranked);
  v309Memo.results.set(memoKey, output);
  return output;
}
function runV309Stage(race, ranked) {
  if (activeEngineMode() !== "v309" || !Array.isArray(ranked) || !ranked.length) return ranked;
  const index = v309Index();
  const config = v309Config();
  const result = config
    ? window.RaceErrorBoundary?.guard("v309Engine", () => window.RaceV309.orchestrateRace({ horses: ranked, race, index, config }), null) ?? null
    : null;
  const output = result && Array.isArray(result.horses) && result.horses.length ? result.horses : ranked;
  if (output !== ranked) {
    output.v309RaceFlags = result.flags || null;
  }
  return output;
}
// v300: son analiz edilen bülten yabancı mı? Hipodrom başlığı olmayan kartta ülke kodu boş kalır;
// kupon koruması (banko yok / Gny ağırlığı) bu bayrakla yabancı modda çalışır.
let bulletinIsForeign = false;
let lastParsedRaces = [];
let lastCommentaryVenue = "";
let lastPreRaceCheck = "";
// v301: yapıştırılan idman eşleşmesi özeti (arayüz + Kurgu kısmi mod).
let lastWorkoutSummary = null;
let lastWorkoutFetch = null;
let lastOmniSummary = null;
let lastBulletinInspection = null;
let lastRankingChangeWarning = "";
// Kartı gün içinde ilk puanlayan sürümün hesabı (lib/card-lock.js). `used`: gerçekten kilitli puanlanan koşular.
let cardLock = null;
let cardLockReleased = null; // kullanıcının "Yeni sürümle hesapla" dediği kart
const cardKey = (date, city) => `${date}|${city}`;
function openCardLock(date, city) {
  cardLock = null;
  if (window.RaceFeatureFlags?.isEnabled?.("cardLock") === false || cardLockReleased === cardKey(date, city)) return;
  const pins = window.RaceErrorBoundary.guard("cardLock", () => window.RaceCardLock?.find(state.predictions, { date, city, version: APP_VERSION }) || null, null);
  if (pins) cardLock = { pins, used: new Set() };
}
const cardLockPin = () => (cardLock?.used.size ? cardLock.pins.get([...cardLock.used][0]) : null);
// Yabancı uzun geçmiş katmanı (lib/foreign-history.js): sayaçlar yayınla gelir, sonuçla değişmez; ilk yabancı kartta açılır.
let foreignHistoryState;
function foreignHistory() {
  if (window.RaceFeatureFlags?.isEnabled?.("foreignHistory") === false) return null;
  if (foreignHistoryState === undefined) foreignHistoryState = window.RaceErrorBoundary.guard("foreignHistory", () => window.RaceForeignHistory?.open(window.RaceForeignHistoryData) || null, null);
  return foreignHistoryState;
}
// YABANCI AT GEÇMİŞİ (v382): karttaki atların koşu gününden önceki resmî sonuçları sunucudan (/api/foreign-form) gelir.
// Cihazda saklanır, yenilenen sayfa kartı aynı geçmişle puanlar. Gelmezse geçmiş uydurulmaz: v364 olasılığı geçerlidir, ekranda yazar.
const FOREIGN_FORM_KEY = "yaris-robotu:foreign-form:v1";
const FOREIGN_FORM_TIMEOUT_MS = 8000;
const FOREIGN_FORM_CARDS = 2;
let foreignForms = null; // ekrandaki kartın geçmişi: { card, date, horses }
const foreignHistoryOf = (race, forms = foreignForms) => (foreignHistory() && forms?.date === String(race.date || "").slice(0, 10) ? window.RaceForeignHistory.withHorses(foreignHistory(), forms.horses) : null);
async function foreignFormsFor(races, date, { stored = false } = {}) {
  if (!date || !foreignHistory()) return null;
  const names = [...new Set(races.flatMap((race) => race.horses.map((horse) => window.RaceForeignForm.horseKey(horse.name))))].filter(Boolean).sort();
  const card = `${date}|${names.join(",")}`;
  let saved = [];
  try { saved = JSON.parse(window.localStorage.getItem(FOREIGN_FORM_KEY) || "[]"); } catch { /* bozuk ya da kapalı depolama: sunucudan okunur */ }
  const known = (Array.isArray(saved) ? saved : []).filter((item) => item?.card && item.horses);
  const kept = known.find((item) => item.card === card) || null;
  if (stored && kept) return kept;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FOREIGN_FORM_TIMEOUT_MS);
  try {
    const response = await fetch(`/api/foreign-form?date=${encodeURIComponent(date)}&names=${names.join(",")}`, { headers: { Accept: "application/json" }, signal: controller.signal });
    const payload = response.ok ? await response.json() : null;
    if (payload?.fresh !== true || !payload.horses) return kept;
    const forms = { card, date, horses: payload.horses };
    try { window.localStorage.setItem(FOREIGN_FORM_KEY, JSON.stringify([forms, ...known.filter((item) => item.card !== card)].slice(0, FOREIGN_FORM_CARDS))); } catch { /* yer yoksa kart yine puanlanır */ }
    return forms;
  } catch {
    return kept;
  } finally {
    clearTimeout(timer);
  }
}
const foreignFormNotice = (foreign) => (foreign && foreignHistory() && !foreignForms
  ? `<div class="alert" data-foreign-form-missing="1">Atların yabancı koşu geçmişi şu an alınamadı; bu kart geçmiş kullanılmadan puanlandı. Biraz sonra yeniden analiz edin.</div>` : "");
function pinnedProbabilities(race, horses, foreign) {
  const pin = cardLock?.pins.get(Number(race.no));
  const history = foreign ? foreignHistoryOf(race) : null;
  const exponent = history ? window.RaceForeignHistory.exponentOf(history) : foreign ? window.RaceWinModel.foreign.exponent : window.RaceWinModel.domestic.exponent;
  const values = pin ? window.RaceCardLock.probabilities(pin, race, horses, exponent) : null;
  if (values) cardLock.used.add(Number(race.no));
  return values;
}
// v311 — ÇİFT KATMANLI HATA KORUMA KALKANI raporları (parser / analiz / kupon / master).
let lastParserGuardReport = null;
// v322.0 — yeni kalkan raporları (kart kökeni, gerçeklik, sonuç kimliği).
let lastRealityReport = null;
let lastResultIdentityLink = null;
let lastResultAdapterReport = null;
let analysisGuardReports = new Map();
const RANKING_SNAPSHOT_KEY = "yaris-robotu:ranking-snapshot:v1";
let analysisReasoningCache = new Map();
let analysisReasoningSequence = 0;
let analysisTableCache = new Map();
// v303 — "Yorumlu Kopyala" için kupon başlığına göre düz metin yorumları.
const commentaryTexts = new Map();
// v320.0 — Ağır kupon yorumu TEMBEL üretilir: kupon çizilirken 6 ayak × tüm atlar için
// metin/render yapılmaz; yalnız "Yorumu aç" veya "Yorumlu Kopyala" tıklanınca hesaplanır.
const commentarySources = new Map();
let analysisTableSequence = 0;
let analysisRenderToken = 0;
// Ekrandaki analiz kayıttan mı geldi? Geri gelen analizin kurgusu arşivde zaten vardır.
let analysisRestored = false;
let analysisInProgress = false;
// v331 — bülten giriş kuyruğu: analyze() başlarken iptal edilir, aksi hâlde analiz bittikten
// sonra çalışıp taze analizi geçersizleştirebiliyordu (kupon kartları boş kalıyordu).
let venueDetectTimer = null;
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
function setBootStep(label, percent) {
  const status = $("appStatus");
  if (status && label) status.textContent = label;
  const progress = $("bootProgress");
  if (!progress) return;
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  progress.setAttribute("aria-valuenow", String(Math.round(value)));
  progress.style.setProperty("--boot-progress", String(value / 100));
  progress.classList.toggle("done", value >= 100);
}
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
  const optionalArchive = /^\/api\/(?:race-history|history|backtest|model-memory)(?:\/|$)/.test(path);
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
// Bekleme, sekmenin gerçekten çalıştığı süreyle sayılır: analiz ekranı kilitlerken ya da telefon uykudayken
// geçen süre yavaş yazma değildir; eskiden o süre yüzünden kayıt bitmişken bile uyarı çıkıyordu.
const MEMORY_WRITE_TICK_MS = 1000;
const MEMORY_WRITE_SLOW_TEXT = "Tarayıcı hafızası yavaş yazıyor; kayıt sürüyor ve korunuyor, sayfayı kapatmayın.";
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
  localWriteInFlight = writeLocalState({ refreshViews }).catch(window.RaceErrorBoundary.reported("localStateWrite", false));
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
      let waitTimer = null;
      let waitedMs = 0;
      let tickedAt = performance.now();
      let slowNoticeShown = false;
      const finish = (saved) => {
        if (settled) return;
        settled = true;
        window.clearInterval(waitTimer);
        // Uyarı ekranda kalmaz: kayıt bitince yerine sonucu yazar (başarısızlığı `onabort` söyler).
        const notice = $("ogrenmeLogAlani");
        if (saved && slowNoticeShown && notice?.textContent === MEMORY_WRITE_SLOW_TEXT) showMessage(notice, "Kayıt tamamlandı; sayfayı kapatabilirsiniz.", "success");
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
      waitTimer = window.setInterval(() => {
        const now = performance.now();
        waitedMs += Math.min(now - tickedAt, MEMORY_WRITE_TICK_MS * 1.5);
        tickedAt = now;
        if (waitedMs >= MEMORY_WRITE_GIVE_UP_MS) {
          try { transactionRef?.abort(); } catch { /* The abort handler reports the failure. */ }
          finish(false);
        } else if (waitedMs >= MEMORY_WRITE_SLOW_NOTICE_MS && !slowNoticeShown) {
          slowNoticeShown = true;
          showMessage($("ogrenmeLogAlani"), MEMORY_WRITE_SLOW_TEXT, "warning");
        }
      }, MEMORY_WRITE_TICK_MS);
      try {
        const transaction = stateDb.transaction("app", "readwrite");
        transactionRef = transaction;
        const store = transaction.objectStore("app");
        const currentRequest = store.get("current");
        const commit = () => {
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
        // Dolu depo `put` içinde de hata fırlatabilir; yakalanmazsa yazma "sürüyor" görünürdü.
        currentRequest.onsuccess = () => {
          try { commit(); } catch (error) {
            window.RaceErrorBoundary?.report?.("memoryWrite", error);
            try { transaction.abort(); } catch { finish(false); }
          }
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
      const stored = compactStateForStorage(state);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
      } catch (error) {
        // IndexedDB'siz tarayıcının küçük deposu dolduysa at veritabanının yalnız yeni koşuları yazılır.
        if (!(stored.raceArchive?.length > 300 || stored.workoutArchive?.length > 30)) throw error;
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...stored, raceArchive: (stored.raceArchive || []).slice(-300), workoutArchive: (stored.workoutArchive || []).slice(-30) }));
      }
      lastPersistedRevision = localStateRevision;
      memoryBroadcastChannel?.postMessage({ type: "memory-updated", source: memoryTabId });
      return true;
    } catch {
      showMessage($("ogrenmeLogAlani"), "Tarayıcı depolaması dolu veya kullanılamıyor. Yedeği indirip saklayın.", "error");
      return false;
    }
  };
  if (navigator.locks?.request) {
    return navigator.locks.request("race-robot-memory-write", writeLegacyState).catch(window.RaceErrorBoundary.reported("legacyStateWrite", false));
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
// still try to persist it. v336: a result draft waiting in its 200 ms debounce is flushed first
// so a closed tab cannot lose the last keystrokes.
window.addEventListener("pagehide", () => { flushPendingDrafts(); flushLocalWrite(); });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    flushPendingDrafts();
    flushLocalWrite();
  }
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
  const fifo = window.RaceMemoryFifo;
  const ownOutcomes = (memory) => (memory.outcomes || []).filter((item) => !item?.retrospective);
  // Birleşme, öteki kopyada duran çıkmış kayıtları geri getirebilir; pencere yeniden uygulanır.
  return normalizeState(fifo.rotate({
    ...latest,
    raceArchive: fifo.combine([remoteState.raceArchive || [], localState.raceArchive || []]),
    workoutArchive: window.RaceWorkoutArchive.combine([remoteState.workoutArchive || [], localState.workoutArchive || []]),
    couponArchiveDomestic: fifo.mergeCoupons(remoteState.couponArchiveDomestic, localState.couponArchiveDomestic),
    couponArchiveForeign: fifo.mergeCoupons(remoteState.couponArchiveForeign, localState.couponArchiveForeign),
    predictions: mergePredictionHistory(...[remoteState, localState].map((memory) => window.RaceBulletinHeaderRepair.align(memory.predictions, mergedBulletins))),
    outcomes: fifo.dropSupersededRetro([
      ...mergeMemoryRecords(ownOutcomes(remoteState), ownOutcomes(localState), (item) => item.sourceKey || `${String(item.at || "").slice(0, 10)}:${item.city || ""}:${item.raceNo}:${item.winner}`),
      ...fifo.mergeRetro(remoteState.outcomes, localState.outcomes)
    ]),
    coupons: mergeMemoryRecords(remoteState.coupons, localState.coupons, (item) => item.id || JSON.stringify(item)),
    bulletins: mergedBulletins,
    memoryNotes: mergeMemoryRecords(remoteState.memoryNotes, localState.memoryNotes, (item) => item.id || JSON.stringify(item))
  }).state);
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
async function refreshMemoryViews() {
  if (!analysisInProgress && !lastAnalyzedBulletin && state.predictions.length) lastAnalysis = latestPredictionRun(state.predictions);
  restoreLatestPredictionTarget();
  ensureHistoricalIndexes();
  // v341 — sıra korunur: çizim bitmeden hafıza panelleri yazılmaz.
  await (restoreStoredAnalysis() || undefined);
  updateMemory();
  renderTrainingReport();
}
// v337 — AÇILIŞ KİLİDİ (STARTUP FREEZE) ÖNLEMİ.
// Kök neden: `DOMContentLoaded` işleyicisi kabuğu `inert` bırakırken kayıtlı bülteni yeniden
// ayrıştırıp (parseRaces) TÜM koşuları tek görevde puanlıyor (buildRaceMarkup → v309 10.000
// çekiliş), sonra hafıza/öğrenme panellerini basıyordu. Büyük bir profilde (çok koşulu kayıtlı
// bülten + yüzlerce sonuç) bu blok dakikalarca sürüyor ve dokunmalar hiç yanıtlanmıyordu.
// Çözüm mantığı DEĞİŞTİRMEZ: aynı fonksiyonlar aynı sırayla çalışır; yalnız ilk boyamadan sonra
// ve aralarında kare bırakılarak çalışır. Çıktı birebir aynıdır (v337 özdeşlik testi).
const STARTUP_DEFERRED_RESTORE_MAX_RACES = 24;
let startupPendingCouponRender = false;
let startupHeavyScheduled = false;
let startupHeavyDone = false;
// v341 — GERÇEK TAMAMLANMA SÖZÜ: `startupHeavyDone` kuyruğun BAŞINDA true oluyordu, bu yüzden
// geç hafıza birleşmesi "ağır iş hâlâ çalışıyor" korumasını göremiyor ve analizi İKİNCİ kez
// çiziyordu (ölçüm: açılışta 2 çizim, 4×CPU'da ~2×150 ms + mükerrer DOM). Artık söz beklenir.
let startupHeavyPromise = Promise.resolve();
let resolveStartupHeavy = null;
let startupHeavyRunning = false;
let bootRenderedSignature = "";
function stateContentSignature() {
  const lastPrediction = state.predictions.at(-1) || {};
  const lastOutcome = state.outcomes.at(-1) || {};
  const lastCoupon = state.coupons.at(-1) || {};
  const lastBulletin = state.bulletins.at(-1) || {};
  return [
    state.predictions.length, state.outcomes.length, state.coupons.length, state.bulletins.length,
    state.localUpdatedAt || "", lastPrediction.runId || "", lastPrediction.predictionCreatedAt || "",
    lastOutcome.at || "", lastCoupon.createdAt || "", lastBulletin.id || "", lastBulletin.updatedAt || lastBulletin.savedAt || "",
    state.learningState?.updatedAt || "", (state.modelWeightVersions || []).length
  ].join("|");
}
async function runStartupHeavyWork() {
  if (startupHeavyRunning || startupHeavyDone) return;
  startupHeavyRunning = true;
  // Teşhis: açılışın hangi diliminde olduğu (testler ve canlı doğrulama bunu okur).
  window.__yrStartup = { stage: "start", at: Math.round(performance.now()) };
  window.__yrStages = [{ stage: "start", at: Math.round(performance.now()) }];
  try {
    await nextPaintSlice();
    if (analysisInProgress) return;
    window.__yrStartup = { stage: "restore", at: Math.round(performance.now()) };
    window.__yrStages.push({ stage: "restore-begin", at: Math.round(performance.now()) });
    await (restoreStoredAnalysis({ startup: true }) || undefined);
    window.__yrStages.push({ stage: "restore-end", at: Math.round(performance.now()) });
    await nextPaintSlice();
    window.__yrStartup = { stage: "indexes", at: Math.round(performance.now()) };
    window.__yrStages.push({ stage: "indexes-begin", at: Math.round(performance.now()) });
    ensureHistoricalIndexes();
    window.__yrStages.push({ stage: "indexes-end", at: Math.round(performance.now()) });
    await nextPaintSlice();
    updateMemory();
    window.__yrStages.push({ stage: "memory-end", at: Math.round(performance.now()) });
    await nextPaintSlice();
    // v341 — EĞİTİM RAPORU BOŞTA: rapor metni istatistik/kıyas hesaplar (ölçüm: ~80 ms blok).
    // Kullanıcı ilk dokunuşunu yaparken çalışmasın; içerik aynı, yalnız zamanlama değişti.
    scheduleIdleTask(() => {
      renderTrainingReport();
      window.__yrStages.push({ stage: "training-end", at: Math.round(performance.now()) });
    }, 1200);
    bootRenderedSignature = stateContentSignature();
    // Sekme hiç açılmadıysa kupon kartı boşta kalan zamanda bir kez hazırlanır.
    if (startupPendingCouponRender) {
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(() => flushStartupCouponRender(), { timeout: 4000 });
      else window.setTimeout(flushStartupCouponRender, 2000);
    }
    window.__yrStartup = { stage: "done", at: Math.round(performance.now()) };
  } catch (error) {
    // Açılış asla kilitlenmez: ağır iş yarıda kalsa da arayüz etkileşimde kalır.
    window.RaceErrorBoundary.report("startupHeavyWork", error);
  } finally {
    // v341 — tamamlanma sözü: geç hafıza birleşmesi bunu bekler (mükerrer çizim yok).
    startupHeavyRunning = false;
    startupHeavyDone = true;
    resolveStartupHeavy?.();
    resolveStartupHeavy = null;
    scheduleResultQueue();
  }
}
function flushStartupCouponRender() {
  if (!startupPendingCouponRender) return;
  startupPendingCouponRender = false;
  renderKurguCoupons();
  // Teşhis izi: açılış kuyruğunun hangi adımda olduğu (v341 kapısı okur).
  window.__yrStages?.push?.({ stage: "coupon-end", at: Math.round(performance.now()) });
}
// v341 — Boşta kalan zamanda tek seferlik iş (idle yoksa timeout). Açılışta/etkileşimde
// ana iş parçacığını kilitlememek için ağır çizimler bu yolla planlanır.
function scheduleIdleTask(fn, timeout = 800) {
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(() => window.RaceErrorBoundary.guard("idleTask", fn), { timeout });
    return;
  }
  window.setTimeout(() => window.RaceErrorBoundary.guard("idleTask", fn), 0);
}
function scheduleStartupHeavyWork() {
  if (startupHeavyScheduled) return;
  startupHeavyScheduled = true;
  startupHeavyPromise = new Promise((resolve) => { resolveStartupHeavy = resolve; });
  // İlk kare (etkileşim) boyandıktan sonra başlar; idle çağrısı varsa onu kullanır.
  const run = () => { void runStartupHeavyWork(); };
  if (typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 1200 });
      else window.setTimeout(run, 0);
    }));
  } else {
    window.setTimeout(run, 0);
  }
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
    } catch (error) { window.RaceErrorBoundary.report("otherTabState", error); }
  });
}
function queueDatabaseMemorySync(immediate = false) {
  if (!firebaseAccount || !databaseSyncReady || !firebaseSdk) return Promise.resolve(null);
  clearTimeout(databaseSaveTimer);
  const account = firebaseAccount;
  let resolveSync;
  const completion = new Promise((resolve) => { resolveSync = resolve; });
  const sync = () => {
    databaseSyncChain = databaseSyncChain.then(async () => {
      // v336 — DERİN KOPYA ÇAĞIRAN KAREDE DEĞİL: `JSON.parse(JSON.stringify(state))` büyük
      // hafızada (yapıştırılmış bültenler + tahminler) 100 ms'yi aşabiliyor ve kaydet düğmesine
      // basıldığı karede iki kez çalışıyordu. Önce bir kare boyanır, sonra kopya kuyruğun içinde
      // bir kez alınır. Tazelik denetimleri await'lerden sonra aynen korunur.
      await nextPaintSlice();
      if (!databaseSyncReady || firebaseAccount?.uid !== account.uid) return false;
      let snapshot = JSON.parse(JSON.stringify(state));
      if (!snapshot || snapshot.localUpdatedAt !== state.localUpdatedAt) return false;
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
          const updatedAt = await firebaseSdk.saveMemory(account, window.RaceMemoryCompact.cloudPayload(cloudSnapshot), expectedUpdatedAt);
          if (firebaseAccount?.uid !== account.uid) return false;
          databaseMemoryUpdatedAt = updatedAt;
          lastDatabaseSyncSucceeded = true;
          setFirebaseStatus(`Hafıza Supabase hesabınız ve bu cihazla eşitlendi: ${account.email || account.uid}`);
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
      scheduleCloudRetry();
      setFirebaseStatus(`${error?.message || "Supabase eşitlemesi başarısız."} Bu cihazdaki kayıt korunuyor; bağlantı gelince kendiliğinden yeniden denenecek.`, true);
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

// Çerezleri kapalı tarayıcıda oturum deposuna erişmek bile hata fırlatır; e-posta girişi onsuz da çalışır.
function rememberedEmail(change) {
  try {
    if (change === null) window.sessionStorage.removeItem("firebaseEmailForSignIn");
    else if (change) window.sessionStorage.setItem("firebaseEmailForSignIn", change);
    return window.sessionStorage.getItem("firebaseEmailForSignIn") || "";
  } catch { return ""; }
}
async function initializeFirebaseMemory() {
  const api = await window.RaceRobotFirebaseReady;
  if (!api?.ok) {
    setFirebaseStatus("Hesap servisine şu an ulaşılamıyor. Yerel analiz ve kayıtlar çalışmaya devam ediyor.", true);
    window.addEventListener("online", () => {
      window.RaceRobotFirebaseReady = window.RaceRobotFirebaseConnect?.();
      void initializeFirebaseMemory();
    }, { once: true });
    return;
  }
  firebaseSdk = api;
  const authForm = $("firebaseAuthForm");
  const emailInput = $("firebaseEmail");
  const submitButton = authForm?.querySelector('button[type="submit"]');
  const emailLinkInUrl = api.isEmailSignInLink(window.location.href);
  const savedEmail = rememberedEmail();
  if (savedEmail) emailInput.value = savedEmail;
  if (emailLinkInUrl) submitButton.textContent = "Giriş bağlantısını doğrula";
  authForm?.querySelectorAll("input, button").forEach((element) => { element.disabled = false; });
  authForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = emailInput.value.trim();
    try {
      if (api.isEmailSignInLink(window.location.href)) {
        await api.completeEmailSignIn(email, window.location.href);
        rememberedEmail(null);
        window.history.replaceState({}, document.title, window.location.pathname);
        setFirebaseStatus("Giriş başarılı; hafızanız otomatik eşitleniyor…");
      } else {
        await api.sendEmailSignInLink(email, `${window.location.origin}${window.location.pathname}`);
        rememberedEmail(email);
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
        setFirebaseStatus("Google, e-posta bağlantısı veya e-posta/şifre ile giriş yapınca kişisel hafızanız Supabase'e otomatik eşitlenir.");
      }
      return;
    }
    await connectAccountMemory(user);
  });
  if (emailLinkInUrl && savedEmail) {
    api.completeEmailSignIn(savedEmail, window.location.href).then(() => {
      rememberedEmail(null);
      window.history.replaceState({}, document.title, window.location.pathname);
    }).catch(() => {
      setFirebaseStatus("Bağlantı doğrulanamadı. E-posta adresinizi girip yeniden deneyin.", true);
    });
  }
}
// Hesap hafızasını okur, cihazdakiyle birleştirir ve buluta yazar. Başarısızsa kayıt cihazda durur ve yeniden denenir.
let accountConnecting = false;
async function connectAccountMemory(user) {
  accountConnecting = true;
  setFirebaseStatus("Supabase kişisel hafızası okunuyor…");
  try {
    const loadedMemory = await firebaseSdk.loadMemory(user);
    if (firebaseAccount?.uid !== user.uid) return;
    databaseMemoryUpdatedAt = loadedMemory.updatedAt || null;
    const remoteMemory = loadedMemory.memory;
    const localMemory = state.firebaseOwnerUid && state.firebaseOwnerUid !== user.uid ? normalizeState(null) : state;
    singleEvidenceCache = null;
    state = remoteMemory ? mergeAccountMemory(localMemory, remoteMemory) : normalizeState(localMemory);
    state.firebaseOwnerUid = user.uid;
    state.localUpdatedAt = new Date().toISOString();
    if (!analysisInProgress && state.predictions?.length) lastAnalysis = latestPredictionRun(state.predictions);
    restoreLatestPredictionTarget();
    persistStateLocally();
    updateMemory();
    databaseSyncReady = true;
    const cloudMemory = await prepareMemoryImagesForDatabase(JSON.parse(JSON.stringify(state)), user);
    state = { ...state, bulletins: cloudMemory.bulletins };
    await persistStateLocally();
    if (!(await queueDatabaseMemorySync(true))) throw new Error("İlk Supabase eşitlemesi tamamlanamadı; cihaz kayıtları korundu.");
    try {
      const savedRaces = state.bulletins
        .filter((bulletin) => bulletin.kind === "program" && bulletin.status === "saved" && bulletin.analysisStatus === "complete")
        .flatMap((bulletin) => window.RaceParser.parseRaces(programBulletinText(bulletin.text)));
      const queuedAncestors = await queueUnknownPedigreeNames(savedRaces);
      if (queuedAncestors) setFirebaseStatus(`${queuedAncestors} bilinmeyen aygır/anne-babası adı kişisel hafızaya eklendi.`);
    } catch {
      setFirebaseStatus("Hafıza eşitlendi ancak bilinmeyen pedigri adları kuyruğa eklenemedi.", true);
    }
    applySavedResultDraftImage();
    scheduleResultQueue();
    setFirebaseStatus(`Kişisel analiz hafızası Supabase'te hesabınızla eşitlendi: ${user.email || user.uid}`);
  } catch {
    databaseSyncReady = false;
    scheduleCloudRetry();
    setFirebaseStatus("Supabase verisi okunamadı. Bu cihazdaki kayıtlar korundu; bağlantı gelince kendiliğinden yeniden eşitlenecek.", true);
  } finally {
    accountConnecting = false;
    // Öğrenme kaydı ayrı uçtan gider; analiz hafızası okunamasa da hesaba eşitlenir.
    if (firebaseAccount?.uid === user.uid) void syncLearningWithAccount();
  }
}
// Kesinti dayanıklılığı: bulut uykudayken (soğuk açılış) ya da internet yokken yapılan kayıt cihazda durur; bağlantı
// geldiğinde, sekme öne alındığında ve artan aralıklarla kendiliğinden yeniden eşitlenir.
const CLOUD_RETRY_DELAYS = [5000, 20000, 60000, 180000];
const CLOUD_RETRY_LIMIT = 8;
let cloudRetryTimer = null;
let cloudRetryCount = 0;
let cloudRetryRunning = false;
const cloudSyncPending = () => Boolean(firebaseAccount && firebaseSdk) && (!databaseSyncReady || lastDatabaseSyncSucceeded === false || Boolean(lastLearningCloudError));
function scheduleCloudRetry() {
  if (cloudRetryTimer || cloudRetryRunning || cloudRetryCount >= CLOUD_RETRY_LIMIT) return;
  cloudRetryTimer = window.setTimeout(retryCloudSync, CLOUD_RETRY_DELAYS[Math.min(cloudRetryCount, CLOUD_RETRY_DELAYS.length - 1)]);
}
async function retryCloudSync() {
  window.clearTimeout(cloudRetryTimer);
  cloudRetryTimer = null;
  if (cloudRetryRunning || accountConnecting || !cloudSyncPending() || navigator.onLine === false) return;
  cloudRetryRunning = true;
  cloudRetryCount += 1;
  try {
    if (!databaseSyncReady) await connectAccountMemory(firebaseAccount);
    else {
      if (lastDatabaseSyncSucceeded === false) await queueDatabaseMemorySync(true);
      if (lastLearningCloudError) await syncLearningWithAccount();
    }
  } finally {
    cloudRetryRunning = false;
  }
  if (cloudSyncPending()) scheduleCloudRetry();
  else cloudRetryCount = 0;
}
function resumeCloudSync() {
  if (!cloudSyncPending()) return;
  cloudRetryCount = 0;
  void retryCloudSync();
}
window.addEventListener("online", resumeCloudSync);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") resumeCloudSync(); });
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
function setResultImageStatus(message, isError = false) {
  const status = $("resultsImageStatus");
  if (!status) return;
  status.textContent = message || "";
  status.classList.toggle("error", Boolean(isError));
}

// PİKSEL SINIRI (v364.6): 48 KB'lık bir PNG 20.000 × 20.000 piksele açılıp ~1,6 GB bellek isteyebilir. Boyut, resim
// açılmadan dosyanın başlığından okunur. Okunamıyorsa null: karar eskisi gibi resmi açma adımınındır.
const MAX_IMAGE_PIXELS = 70e6;
function imageDimensions(bytes) {
  const at = (index) => bytes[index] ?? 0;
  const tag = (index, length) => String.fromCharCode(...bytes.slice(index, index + length));
  const size = (width, height) => (width > 0 && height > 0 ? { width, height } : null);
  if (tag(1, 3) === "PNG") return size(at(16) * 2 ** 24 + (at(17) << 16) + (at(18) << 8) + at(19), at(20) * 2 ** 24 + (at(21) << 16) + (at(22) << 8) + at(23));
  if (tag(0, 4) === "RIFF" && tag(8, 4) === "WEBP") {
    const kind = tag(12, 4);
    if (kind === "VP8X") return size(1 + at(24) + (at(25) << 8) + (at(26) << 16), 1 + at(27) + (at(28) << 8) + (at(29) << 16));
    if (kind === "VP8L") return size(1 + at(21) + ((at(22) & 0x3f) << 8), 1 + (at(22) >> 6) + (at(23) << 2) + ((at(24) & 0x0f) << 10));
    return size(at(26) + ((at(27) & 0x3f) << 8), at(28) + ((at(29) & 0x3f) << 8));
  }
  if (at(0) !== 0xff || at(1) !== 0xd8) return null;
  for (let index = 2; index + 9 < bytes.length;) {
    if (at(index) !== 0xff) return null;
    const marker = at(index + 1);
    if (marker === 0xff) { index += 1; continue; }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return size((at(index + 7) << 8) + at(index + 8), (at(index + 5) << 8) + at(index + 6));
    index += 2 + (at(index + 2) << 8) + at(index + 3);
  }
  return null;
}
async function oversizedImage(file) {
  const bytes = new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer());
  const size = imageDimensions(bytes);
  return size && size.width * size.height > MAX_IMAGE_PIXELS ? size : null;
}
function hideResultImagePreview() {
  $("resultsImagePreview").hidden = true;
  $("resultsImagePreview").removeAttribute("src");
  if (resultImagePreviewUrl) URL.revokeObjectURL(resultImagePreviewUrl);
  resultImagePreviewUrl = null;
}
function loadImageElement(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Görsel açılamadı."));
    image.src = source;
  });
}

async function readImageAsJpeg(file, { maxDimension = 1200, quality = 0.7, maxBytes = 3 * 1024 * 1024 } = {}) {
  if (!file) throw new Error("Görsel seçilmedi.");
  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Görsel okunamadı."));
    reader.readAsDataURL(file);
  });
  if (!source) throw new Error("Görsel okunamadı.");
  let image = null;
  if (typeof createImageBitmap === "function") {
    try { image = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { image = null; }
  }
  if (!image) image = await loadImageElement(source);
  const sourceWidth = Number(image.width) || 1;
  const sourceHeight = Number(image.height) || 1;
  const limit = Math.max(160, Number(maxDimension) || 1200);
  let scale = Math.min(1, limit / Math.max(sourceWidth, sourceHeight));
  let output = "";
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Görsel işlenemedi.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    output = canvas.toDataURL("image/jpeg", Math.max(0.3, Math.min(0.95, Number(quality) || 0.7)));
    if (output.length * 0.75 <= Math.max(64 * 1024, Number(maxBytes) || 3 * 1024 * 1024)) break;
    scale *= 0.8;
  }
  if (image && typeof image.close === "function") image.close();
  return output;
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
      ? window.PersonalRaceArchive.parseBulletinCached(bulletin, (text) => window.RaceParser.parseRaces(programBulletinText(text)))
      : window.RaceParser.parseRaces(programBulletinText(bulletin.text));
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
// Geri yüklemeler sırayla çalışır: arşiv beklenirken gelen ikinci çağrı aynı kartı yarıda kesip kuponu boş bırakmaz.
let restoreInFlight = null;
async function restoreStoredAnalysis(options = {}) {
  const run = restoreInFlight ? restoreInFlight.then(() => restoreStoredCard(options)) : restoreStoredCard(options);
  const settled = run.catch(() => {}).then(() => { if (restoreInFlight === settled) restoreInFlight = null; });
  restoreInFlight = settled;
  return run;
}
async function restoreStoredCard(options) {
  const startup = options.startup === true;
  // A background memory refresh must not replace or cancel the analysis the user just started.
  if (analysisInProgress) return;
  // Bülten odaklı kural: ekrandaki analiz, o an yapıştırılmış bültenin analiziyse geri yükleme
  // onu ezmez (aksi hâlde kayıttan gelen eski kart yeni analizi değiştirebiliyordu).
  const liveInput = $("hamBultenInput")?.value.trim() || "";
  if (liveInput && lastAnalyzedBulletin && liveInput === lastAnalyzedBulletin && lastAnalysis.length) return;
  const latestPrediction = [...state.predictions].sort((a, b) => `${a.date || ""}${a.predictionCreatedAt || ""}`.localeCompare(`${b.date || ""}${b.predictionCreatedAt || ""}`)).at(-1);
  if (!latestPrediction) return;

  const archivedBulletin = state.bulletins
    .filter((item) => item.kind === "program" && item.status === "saved" && item.text
      && item.date === latestPrediction.date && normalize(item.city || "") === normalize(latestPrediction.city || ""))
    .sort((a, b) => String(b.analyzedAt || b.savedAt || "").localeCompare(String(a.analyzedAt || a.savedAt || "")))[0];
  // Kullanıcı bu oturumda başka bir bülten yazmaya başladıysa kayıttaki analiz geri gelmez.
  if (liveInput && liveInput !== archivedBulletin?.text?.trim()) return;
  const source = archivedBulletin || state.bulletins.find((item) => item.id === "draft-program" && item.text
    && item.date === latestPrediction.date && normalize(item.city || "") === normalize(latestPrediction.city || ""));
  if (!source) return;
  // Kutuya geri gelen kayıt, üstüne yapıştırılınca yine aynı kayıt olarak büyür.
  if (source.id !== "draft-program" && liveInput === String(source.text).trim()) setBoxRecord(source.id);
  // Ekrandaki analiz zaten buysa bülten her hafıza kaydında yeniden okunmaz.
  const currentRun = lastAnalysis[0];
  const sameRun = latestPrediction.runId
    ? currentRun?.runId === latestPrediction.runId
    : currentRun?.date === latestPrediction.date && normalize(currentRun?.city || "") === normalize(latestPrediction.city || "");
  if (sameRun && $("kosuSonucAlani")?.childElementCount) return;
  // Analiz bitince taslak silinir, bütçe yalnız kayıtlı bültende kalır: oradan okunmazsa yenilenen sayfa
  // aynı kuponu varsayılan bütçeyle kuruyordu. Taslak varsa (bütçe sonradan değişti ya da silindi) söz onundur.
  if ($("butceInput") && !$("butceInput").value) {
    $("butceInput").value = savedBudget(state.bulletins.find((item) => item.id === "draft-program") || source);
  }
  // v352.2 — Geri yükleme kare beklerken kullanıcı yeni analiz başlatabilir. Kayıttaki kart o an
  // çizilirse yeni analizi iptal ediyor, bülten tahminsiz kalıyordu; her beklemeden sonra bakılır.
  const restoreToken = analysisRenderToken;
  const superseded = () => analysisInProgress || restoreToken !== analysisRenderToken
    || ($("hamBultenInput")?.value.trim() || "") !== liveInput;
  // F5 KUPONU DEĞİŞTİRMEZ: kart, analizdeki gibi at geçmişiyle puanlanır. Arşiv beklenmediğinde aynı bülten ve
  // bütçe başka atlarla geri geliyordu.
  let archiveReady = await useCachedArchive();
  if (!archiveReady && navigator.onLine !== false) {
    for (const id of ["bultenUyariAlani", "kurguCoupons"]) $(id)?.insertAdjacentHTML("afterbegin", `<p class="hint" data-archive-wait="1">Kayıtlı kart hazırlanıyor: at geçmişi için yarış arşivi indiriliyor…</p>`);
    archiveReady = await waitForArchive();
    document.querySelectorAll("[data-archive-wait]").forEach((note) => note.remove());
  }
  if (superseded()) return;

  const omniSplit = omniSplitFor(source.text);
  // v341 — OMNI AYRIMI ile TAM AYRIŞTIRMA arasında kare (4×CPU'da ~120 ms blok).
  if (startup) await nextPaintSlice();
  if (superseded()) return;
  const omni = omniSplit.omni;
  const workoutSplit = { bulletin: omniSplit.bulletin, workoutText: omniSplit.workoutText };
  const parsed = parseRaces(programBulletinText(source.text));
  if (!parsed.races.length) return;
  // v341 — AYRIŞTIRMA İLE ÇİZİM ARASINDA KARE: tam bülten ayrıştırması + omni/idman eki
  // 4×CPU'da ~240 ms tek bloktu. Açılış yolunda araya kare girer; çıktı birebir aynıdır.
  if (startup) await nextPaintSlice();
  if (superseded()) return;
  // v337 — AŞIRI BÜYÜK KAYITLI BÜLTEN: onlarca koşuluk bir kartı açılışta puanlamak (koşu başına
  // v309 katmanı) dakikalarca sürüyordu. Bu durumda OTOMATİK geri yükleme yapılmaz; kullanıcı
  // bülteni yeniden yapıştırınca aynı analiz dilimli/progress'li yoldan kurulur.
  // Hiçbir veri uydurulmaz, hiçbir sonuç değişmez.
  if (startup && parsed.races.length > STARTUP_DEFERRED_RESTORE_MAX_RACES) {
    const notice = $("bultenUyariAlani");
    if (notice && !notice.querySelector("[data-startup-restore-skipped]")) {
      notice.insertAdjacentHTML("beforeend", `<p class="alert" data-startup-restore-skipped="1">Kayıtlı bülten çok geniş (${parsed.races.length} koşu). Açılışı kilitlememek için otomatik geri yükleme yapılmadı; bülteni yeniden yapıştırırsanız analiz dilimli olarak kurulur. Kayıt ve sonuçlar korunuyor.</p>`);
    }
    return;
  }
  // Kutu boş başlar; kartın yerli/yabancı oluşu, birim fiyatı ve pisti kayıtlı metinden belirlenir.
  // Aksi hâlde yenilenen sayfada yabancı kart yerli kurallarla (1,25 TL) çiziliyordu.
  const { metadata: cardMetadata, venues: cardVenues } = venueMetadataFor(source.text);
  const cardVenue = cardMetadata.city ? cardMetadata : { city: latestPrediction.city || "", country: latestPrediction.country || cardMetadata.country || "", countryCode: latestPrediction.countryCode || cardMetadata.countryCode || "" };
  const cardIsForeign = isForeignCardText(source.text, cardMetadata, cardVenues, cardVenue);
  window.RaceErrorBoundary?.guard("scratchRestore", () => window.RaceForeignRace?.applyScratches?.(parsed.races), null);
  if (omniSplit.resultText) applyPastedResults(parsed.races, omniSplit.resultText);
  guardParsedBulletin(parsed, { text: omniSplit.bulletin, metadata: cardMetadata, venue: cardVenue, foreign: cardIsForeign, reparse: () => parseRaces(programBulletinText(source.text)) });
  prepareRacesForScoring(parsed.races, { venue: cardVenue, date: latestPrediction.date, text: source.text });
  const restoredForms = cardIsForeign ? await foreignFormsFor(parsed.races, latestPrediction.date, { stored: true }) : null;
  if (superseded()) return;
  foreignForms = restoredForms;
  // Kayıttan geri yüklerken de yapıştırılan idman katmanı yeniden kurulur; aksi hâlde
  // kupon yeniden hesaplandığında idman sinyali sessizce kaybolurdu.
  const restoredWorkout = String(workoutSplit.workoutText || "").trim();
  if (restoredWorkout) {
    lastWorkoutSummary = window.RaceErrorBoundary?.guard("workoutPasteRestore", () => window.RaceWorkoutBulletin?.attachToRaces(parsed.races, restoredWorkout, { raceDate: latestPrediction.date, foreign: cardIsForeign }) || null, null) || null;
  } else if (!cardIsForeign) {
    // TJK'dan gelen idman yalnız bellekteydi; analizde yazılan galop arşivinden geri bağlanır.
    const fetched = (state.workoutArchive || []).find((record) => record.s === "tjk" && record.d === latestPrediction.date && normalize(record.c || "") === normalize(cardVenue.city || ""));
    if (fetched) window.RaceErrorBoundary?.guard("workoutArchiveRestore", () => window.RaceWorkout.enrichRaces(parsed.races, window.RaceWorkoutArchive.unpack(fetched)), 0);
  }
  if (startup) await nextPaintSlice();
  if (superseded()) return;
  const predictionsForRun = state.predictions.filter((item) => latestPrediction.runId
    ? item.runId === latestPrediction.runId
    : item.date === latestPrediction.date && normalize(item.city || "") === normalize(latestPrediction.city || ""));
  scoreCache = new WeakMap();
  archiveReady = syncedRaceHistoryRows.length > 0;
  analysisSnapshot = captureAnalysisSnapshot();
  openCardLock(latestPrediction.date, latestPrediction.city);
  // Keep the restored analysis eligible for coupon recalculation instead of disabling it.
  lastAnalyzedBulletin = String(source.text || "").trim();
  lastParsedRaces = parsed.races;
  bulletinIsForeign = cardIsForeign;
  if (!liveInput) syncVenueFromBulletin(lastAnalyzedBulletin);
  lastOmniSummary = window.RaceErrorBoundary?.guard("omniAttach", () => window.RaceOmniPaste?.attachToRaces?.(parsed.races, omni, { raceDate: latestPrediction.date }), null) || null;
  globalThis.RACE_OMNI_PASTE_ACTIVE = Boolean(lastOmniSummary && (lastOmniSummary.history || lastOmniSummary.workouts || lastOmniSummary.stats));
  lastRealityReport = window.RaceRealityGuard?.audit?.({ races: parsed.races }) || null;
  lastCoupons = {};
  // Geri yüklenen analiz de bir bülten kimliği taşır; Kurgu/Analiz kapısı bu kimlikle eşleşir.
  const restoredIdentity = bulletinIdentityFor(latestPrediction.date, bulletinCityToken(latestPrediction.city, source.text));
  activeBulletinId = restoredIdentity.id;
  lastParsedRaces.forEach((race) => { race.bulletinId = activeBulletinId; });
  lastAnalysis = window.RaceBulletinSession?.stampBulletinId?.(predictionsForRun, activeBulletinId) || predictionsForRun;
  showAnalysisEmptyState(false);
  // v341 — ÇİZİM AWAIT EDİLEBİLİR: `renderAnalysis` dilimlidir (koşu başına kare). Açılış
  // kuyruğu bu sözü beklerse indeks/hafıza adımları çizimle İÇ İÇE girmez (iki ağır zincir
  // aynı karede buluşmaz). Diğer çağıranlar için davranış aynıdır (dönüş değeri yok sayılır).
  if (startup) await nextPaintSlice();
  if (superseded()) return;
  analysisRestored = true;
  const renderPromise = renderAnalysis(parsed.races);
  if (!archiveReady) {
    $("bultenUyariAlani")?.insertAdjacentHTML("beforeend", `<p class="alert warning" data-archive-late="1">Yarış arşivi bu cihazda yok ve şu an indirilemedi; kayıtlı kart at geçmişi olmadan yeniden puanlandı, kupon ilk analizden farklı olabilir.</p>`);
    void Promise.resolve(archiveSyncPromise).then(() => { if (syncedRaceHistoryRows.length) redrawRestoredCard(latestPrediction.runId); });
  } else if (source.withoutArchive) {
    $("bultenUyariAlani")?.insertAdjacentHTML("beforeend", `<p class="alert warning" data-archive-first="1">Bu kartın analizi yarış arşivi gelmeden yapılmıştı; kupon şimdi at geçmişiyle yeniden kuruldu, ilk kupondan farklı olabilir.</p>`);
  }
  if (startup) {
    // v337 — KAPALI SEKME ÇİZİLMEZ: Kurgu kuponu, 40 koşuluk bir kartta tüm açık ayaklar için
    // seçim + plan maliyeti üretir (senkron). Açılışta görünür sekme Bülten olduğu için çizim
    // Kurgu sekmesine (veya boşta kalan zamana) bırakılır; sonuç birebir aynıdır.
    startupPendingCouponRender = true;
    // Kullanıcı kart hazırlanırken Kurgu sekmesine geçtiyse boş ekrana bakar: kupon bekletilmez.
    if ($("panel-kurgu")?.classList.contains("active")) flushStartupCouponRender();
  } else {
    renderKurguCoupons();
  }
  return renderPromise;
}
// Arşiv kart çizildikten sonra geldiyse geri yüklenen kart bir kez de onunla çizilir.
function redrawRestoredCard(runId) {
  if (analysisInProgress || !analysisRestored || lastAnalysis[0]?.runId !== runId) return;
  $("bultenUyariAlani")?.querySelector("[data-archive-late]")?.remove();
  $("kosuSonucAlani")?.replaceChildren();
  $("kurguCoupons")?.replaceChildren();
  void restoreStoredAnalysis();
}
function compactResultsTools() {
  const panel = $("panel-ogrenme");
  // Sonuç girişi açıkta kalır; hangi kartın açık olduğunu sıra değil işaret söyler (araya eklenen iki kart
  // yüzünden giriş kutusu kapalı bölüme düşmüştü).
  const cards = [...panel.querySelectorAll(":scope > .panel-detail-content > .card:not([data-primary])")];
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
    budget: String(details.budget ?? $("butceInput")?.value ?? existing.budget ?? ""),
    unit: String(details.unit ?? existing.unit ?? $("birimInput")?.value ?? ""),
    updatedAt: new Date().toISOString(),
    ...(details.image ? { image: imageForMemory(details.image) } : existing.image ? { image: imageForMemory(existing.image) } : {})
  };
  state.bulletins = [...state.bulletins.filter((item) => item.id !== id), draft];
  clearTimeout(bulletinSaveTimer);
  bulletinSaveTimer = window.setTimeout(() => { bulletinSaveTimer = null; void saveState({ updateViews: false }); }, 650);
  return draft;
}
// v323.1 — Bülten kaydı içerik parmak izi. Aynı tür (program/result) + tarih + hipodrom +
// normalize metin ikinci kez işlendiğinde yeni UUID açılmaz; mevcut kayıt upsert edilir.
function bulletinFingerprint(kind, record = {}) {
  const text = normalize(String(record.text || "")).replace(/\s+/g, " ").trim();
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return [kind, String(record.date || "").trim(), normalize(String(record.city || "").trim()), text.length, hash.toString(16)].join("|");
}
function archiveBulletin(kind, details = {}) {
  const draftId = `draft-${kind}`;
  const draft = state.bulletins.find((item) => item.id === draftId);
  const merged = { ...(draft || {}), ...details };
  const fingerprint = bulletinFingerprint(kind, merged);
  const hasText = normalize(String(merged.text || "")).replace(/\s+/g, "").length > 0;
  // Kutu biriktirerek büyür: aynı kutu oturumunun kaydı (details.recordId) ya da aynı kartın
  // büyümüş sonuç kopyası yeni kayıt açmaz. Eski satırların çoğu yeni metinde durmalıdır.
  const cardLines = (text) => String(text || "").split("\n").map((line) => normalize(line).replace(/\s+/g, " ").trim()).filter(Boolean);
  const newLines = new Set(cardLines(merged.text));
  const keeps = (item, share) => {
    const old = cardLines(item.text);
    return old.length >= 3 && old.filter((line) => newLines.has(line)).length >= old.length * share;
  };
  const sameKind = (item) => item.id !== draftId && item.status === "saved" && item.kind === kind;
  const sameCard = (item) => String(item.date || "") === String(merged.date || "") && normalize(String(item.city || "")) === normalize(String(merged.city || ""));
  const existing = hasText
    ? state.bulletins.find((item) => sameKind(item) && bulletinFingerprint(kind, item) === fingerprint)
      || state.bulletins.find((item) => sameKind(item) && item.id === details.recordId && keeps(item, 0.5))
      || (kind === "result" ? state.bulletins.find((item) => sameKind(item) && sameCard(item) && keeps(item, 1)) : null)
      // Form kayıttan sonra temizlenir: tarihsiz gelen aynı sonuç metni aynı kayıttır.
      || (kind === "result" && !String(merged.date || "").trim()
        ? state.bulletins.find((item) => sameKind(item) && cardLines(item.text).join("\n") === cardLines(merged.text).join("\n")) : null)
    : null;
  const recordId = existing?.id || window.crypto?.randomUUID?.() || `bulletin-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const previousRecord = existing || state.bulletins.find((item) => item.id === recordId);
  const savedAt = previousRecord?.savedAt || new Date().toISOString();
  const record = {
    ...(previousRecord || {}),
    ...(draft || {}),
    ...details,
    ...(details.image ? { image: imageForMemory(details.image) } : {}),
    id: recordId,
    recordId: undefined,
    kind,
    status: "saved",
    fingerprint,
    savedAt,
    updatedAt: new Date().toISOString()
  };
  state.bulletins = [...state.bulletins.filter((item) => item.id !== draftId && item.id !== recordId), record];
  clearTimeout(bulletinSaveTimer);
  saveState();
  return record;
}
function showMessage(target, text, type = "") {
  if (!target) return;
  target.setAttribute("role", type === "error" ? "alert" : "status");
  target.setAttribute("aria-live", type === "error" ? "assertive" : "polite");
  target.innerHTML = `<div class="alert ${type}">${escapeHtml(text)}</div>`;
  target.scrollIntoView({ behavior: "auto", block: "nearest" });
}
function isStandalonePwa() {
  return window.matchMedia?.("(display-mode: standalone)")?.matches === true || window.navigator.standalone === true;
}

// PWA uzun süre açık kaldığında görünmeyen sekmelerin ağır ayrıntı DOM'unu ve
// türetilmiş tablo/akıl yürütme önbelleklerini bırak; sekmeye dönünce mevcut
// render yolu içeriği yeniden üretir. Puanlama/kupon nesnelerine dokunmaz.
function releaseStandalonePanelMemory() {
  if (!isStandalonePwa()) return;
  document.querySelectorAll(".panel:not(.active)").forEach((panel) => {
    panel.querySelectorAll("details[open]").forEach((detail) => { detail.open = false; });
  });
  analysisReasoningCache.clear();
  analysisTableCache.clear();
}

// v331 — SADECE AKTİF SEKME (bellek): gizli sekmelerin ağır DOM ağacı (60+ at satırı, kupon
// gövdeleri, öğrenme tablosu) bellekte tutulmaz. Yalnız bellek dar cihazlarda (deviceMemory<=4 GB),
// standalone PWA'da veya JS yığını sınırın %60'ını geçtiğinde devreye girer; masaüstü tarayıcıda
// DOM aynen kalır (ui:health:browser sözleşmesi ve testler korunur). Sekmeye dönülünce mevcut
// render yolu içeriği yeniden üretir; lastAnalysis/lastCoupons nesnelerine DOKUNULMAZ.
const PRUNABLE_PANELS = {
  analiz: ["kosuSonucAlani"],
  kurgu: ["kurguCoupons"],
  ogrenme: ["learningCenterStatus", "learningCenterStats"]
};
const stalePanels = new Set();
function panelMemoryTight() {
  const deviceMemory = Number(window.navigator?.deviceMemory || 0);
  const heap = Number(window.performance?.memory?.usedJSHeapSize || 0);
  const limit = Number(window.performance?.memory?.jsHeapSizeLimit || 0);
  // v342 — SEKME GEÇİŞİ ANLIK (UNMOUNT/REMOUNT YOK): DOM'u atıp geri dönüşte yeniden kurmak her
  // sekme geçişinde planlama + çizim maliyeti üretiyordu (ölçüm: yapıştırma sonrası Kurgu
  // dönüşü ~70 ms, mobilde daha fazla). Gizli panel zaten `display:none` olduğu için boyama
  // maliyeti yoktur; DOM yalnız GERÇEK bellek baskısında atılır: yığın sınırın %75'ini geçtiğinde
  // veya cihaz belleği ≤ 2 GB olduğunda. Aksi hâlde panel ağacı korunur.
  const heapPressure = limit > 0 && heap / limit > 0.75;
  const veryLowMemory = deviceMemory > 0 && deviceMemory <= 2;
  return heapPressure || (isStandalonePwa() && veryLowMemory);
}
function pruneInactivePanelDom(activePanel) {
  if (!panelMemoryTight()) return;
  document.querySelectorAll(".panel").forEach((panel) => {
    if (panel === activePanel) return;
    panel.querySelectorAll("details[open]").forEach((detail) => { detail.open = false; });
    const name = panel.id.startsWith("panel-") ? panel.id.slice("panel-".length) : "";
    (PRUNABLE_PANELS[name] || []).forEach((id) => {
      const node = document.getElementById(id);
      if (!node || !node.childElementCount) return;
      node.replaceChildren();
      stalePanels.add(name);
    });
  });
}
function rehydratePanel(name) {
  if (!stalePanels.has(name) || analysisInProgress) return;
  try {
    if (name === "analiz") {
      stalePanels.delete(name);
      if (Array.isArray(lastParsedRaces) && lastParsedRaces.length) void renderAnalysis(lastParsedRaces);
      return;
    }
    if (name === "kurgu") {
      stalePanels.delete(name);
      if (Array.isArray(lastAnalysis) && lastAnalysis.length) renderKurguCoupons();
      return;
    }
    if (name === "ogrenme") {
      stalePanels.delete(name);
      renderLearningCenter();
    }
  } catch (error) {
    console.error("Panel rehydrate failed:", name, error);
  }
}

function setTab(name, { focus = false, scroll = true } = {}) {
  const target = document.getElementById(`panel-${name}`);
  const tabs = [...document.querySelectorAll('.section-nav [role="tab"]')];
  if (!target || !tabs.length) return;
  document.querySelectorAll(".panel").forEach((panel) => {
    const active = panel === target;
    panel.classList.toggle("active", active);
    if (panel.tagName === "DETAILS") panel.open = active;
  });
  tabs.forEach((tab) => {
    const selected = tab.getAttribute("aria-controls") === target.id;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected && focus) tab.focus();
  });
  pruneInactivePanelDom(target);
  releaseStandalonePanelMemory();
  rehydratePanel(name);
  if (name === "kurgu" && startupPendingCouponRender) flushStartupCouponRender();
  if (name === "ogrenme") {
    scheduleResultQueue();
    void loadCouponBlindSummary();
  }
  if (scroll) window.scrollTo({ top: 0, behavior: "auto" });
}
// Sürüm yenilemesi: bugünün açık kartı ekrandayken beklenir; yenilenen sayfa aynı sekmede açılır.
const RELOAD_TAB_KEY = "race-reload-tab";
const openCardOnScreen = () => document.visibilityState === "visible" && Boolean(lastAnalyzedBulletin && lastAnalysis.length)
  && lastAnalysis[0].date === currentLocalDate() && lastParsedRaces.some((race) => !race.finished);
function rememberReloadTab() {
  const tab = document.querySelector('.section-nav [role="tab"][aria-selected="true"]')?.id.replace("tab-", "") || "";
  try { sessionStorage.setItem(RELOAD_TAB_KEY, tab); } catch { /* depolama kapalı: sayfa Bülten sekmesinde açılır */ }
}
function takeReloadTab() {
  try {
    const tab = sessionStorage.getItem(RELOAD_TAB_KEY) || "";
    sessionStorage.removeItem(RELOAD_TAB_KEY);
    return tab;
  } catch { return ""; }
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
  const weightTotal = (horse) => {
    const base = Number(horse?.weight);
    const extra = Number(horse?.weightExtra || 0);
    return Number.isFinite(base) ? (base + (Number.isFinite(extra) ? extra : 0)).toFixed(1) : horse?.weight;
  };
  const tables = shown.map((race) => {
    const rows = race.horses.map((horse) => `<tr><td>${cell(horse.horseNumber ?? horse.bulletinRowNumber ?? horse.no)}</td><td>${cell(horse.name)}</td><td>${cell(weightTotal(horse))}</td><td>${cell(horse.handicapPoints)}</td><td>${cell(horse.s20)}</td><td>${cell(horse.form)}</td><td>${cell(horse.agf)}</td></tr>`).join("");
    return `<p class="race-title">${cell(race.no)}. koşu · ${race.horses.length} at</p><div class="table-scroll"><table><thead><tr><th>At No</th><th>At Adı</th><th>Sıklet</th><th>HP</th><th>s20</th><th>Son 6</th><th>AGF</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }).join("");
  const more = races.length > shown.length ? `<p class="sub">İlk ${shown.length} koşu gösteriliyor; toplam ${races.length} koşu.</p>` : "";
  const removed = Array.isArray(parsed?.scratchedRemoved) ? parsed.scratchedRemoved : [];
  const scratchLine = removed.length
    ? `<p class="hint">(Koşmaz) işaretli ${removed.length} at analiz ve kupon havuzundan çıkarıldı: ${removed.slice(0, 4).map((entry) => `#${entry.number ?? "?"} ${escapeHtml(entry.name)}`).join(" · ")}${removed.length > 4 ? " · …" : ""}</p>`
    : "";
  // AGF/Ganyan henüz açıklanmadıysa bu bir hata değildir: bülten sıfırdan, veri eksik modunda
  // analiz edilir. Etiket kullanıcıya piyasa verisinin bekleniyor olduğunu söyler.
  const market = window.RaceBulletinSession?.marketStatus?.(races) || null;
  const pendingLine = market?.pending
    ? `<p class="hint pending-market" data-market-pending="1"><span class="intel-badge warn">${escapeHtml(market.label)}</span> AGF/Ganyan bu bültende henüz yayınlanmamış; analiz mevcut bültenle sıfırdan yapılır ve eski bültene dönülmez.</p>`
    : "";
  area.dataset.bulletinId = activeBulletinId || "";
  area.innerHTML = `<section class="card bulletin-preview" aria-labelledby="bulletinPreviewTitle"><h3 id="bulletinPreviewTitle">Okunan bülten · görsel kontrol</h3><p class="sub">${races.length} koşu · ${total} at. Sütunların doğru yere oturduğunu kontrol edin; boş hücreler bültende olmayan alanlardır.</p>${pendingLine}${scratchLine}${tables}${more}</section>`;
}
// v301 — canlı doğrulama şeridi: analizden ÖNCE koşu/at sayısı, idman eşleşmesi ve yarım
// kopyalama denetimi. Sonuç önbelleğe alınır (aynı metin için ikinci parse yapılmaz).
let bulletinStatusCache = { key: "", inspection: null };
let bulletinStatusTimer = null;
function renderBulletinStatusMarkup(inspection) {
  if (!inspection) return "";
  const chips = [];
  if (!inspection.raceCount) {
    chips.push('<span class="strip-warn">Bülten: koşu okunamadı · biçimi kontrol edin</span>');
  } else {
    chips.push(`<span class="strip-ok">Bülten: ${inspection.raceCount} Koşu (${inspection.horseCount} At)</span>`);
  }
  if (inspection.partial) chips.push(`<span class="strip-info">${escapeHtml(inspection.partialLabel)}</span>`);
  const workout = inspection.workout;
  if (workout?.present) {
    if (workout.foreign) chips.push('<span class="strip-info">İdman verisi yabancı bültende kullanılmaz</span>');
    else if (!workout.rows) chips.push('<span class="strip-warn">İdman verisi okunamadı · başlığı kontrol edin</span>');
    else {
      // v330 — eşleşmeyen koşu "0 at" gibi değil, "idman satırı yok" olarak dürüstçe yazılır.
      const missing = Math.max(0, Number(workout.totalRaces) - Number(workout.races));
      chips.push(`<span class="strip-ok">İdman: ${workout.races}/${workout.totalRaces} koşu · ${workout.horses} at eşleşti${missing > 0 ? ` · ${missing} koşu için idman satırı yok (sorgulanmadı)` : ""}</span>`);
    }
  }
  const warnings = [...(inspection.workoutMissing || []), ...(inspection.truncations || [])]
    .map((item) => `<span class="strip-warn">${escapeHtml(item.message)}</span>`);
  return [...chips, ...warnings].join(" · ");
}
function inspectBulletinText(raw) {
  const text = String(raw || "");
  if (!text.trim()) return null;
  const key = bulletinTextKey(text);
  if (bulletinStatusCache.key === key) return bulletinStatusCache.inspection;
  const split = omniSplitFor(text);
  const bulletinText = String(split.bulletin || "").trim();
  if (!bulletinText) return null;
  const parsed = parseRaces(bulletinText, { alreadySplit: true });
  let workoutSummary = null;
  if (split.workoutText && window.RaceWorkoutBulletin) {
    const table = window.RaceWorkoutBulletin.parseWorkoutTable(split.workoutText);
    // v314: yabancılık kararı TAM metinden (idman bloğu ayrılmadan önceki başlık korunur);
    // aksi hâlde yerli kartın "İZMİR 12.09.2026" başlığı düşüp ithal orijinler baskın çıkıyor
    // ve İdman verisi "yabancı bültende kullanılmaz" diye atılıyordu.
    const foreign = Boolean(window.RaceUnitPrice?.looksForeignBulletin?.(text));
    if (foreign) {
      workoutSummary = { foreign: true, rows: table.rows.length, races: 0, horses: 0, matchedRaces: [], missingRaces: [] };
    } else {
      const match = window.RaceWorkoutBulletin.matchRaces(parsed.races, table.rows, { raceDate: parsed.races[0]?.date || "" });
      const horses = [...match.matches.values()].reduce((sum, entries) => sum + entries.length, 0);
      workoutSummary = { foreign: false, rows: table.rows.length, races: match.matchedRaces.length, horses, matchedRaces: match.matchedRaces, missingRaces: match.missingRaces };
    }
  }
  const inspection = window.RaceBulletinStatus?.inspect({ parsed, workoutText: split.workoutText, workoutSummary, bulletinText }) || null;
  bulletinStatusCache = { key, inspection };
  return inspection;
}
// Kutuya son yapıştırmanın sonucu (eklendi / güncellendi / zaten yüklü / başka kart).
let lastPasteNote = null;
// Kutudaki metnin hafıza kaydı; "Bülteni temizle" yeni kayıt başlatır.
// Kutudaki kaydın kimliği yalnız bu oturumda yaşar: kutu her açılışta boş başladığı için
// sonraki oturuma taşınmaz.
let boxRecordId = "";
function setBoxRecord(id) {
  boxRecordId = id;
}
function cardIdentity(text) {
  return window.RaceErrorBoundary?.guard("cardIdentity", () => bulletinMetadata(text), null) || null;
}
// Bozuk Türkçe karakterli metin (KoÅŸu) okunmadan önce kutuda düzeltilir; kaç yerin düzeltildiği okuma kontrolünde yazar.
let boxEncodingRepairs = 0;
function repairBoxText(id) {
  const box = $(id);
  const repair = box?.value ? window.RaceErrorBoundary?.guard("repairEncoding", () => window.RaceSmartPaste.repairEncoding(box.value), null) : null;
  if (!repair?.repaired) return 0;
  box.value = repair.text;
  if (id === "hamBultenInput") boxEncodingRepairs += repair.repaired;
  return repair.repaired;
}
function textRepairWarnings(split) {
  const lost = (String($("hamBultenInput")?.value || "").match(/\ufffd/g) || []).length;
  const withdrawn = split.withdrawn || [];
  const report = split.normalizer?.report;
  return [
    report?.changed && report.rows ? `Akıllı Ayrıştırıcı Robot: ${window.RaceBulletinNormalizer.summary(report)}.` : "",
    ...normalizerNotices(split),
    boxEncodingRepairs ? `Bülten bozuk Türkçe karakterlerle yapıştırılmıştı; ${boxEncodingRepairs} yer düzeltildi.` : "",
    lost ? `Bültende okunamayan ${lost} karakter (\ufffd) var; at adları ve “Koşmaz” işaretleri eksik okunmuş olabilir.` : "",
    withdrawn.length ? `Bültende “çıktı / çekildi” yazan ${withdrawn.length} at koşmaz sayıldı, kupona alınmadı: ${withdrawn.map((horse) => `${horse.raceNo ? `${horse.raceNo}. koşu ` : ""}#${horse.number} ${horse.name}`).join(", ")}.` : ""
  ].filter(Boolean);
}
// Çok satırlı yapıştırma kutudaki verinin üstüne eklenir; tek satırlık düzeltme parçası
// tarayıcının kendi yapıştırmasıyla imlece girer. Kutu değişmezse sonraki dinleyici çalışmaz.
function accumulatePaste(event) {
  lastPasteNote = null;
  const box = event.target;
  const raw = event.clipboardData?.getData("text/plain") || "";
  const decoded = window.RaceErrorBoundary?.guard("repairEncoding", () => window.RaceSmartPaste?.repairEncoding(raw), null) || { text: raw, repaired: 0 };
  const incoming = decoded.text;
  if (!box.value.trim()) boxEncodingRepairs = 0;
  // Arşiv yapıştırmayla birlikte hazırlanmaya başlar; ilk analiz onu bekler.
  if (incoming.includes("\n") && !archiveCacheLoaded) void requestHistoricalArchiveSync({ deferOutcomes: true });
  if (!window.RaceSmartPaste || !incoming.includes("\n")) return;
  const merged = window.RaceErrorBoundary?.guard("smartPasteMerge", () => window.RaceSmartPaste.accumulate(box.value, incoming, cardIdentity, { fragments: normalizerEnabled() }), null);
  if (!merged) return;
  event.preventDefault();
  boxEncodingRepairs += decoded.repaired;
  lastPasteNote = { ...merged, incoming, repaired: decoded.repaired };
  box.value = merged.text;
  if (merged.action === "duplicate" || merged.conflict) {
    event.stopImmediatePropagation();
    saveBulletinDraft("program", { text: box.value });
    scheduleBulletinStatus(0);
    return;
  }
  // Tarayıcının yapıştırmada ürettiği `input` olayının yerine geçer.
  window.setTimeout(() => box.dispatchEvent(new Event("input", { bubbles: true })), 0);
}
function pasteNoteMarkup() {
  const note = lastPasteNote;
  if (!note) return "";
  if (note.conflict) {
    return '<span class="intel-badge warn">⚠️ Kutuda başka bir kart (tarih, hipodrom veya atlar farklı) var; ikisi birlikte analiz edilemez.</span> <button type="button" class="btn secondary" data-keep-new="1">Yalnız yeni kartı tut</button>';
  }
  if (note.action === "duplicate") return '<span class="intel-badge">Bu veri kutuda zaten var; ikinci kez eklenmedi.</span>';
  const parts = [];
  if (note.action === "updated") parts.push(`${note.updatedRaces.join(", ")}. koşu güncellendi`);
  if (note.repaired) parts.push(`${note.repaired} bölünmüş kilo birleştirildi`);
  return parts.length ? `<span class="intel-badge">${escapeHtml(parts.join(" · "))}</span>` : "";
}
function updateOmniPasteBadges(raw) {
  const target = $("omniPasteBadges");
  if (!target) return;
  const text = String(raw || "");
  const hint = $("omniPasteHint");
  const split = text.trim() ? omniSplitFor(text) : null;
  const omni = split?.omni?.ok ? split.omni : null;
  if (!omni && !split?.resultRaces) {
    target.textContent = "Bülten bekleniyor…";
    target.dataset.state = "empty";
    if (hint) hint.hidden = true;
    return;
  }
  const chips = [];
  const badge = (block, label) => chips.push(`<span class="intel-badge good" data-omni-block="${block}">✅ ${escapeHtml(label)}</span>`);
  const inspection = omni ? window.RaceErrorBoundary?.guard("pasteCounts", () => inspectBulletinText(text), null) || null : null;
  if (inspection?.horseCount) badge("program", `CSV/Koşu · ${inspection.raceCount} koşu ${inspection.horseCount} at`);
  if (omni?.blocks.workouts) badge("workouts", `İdman · ${omni.counts.workouts} satır`);
  if (omni?.blocks.history) badge("history", `Karşılaştırma · ${omni.counts.history} satır`);
  if (omni?.blocks.stats) badge("stats", `At istatistiği · ${omni.counts.stats} at`);
  if (split.resultRaces) badge("results", `Sonuç · ${split.resultRaces} koşu`);
  for (const warning of omni?.warnings || []) chips.push(`<span class="intel-badge warn">⚠️ ${escapeHtml(warning)}</span>`);
  const note = pasteNoteMarkup();
  if (note) chips.push(note);
  target.innerHTML = chips.length ? chips.join(" ") : "Bülten bekleniyor…";
  target.dataset.state = chips.length ? "ok" : "empty";
  if (hint) {
    hint.hidden = !omni?.hint;
    if (omni?.hint) hint.textContent = "İpucu: 'Detaylı At Karşılaştırma', 'İdman' ve sonuç tablolarını da aynı kutuya yapıştırabilirsiniz; veriler 'Bülteni temizle'ye basana kadar birikir.";
  }
}
// Kutuya yapıştırılan sonuç tabloları "Sonuç" sekmesindeki aynı yoldan arşivlenir, kayıtlı
// tahminlerle karşılaştırılır ve öğrenmeye girer. Aynı tablo ikinci kez işlenmez.
let lastPastedResultKey = "";
async function learnPastedResults(resultText) {
  const box = $("sonucluBultenInput");
  if (!resultText || !box || resultComparisonInProgress) return false;
  const key = bulletinTextKey(resultText);
  if (key === lastPastedResultKey) return false;
  lastPastedResultKey = key;
  const dateInput = $("resultsDateInput");
  const cityInput = $("resultsCityInput");
  const draft = box.value.trim() ? [box.value, dateInput.value, cityInput.value] : null;
  // Sonuç sekmesinde bekleyen fotoğraf bu kayda iliştirilmez.
  const image = storedResultImage;
  storedResultImage = null;
  box.value = resultText;
  dateInput.value = cardIdentity(resultText)?.date || "";
  cityInput.value = "";
  await handleCompareResults();
  storedResultImage = image;
  if (draft) {
    [box.value, dateInput.value, cityInput.value] = draft;
    flushResultDraft();
  }
  return true;
}
// Ayrıştırıcı robotun ne yaptığını Bülten sekmesinde gösterir. Temiz çıktı yalnız istenince üretilir.
// Aynı metin için şerit birkaç kez çizilir; kullanıcının açtığı kutu o sırada kapanmaz.
let parserRobotText = null;
function renderParserRobot(raw) {
  const panel = $("ayristiriciRobot");
  if (!panel) return;
  if (raw === parserRobotText) return;
  parserRobotText = raw;
  const split = String(raw || "").trim() ? omniSplitFor(raw) : null;
  const report = split?.normalizer?.report;
  const text = report ? window.RaceBulletinNormalizer.summary(report) : "";
  panel.hidden = !text;
  const box = $("temizCiktiKutusu");
  if (box) box.open = false;
  if ($("temizCikti")) $("temizCikti").textContent = "";
  if (!text) return;
  const items = (list) => list.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  const notices = normalizerNotices(split);
  $("ayristiriciDurum").innerHTML = `<strong>Akıllı Ayrıştırıcı Robot:</strong> ${escapeHtml(text)}.`;
  $("ayristiriciUyari").innerHTML = items(notices);
  $("ayristiriciUyari").hidden = !notices.length;
  $("ayristiriciDetay").hidden = !report.details.length;
  $("ayristiriciListe").innerHTML = items(report.details);
}
function cleanBulletinText() {
  const raw = $("hamBultenInput")?.value || "";
  const normalizer = raw.trim() ? omniSplitFor(raw).normalizer : null;
  return normalizer ? window.RaceErrorBoundary?.guard("cleanBulletin", () => normalizer.clean(), "") || "" : "";
}
async function copyPlainText(text) {
  const fallback = () => {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  };
  if (!navigator.clipboard?.writeText) return fallback();
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return fallback();
  }
}
function updateBulletinStatusStrip() {
  const strip = $("bultenDogrulamaSeridi");
  if (!strip) return;
  const raw = $("hamBultenInput")?.value || "";
  updateOmniPasteBadges(raw);
  window.RaceErrorBoundary?.guard("parserRobot", () => renderParserRobot(raw), null);
  if (!raw.trim()) {
    strip.dataset.state = "empty";
    strip.textContent = "Bülten bekleniyor…";
    return;
  }
  try {
    const inspection = inspectBulletinText(raw);
    if (!inspection) {
      strip.dataset.state = "empty";
      strip.textContent = "Bülten bekleniyor…";
      return;
    }
    strip.dataset.state = inspection.truncations.length ? "error" : "ok";
    strip.innerHTML = renderBulletinStatusMarkup(inspection);
  } catch (error) {
    console.error("Bulletin status check failed:", error);
    strip.dataset.state = "empty";
    strip.textContent = "Bülten doğrulaması yapılamadı; analiz yine çalışır.";
  }
}
function scheduleBulletinStatus(delay = 300) {
  clearTimeout(bulletinStatusTimer);
  bulletinStatusTimer = window.setTimeout(updateBulletinStatusStrip, delay);
}

// v301: kayıtlı bülten metni idman bloğunu da taşıyabilir. Parser'a YALNIZ program bölümü
// verilir; aksi hâlde idman satırları at satırı sayılıp mükerrer numara/yanlış koşu üretir.
function omniAnalyze(text) {
  return window.RaceErrorBoundary?.guard("omniPaste", () => window.RaceOmniPaste?.analyze?.(String(text || "")), null) || null;
}
// v336 — TEK KUTU AYRIMI MEMOİZE: `splitWorkout` büyük TJK kopyasında (300 KB) ~190 ms sürüyor
// ve yapıştırma sırasında aynı metin için 4 kez çağrılıyordu (idman bloğu + program gövdesi).
// Sonuç metne bağlı olarak bir kez hesaplanır; dönen nesne yalnızca okunur.
// v365 — AYRIŞTIRICI ROBOT: kaymış sütunları, bölünmüş satırları ve parçalı koşuları çekirdek parser'dan önce düzeltir.
// Metin zaten düzgünse baytı baytına aynı döner; robot çalışamazsa metin olduğu gibi parser'a gider.
const normalizerEnabled = () => Boolean(window.RaceBulletinNormalizer) && window.RaceFeatureFlags?.isEnabled?.("bulletinNormalizer") !== false;
function normalizeBulletin(text) {
  if (!normalizerEnabled()) return null;
  const parse = (value) => window.RaceParser.parseRacesDetailed(window.RaceForeignRace?.mergeAgfContinuationLines?.(value) || value);
  return window.RaceErrorBoundary?.guard("bulletinNormalizer", () => window.RaceBulletinNormalizer.normalize(text, { parse }), null) || null;
}
// Analizi durdurmayan bilgi: hangi koşu bültende yok, hangisi yarım kaldığı için ayrıldı.
const normalizerNotices = (split) => (split?.normalizer ? window.RaceBulletinNormalizer.notices(split.normalizer.report) : []);
let omniSplitCache = { source: null, result: null };
function omniSplitFor(text) {
  const source = String(text || "");
  if (omniSplitCache.source === source && omniSplitCache.result) return omniSplitCache.result;
  const prepared = window.RaceErrorBoundary?.guard("smartPaste", () => {
    const repaired = window.RaceSmartPaste.repairSplitWeights(source);
    const marked = window.RaceSmartPaste.markWithdrawn(repaired.text);
    return { ...window.RaceSmartPaste.splitResults(marked.text), repaired: repaired.repaired, withdrawn: marked.horses };
  }, null) || { programText: source, resultText: "", resultRaces: 0, repaired: 0, withdrawn: [] };
  const normalizer = normalizeBulletin(prepared.programText);
  const programText = normalizer?.text || prepared.programText;
  const omni = omniAnalyze(programText);
  const program = omni?.ok ? omni.programText : programText;
  const legacy = window.RaceWorkoutBulletin?.splitWorkout?.(program) || { bulletin: program, workoutText: "" };
  const result = {
    omni,
    bulletin: String(legacy.bulletin || "").trim() || program,
    workoutText: String(omni?.workoutText || legacy.workoutText || "").trim(),
    resultText: prepared.resultText,
    resultRaces: prepared.resultRaces,
    repaired: prepared.repaired,
    withdrawn: prepared.withdrawn,
    normalizer
  };
  omniSplitCache = { source, result };
  return result;
}
function programBulletinText(text) {
  try {
    return omniSplitFor(text).bulletin;
  } catch {
    return String(text || "");
  }
}
// Kişisel arşivin kayıt okuyucusu. `programBulletinText` sonuç tablosunu bültenden ayırdığı için
// sonuç kaydında kullanılamaz: v347'den beri TJK biçimindeki her sonuç boş metne dönüyor, at/jokey/
// pist geçmişine hiç girmiyordu. Sonuç, karşılaştırma yolundaki okuyucuyla ham metninden okunur.
function savedBulletinRaces(text, bulletin) {
  if (bulletin?.kind !== "result") return window.RaceParser.parseRaces(programBulletinText(text));
  text = window.RaceResultFormatAdapter.officialResultText(text);
  const races = window.RaceParser.parseRaces(text, { resultContext: true }).map((race) => window.RaceResultFormatAdapter.applyFinishedProgram({
    ...race,
    horses: (race.horses || []).map((horse) => ({ ...horse, place: Number(horse.rank) > 0 ? Number(horse.rank) : null }))
  }));
  // Koşu numarası tahminle bulunan tablo geçmişe yazılmaz; yanlış koşuya işlenebilir.
  return recoverResultRaces(races, text).races.filter((race) => race.raceNoInferred !== true);
}
function normalizeAdapterRace(race) {
  const horses = (Array.isArray(race?.horses) ? race.horses : []).map((horse) => ({
    ...horse,
    number: horse.horseNumber ?? horse.number ?? null,
    hp: null,
    last6: "",
    place: Number(horse.rank) > 0 ? Number(horse.rank) : null
  }));
  return {
    no: Number(race?.no) || null,
    title: race?.label || `${race?.no || "?"}. Koşu`,
    type: "",
    horses,
    finished: horses.some((horse) => horse.place === 1),
    inProgress: false,
    adapterRecovered: true,
    raceNoInferred: race?.raceNoInferred === true
  };
}

function recoverResultRaces(races, text) {
  const adapter = window.RaceResultFormatAdapter;
  if (!adapter?.recover) return { races, report: null, recovered: false };
  const ranked = (race) => (race.horses || []).some((horse) => Number(horse.place) > 0);
  const headed = new Set([...String(text || "").matchAll(/^[^\S\n]*(\d{1,2})\.[^\S\n]*Koşu/gim)].map((match) => Number(match[1])));
  const needsRecovery = !races.length || races.some((race) => !ranked(race)) || races.length < headed.size;
  if (!needsRecovery) return { races, report: null, recovered: false };
  const report = window.RaceErrorBoundary?.guard("resultFormatAdapter", () => adapter.recover(text), null) || null;
  if (!report || !report.races.length) return { races, report, recovered: false };
  if (!races.length) return { races: report.races.map(normalizeAdapterRace), report, recovered: true };
  // Kurtarılan koşu yalnız kendi numarasına yazılır; ayrıştırıcının hiç görmediği koşu listeye eklenir.
  const single = races.length === 1 && report.races.length === 1 && report.races[0].raceNoInferred;
  for (const recovered of report.races) {
    const normalized = normalizeAdapterRace(recovered);
    const target = single ? races[0] : races.find((race) => Number(race.no) === Number(recovered.no));
    if (!target) {
      if (!recovered.raceNoInferred && !recovered.partial) races = [...races, normalized];
      continue;
    }
    if (ranked(target)) continue;
    target.horses = normalized.horses;
    target.finished = normalized.finished;
    target.adapterRecovered = true;
    target.raceNoInferred = normalized.raceNoInferred;
  }
  races = [...races].sort((left, right) => Number(left.no) - Number(right.no));
  return { races, report, recovered: true };
}

// v336 — AYRIŞTIRMA MEMOİZE: aynı metin (ör. 300 KB'lık TJK sayfa kopyası) için
// `parseRacesDetailed` yapıştırma sırasında 3-5 kez çalışıyordu (~250 ms/çağrı). Dönen ayrıntı
// yalnızca okunur: `parseRaces` her çağrıda taze koşu/at nesneleri üretir ve hipodrom alanlarını
// kendisi yazar, bu yüzden paylaşım güvenlidir. Parser `options` içinden yalnız `resultContext`
// okur; anahtar metin parmak izi + sonuç bağlamıdır. En fazla 2 kayıt tutulur.
const detailParseCache = new Map();
const DETAIL_PARSE_CACHE_LIMIT = 2;
function fastTextKey(text) {
  const value = String(text || "");
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${value.length}:${hash.toString(16)}`;
}
function parseBulletinDetailed(parseText, options = {}) {
  const key = `${fastTextKey(parseText)}|${options.resultContext ? 1 : 0}`;
  const cached = detailParseCache.get(key);
  if (cached && cached.source === parseText) return cached.detailed;
  const detailed = window.RaceParser.parseRacesDetailed(parseText, options);
  detailParseCache.set(key, { source: parseText, detailed });
  if (detailParseCache.size > DETAIL_PARSE_CACHE_LIMIT) {
    detailParseCache.delete(detailParseCache.keys().next().value);
  }
  return detailed;
}

function parseRaces(text, options = {}) {
  // Result tables never carry a workout block; program bulletins may.
  const source = options.resultContext ? window.RaceResultFormatAdapter.officialResultText(text) : options.alreadySplit ? text : programBulletinText(text);
  let parseText = source;
  try {
    parseText = window.RaceForeignRace?.mergeAgfContinuationLines?.(source) || source;
  } catch (error) {
    console.error("Foreign AGF continuation cleanup failed:", error);
  }
  const detailed = parseBulletinDetailed(parseText, options);
  const activeVenue = options.venue || null;
  let races = detailed.races.map((race) => {
    const type = window.RaceClassHistory.classTypeLabel(race.raceType || race.raceCategory || race.title || "");
    const horses = race.horses.map((horse) => ({
      ...horse,
      number: horse.horseNumber ?? horse.no,
      hp: horse.handicapPoints,
      last6: horse.form || "",
      bestTime: window.RaceFormParser.pageTime(horse.bestTime),
      place: Number(horse.rank) > 0 ? Number(horse.rank) : null
    }));
    const placed = horses.filter((horse) => Number.isInteger(horse.place) && horse.place > 0);
    return {
      ...race,
      city: activeVenue?.city || race.city,
      country: activeVenue?.country || race.country,
      countryCode: activeVenue?.countryCode || race.countryCode,
      type,
      raceTypeCategory: window.RaceClassHistory.raceTypeCategory(race.raceType || race.title || ""),
      horses,
      finished: race.status === "finished" || (placed.length >= 2 && placed.some((horse) => horse.place === 1)),
      inProgress: race.status === "in-progress"
    };
  });
  // Bitiş sırası at adının yanında yazan TJK program sayfası: N at numarası, parantez sıradır.
  races = window.RaceErrorBoundary?.guard("finishedProgram", () => races.map(window.RaceResultFormatAdapter.applyFinishedProgram), races) || races;
  window.RaceForeignRace?.settleEmptyPoolAgf?.(races);
  let structuralWarnings = detailed.warnings || [];
  // Kopya: memoize edilen ayrıntı nesnesinin `notes` dizisi paylaşılır; adaptör notu eklemek
  // önbellekteki kaydı kirletmemeli.
  const parserNotes = [...(detailed.notes || [])];
  if (options.resultContext) {
    const recovery = recoverResultRaces(races, parseText);
    races = recovery.races;
    lastResultAdapterReport = recovery.report;
    if (recovery.recovered) {
      structuralWarnings = structuralWarnings.filter((message) => !/koşu ve at satırı bulunamadı/i.test(message));
      parserNotes.push(`Sonuç format adaptörü ${recovery.report.stats.races} koşu / ${recovery.report.stats.horses} at kurtardı; ${recovery.report.stats.unread} satır okunamadı.`);
    }
  }
  const qualityWarnings = races.length
    ? window.BulletinQuality.auditRaces(races)
    : ["Koşu ve at satırı bulunamadı. Bülteni sekme ayrımları korunacak şekilde yeniden kopyalayın."];
  const warnings = [...new Set([...structuralWarnings, ...parserNotes, ...qualityWarnings])];
  const blockingWarnings = [...new Set([
    ...structuralWarnings,
    ...qualityWarnings.filter((message) => window.BulletinQuality.isBlockingWarning(message))
  ])];
  return { races, warnings, blockingWarnings };
}
// Tek kaynak: bir at `scratched` veya `isScratched` ile işaretliyse yarıştan çıkmıştır.
// Puanlama, analiz listesi ve kupon kurgusu bu atı hiç görmez.
function isScratchedHorse(horse) {
  return Boolean(horse && (horse.scratched === true || horse.isScratched === true));
}
function raceRelationshipSignals(race) {
  const horses = Array.isArray(race?.horses) ? race.horses.filter((horse) => horse && !isScratchedHorse(horse)) : [];
  const keyOf = (horse) => {
    const number = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
    return `${Number.isSafeInteger(number) ? number : ""}|${normalize(horse?.name || "")}`;
  };
  const family = new Map();
  const coupling = new Map();
  const sibling = new Map();
  const damLine = new Map();
  const surnameOf = (person) => window.RaceIntelSupport?.surname?.(person) || null;
  const allRaces = Array.isArray(lastParsedRaces) && lastParsedRaces.length ? lastParsedRaces : [race];
  let siblingResult = null;
  try {
    siblingResult = window.RaceIntelBloodline?.siblings?.(race, { allRaces }) || null;
  } catch (error) {
    console.error("Sibling analysis failed:", error);
  }
  const siblingByKey = new Map((siblingResult?.horses || []).map((entry) => {
    const number = Number(entry?.number);
    return [`${Number.isSafeInteger(number) ? number : ""}|${normalize(entry?.name || "")}`, Number(entry?.score)];
  }));
  const damLineByKey = new Map((siblingResult?.horses || []).map((entry) => {
    const number = Number(entry?.number);
    return [`${Number.isSafeInteger(number) ? number : ""}|${normalize(entry?.name || "")}`, entry?.provenDamLine === true];
  }));
  let groups = [];
  try {
    groups = window.RaceIntelCoupling?.hiddenCouplings?.(race) || [];
  } catch (error) {
    console.error("Coupling analysis failed:", error);
  }
  // (Koşmaz) bir eküri üyesi varsa kalan ata eküri avantajı yazılmaz; resmi eküri grubu
  // tek aktif üyeye düşer ve `selectionUnits` onu tek seçim sayar.
  const scratchedCouplingGroups = new Set((Array.isArray(race?.horses) ? race.horses : [])
    .filter((horse) => isScratchedHorse(horse))
    .map((horse) => String(horse.couplingGroup || '').trim())
    .filter(Boolean));
  const couplingByKey = new Map();
  for (const group of groups) {
    const score = group.type === "trainer" ? 80 : group.type === "owner" ? 70 : 65;
    for (const horse of group.horses || []) {
      const key = keyOf(horse);
      couplingByKey.set(key, Math.max(couplingByKey.get(key) || 0, score));
    }
  }
  for (const horse of horses) {
    const key = keyOf(horse);
    const ownerSurname = surnameOf(horse.owner);
    const trainerSurname = surnameOf(horse.trainer);
    const jockeySurname = surnameOf(horse.jockey);
    let familyScore = null;
    if (ownerSurname && trainerSurname && ownerSurname === trainerSurname) familyScore = Math.max(familyScore || 0, 85);
    if (ownerSurname && jockeySurname && ownerSurname === jockeySurname) familyScore = Math.max(familyScore || 0, 75);
    if (trainerSurname && jockeySurname && trainerSurname === jockeySurname) familyScore = Math.max(familyScore || 0, 75);
    family.set(key, familyScore);
    coupling.set(key, scratchedCouplingGroups.has(String(horse.couplingGroup || '').trim()) ? null : couplingByKey.get(key) || null);
    sibling.set(key, Number.isFinite(siblingByKey.get(key)) ? siblingByKey.get(key) : null);
    damLine.set(key, damLineByKey.get(key) === true ? true : null);
  }
  return { family, coupling, sibling, damLine };
}
// v353 — CANLI AĞIRLIK: yalnız kör testten geçip yayımlanan ağırlık ya da sabit temel ağırlık.
// `state.modelWeights` / `state.contextWeights` adaydır; puanlama onları okumaz.
function liveModel() {
  return window.RaceModelSelection.resolveActiveModel({ approved: window.RaceApprovedWeights?.approved, baseWeights: BASE_WEIGHTS });
}
function liveModelNote() {
  const live = liveModel();
  const candidate = window.RaceModelSelection.hasCandidate({ modelWeights: state.modelWeights, contextWeights: state.contextWeights, baseWeights: BASE_WEIGHTS });
  return `Canlı puan ${live.source === "base" ? "sabit temel ağırlıkları" : `kör testten geçmiş ağırlıkları (${live.approvedAt})`} kullanıyor.${candidate ? " Bu cihazda öğrenilen ağırlık adaydır; kör testten geçmeden canlı puana girmez." : ""}`;
}
function scoreRace(race, options = {}) {
  const cached = scoreCache.get(race);
  if (cached) return cached;
  const snapshot = options.snapshot || null;
  const contextArchive = snapshot?.raceContextArchive || raceContextArchive;
  const classArchive = snapshot?.classHistoryArchive || classHistoryArchive;
  const relationArchive = snapshot?.raceRelationArchive || raceRelationArchive;
  const jockeyPairIndex = snapshot?.jockeyPairArchive || jockeyPairArchive;
  const pedigreeArchive = snapshot?.pedigreeHistoryArchive || pedigreeHistoryArchive;
  const damArchive = snapshot?.pedigreeDamIndex || pedigreeDamIndex;
  const dosageIndex = snapshot?.pedigreeDosageIndex || pedigreeDosageIndex;
  const pedigreeSignalIdx = snapshot?.pedigreeSignalIndex || pedigreeSignalIndex;
  const sireIndex = snapshot?.sireProfileIndex || sireProfileIndex;
  const cutoff = String(race.date || race.raceDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  // Çıktı / Koşmaz atlar en başta süzülür: puanlanmaz, banko olmaz, kupona girmez.
  const horses = Array.isArray(race.horses) ? race.horses.filter((horse) => horse && !isScratchedHorse(horse)) : [];
  const relationship = raceRelationshipSignals(race);
  const agfValues = horses.map((horse) => Number(horse?.agf)).filter((value) => Number.isFinite(value) && value > 0);
  const maxAgf = agfValues.length ? Math.max(...agfValues) : null;
  // Arşiv satırında "Son 6" sütunu yoktur: boş form "ilk kez koşuyor" demek değildir.
  const hasFormColumn = race.formKnown ?? /son\s*6/i.test(lastAnalyzedBulletin || "");
  const s20Field = window.RaceIntelSupport?.fieldValueStats?.(horses, "s20") || null;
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
    const classMovement = window.RaceClassHistory.classMovementForHorse(classArchive, horse.name, race.raceType || race.type, cutoff);
    const priorStarts = window.RaceContextPerformance.findHorseStarts(contextArchive, horse.name, cutoff)
      .filter((start) => start.date < cutoff);
    const recentStarts = priorStarts.slice(0, 3);
    // v322.0 — Mesafe ve kilo takip mikro-robotu: yalnız önceki doğrulanmış arşiv startlarını
    // OKUR (read-only). Puanlama, sıralama, kupon ve bütçe matematiğine dokunmaz; bilgi rozeti üretir.
    const distanceWeight = window.RaceDistanceWeight?.evaluate
      ? window.RaceErrorBoundary?.guard("distanceWeight", () => window.RaceDistanceWeight.evaluate({
        current: { distance: race.distance, weight: horse.weight, date: cutoff },
        starts: priorStarts
      }), null) || null
      : null;
    // Mesafe/pist geçişi ve derece yönü: yalnız bilgi rozeti, puana girmez.
    const transitionForm = featureFlags.transitionForm === false
      ? null
      : window.RaceErrorBoundary?.guard("transitionForm", () => window.RaceTransitionForm.evaluate({
        current: { surface: race.surface, distance: race.distance, date: cutoff },
        starts: priorStarts,
        pastedStarts: horse.previousRaces
      }), null) || null;
    // Bültende "Son 6" yoksa: son altı doğrulanmış start (lib/archive-scoring.js ile aynı formül).
    const formStarts = priorStarts.slice(0, 6);
    const archiveFormScore = formStarts.length
      ? Math.round(formStarts.reduce((sum, start) => sum + Math.max(0, 10 - Math.min(10, Number(start.place) || 10)), 0) / formStarts.length * 10)
      : null;
    const headToHead = window.RaceRelations.headToHeadAgainstField(race, horse, relationArchive, cutoff);
    const classHistoryScore = window.RaceClassHistory.scoreForHorse(classArchive, horse.name, race.raceType || race.type, cutoff);
    const groupFit = window.RaceClassHistory.groupFitForHorse(classArchive, horse.name, cutoff);
    const rivalFit = window.RaceRelations.scoreAgainstField(race, horse, relationArchive, cutoff);
    const pair = window.RaceRelations.scoreHorseJockeyPair(relationArchive, horse, race.raceType || race.type, cutoff);
    const jockeyPair = window.RaceJockeyPair?.record(jockeyPairIndex, horse, cutoff) || null;
    const pedigreeSignals = window.RacePedigreeSignals?.signalsFor(race, horse, { index: pedigreeSignalIdx, cutoff }) || null;
    const pedigreeGuard = window.RacePedigreeGuard?.youngSireScore(window.RacePedigreeHistory, pedigreeArchive, horse, race, cutoff) || null;
    const pedigreeFit = pedigreeGuard?.score ?? null;
    const damLine = window.RacePedigreeGuard?.damLineProven(damArchive, horse, cutoff) || { proven: false, sibling: null };
    const pedigreeDosage = featureFlags.pedigreeChef === false
      ? null
      : window.RaceErrorBoundary?.guard("pedigreeChef", () => window.RacePedigreeDosage?.evaluateHorse(dosageIndex, horse, race) || null, null) || null;
    // Dozaj kaydı olmayan aygırda alan null'dur; Number(null) = 0 olduğu için önce null ayrılır.
    const dosageFit = finiteOrNull(pedigreeDosage?.pedigreeScore);
    const combinedPedigreeFit = pedigreeFit !== null && dosageFit !== null
      ? Math.round((pedigreeFit * 0.65 + dosageFit * 0.35) * 10) / 10
      : pedigreeFit ?? dosageFit;
    const liveAnalysis = featureFlags.liveDosageMerge === false
      ? null
      : window.RaceErrorBoundary?.guard("liveDosageMerge", () => window.RaceDosageLive?.genellestirAnalizVerisi({
        pedigreeDosage,
        workout: {
          workoutFit: horse.workoutFit ?? horse.trainingFit ?? horse.idmanScore,
          speed: horse.speed ?? horse.basicSpeed ?? horse.speedRating
        },
        metrikler: {
          hp: horse.hp,
          dereceUyumu: context.timePace,
          pistUyumu: context.trackFit,
          mesafeUyumu: context.distanceFit
        },
        ekstra: {
          s20: horse.s20,
          weightExtra: horse.weightExtra,
          workoutTime: horse.workoutTime,
          startStall: horse.startStall
        }
      }), null) || null;
    const relationshipKey = `${Number.isSafeInteger(Number(horse.number ?? horse.horseNumber ?? horse.no)) ? Number(horse.number ?? horse.horseNumber ?? horse.no) : ""}|${normalize(horse.name || "")}`;
    const drawScore = window.RaceIntelDraw?.analyzeDraw?.(horse, { fieldSize: horses.length, distance: race.distance })?.score ?? null;
    const marketScore = maxAgf !== null && Number(horse.agf) > 0 ? Number(horse.agf) / maxAgf * 100 : null;
    const startInfo = window.RaceIntelStart?.classify?.(horse, {
      hasFormColumn,
      marketScore,
      pedigreeScore: combinedPedigreeFit,
      jockeyScore: context.jockeyFit,
      trainerScore: context.jockeyFit,
      drawScore,
      teamScore: relationship.family.get(relationshipKey) ?? null,
      s20Field
    }) || null;
    horseHistoryDetails.set(horseDetailKey(horse), {
      classMovement,
      timedStarts: Number(context.timedStarts) || 0,
      recentTime: context.recentTime || null,
      recentStarts,
      distanceWeight,
      transitionForm,
      headToHead,
      historicalStarts: Number(context.historicalStarts) || 0,
      pedigreeArchiveFit: pedigreeFit,
      pedigreeSireSkipped: Boolean(pedigreeGuard?.sireSkipped),
      pedigreeSireProgeny: pedigreeGuard?.sireProgeny ?? null,
      damLineProven: Boolean(damLine?.proven || relationship.damLine?.get(relationshipKey) === true),
      damLineSibling: damLine?.sibling || null,
      pedigreeDosage,
      jockeyPair,
      pedigreeSignals,
      jockeyHorseHistoryMatch: Boolean(jockeyPair && !jockeyPair.firstTime && jockeyPair.topThree > 0),
      liveAnalysis,
      combinedPedigreeFit
    });
    return {
      pedigreeFit: pedigreeFit, dosageDistanceFit: dosageFit, classHistoryScore, groupFit, rivalFit,
      formScore: String(horse.form || "").trim() ? null : archiveFormScore,
      venueFit: context.venueFit, weatherFit: context.weatherFit, trackFit: context.trackFit,
      jockeyFit: context.jockeyFit, jockeyPairFit: jockeyPair?.fitScore ?? pair?.score ?? null,
      distanceFit: context.distanceFit, daysSinceLastRace: context.restDays,
      weightFit: context.weightFit, tackFit: context.tackFit, timePace: context.timePace,
      startStarts: startInfo?.starts ?? null,
      startFallbackScore: startInfo?.fallback?.score ?? null,
      familyFit: relationship.family.get(relationshipKey) ?? null,
      couplingFit: relationship.coupling.get(relationshipKey) ?? null,
      siblingFit: relationship.sibling.get(relationshipKey) ?? null
    };
  });
  const activeModel = snapshot?.activeModel || liveModel();
  const rankFn = window.RaceEngine?.scoring?.rankRace || window.RaceScoring.analyzeBulletinRace;
  const ranked = rankFn(race, historicalSignals, {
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
  // Çekirdekten sonraki bütün robot katmanları TEK yerde: lib/live-chain.js. Ölçüm kapıları da aynı
  // zinciri çalıştırır; toplam yan etki ±4 puandır ve PUAN ile Model % aynı son puandan gelir.
  const foreign = options.detached ? options.foreign === true : isForeignCardRace(race);
  // Yalnız koşu gününden ÖNCEKİ sonuçlar: aynı günün ya da sonrasının sonucu olasılığa giremez.
  const learning = snapshot ? snapshot.raceKnowledge : raceKnowledge;
  const learned = learning ? { starts: learning.starts, ...learning.at(foreign ? "foreign" : "domestic", String(race.date || "").slice(0, 10)) } : null;
  const chain = window.RaceLiveChain.rank({ ...race, formKnown: hasFormColumn }, ranked, {
    weights: activeModel.modelWeights || BASE_WEIGHTS,
    foreign,
    knowledge: learned,
    longHistory: foreign ? null : (snapshot ? snapshot.raceLongHistory : raceLongHistory)?.at(String(race.date || "").slice(0, 10)) || null,
    foreignHistory: foreign && !options.detached ? foreignHistoryOf(race, snapshot ? snapshot.foreignForms : foreignForms) : null,
    enabled: (flag) => window.RaceFeatureFlags?.isEnabled?.(flag) !== false,
    guard: (name, run, fallback) => window.RaceErrorBoundary.guard(name, run, fallback),
    // Ekrandaki karta ait olmayan koşu, o kartın önbelleğini ve denetim raporunu kullanmaz.
    v309Stage: options.detached ? runV309Stage : applyV309Stage,
    pinned: options.detached || !cardLock ? null : (horses) => pinnedProbabilities(race, horses, foreign)
  });
  const finalRanked = chain.ranked;
  const tempoProxy = featureFlags.tempoProxy === false
    ? null
    : window.RaceErrorBoundary?.guard("tempoProxy", () => window.RaceTempoProxy?.tempoProxy?.(ranked) || null, null) || null;
  finalRanked.forEach((horse) => { horse.tempoProxy = tempoProxy; });
  if (chain.guardReport && !options.detached) analysisGuardReports.set(Number(race.no), chain.guardReport);
  scoreCache.set(race, finalRanked);
  return finalRanked;
}
// Bültendeki altılılar: [{ start, ordinal }]. Kupon ve altılı zorluğu (lib/overlooked-horse.js) aynı planı okur.
function poolPlanOf(races, input) {
  const sortedRaces = [...races].sort((a, b) => a.no - b.no);
  if (typeof window.CouponOptimizer.getPoolPlan !== "function") {
    return window.CouponOptimizer.getPoolStarts(sortedRaces, input).map((start, index) => ({ start, ordinal: index + 1 }));
  }
  // Okunmayan koşular yerini korur: altılı, bültende yazmayan başka bir altı koşuya kaydırılmaz.
  const { normalizer } = omniSplitFor(input);
  const absent = normalizer ? window.RaceBulletinNormalizer.absentRaces(normalizer.report).filter((no) => !sortedRaces.some((race) => race.no === no)) : [];
  const poolRaces = absent.length ? [...sortedRaces, ...absent.map((no) => ({ no, horses: [] }))].sort((a, b) => a.no - b.no) : sortedRaces;
  return window.CouponOptimizer.getPoolPlan(poolRaces, normalizer?.report.changed ? normalizer.pools : input);
}
// Puanlamanın okuduğu koşu bağlamı (tarih, pist, altılının öteki ayakları, satış koşusu, tuzak favori, uzun ara). Yeni analiz
// ve kayıttan geri yükleme aynı adımı kullanır; yenilenen sayfada puan ve kupon değişmez.
function prepareRacesForScoring(races, { venue, date, text, input = text }) {
  races.forEach((race) => {
    race.date = race.date || date;
    if (venue.city) race.city = String(venue.city).slice(0, 80);
    if (venue.country) race.country = venue.country;
    if (venue.countryCode) race.countryCode = venue.countryCode;
  });
  window.RaceForeignRace?.markMorningLine?.(races);
  // Tek başına puanlanan koşunun (geriye dönük sonuç) altılısı bilinmez; düzeltme yapılmaz.
  const difficulties = input && window.RaceErrorBoundary?.guard("poolDifficulty", () => window.RaceOverlookedHorse?.difficultiesOf(races, poolPlanOf(races, input).map(({ start }) => start)) || null, null) || null;
  // Yabancı kartta koşunun iki altılısının AGF'si ayrıdır; zorluk altılı başına okunur (lib/foreign-history.js).
  const foreignDifficulties = input && window.RaceErrorBoundary?.guard("poolDifficulty", () => window.RaceForeignHistory?.difficultiesOf(races, poolPlanOf(races, input)) || null, null) || null;
  races.forEach((race) => {
    race.poolDifficulty = difficulties?.get(Number(race.no)) ?? null;
    race.poolDifficulties = foreignDifficulties?.get(Number(race.no)) ?? null;
  });
  for (const race of races) {
    const field = Array.isArray(race.horses) ? race.horses : [];
    try {
      race.foreignClaiming = window.RaceForeignRace?.claimingInfo?.(race, text) || null;
    } catch (error) {
      console.error("Claiming analysis failed:", error);
    }
    for (const horse of field) {
      const risk = window.RaceForeignRace?.overbetRisk?.(horse, field);
      if (risk) horse.overbetRisk = risk;
      const longBreak = window.RaceForeignRace?.longBreakSignal?.(horse, field);
      if (longBreak) {
        horse.longBreakSignal = longBreak;
        if (longBreak.preventSingle === true) horse.preventSingle = true;
      }
    }
  }
}
function isForeignCardText(text, metadata, venues, venue) {
  return venueIsForeign(metadata, venues)
    || (!venue.city && Boolean(window.RaceUnitPrice?.looksForeignBulletin?.(text)));
}
// Hipodromu okunamayan kartta ülke kodu boştur; kapsam o zaman tahminin kendi işaretinden ya da bağlı
// olduğu bültenin metninden okunur. Boş ülke "yerli" demek değildir.
function predictionIsForeign(prediction) {
  if (prediction?.foreign === true) return true;
  if (prediction?.countryCode || prediction?.city) return venueIsForeign(prediction, []);
  const text = state.bulletins.find((item) => item.id === prediction?.bulletinRecordId)?.text;
  if (!text) return false;
  const { metadata, venues } = venueMetadataFor(text);
  return isForeignCardText(text, metadata, venues, { city: metadata?.city || "" });
}
function isForeignCardRace(race) {
  return window.RaceForeignEngine?.isForeignRace?.(race, { foreign: bulletinIsForeign }) === true;
}
async function enrichWithWorkouts(races, date, city, foreign = false) {
  if (!window.RaceWorkout || !date || !city || !Array.isArray(races) || !races.length) return 0;
  // TJK publishes workouts for its own ten racecourses only; a foreign card would answer
  // HTTP 400 and leave a red console error, and an unknown city cannot have a workout list.
  if (foreign) return 0;
  if (window.RaceWorkout.cityIdFor && !window.RaceWorkout.cityIdFor(city)) return 0;
  // Sonuç ekrana yazılır (workoutFetchNotice): idman gelmediyse analiz sessizce eksik kalmaz.
  lastWorkoutFetch = { status: "failed", horses: 0 };
  try {
    const response = await fetch(`/api/workouts?date=${encodeURIComponent(date)}&city=${encodeURIComponent(city)}`, {
      headers: { Accept: "application/json" }
    });
    if (!response.ok) return 0;
    const payload = await response.json();
    if (payload.status === "unavailable") return 0;
    archiveWorkouts(payload.rows, { date, city, source: "tjk" });
    const horses = window.RaceWorkout.enrichRaces(races, payload.rows || []);
    lastWorkoutFetch = { status: horses ? "ok" : "empty", horses };
    return horses;
  } catch {
    return 0;
  }
}
// v353.1 — GALOP ARŞİVİ: analizde görülen idman satırları kalıcı kısa kayda işlenir. Yalnız veri
// toplar; puanlama bu kaydı okumaz (sinyal ancak kör kapıdan geçerse bağlanır).
function archiveWorkouts(rows, { date, city, source = "" }) {
  return window.RaceErrorBoundary?.guard("workoutArchive", () => {
    const record = window.RaceWorkoutArchive.pack(rows, { date, city, source });
    if (!record) return 0;
    state.workoutArchive = window.RaceWorkoutArchive.combine([state.workoutArchive || [], record]);
    return record.w.length;
  }, 0) || 0;
}
const archiveWorkoutText = (text, target) => archiveWorkouts(window.RaceWorkoutBulletin?.parseWorkoutTable?.(text)?.rows, { ...target, source: "yapistirma" });
const WORKOUT_BACKFILL_BATCH = 10;
// Önceki sürümlerde kaydedilmiş yerli bültenlerin ham metnindeki idman tabloları bir kez okunur.
async function backfillWorkoutArchive() {
  const version = window.RaceWorkoutArchive.VERSION;
  const waiting = state.bulletins.filter((item) => item.kind === "program" && item.status === "saved" && item.workoutArchived !== version);
  if (!waiting.length) return 0;
  const done = new Set();
  for (const item of waiting.slice(0, WORKOUT_BACKFILL_BATCH)) {
    if (analysisInProgress) break;
    const text = String(item.text || "");
    const domestic = !item.city || window.RaceWorkout.cityIdFor(item.city);
    if (domestic && /idman|i\.\s*tarihi/.test(text.toLocaleLowerCase("tr-TR"))) {
      const openCard = omniSplitCache;
      const workoutText = window.RaceErrorBoundary?.guard("workoutBackfill", () => omniSplitFor(text).workoutText, "") || "";
      omniSplitCache = openCard;
      if (workoutText) archiveWorkoutText(workoutText, { date: item.date, city: item.city });
    }
    done.add(item.id);
    await nextPaintSlice();
  }
  if (!done.size) return 0;
  state.bulletins = state.bulletins.map((item) => done.has(item.id) ? { ...item, workoutArchived: version } : item);
  await saveState({ updateViews: false });
  return waiting.length - done.size;
}
// Eski sürümün hipodromsuz ya da yanlış tarihle kaydettiği bültenler, sonuç kuyruğundan önce bir kez
// yeniden okunur; tahmin ve kuponları aynı karta bağlanır.
async function repairBulletinHeaders() {
  const repair = window.RaceBulletinHeaderRepair;
  let changed = false;
  for (const { id, text } of repair.pending(state.bulletins)) {
    if (analysisInProgress) break;
    const reading = window.RaceErrorBoundary?.guard("bulletinHeader", () => {
      const header = bulletinMetadata(text);
      return {
        header,
        previousDate: window.RaceParser.parseBulletinMetadata(text).date || "",
        horseNames: header.city ? window.RaceParser.parseRaces(programBulletinText(text)).flatMap((race) => race.horses.map((horse) => horse.name)) : []
      };
    }, {}) || {};
    state = repair.apply(state, id, reading);
    changed = true;
    await nextPaintSlice();
  }
  // v357.1'den önce kaydedilen hipodromsuz tahmin yabancı işareti taşımaz; öğrenmeden önce konur.
  const unmarked = new Set(state.predictions.filter((item) => item.foreign === undefined && !item.city && !item.countryCode && predictionIsForeign(item)));
  if (unmarked.size) {
    state.predictions = state.predictions.map((item) => (unmarked.has(item) ? { ...item, foreign: true } : item));
    changed = true;
  }
  if (changed) await saveState({ updateViews: false });
}
// AGF yayınlandıysa sıra, Model % ve kupon olasılık motorundan gelir; motor idman okumaz (kör testte ölçülmedi).
function workoutEffectNote() {
  const open = (lastParsedRaces || []).filter((race) => !race.finished);
  const priced = open.filter((race) => scoreRace(race, { snapshot: analysisSnapshot }).some((horse) => horse.winProbability > 0));
  const used = "hız endeksi En İyi Derece'si boş atlarda (Maiden/Şartlı 1'de ana belirleyici) sınırlı puanla kullanıldı.";
  if (!priced.length) return used;
  const kept = "galop arşivine yazıldı; sıra, Model % ve kupon AGF'li olasılık motorundan geldiği için idman bunları değiştirmedi.";
  return priced.length === open.length ? kept : `AGF'si yayınlanan ${priced.length} koşuda ${kept} AGF'siz ${open.length - priced.length} koşuda ${used}`;
}
function workoutFetchNotice() {
  const paste = "TJK'daki İdman tablosunu bülten kutusuna yapıştırıp yeniden analiz ederseniz hesaba katılır.";
  if (lastWorkoutFetch?.status === "failed") return `İdman verisi TJK'dan alınamadı; idman ve hız ölçütleri boş bırakıldı. ${paste}`;
  if (lastWorkoutFetch?.status === "empty") return `TJK bu karttaki atlar için idman kaydı döndürmedi; idman ve hız ölçütleri boş bırakıldı. ${paste}`;
  return "";
}

async function analyzeRaces(races, onProgress, snapshot = analysisSnapshot) {
  const results = [];
  // Ayrıştırma, v309 indeksi ve ilk koşu tek karede birikince telefonda ~2 sn kilit oluşuyordu (v372).
  await nextPaintSlice();
  v309Index();
  await nextPaintSlice();
  for (let index = 0; index < races.length; index += 1) {
    results.push(scoreRace(races[index], { snapshot }));
    onProgress?.(index + 1, races.length);
    // v331 — koşu başına bir kez çalışan 10.000 çekilişli v309 simülasyonundan sonra kilidi
    // bırak: her koşu ayrı karede işlenir ve ilerleme çubuğu güncellenir.
    await nextPaintSlice();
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
  // Ülke ağırlığı uyarısı eski puan zincirinindir; olasılık motorunun yerli ve yabancı modeli ayrıdır.
  const riskFlags = reasoning.riskFlags.filter((risk) => !isPriced([horse]) || !/ayrı model ağırlığı yok/.test(risk));
  const risks = riskFlags.length
    ? `<ul>${riskFlags.map((risk) => `<li>${escapeHtml(risk)}</li>`).join("")}</ul>`
    : "<p>Bu karşılaştırmada belirgin bir veri uyarısı yok.</p>";
  const { stabilityScore } = reasoningMeta(horse);
  const coupledNote = horse.isCoupled ? " Eküri sıralaması grup olasılığını toplar; gerekçe en güçlü üyeye aittir." : "";
  const evidence = Array.isArray(reasoning.evidence) && reasoning.evidence.length
    ? `<ul>${reasoning.evidence.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
    : "<p>Pedigri, idman veya sıklet için doğrulanmış sinyal yok; bu alanlarda neden-sonuç iddiası üretilmedi.</p>";
  const bd = horse.breakdown;
  const fmt = (value) => Number.isFinite(Number(value)) && value !== null ? Number(value).toFixed(1) : "—";
  const breakdownNote = bd ? `<p><strong>Skor dökümü:</strong> AGF ${fmt(bd.agf)} · HP ${fmt(bd.hp)} · Form ${fmt(bd.form)} · Orijin/Pist ${fmt(bd.originTrack)} · Toplam ${fmt(bd.total)}</p>` : "";
  const proxy = horse.tempoProxy;
  const proxyLabel = proxy ? `geçmiş derecelerin dağılımı ${proxy.label}${proxy.label === "dağınık" ? " · geniş kurgu önerilir" : ""}` : "Veri yok (en az 3 atın geçmiş derecesi gerekir)";
  // Ölçüt puanının kendi olasılık cümlesi, sırayı kuran kalibre olasılığın yanında ikinci bir sayı olurdu.
  const summary = isPriced([horse])
    ? `Kazanma olasılığı ${window.RaceStrategySummary.percent(window.RaceValueLadder.chanceOf(horse))}, AGF payı ${window.RaceStrategySummary.percent(window.RaceValueLadder.marketOf(horse))}. ${String(reasoning.summary).split("Birincilik olasılığı,")[0].trim()}`
    : reasoning.summary;
  return `<p>${escapeHtml(summary)}${coupledNote}</p>${breakdownNote}<p><strong>Tempo:</strong> ${proxyLabel}. <strong>Ağırlık modu:</strong> standart ağırlıklar.</p>${evidence}<p><strong>Olumlu:</strong> ${formatDrivers(reasoning.positiveDrivers)}<br><strong>Karşı sinyal:</strong> ${formatDrivers(reasoning.counterSignals)}</p><p><strong>Sıra dayanıklılığı:</strong> %${stabilityScore} · temel ağırlıklarla sıra ${reasoning.baseRank}; piyasa sinyali çıkarılınca sıra ${reasoning.withoutMarketRank}. Bu değer senaryo sırası uyumunu veri kapsamıyla birlikte sınırlar; tek başına kazanma olasılığı veya kesin oran değildir.</p>${risks}`;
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
// v332 — TEMBEL GÖVDE: kapalı <details> bloklarının ağır içeriği (robot dökümü, kupon
// gerekçesi) artık ekrana gelirken DOM'a yazılmaz. Kullanıcı bloğu ilk kez açtığında tek
// seferde basılır, ardından önbellek girdisi silinir. Böylece kart çizimi sırasında kurulan
// düğüm sayısı düşer (mobilde insert/layout süresi kısalır) ve kapanışta bellek kalmaz.
// Kapsam ayrıdır: kupon çizimi analiz panelinin bekleyen gövdelerini geçersiz kılmaz.
const lazyBodyCaches = { analysis: new Map(), coupon: new Map() };
const lazyBodySequences = { analysis: 0, coupon: 0 };
function lazyBodySlot(markup, scope = "analysis") {
  if (!markup) return "";
  const cache = lazyBodyCaches[scope] || lazyBodyCaches.analysis;
  const key = `${scope === "coupon" ? "lc" : "la"}${lazyBodySequences[scope]++}`;
  cache.set(key, markup);
  return `<div data-lazy-body="${key}"></div>`;
}
function fillLazyBody(slot) {
  if (!slot || slot.dataset.lazyFilled === "1") return;
  const key = slot.getAttribute("data-lazy-body");
  const cache = String(key).startsWith("lc") ? lazyBodyCaches.coupon : lazyBodyCaches.analysis;
  const markup = cache.get(key);
  if (markup === undefined) return;
  slot.innerHTML = markup;
  slot.dataset.lazyFilled = "1";
  cache.delete(key);
}
function fillLazyBodiesIn(details) {
  if (!details || details.tagName !== "DETAILS" || !details.open) return;
  details.querySelectorAll("[data-lazy-body]").forEach(fillLazyBody);
}
function resetLazyBodies(scope) {
  const scopes = scope ? [scope] : Object.keys(lazyBodyCaches);
  scopes.forEach((name) => {
    if (!lazyBodyCaches[name]) return;
    lazyBodyCaches[name].clear();
    lazyBodySequences[name] = 0;
  });
}
document.addEventListener("toggle", (event) => fillLazyBodiesIn(event.target), true);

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
  const steps = movement.steps ? ` · ${movement.steps} basamak` : "";
  const place = Number(movement.lastPlace) > 0 ? ` · son koşusunda ${Number(movement.lastPlace)}.` : "";
  return `${direction}: ${movement.fromType} → ${movement.toType}${steps}${place} (${movement.date})`;
}
function formatLatestRaceTime(recentTime) {
  if (!recentTime?.finishTime) return "En yakın doğrulanmış derece yok";
  const distance = finiteOrNull(recentTime.distance) !== null ? `${Number(recentTime.distance)} m` : "mesafe bilinmiyor";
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
  const live = horse.liveAnalysis || null;
  const hasLive = Boolean(live && [live.dosageDistanceFit, live.workoutFit, live.workoutSpeed].some((value) => numeric(value)));
  const hasPair = Boolean(horse.jockeyPair && !horse.jockeyPair.firstTime && Number(horse.jockeyPair.starts) > 0);
  if (!starts.length && !rivals.length && !horse.classMovement && !potential && !hasDna && !hasLive && !hasPair) return "";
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
  const classNote = window.RaceClassHierarchy?.describe(horse.classMovement);
  if (classNote) tactical.push(`${classNote.text.charAt(0).toLocaleUpperCase("tr-TR")}${classNote.text.slice(1)}.`);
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
  const profileMarkup = profileBits.length ? `<p><strong>Uyum profili:</strong> ${profileBits.join(" · ")}. Pist/geçmiş mesafe/derece yalnızca doğrulanmış geçmişten; dosaj mesafe ise pedigree DI/CD tahmininden gelir.</p>` : "";
  const extremeStayer = hasDna && (Number(dna.di) === 0 || Number(dna.cd) <= -0.75);
  const dnaBits = hasDna ? [
    dna.cdClass ? `CD sınıfı ${escapeHtml(dna.cdClass)}` : "",
    numeric(dna.di) ? `DI ${Number(dna.di).toFixed(2)}` : "",
    numeric(dna.cd) ? `CD ${Number(dna.cd).toFixed(2)}` : "",
    numeric(dna.dp) ? `DP ${Math.round(Number(dna.dp))}` : "",
    numeric(dna.idealDistance) ? `AT İDEALİ ${Math.round(Number(dna.idealDistance))} m` : "",
    numeric(dna.distanceSuitability) ? `pedigree mesafe uyumu %${Number(dna.distanceSuitability).toFixed(1)}` : "",
    numeric(dna.surfaceDistanceAdjustment) && Number(dna.surfaceDistanceAdjustment) > 0 ? `sentetik/ağır çim düzeltmesi +${Math.round(Number(dna.surfaceDistanceAdjustment))} m` : "",
    numeric(dna.dataCoverage) ? `veri kapsamı %${Math.round(Number(dna.dataCoverage))}` : "",
    dna.componentCoverage ? `bileşen ${escapeHtml(String(dna.componentCoverage))}` : "",
    dna.lowConfidence ? "düşük güven" : ""
  ].filter(Boolean) : [];
  const dnaLabel = dna?.matched ? (dna.staminaOnly ? "Dayanıklılık profili" : extremeStayer ? "Aşırı stayer profili" : "Dosaj / mesafe profili") : "Tahmini dosaj profili";
  const dnaNote = !dna?.matched
    ? "Chef-de-Race kaydı yok; baba/kısrak babası adı doğrulanmış listeyle eşleşmedi. Bu at için mesafe yorumu yapılmamalı."
    : dna.staminaOnly
      ? "Sadece S/P puanı var; profil 2000–2400 m dayanıklılık sınıfına eşlendi. DI/CD sayısal olarak 0 / -1 görünse de AT İDEALİ hesaplanır."
      : extremeStayer
        ? "Aşırı stayer profili; kısa mesafede uygunluk düşük."
        : "Bu profil baba/kısrak babası DI/CD puanlarından türetilir; kesin sonuç değildir.";
  const dnaMarkup = hasDna ? `<p><strong>${dnaLabel}:</strong> ${dnaBits.join(" · ") || "kayıt sınırlı"}. ${dna.source ? `Kaynak: ${escapeHtml(dna.source)}. ` : ""}${dnaNote}</p>` : "";
  const liveBits = live ? [
    numeric(live.dosageDistanceFit) ? `dosaj ${Number(live.dosageDistanceFit).toFixed(1)}` : "",
    numeric(live.workoutFit) ? `idman ${Number(live.workoutFit).toFixed(0)}` : "",
    numeric(live.workoutSpeed) ? `hız ${Number(live.workoutSpeed).toFixed(0)}` : "",
    numeric(live.inbreedingF) && Number(live.inbreedingF) > 0 ? `akraba F ${Number(live.inbreedingF).toFixed(4)}` : ""
  ].filter(Boolean) : [];
  const liveMarkup = liveBits.length ? `<p><strong>Canlı birleşim (tanılama):</strong> ${liveBits.join(" · ")}. Skora giren ağırlıklar değişmez; bu satır yalnızca pedigree + idman + hız alanlarının aynı at nesnesinde birleştiğini gösterir.</p>` : "";
  if (hasPair) summaryBits.push(`jokey-at ${horse.jockeyPair.starts}/${horse.jockeyPair.wins}`);
  return `<details class="horse-reasoning horse-strategy"><summary>At geçmişi / strateji · ${escapeHtml(summaryBits.join(" · ") || "doğrulanmış kayıt")}</summary><div class="horse-reasoning-body horse-strategy-body">${profileMarkup}${jockeyPairDetailMarkup(horse)}${dnaMarkup}${liveMarkup}${horse.classMovement ? `<p><strong>Sınıf:</strong> ${escapeHtml(formatClassMovement(horse.classMovement))}</p>` : ""}${potentialMarkup}${startMarkup ? `<p><strong>Son doğrulanmış startlar</strong></p><ul>${startMarkup}</ul>` : ""}${rivalMarkup ? `<p><strong>Bugünkü rakiplerle geçmiş</strong></p><ul>${rivalMarkup}</ul>` : "<p>Bugünkü rakiplerle doğrulanmış geçmiş karşılaşma yok.</p>"}${tacticalMarkup}<p>Geçmiş kayıtlar yalnızca doğrulanmış arşivden gelir; puan etkisi sınırlıdır ve kesin sonuç tahmini değildir.</p></div></details>`;
}
function startExperienceBadge(horse) {
  const experience = window.RaceStartExperience?.horseExperience?.(horse);
  if (!experience) return "";
  // Career starts come from the "Son 6 Y." digit count: fewer than six digits means the horse has
  // run exactly that many races, so the first three career races have no past form to score.
  const low = experience.low ? " low" : "";
  const note = experience.low ? " · az startlı, form yok" : "";
  return `<small class="horse-experience${low}" title="Son 6 sütunundaki start sayısı; 2 start ve altı 1.-3. yarışıdır">${escapeHtml(experience.label)}${note}</small>`;
}
function maidenProtectionBadge(horse) {
  const protection = horse?.protection;
  if (!protection || !Array.isArray(protection.applied) || !protection.applied.length) return "";
  const labels = [];
  if (protection.label) labels.push(protection.label);
  if (protection.neutralBase) labels.push(`nötr taban ${protection.neutralBase}`);
  if (protection.kgsRelief) labels.push(`uzun ara hafifletme +${protection.kgsRelief}`);
  if (protection.eliteBonus) labels.push(`elit eküri +${protection.eliteBonus}`);
  if (protection.damLineBonus) labels.push(`anne hattı +${protection.damLineBonus}`);
  if (protection.maidenChaosPriority) labels.push("maiden kaos önceliği");
  if (!labels.length) return "";
  return `<small class="maiden-protection-badge" title="Koruyucu katsayı: çekirdek ağırlıklar değişmez">${labels.map(escapeHtml).join(" · ")}</small>`;
}
function maidenProtectionMarkup(ranked) {
  const info = (Array.isArray(ranked) ? ranked : []).find((horse) => horse?.maidenProtection)?.maidenProtection;
  if (!info || !Array.isArray(info.labels) || !info.labels.length) return "";
  const flagged = (Array.isArray(ranked) ? ranked : [])
    .filter((horse) => horse?.protection?.label)
    .slice(0, 4)
    .map((horse) => `#${Number.isSafeInteger(horse.number) && horse.number > 0 ? horse.number : "?"} ${escapeHtml(horse.name || "isimsiz at")}`);
  return `<p class="hint maiden-protection"><strong>Koruma katsayısı:</strong> ${info.labels.map(escapeHtml).join(" · ")}${flagged.length ? ` — ${flagged.join(" · ")}` : ""}. Çekirdek puanlama ağırlıkları ve 6/6 matematiği değişmez.</p>`;
}
function edgeProtectionBadge(horse) {
  const info = horse?.edgeProtection;
  if (!info || !Array.isArray(info.applied) || !info.applied.length) return "";
  const labels = [];
  if (info.foreignMode) labels.push("Gny modu");
  if (info.marketFloor) labels.push(`Gny tabanı ${info.marketFloor}`);
  if (info.combinedAgf) labels.push(`eküri AGF %${info.combinedAgf} +${info.ekuriBonus}`);
  if (info.winHabitBonus) labels.push(`${info.winHabitWins} galibiyet +${info.winHabitBonus}`);
  if (info.pedigreeBonus) labels.push(`pedigri +${info.pedigreeBonus}`);
  if (info.restFitRelief) labels.push(`dinlenme hafifletme +${info.restFitRelief}`);
  if (!labels.length) return "";
  return `<small class="edge-protection-badge" title="Kenar koruması: çekirdek ağırlıklar değişmez">${labels.map(escapeHtml).join(" · ")}</small>`;
}
// v290 motor rozetleri: kısa, sade etiketler (Değer Bonusu / Sahte Favori / Yüksek Tempo).
function v290Badge(horse) {
  const badges = window.RaceV290Orchestrator?.signalBadges?.(horse)
    || window.RaceV290Locks?.signalBadges?.(horse)
    || [];
  if (!badges.length) return "";
  return `<span class="v290-badges" title="v290 motor sinyali (yalnız gösterim; puana girmez)">${badges.map((badge) => `<span class="v290-badge ${badge.tone === "warn" ? "warn" : "good"}">${escapeHtml(badge.label)}</span>`).join("")}</span>`;
}
// v301 rozeti: yapıştırılan idman hız endeksi (gösterim).
function v301Badge(horse) {
  const badges = [
    window.RaceWorkoutBulletin?.signalBadge?.(horse)
  ].filter(Boolean);
  if (!badges.length) return "";
  return `<span class="v290-badges" title="v302 idman sinyali (puanlamaya zaten yansıdı)">${badges.map((badge) => `<span class="v290-badge ${badge.tone === "warn" ? "warn" : "good"}" title="${escapeHtml(badge.title || "")}">${escapeHtml(badge.label)}</span>`).join("")}</span>`;
}
// v322.0 — Mesafe ve kilo takip mikro-robotu rozeti: önceki arşiv yarışına göre ±kg / ±m
// değişimi ve birleşik yük/rahatlama durumu. Yalnız gösterim; puanlama ve kupon değişmez.
function distanceWeightBadge(horse) {
  const info = horse?.distanceWeight;
  if (!info || !info.badge) return "";
  const tone = info.effect?.tone === "warn" ? "warn" : info.effect?.tone === "good" ? "good" : "";
  return `<span class="intel-badge ${tone}" data-distance-weight="${escapeHtml(info.status || "")}" title="${escapeHtml(info.detail || info.badge)}">${escapeHtml(info.badge)}</span>`;
}
function transitionFormBadges(horse) {
  const badges = Array.isArray(horse?.transitionForm?.badges) ? horse.transitionForm.badges : [];
  return badges.map((badge) => `<span class="intel-badge" data-transition-form="${escapeHtml(badge.key)}" title="${escapeHtml(`${badge.detail} Bilgi amaçlıdır; puana girmez.`)}">${escapeHtml(badge.label)}</span>`).join("");
}
// v324.0 — R19/R20/R21 uzman mikro-robot etiketleri. Yalnız v324 sinyalleri gösterilir
// (diğer robotların iç etiketleri kalabalık yapmasın); en fazla 3 rozet.
const MESH_V324_LABELS = new Set([
  'SERT_GRUPTAN_GELİYOR', '1. DERECE BANKO ADAYI', 'SINIF_ATLAMA_TUZAĞI',
  'YANILTICI_FORM', 'KİLO_AVANTAJI',
  'AGF_YÜKSELİŞİ', 'TAKI_DEĞİŞİKLİĞİ', 'HEDEF_YARIŞ', 'EKÜRİ_HEDEF_AT',
  'SIK_KOŞU_YIPRANMASI', 'DİNÇ_SINIF_ATI', 'UZUN_ARA_180',
  'İÇ_KULVAR_AVANTAJI', 'DIŞ_KULVAR_CEZASI', 'DIŞ_START_DS',
  'JOKEY_FAZLA_KİLOSU', 'SATILIK_AT',
  'TEMPO_AVANTAJI', 'BEYAZ_BAYRAK_AYNA', 'HAFİF_KİLO_TEHDİDİ', 'ORTA_SÜRPRİZ_KORUMA',
  'GALOP_POZİTİF', 'ORİJİN_UYUMLU', 'KIRILGAN_FAVORİ'
]);
const MESH_V324_WARN = new Set(['SINIF_ATLAMA_TUZAĞI', 'SIK_KOŞU_YIPRANMASI', 'UZUN_ARA_180', 'DIŞ_KULVAR_CEZASI', 'DIŞ_START_DS', 'JOKEY_FAZLA_KİLOSU', 'SATILIK_AT', 'KIRILGAN_FAVORİ']);
function meshSignalBadges(horse) {
  const labels = (Array.isArray(horse?.botLabels) ? horse.botLabels : [])
    .filter((label, index, list) => (MESH_V324_LABELS.has(label) || label.startsWith('KIRILGAN_FAVORİ')) && list.indexOf(label) === index)
    .slice(0, 3);
  if (!labels.length) return "";
  return `<span class="v290-badges" data-mesh-v324="1" title="Uzman mikro-robot sinyali (R19-R26)">${labels.map((label) => `<span class="v290-badge ${MESH_V324_WARN.has(label) ? 'warn' : 'good'}">${escapeHtml(label)}</span>`).join("")}</span>`;
}
// Kuponun tek at kuralının aynısı: sıra lideri aynı zamanda AGF lideriyse ve payı eşiği geçiyorsa.
function singleRuleOf(race, ranked) {
  const threshold = isForeignCardRace(race) ? window.RaceForeignEngine.DOMINANT_AGF_MIN : window.RaceLiveChain.SINGLE_MIN_SHARE;
  const share = window.RaceLiveChain.marketShareOf(ranked);
  const trap = ranked?.[0]?.overbetRisk?.preventSingle === true;
  const allowed = share !== null && share >= threshold && !trap;
  const reason = share === null
    ? "sıra lideri AGF lideri değil veya AGF yayınlanmamış"
    : trap ? "favorinin oranı AGF'siyle çelişiyor (tuzak favori)" : `lider AGF payı %${share.toFixed(1)}, eşik %${threshold}`;
  return { allowed, reason };
}
function raceTypeLockMarkup(race, ranked) {
  const rule = window.RaceErrorBoundary?.guard("singleRule", () => ({ ...singleRuleOf(race, ranked), type: window.RaceTypeLock.classify(race) }), null) || null;
  if (!rule) return "";
  return `<p class="hint intel-line" data-race-type-lock="${escapeHtml(rule.type.key)}"><strong>Tek at kuralı:</strong> <span class="intel-badge ${rule.allowed ? "good" : "warn"}">${rule.allowed ? "Tek at adayı" : "En az 2 at"}</span> ${rule.type.known ? `${escapeHtml(rule.type.label)} · ` : ""}${escapeHtml(rule.reason)}.${rule.allowed && !isForeignCardRace(race) ? " Kuponun en dağınık iki ayağına denk gelirse yine tek yazılmaz." : ""}</p>`;
}
function edgeProtectionMarkup(ranked) {
  const horses = Array.isArray(ranked) ? ranked : [];
  // Sıralama piyasa sırasına çevrildiğinde dizi düzeyindeki özet kaybolur; bu yüzden özet
  // at bazındaki `edgeProtection` kayıtlarından yeniden kurulur.
  const infos = horses.map((horse) => horse?.edgeProtection).filter(Boolean);
  if (!infos.length) return "";
  const count = (predicate) => infos.filter(predicate).length;
  const labels = [];
  const thinData = infos.some((info) => info.thinData);
  if (thinData) labels.push("Veri eksik modu: HP/derece/idman kapalı; puan AGF + Ganyan + Son 6 + jokey/antrenör ağırlıklı");
  else if (infos.some((info) => info.foreignMode)) labels.push("Yabancı yarış puanlama modu: HP, derece ve galop ağırlıkları kapalı; puan Erken Bahis (Gny), AGF, kilo ve Son 6'ya dağıtıldı");
  const anchored = count((info) => info.anchoredAgf || info.marketFloor);
  if (anchored) labels.push(`${anchored} AGF favorisi model sıralamasının ilk basamaklarına çekildi (veri eksikliği elemesi engellendi)`);
  const ekuri = count((info) => info.ekuriBonus);
  if (ekuri) labels.push(`${ekuri} ata birleşik eküri AGF gücü eklendi`);
  const habit = count((info) => info.winHabitBonus);
  if (habit) labels.push(`${habit} at kazanma alışkanlığı bonusu aldı`);
  const maiden = count((info) => info.pedigreeBonus || info.restFitRelief);
  if (maiden) labels.push(`${maiden} tay pedigri/dinlenme koruması uygulandı`);
  if (!labels.length) return "";
  return `<p class="hint edge-protection"><strong>Kenar koruması:</strong> ${labels.map(escapeHtml).join(" · ")}. Çekirdek puanlama ağırlıkları ve 6/6 matematiği değişmez.</p>`;
}
function startRiskMarkup(ranked) {
  const summary = window.RaceStartExperience?.summarizeHorses?.(ranked.map((unit, index) => ({
    number: unit.number, name: unit.name, form: unit.form, agf: unit.agf, rank: index + 1
  })));
  if (!summary?.available || (!summary.totalLow && !summary.unknown)) return "";
  const names = summary.low.slice(0, 4)
    .map((entry) => `#${Number.isSafeInteger(entry.number) && entry.number > 0 ? entry.number : "?"} ${escapeHtml(entry.name || "isimsiz at")} (${escapeHtml(entry.label)}${entry.agf !== null ? `, AGF %${entry.agf}` : ""})`)
    .join(" · ");
  const unknownNames = summary.unknownHorses?.length
    ? ` (${summary.unknownHorses.slice(0, 3).map((entry) => `#${Number.isSafeInteger(entry.number) && entry.number > 0 ? entry.number : "?"} ${escapeHtml(entry.name || "isimsiz at")}`).join(", ")})`
    : "";
  const unknown = summary.unknown ? ` · form bilgisi yok: ${summary.unknown} at${unknownNames}` : "";
  return `<p class="hint start-risk">Az startlı at (2 start ve altı, yani 1.-3. yarışı): <strong>${summary.totalLow}</strong>${unknown}${names ? ` — ${names}` : ""}. Geçmiş formu olmadığı için bu atlar sürprize açık; ${escapeHtml(window.RaceStartExperience.EVIDENCE_NOTE)}</p>`;
}
function intelligenceNumber(value) {
  return value === null || value === undefined || value === "" ? null : Number(value);
}
function intelligenceHorseNumber(value) {
  const number = Number(value?.horseNumber ?? value?.number ?? value?.no);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}
function intelligenceMarkup(race, ranked) {
  if (!window.RaceIntel || !race) return "";
  try {
    const intel = window.RaceIntel.analyzeRace(race, {
      ranked,
      hasFormColumn: /son\s*6/i.test(lastAnalyzedBulletin || ""),
      archive: syncedRaceHistoryRows,
      pedigreeIndex: pedigreeHistoryArchive,
      fieldSize: Array.isArray(race.horses) ? race.horses.length : 0,
      date: race.date,
      distance: race.distance,
      surface: race.surface,
      text: lastAnalyzedBulletin || "",
      allRaces: lastParsedRaces
    });
    const lines = [];
    const lowAll = intel.lowStarts || [];
    const low = lowAll.slice(0, 4);
    const lowMore = lowAll.length > low.length ? ` · +${lowAll.length - low.length} at daha` : "";
    if (low.length) {
      lines.push(`<p class="hint intel-line"><strong>İlk start / az yarışlı (Rozet / Kupon Sinyali):</strong> ${low.map((entry) => {
        const score = entry.fallback?.score === null || entry.fallback?.score === undefined ? null : Number(entry.fallback.score);
        const coverage = Number(entry.fallback?.coverage) || 0;
        const sources = (entry.fallback?.components || []).slice(0, 3).map((component) => escapeHtml(component.label)).join(", ");
        const scoreText = Number.isFinite(score) ? ` · rozet/kupon sinyali ${score.toFixed(1)} (kapsam %${coverage}${sources ? `: ${sources}` : ""})` : " · rozet/kupon sinyali için yeterli veri yok";
        return `#${intelligenceHorseNumber(entry) ?? "?"} ${escapeHtml(entry.name || "isimsiz at")} <span class="intel-badge">${escapeHtml(entry.label)}</span>${scoreText}`;
      }).join(" · ")}${lowMore}. <span class="muted">Bu bir rozet/kupon sinyalidir; yalnızca mevcut orijin, idman, jokey/ekip ve kulvar verisinden üretilir. Çekirdek puana katkısı ayrı ve sınırlıdır.</span></p>`);
    }
    if (intel.surprise?.length) {
      lines.push(`<p class="hint intel-line"><strong>Sürpriz adayı (Rozet / Kupon Sinyali):</strong> ${intel.surprise.map((entry) => {
        const agf = entry.agf === null ? "AGF yok" : `AGF %${entry.agf}`;
        return `#${entry.number ?? "?"} ${escapeHtml(entry.name)} (${agf}) — ${entry.reasons.map((reason) => escapeHtml(reason.label) + (reason.detail ? `: ${escapeHtml(reason.detail)}` : "")).join(", ")} · güç ${entry.strength}/100 · katsayı ${entry.coefficient}`;
      }).join(" · ")}</p>`);
    }
    if (intel.coupling?.length) {
      lines.push(`<p class="hint intel-line"><strong>Gizli eküri:</strong> ${intel.coupling.slice(0, 3).map((group) => `${escapeHtml(group.label)} → ${group.horses.map((horse) => `#${horse.number ?? "?"}`).join(", ")}`).join(" · ")}</p>`);
    }
    if (intel.siblings?.pairs?.length) {
      lines.push(`<p class="hint intel-line"><strong>Kardeşlik (Rozet / Kupon Sinyali):</strong> ${intel.siblings.pairs.slice(0, 4).map((pair) => `#${pair.number ?? "?"} ${escapeHtml(pair.name)} ${pair.type === "full" ? "öz kardeş" : "yarı kardeş"} → ${pair.siblings.map((sibling) => `#${sibling.number ?? "?"} ${escapeHtml(sibling.name)}${sibling.raceNo ? ` (${sibling.raceNo}. koşu)` : ""}`).join(", ")}`).join(" · ")}</p>`);
    }
    const drawNotes = (intel.draws || []).filter((entry) => entry.note).slice(0, 4);
    if (drawNotes.length) {
      lines.push(`<p class="hint intel-line"><strong>Kulvar:</strong> ${drawNotes.map((entry) => `#${entry.number ?? "?"} ${escapeHtml(entry.note)}`).join(" · ")}</p>`);
    }
    const weightDraw = intel.drawWeight;
    const weightBadges = (weightDraw?.horses || []).filter((entry) => entry.badges?.length).slice(0, 4);
    if (weightBadges.length) {
      const fieldNote = weightDraw?.fieldAverage !== null && weightDraw?.fieldAverage !== undefined
        ? ` (saha ort. ${Number(weightDraw.fieldAverage).toFixed(1)} kg · ${weightDraw.distance || "?"} m çarpan ${weightDraw.distanceFactor})`
        : "";
      lines.push(`<p class="hint intel-line"><strong>Kulvar + kilo (Rozet / Kupon Sinyali):</strong> ${weightBadges.map((entry) => `#${entry.number ?? "?"} ${escapeHtml(entry.name)} ${entry.badges.map((badge) => `<span class="intel-badge ${badge.tone === "warn" ? "warn" : "good"}">${escapeHtml(badge.label)}</span>`).join(" ")}`).join(" · ")}${fieldNote}</p>`);
    }
    const foreign = intel.foreign;
    if (foreign?.claiming?.isClaiming) {
      const prize = foreign.claiming.prize || {};
      const prizeText = finiteOrNull(prize.amount) !== null
        ? ` · ikramiye ${Number(prize.amount).toLocaleString("tr-TR")} ${prize.currency || ""}`.trim()
        : "";
      lines.push(`<p class="hint intel-line"><strong>Satış koşusu:</strong> sınıf düşüşü sinyali${escapeHtml(prizeText)}. <span class="intel-badge warn">Tek/banko önerilmez</span> — satış koşuları sürprize açıktır, kapsamı koruyun.</p>`);
    }
    const foreignSignals = (foreign?.signals || []).flatMap((entry) => (entry.signals || []).map((signal) => ({ entry, signal }))).slice(0, 5);
    if (foreignSignals.length) {
      lines.push(`<p class="hint intel-line"><strong>Yabancı yarış sinyali (Rozet / Kupon Sinyali):</strong> ${foreignSignals.map(({ entry, signal }) => `#${entry.number ?? "?"} ${escapeHtml(entry.name)} <span class="intel-badge ${signal.points < 0 ? "warn" : "good"}">${escapeHtml(signal.label)}</span>${signal.note ? ` (${escapeHtml(signal.note)})` : ""}`).join(" · ")}</p>`);
    }
    if (foreign?.maidenClaiming?.isMaidenClaiming) {
      lines.push(`<p class="hint intel-line"><strong>Maiden satış koşusu:</strong> ${escapeHtml(foreign.maidenClaiming.label)}. <span class="intel-badge warn">Tek/banko önerilmez</span> — çifte kaos ayağı, kapsamı koruyun.</p>`);
    }
    const overbets = foreign?.overbets || [];
    if (overbets.length) {
      lines.push(`<p class="hint intel-line"><strong>Sahte favori / overbet:</strong> ${overbets.slice(0, 4).map((entry) => `#${entry.number ?? "?"} ${escapeHtml(entry.name)} <span class="intel-badge warn">${escapeHtml(entry.risk?.label || entry.risk?.risk || "")}</span>${entry.risk?.note ? ` (${escapeHtml(entry.risk.note)})` : ""}`).join(" · ")}</p>`);
    }
    const longBreaks = foreign?.longBreaks || [];
    const freshReturns = foreign?.freshReturns || [];
    if (longBreaks.length || freshReturns.length) {
      const longText = longBreaks.slice(0, 3).map((entry) => `#${entry.number ?? "?"} ${escapeHtml(entry.name)} <span class="intel-badge warn">Uzun Ara Riski</span>`).join(" · ");
      const freshText = freshReturns.slice(0, 3).map((entry) => `#${entry.number ?? "?"} ${escapeHtml(entry.name)} <span class="intel-badge good">Hazır Dönüş</span>`).join(" · ");
      lines.push(`<p class="hint intel-line"><strong>Taze dönüş:</strong> ${[longText, freshText].filter(Boolean).join(" · ")}</p>`);
    }
    const jumpCandidates = foreign?.jumpCandidates || [];
    if (jumpCandidates.length) {
      lines.push(`<p class="hint intel-line"><strong>Gelişim / sıçrama adayı:</strong> ${jumpCandidates.slice(0, 4).map((entry) => `#${entry.number ?? "?"} ${escapeHtml(entry.name)}${entry.signal?.note ? ` (${escapeHtml(entry.signal.note)})` : ""}`).join(" · ")}</p>`);
    }
    const jockeyChoices = foreign?.jockeyChoices || [];
    if (jockeyChoices.length) {
      lines.push(`<p class="hint intel-line"><strong>Jokey / ahır tercihi:</strong> ${jockeyChoices.slice(0, 3).map((choice) => `#${intelligenceHorseNumber(choice.horse) ?? "?"} ${escapeHtml(choice.horse?.name || "")} (${escapeHtml(choice.note || "")})`).join(" · ")}</p>`);
    }
    const domestic = intel.domestic;
    if (domestic?.isDomestic) {
      const type = domestic.raceType || {};
      const badges = [];
      if (domestic.chaos) badges.push('<span class="intel-badge warn">Kaos / Yayma Ayağı</span>');
      if (domestic.bankoCandidates?.length) {
        badges.push(`<span class="intel-badge good">Banko adayı: ${domestic.bankoCandidates.map((entry) => `#${entry.number ?? "?"} ${escapeHtml(entry.name)}`).join(", ")}</span>`);
      } else if (!domestic.chaos && type.allowSingle) {
        badges.push('<span class="intel-badge">Tek adayı olabilir</span>');
      }
      const breed = domestic.breed?.label ? ` · ${escapeHtml(domestic.breed.label)}` : "";
      const track = domestic.track?.label ? ` · ${escapeHtml(domestic.track.label)}` : "";
      const wet = domestic.wetTrack ? ' · <span class="intel-badge warn">Islak pist</span>' : "";
      lines.push(`<p class="hint intel-line"><strong>Yerli koşu türü (Rozet / Kupon Sinyali):</strong> ${escapeHtml(type.label || "—")} — ${escapeHtml(type.note || "")}${breed}${track}${wet} ${badges.join(" ")}</p>`);
      const dynamics = (domestic.horses || []).filter((entry) => entry.signals?.length).slice(0, 4);
      if (dynamics.length) {
        lines.push(`<p class="hint intel-line"><strong>Yerli dinamik:</strong> ${dynamics.map((entry) => `#${entry.number ?? "?"} ${escapeHtml(entry.name)} ${entry.signals.map((signal) => `<span class="intel-badge ${signal.tone === "warn" ? "warn" : signal.tone === "good" ? "good" : ""}">${escapeHtml(signal.label)}</span>${signal.note ? ` (${escapeHtml(signal.note)})` : ""}`).join(" ")}`).join(" · ")}</p>`);
      }
      if (domestic.ekuriGroups?.length) {
        lines.push(`<p class="hint intel-line"><strong>Resmi eküri:</strong> ${domestic.ekuriGroups.map((group) => escapeHtml(group.note)).join(" · ")}</p>`);
      }
    }
    const lineage = (intel.bloodline || []).map((entry) => {
      const parts = [];
      if (Number.isFinite(intelligenceNumber(entry.sire?.score))) parts.push(`baba ${Number(entry.sire.score).toFixed(1)}`);
      if (Number.isFinite(intelligenceNumber(entry.dam?.score))) parts.push(`anne ${Number(entry.dam.score).toFixed(1)}`);
      if (Number.isFinite(intelligenceNumber(entry.damSire?.score))) parts.push(`kısrak babası ${Number(entry.damSire.score).toFixed(1)}`);
      if (!parts.length && Number.isFinite(intelligenceNumber(entry.combined))) parts.push(`genel ${Number(entry.combined).toFixed(1)}`);
      return parts.length ? { entry, parts } : null;
    }).filter(Boolean).slice(0, 3);
    if (lineage.length) {
      lines.push(`<p class="hint intel-line"><strong>Soy hattı (arşiv):</strong> ${lineage.map(({ entry, parts }) => `#${intelligenceHorseNumber(entry) ?? "?"} ${escapeHtml(entry.name)} — ${parts.join(" · ")}`).join(" · ")}</p>`);
    }
    if (!lines.length) return "";
    return `<details class="analysis-note intel-note" open><summary>Zeka istihbaratı · ${lines.length} not</summary>${lines.join("")}</details>`;
  } catch (error) {
    console.error("Race intelligence render failed:", error);
    return "";
  }
}
function jockeyPairBadge(horse) {
  const pair = horse?.jockeyPair;
  const starts = Number(pair?.starts) || 0;
  const wins = Number(pair?.wins) || 0;
  if (!pair || pair.firstTime || starts <= 0) {
    return `<span class="jokey-pair-badge first-time" title="Bu jokey bu atla geçmişte birlikte koşmadı; sinyal puanlamaya katılmaz">0/0 · İlk kez</span>`;
  }
  const rate = Math.round((Number(pair.winRate) || 0) * 100);
  const strength = ["strong", "good", "neutral"].includes(pair.strength) ? pair.strength : rate >= 50 ? "strong" : rate >= 40 ? "good" : "neutral";
  const bonus = pair.bonus ? ` <span class="jokey-pair-bonus">uyum bonusu</span>` : "";
  return `<span class="jokey-pair-badge ${strength}" title="${starts} birlikte start · ${wins} galibiyet · %${rate}${pair.bonus ? " · Jokey-At Uyum Bonusu" : ""}">${starts}/${wins} · %${rate}${bonus}</span>`;
}
function jockeyPairDetailMarkup(horse) {
  const pair = horse?.jockeyPair;
  if (!pair) return "";
  if (pair.firstTime) {
    return `<p><strong>Jokey-at uyumu:</strong> ${escapeHtml(pair.jockey || horse.jockey || "jokey yok")} ile doğrulanmış ortak start yok (0/0 · İlk kez). Bu sinyal skora katılmaz.</p>`;
  }
  const rate = Math.round((Number(pair.winRate) || 0) * 100);
  const bonus = pair.bonus ? ` Uyum bonusu uygulandı (+${Number(pair.bonus)} puan).` : "";
  return `<p><strong>Jokey-at uyumu:</strong> ${escapeHtml(pair.jockey || horse.jockey || "")} ile ${pair.starts} start · ${pair.wins} galibiyet · ${pair.seconds} ikincilik · ${pair.thirds} üçüncülük (%${rate}).${bonus}</p>`;
}
// Güven eşiğinin geçmiş isabeti sabit yazılmaz: o anda yüklü sonuçlardan (kişisel + arşiv) sayılır.
let leaderEvidenceCache = { size: -1, levels: {} };
function leaderConfidenceEvidence(level) {
  if (leaderEvidenceCache.size !== state.outcomes.length) {
    const levels = {};
    for (const outcome of state.outcomes) {
      if (!Array.isArray(outcome?.horses) || outcome.horses.length < 2) continue;
      const result = window.RaceScoring.leaderConfidence(outcome.horses);
      const bucket = levels[result.level] || (levels[result.level] = { races: 0, hits: 0 });
      bucket.races += 1;
      if (Number(result.leader?.number) === Number(outcome.winner)) bucket.hits += 1;
    }
    leaderEvidenceCache = { size: state.outcomes.length, levels };
  }
  const row = leaderEvidenceCache.levels[level];
  if (!row || row.races < 30) return "Bu eşik için yüklü arşivde yeterli sonuç yok; isabet oranı yazılmadı.";
  return `Yüklü arşivde bu eşikteki ${row.races} koşunun %${(row.hits / row.races * 100).toFixed(1)}'inde lider kazandı; garanti değildir.`;
}
// Koşudaki ölçütlerin gerçek durumu: çalışan, veri yokluğundan ağırlığını devreden, ağırlıksız.
function criteriaStatusMarkup(race, ranked) {
  const report = window.RaceErrorBoundary?.guard("criteriaReport", () => {
    const base = window.RaceScoring.BASE_WEIGHT_POINTS;
    const foreign = isForeignCardRace(race);
    const weights = foreign && window.RaceForeignEngine?.adjustedWeights
      ? window.RaceForeignEngine.adjustedWeights(base, { coverage: window.RaceCriteriaReport.coverageOf(ranked) })
      : base;
    const health = window.RaceAutonomousMesh?.health?.() || null;
    return { foreign, ...window.RaceCriteriaReport.summarize(ranked, { weights, labels: FEATURE_LABELS, bots: health ? { wired: health.wiredCount, total: health.bots } : null }) };
  }, null) || null;
  if (!report?.horses) return "";
  const list = (rows, text) => (rows.length ? rows.map((row) => `<li>${escapeHtml(row.label)} ${text(row)}</li>`).join("") : "<li>Yok</li>");
  const { pedigree, robots } = report;
  const anchorShare = Math.round((report.foreign ? window.RaceLiveChain.MARKET_ANCHOR.foreignWeight : window.RaceLiveChain.MARKET_ANCHOR.weight) * 100);
  const waitingRobots = window.RaceAutonomousMesh?.health?.().waiting?.length || 0;
  const priced = ranked.some((horse) => horse.winProbability > 0);
  const robotLine = robots.wired === null
    ? "Robot katmanı bu oturumda yüklenmedi; yalnız çekirdek puan kullanıldı."
    : `${robots.wired}/${robots.total} mikro robot bağlı; ${robots.touched} at robot sinyali aldı. ${robots.maxSide === null ? "Yabancı kartta ayrı yabancı motor çalışır." : `Bu koşuda en büyük toplam robot etkisi ${robots.maxSide.toFixed(1)} puan (tavan ±4).`}`;
  return `<details class="analysis-note" data-criteria-status="1"><summary>Analiz kriterleri · ${report.active.length} çalışıyor · ${report.missing.length} veri yok · ${report.diagnostic.length} ağırlıksız</summary>
    <p class="hint"><strong>Çalışan ölçütler (ölçüt puanına girer)</strong></p><ul class="commentary-notes">${list(report.active, (row) => `· ağırlık ${row.weight.toFixed(1)} · ${row.present}/${row.total} atta veri var`)}</ul>
    <p class="hint"><strong>Veri yok, ağırlığı çalışan ölçütlere devredildi${report.missing.length ? ` (toplam %${report.missingShare})` : ""}</strong></p><ul class="commentary-notes">${list(report.missing, (row) => `· ağırlık ${row.weight.toFixed(1)}`)}</ul>
    <p class="hint"><strong>Ağırlıksız: hesaplanır ve gösterilir, ana puana girmez</strong></p><ul class="commentary-notes">${list(report.diagnostic, (row) => `· ${row.present}/${row.total} atta veri var`)}</ul>
    <p class="hint"><strong>Orijin / DNA:</strong> ${pedigree.archive} atta arşiv soy hattı, ${pedigree.dosage} atta dozaj kaydı, ${pedigree.signals} atta soy sinyali var${pedigree.youngSire ? `; ${pedigree.youngSire} atın aygırı genç (arşivde 15'ten az yavru), aygır hattı ceza vermeden atlandı` : ""}. Orijin ana puana ağırlık olarak girmez; az koşmuş atlarda ve robot katmanında sınırlı ek puan verir.</p>
    <p class="hint"><strong>Robotlar:</strong> ${robotLine}${waitingRobots ? ` ${waitingRobots} robotun okuduğu veri bültenlerde gelmiyor; bunların etkisi yok.` : ""}</p>
    <p class="hint"><strong>${priced ? "Olasılık motoru" : "Piyasa çapası"}:</strong> ${priced ? "son sıra ve Model %, AGF payı ile 22 ölçütü birlikte okuyan LightGBM modelinden gelir; yukarıdaki ağırlıklı puan yalnız destek bilgisidir." : report.anchored ? `${report.anchored} atın son puanı %${anchorShare} AGF payı + %${100 - anchorShare} model puanından oluştu; bu koşuda en büyük etki ${report.maxAnchor.toFixed(1)} puan.` : "bu koşuda çalışmadı (AGF yayınlanmamış); son puan yalnız modelden gelir."}</p></details>`;
}
function analysisTableMarkup(ranked) {
  const leaderConfidence = window.RaceScoring.leaderConfidence(ranked);
  const confidenceNote = leaderConfidence.leader && !isPriced(ranked)
    ? `<p class="hint">Model lideri #${Number.isSafeInteger(leaderConfidence.leader.number) ? leaderConfidence.leader.number : "—"} ${escapeHtml(leaderConfidence.leader.name || "İsimsiz at")}: lider farkı ${leaderConfidence.gap.toFixed(1)} puan, bağımsız kapsam %${leaderConfidence.coverage} → <strong>${leaderConfidence.label}</strong>. ${leaderConfidence.level === "low" ? "Piyasa favorisi daha güvenli; geniş ayakta 3-4 at kapsamı düşünün." : leaderConfidenceEvidence(leaderConfidence.level)}</p>`
    : "";
  const featureNumber = (horse, key) => {
    const value = finiteOrNull(horse?.features?.[key]);
    return value === null ? "—" : value.toFixed(1);
  };
  const featureColumns = [
    { key: "form", label: "Form", value: (horse) => featureNumber(horse, "form") },
    { key: "market", label: "Piyasa", value: (horse) => featureNumber(horse, "market") },
    { key: "workoutFit", label: "Galop", value: (horse) => featureNumber(horse, "workoutFit") },
    { key: "speed", label: "Hız", value: (horse) => featureNumber(horse, "speed") },
    { key: "pedigree", label: "Pedigri kalitesi", value: (horse) => `${featureNumber(horse, "pedigree")} · ${escapeHtml(horse.pedigreeSource || "kaynak yok")}` },
    { key: "dosageDistanceFit", label: "Dosaj mesafe", value: (horse) => featureNumber(horse, "dosageDistanceFit") },
    { key: "rivalFit", label: "Rakip geçmişi", value: (horse) => featureNumber(horse, "rivalFit") },
    { key: "jockeyFit", label: "Jokey/antrenör performansı", value: (horse) => featureNumber(horse, "jockeyFit") },
    { key: "jockeyPairFit", label: "At-jokey uyumu", value: (horse) => featureNumber(horse, "jockeyPairFit") },
    { key: "distanceFit", label: "Geçmiş mesafe", value: (horse) => featureNumber(horse, "distanceFit") },
    { key: "weightFit", label: "Kilo", value: (horse) => featureNumber(horse, "weightFit") },
    { key: "groupFit", label: "Grup gücü", value: (horse) => featureNumber(horse, "groupFit") },
    { key: "classMovement", label: "Sınıf yönü", available: (horse) => Boolean(horse?.classMovement), value: (horse) => escapeHtml(horse?.classMovement?.direction || "—") },
    { key: "timeFit", label: "Derece uyumu", value: (horse) => featureNumber(horse, "timeFit") },
    { key: "tempo", label: "Tempo vekili", available: (horse) => Boolean(horse?.tempoProxy), value: (horse) => escapeHtml(horse?.tempoProxy?.label || "—") },
    { key: "idealDistance", label: "İdeal mesafe", available: (horse) => finiteOrNull(horse?.pedigreeDosage?.idealDistance) !== null, value: (horse) => { const meters = finiteOrNull(horse?.pedigreeDosage?.idealDistance); return meters === null ? "—" : `${Math.round(meters)} m`; } },
    { key: "componentCoverage", label: "Soy kapsamı", available: (horse) => Boolean(horse?.pedigreeDosage?.matched), value: (horse) => horse?.pedigreeDosage?.matched ? escapeHtml(String(horse.pedigreeDosage.componentCoverage || "0/5")) : "—" },
    { key: "weightExtra", label: "Fazla kilo", available: (horse) => finiteOrNull(horse?.weightExtra) !== null, value: (horse) => { const extra = finiteOrNull(horse?.weightExtra); return extra === null ? "—" : `+${extra.toFixed(1)} kg`; } },
    { key: "s20", label: "s20", available: (horse) => finiteOrNull(horse?.s20) !== null, value: (horse) => String(finiteOrNull(horse?.s20) ?? "—") },
    { key: "workoutTime", label: "İdman D.", available: (horse) => Boolean(String(horse?.workoutTime || "").trim()), value: (horse) => escapeHtml(String(horse.workoutTime || "—")) },
    { key: "bestTime", label: "En iyi D.", available: (horse) => Boolean(String(horse?.bestTime || "").trim()), value: (horse) => escapeHtml(String(horse.bestTime || "—")) },
    { key: "marketMovementFit", label: "Piyasa hareketi", value: (horse) => featureNumber(horse, "marketMovementFit") },
    { key: "starts", label: "Start (form)", available: (horse) => Boolean(window.RaceStartExperience?.actualStarts(horse?.form)?.known), value: (horse) => escapeHtml(window.RaceStartExperience?.horseExperience?.(horse)?.label || "—") },
    { key: "veri", label: "Veri", available: () => true, value: (horse) => `${Number(horse?.historicalStarts) || 0} start` }
  ];
  const visibleFeatures = featureColumns.filter((column) => ranked.some((horse) => column.available
    ? column.available(horse)
    : horse.features && horse.features[column.key] !== null && horse.features[column.key] !== undefined));
  // Ağırlığı 0 olan ölçütler tabloda teşhis için görünür ama model puanına katkı yapmaz;
  // başlık bunu söylemezse kullanıcı değeri "Model Puanı"nın bileşeni sanır.
  const weightPoints = window.RaceScoring?.BASE_WEIGHT_POINTS || {};
  const columnLabel = (column) => (Number(weightPoints[column.key]) === 0 ? `${column.label} · ağırlıksız` : column.label);
  const headers = ["Model Sırası", "At no", "At adı", "Jokey", "Jokey-At", "Model Puanı", "Model %", "İkili %", ...visibleFeatures.map(columnLabel), "HP", "AGF", "Oran", "Son 6"];
  const rawProbabilities = ranked.map((horse) => Number(horse.theoreticalProbability));
  // Olasılık motorunun çıktısı zaten kalibredir; keskinleştirme yalnız AGF'siz (eski puan zinciri) koşuda uygulanır.
  const priced = ranked.some((horse) => horse.winProbability > 0);
  const calibratedProbabilities = priced ? rawProbabilities : window.RaceProbabilityCalibration?.calibrate?.(rawProbabilities) || rawProbabilities;
  const secondPlaceProbabilities = window.RaceHarville?.secondPlace?.(calibratedProbabilities) || [];
  const rows = ranked.map((horse, index) => {
    const modelProbability = Number(calibratedProbabilities[index]);
    const secondProbability = Number(secondPlaceProbabilities[index]);
    const cells = [
      index + 1,
      Number.isSafeInteger(horse.number) && horse.number > 0 ? horse.number : "—",
      escapeHtml(horse.name),
      escapeHtml(horse.jockey || "—"),
      jockeyPairBadge(horse),
      horse.score.toFixed(1),
      Number.isFinite(modelProbability) ? `%${(modelProbability * 100).toFixed(1)}` : "—",
      Number.isFinite(secondProbability) ? `%${(secondProbability * 100).toFixed(1)}` : "—",
      ...visibleFeatures.map((column) => column.value(horse)),
      horse.hp === null ? "—" : horse.hp,
      horse.agf === null && !horseAgfValues(horse).length ? "—" : formatAgfPair(horse),
      horse.odds === null ? "—" : horse.odds,
      escapeHtml(horse.last6 || "—")
    ];
    return `<tr${index === 0 ? ' class="leader-row"' : ""}>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
  }).join("");
  const noVerifiedHistory = ranked.every((horse) => !Number(horse.historicalStarts));
  const historyNote = noVerifiedHistory
    ? `<p class="hint">Bu koşuda doğrulanmış arşiv geçmişi yok (Veri: 0). Bu bir ceza değildir: eksik özellikler ağırlık dışı bırakılır, kalan bülten + pedigree + idman sinyalleri yeniden normalize edilir; skor yalnızca mevcut kanıta göre hesaplanır.</p>`
    : "";
  return `${confidenceNote}${historyNote}<p class="hint">Bülten HP, form, AGF/oran verileri; varsa yalnızca yarış tarihinden önceki doğrulanmış arşivden pist, hava, jokey/antrenör geçmişi, jokey-at uyumu, mesafe, kilo, takı, rakip ve soy hattı sinyalleri birlikte değerlendirilir. Eksik eşleşmeler puanlanmaz; veri yoksa alan bilinmiyor kalır. ${priced ? "Model %, kalibre kazanma olasılığıdır (LightGBM + AGF); sıra, model puanı ve kupon bu olasılıktan gelir. Ölçüt sütunları destek bilgisidir." : "AGF yayınlanmadığı için olasılık motoru çalışmadı; sıra ölçüt puanından gelir ve Model % bu puandan türetilir."} İkili %, Harville formülüyle ikinci olma olasılığıdır ve yalnızca gösterimdir.</p><div class="analysis-table-wrap" role="region" aria-label="Atların detaylı analiz tablosu" tabindex="0"><table class="analysis-table"><thead><tr>${headers.map((label) => `<th scope="col">${label}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
}
function commentaryNotesMarkup(notes) {
  if (!Array.isArray(notes) || !notes.length) return "";
  return `<ul class="commentary-notes">${notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul>`;
}
function commentaryHorseListMarkup(horses) {
  if (!Array.isArray(horses) || !horses.length) return "";
  return `<ul class="commentary-horses">${horses.map((horse) => `<li class="commentary-horse"><strong>${horse.number ? `#${horse.number} ` : ""}${escapeHtml(horse.name)}<span class="commentary-role">${escapeHtml(horse.role)}</span></strong><p>${escapeHtml(horse.body || horse.comment)}</p></li>`).join("")}</ul>`;
}
// v303 — Koşu ve kupon yorumu yalnız GÖRÜNTÜ katmanıdır; puanlama/kupon planına dokunmaz.
function raceCommentaryMarkup(race, ranked) {
  try {
    const foreign = bulletinIsForeign || venueIsForeign({ countryCode: race?.countryCode }, []);
    const summary = window.RaceCommentary?.raceSummary?.(race, ranked, { foreign, venue: lastCommentaryVenue });
    if (!summary) return "";
    return `<details class="race-commentary"><summary>Koşu yorumu · ${escapeHtml(summary.difficulty.label)}</summary><p class="commentary-notes">${escapeHtml(summary.intro)}</p>${commentaryHorseListMarkup(summary.horses)}${commentaryNotesMarkup(summary.notes)}</details>`;
  } catch (error) {
    console.error("Race commentary failed:", error);
    return "";
  }
}
function couponCommentaryShell(coupon, races, poolTitle) {
  // Hafif kabuk: ana iş parçacığını bloke eden yorum üretimi tıklamaya ertelenir.
  commentarySources.set(poolTitle, { coupon, races, poolTitle });
  return `<div class="coupon-commentary-block" data-commentary-block="1"><div class="commentary-tools"><button type="button" class="btn secondary btn-small" data-open-commentary="${escapeHtml(poolTitle)}">Yorumu aç</button><button type="button" class="btn secondary btn-small" data-copy-commentary="${escapeHtml(poolTitle)}">Yorumlu Kopyala</button></div><div class="coupon-commentary-slot" data-commentary-slot="1"></div></div>`;
}
function ensureCouponCommentary(button) {
  const title = button?.getAttribute?.("data-open-commentary") || button?.getAttribute?.("data-copy-commentary") || "";
  const block = button?.closest?.(".coupon-commentary-block");
  const slot = block?.querySelector?.(".coupon-commentary-slot");
  const priced = commentarySources.get(title)?.coupon;
  if (priced?.valueOrder) {
    const engine = window.RaceStrategySummary;
    return engine.plainText(engine.forCoupon(priced, strategyContext()), priced, title);
  }
  if (slot && !slot.dataset.loaded) {
    const source = commentarySources.get(title);
    if (source) {
      slot.innerHTML = couponCommentaryMarkup(source.coupon, source.races, source.poolTitle);
      slot.dataset.loaded = "1";
      const open = block.querySelector("[data-open-commentary]");
      if (open) open.textContent = "Yorumu yenile";
    }
  }
  return commentaryTexts.get(title) || "";
}
function couponCommentaryMarkup(coupon, races, poolTitle) {
  try {
    const foreign = bulletinIsForeign || (Array.isArray(races) && races.some((race) => race?.countryCode && !/^TR$/i.test(String(race.countryCode))));
    // Kupon ayakları skor/koruma katmanlarından geçerken mesafe/tür/saat alanı düşebilir;
    // yorum için aynı koşunun parse edilmiş ham kaydından metadata tamamlanır.
    const parsedRaces = Array.isArray(lastParsedRaces) ? lastParsedRaces : [];
    const commentaryRaces = (Array.isArray(races) ? races : []).map((race, index) => {
      const source = parsedRaces.find((entry) => Number(entry?.no) === Number(race?.no)) || parsedRaces[index];
      if (!source) return race;
      return {
        ...race,
        distance: race?.distance || source.distance,
        surface: race?.surface || source.surface,
        raceType: race?.raceType || source.raceType,
        title: race?.title && race.title !== 'Koşu' ? race.title : source.title,
        time: race?.time || source.time,
        city: race?.city || source.city
      };
    });
    const summary = window.RaceCommentary?.couponCommentary?.(coupon, commentaryRaces, { foreign, venue: lastCommentaryVenue });
    if (!summary) return "";
    commentaryTexts.set(poolTitle, summary.plainText);
    const legs = summary.legs.map((leg) => `<article class="commentary-leg"><strong>${leg.legIndex}. Ayak · ${leg.no}. Koşu · ${escapeHtml(leg.difficulty.label)}</strong><p class="commentary-notes">${escapeHtml(leg.intro)}</p>${commentaryHorseListMarkup(leg.horses)}${commentaryNotesMarkup(leg.notes)}</article>`).join("");
    return `<details class="coupon-commentary" open><summary>Koşu & Kupon Yorumu</summary><p class="commentary-notes">${escapeHtml(summary.intro)}</p><div class="commentary-tools"><button type="button" class="btn secondary btn-small" data-copy-commentary="${escapeHtml(poolTitle)}">Yorumlu Kopyala</button></div>${legs}</details>`;
  } catch (error) {
    console.error("Coupon commentary failed:", error);
    return "";
  }
}
// v309 — HAFİF MOBİL ROZETLER: satırda en fazla 2 aktif sinyal; 8 robotun tam dökümü
// tıklanınca açılan çekmecede (accordion). Rozetler deterministik bayraklardan üretilir.
const V309_BADGE_ORDER = [
  ["GOLDEN_DEBUT", "GOLDEN_DEBUT", "gold"],
  ["SOLID_FAVORITE", "SOLID", "good"],
  ["AMBUSH_CANDIDATE", "AMBUSH", "info"],
  ["SMART_MONEY", "SMART_MONEY", "info"],
  ["VETO", "VETO", "warn"],
  ["OVERLAY_VALUE", "OVERLAY", "good"],
  ["MAIDEN_PROFILE", "MAIDEN", "neutral"],
  ["FRONT_RUNNER", "KAÇAK", "neutral"],
  ["CLOSER", "KAPANIŞÇI", "neutral"]
];
function v309Payload(horse) {
  return horse && horse.v309 && typeof horse.v309 === "object" ? horse.v309 : null;
}
// Sırayı olasılık motoru kurduysa eski katmanların kendi yüzdeleri ve etiketleri ekrana yazılmaz: tek at için
// iki farklı olasılık görünmez.
const isPriced = (ranked) => (Array.isArray(ranked) ? ranked : []).some((unit) => window.RaceValueLadder.chanceOf(unit) > 0);
// Karne/otopsi için saklanan KÜÇÜK v309 yükü (tam döküm localStorage'a yazılmaz).
function compactV309Payload(horse) {
  const payload = v309Payload(horse);
  if (!payload) return null;
  return {
    flags: Array.isArray(payload.flags) ? payload.flags.slice(0, 8) : [],
    pModel: Number(payload.pModel) || null,
    overlay: payload.overlay === null || payload.overlay === undefined ? null : Number(payload.overlay),
    overlayBonus: Number(payload.overlayBonus) || 0,
    speed: { hasData: payload.speed?.hasData === true },
    pedigree: { provenDamLine: payload.pedigree?.provenDamLine === true },
    ambush: { valueRank: Number(payload.ambush?.valueRank) || null },
    pace: { closer: payload.pace?.closer === true, frontRunner: payload.pace?.frontRunner === true }
  };
}
function v309Badges(horse) {
  const payload = isPriced([horse]) ? null : v309Payload(horse);
  if (!payload || !Array.isArray(payload.flags)) return "";
  const active = V309_BADGE_ORDER.filter(([flag]) => payload.flags.includes(flag)).slice(0, 2);
  if (!active.length) return "";
  return `<span class="v309-badges">${active.map(([flag, label, tone]) => `<span class="v309-badge ${tone}" title="${escapeHtml(flag)}">${escapeHtml(label)}</span>`).join("")}</span>`;
}
function v309Number(value, digits = 1) {
  const number = finiteOrNull(value);
  return number === null ? "—" : number.toFixed(digits);
}
function v309DetailMarkup(horse) {
  const payload = isPriced([horse]) ? null : v309Payload(horse);
  if (!payload) return "";
  const speed = payload.speed || {};
  const pedigree = payload.pedigree || {};
  const jockey = payload.jockey || {};
  const ambush = payload.ambush || {};
  const pace = payload.pace || {};
  const layers = [
    ["Benter softmax", `P ${v309Number(payload.pSoftmax, 3)}`],
    ["MC simülasyonu", `P ${v309Number(payload.pSimulation, 3)}`],
    ["Model (harman)", `P ${v309Number(payload.pModel, 3)} · pay %${v309Number((Number(payload.pModel) || 0) * 100, 1)}`],
    ["Overlay", `${payload.overlay === null || payload.overlay === undefined ? "—" : v309Number(payload.overlay, 2)} · bonus ${v309Number(payload.overlayBonus, 2)}`],
    ["Pist varyantı hız", speed.hasData ? `${v309Number(speed.figure, 1)} · ${escapeHtml(speed.surface || "—")} ${escapeHtml(speed.condition || "")}` : "veri yok"],
    ["Tempo", `${pace.frontRunner ? "kısa mesafede hızlı" : pace.closer ? "uzun mesafede hızlı" : "ayrışmıyor"}${finiteOrNull(pace.speedTypeDelta) !== null ? ` · tip farkı ${v309Number(pace.speedTypeDelta, 2)}` : ""}`],
    ["Kan hattı", `${v309Number(pedigree.lineScore, 1)}${pedigree.provenDamLine ? " · kanıtlanmış anne hattı" : ""}${pedigree.sireLayer ? ` · baba katmanı ${v309Number(pedigree.sireLayer, 1)}` : ""}`],
    ["Jokey niyeti", `${escapeHtml(jockey.intent || "nötr")}${finiteOrNull(jockey.rate) !== null ? ` · %${v309Number(Number(jockey.rate) * 100, 1)}` : ""}`],
    ["Pusu robotu", ambush.hasData ? `${v309Number(ambush.score, 1)}${ambush.valueRank ? ` · aday #${ambush.valueRank}` : ""}` : "veri yok"]
  ];
  const flags = Array.isArray(payload.flags) && payload.flags.length ? payload.flags.join(" · ") : "bayrak yok";
  // v332 — gövde tembel: kapalı döküm 62 at × 21 düğüm yerine açıldığında kurulur.
  return `<details class="v309-drawer"><summary>8 robot dökümü</summary>${lazyBodySlot(`<ul>${layers.map(([label, value]) => `<li><strong>${escapeHtml(label)}:</strong> ${value}</li>`).join("")}</ul><p class="hint">Bayraklar: ${escapeHtml(flags)} · yan sinyal tavanı ±4,0 puan. Simülasyon 10.000 çekiliş, sabit tohum.</p>`)}</details>`;
}
function v309StrategyMarkup(ranked) {
  if (activeEngineMode() !== "v309" || isPriced(ranked)) return "";
  const units = Array.isArray(ranked) ? ranked : [];
  const payloads = units.map(v309Payload).filter(Boolean);
  if (!payloads.length) return "";
  const leader = payloads[0];
  const meltdown = units.some((unit) => unit?.v309RaceFlags?.earlyPaceMeltdown);
  const frontCount = Number(units.find((unit) => unit?.v309RaceFlags)?.v309RaceFlags?.frontRunnerCount) || 0;
  const golden = units.filter((unit) => v309Payload(unit)?.flags?.includes("GOLDEN_DEBUT")).map((unit) => `#${unit.number}`);
  const ambush = units.filter((unit) => v309Payload(unit)?.flags?.includes("AMBUSH_CANDIDATE")).map((unit) => `#${unit.number}`);
  const smart = units.filter((unit) => v309Payload(unit)?.flags?.includes("SMART_MONEY")).map((unit) => `#${unit.number}`);
  const maiden = units.filter((unit) => v309Payload(unit)?.flags?.includes("MAIDEN_PROFILE")).length;
  const parts = [
    `Lider payı %${v309Number((Number(leader?.pModel) || 0) * 100, 1)}`,
    meltdown ? `tempo baskısı VAR (kısa mesafede hızlı ${frontCount} at): bu atlara −6, uzun mesafede hızlılara +5` : "tempo baskısı yok",
    maiden ? `${maiden} at maiden profiliyle (form/derece kısık, kan hattı+jokey ağır)` : null,
    golden.length ? `GOLDEN_DEBUT ${golden.join(", ")}` : null,
    ambush.length ? `pusu ${ambush.slice(0, 3).join(", ")}` : null,
    smart.length ? `smart money ${smart.slice(0, 3).join(", ")}` : null
  ].filter(Boolean);
  return `<p class="hint v309-strategy"><strong>Baş Orkestratör:</strong> ${escapeHtml(parts.join(" · "))}.</p>`;
}
function raceDynamicsMarkup(race, ranked) {
  const report = window.RaceErrorBoundary?.guard("raceDynamics", () => window.RaceDynamicsEngine?.summarizeRace?.(race, ranked), null) || null;
  if (!report) return "";
  // Olasılıklı koşuda tempo tek yerde yazar: Usta Strateji Özeti ve koşu gerekçesi (aynı kaynaktan).
  if (isPriced(ranked)) return "";
  const badgeClass = report.scenario === "veri-yetersiz" ? "warn" : "good";
  const roles = (report.roles || []).filter((entry) => entry.role !== "unknown").slice(0, 3)
    .map((entry) => `#${entry.number ?? "?"} ${entry.name || "isimsiz"} · ${escapeHtml(window.RaceDynamicsEngine.ROLE_LABELS[entry.role] || entry.role)}`).join(" · ");
  const tactical = (report.tactical || []).slice(0, 3).map((entry) => `#${entry.number ?? "?"} ${escapeHtml((entry.signals || []).join(", "))}`).join(" · ");
  return `<div class="hint race-dynamics" data-race-dynamics="1"><span class="intel-badge ${badgeClass}">Koşu senaryosu</span> <strong>${escapeHtml(report.label || "Veri Yetersiz")}</strong> · ${escapeHtml(report.note || "")}${roles ? ` <span class="muted">Hız: ${roles}.</span>` : ""}${tactical ? ` <span class="muted">Artılar: ${tactical}.</span>` : ""}${report.proxy ? ` <span class="muted">(gerçek timePace/start vekili; koşu içi konum bültende yazmaz)</span>` : ""}</div>`;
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
    const priced = isPriced(ranked);
    const contextualNote = priced ? "" : contextualRaceMarkup(race, ranked);
    const leaderGap = ranked.length > 1 ? Number((ranked[0].score - ranked[1].score).toFixed(1)) : 0;
    const lowEvidenceLeader = Boolean(ranked[0] && (ranked[0].confidence === "Düşük" || Number(ranked[0].independentCoverage) < MIN_SINGLE_COVERAGE));
    const singleNote = priced ? escapeHtml(window.RaceStrategySummary.raceReason({ ...race, ranked }, strategyContext().facts))
      : lowEvidenceLeader
      ? `Modelin piyasadan bağımsız verisi zayıf (kapsam %${ranked[0].independentCoverage}). İlk sıra yalnızca mevcut verilerin göreli sıralamasıdır; güçlü seçim veya kazanma olasılığı değildir.`
      : ranked.length > 1
        ? `Lider farkı ${leaderGap} puan · bültendeki kullanılabilir sinyal kapsamı %${ranked[0].coverage}. Yalnızca yarış öncesi doğrulanmış arşiv verileri kullanılır. Bu göreli puan farkı kazanma olasılığı değildir.`
        : "Bültende tek koşabilir at bulundu; bu, kazanma garantisi veya olasılık tahmini değildir.";
    const potentialHorses = [...new Map(ranked
      .flatMap((unit) => Array.isArray(unit.members) && unit.members.length ? unit.members : [unit])
      .filter((horse) => horse?.signal === "Sürpriz adayı")
      .map((horse) => [`${horse.number ?? horse.name}`, horse])).values()].slice(0, 3);
    const potentialNote = potentialHorses.length && !priced
      ? `<p class="hint">Bülten potansiyeli: ${potentialHorses.map((horse) => `#${Number.isSafeInteger(horse.number) && horse.number > 0 ? horse.number : "?"} ${escapeHtml(horse.name || "isimsiz at")}`).join(" · ")}. Arşiv geçmişi olmasa da HP, form ve piyasa ayrışması nedeniyle izlenir; kupon optimizasyonunda ek kapsama adayı olabilir. Kazanma garantisi değildir.</p>`
      : "";
    const startRiskNote = priced ? "" : startRiskMarkup(ranked);
    const maidenProtectionNote = priced ? "" : maidenProtectionMarkup(ranked);
    const edgeProtectionNote = priced ? "" : edgeProtectionMarkup(ranked);
    const raceTypeLockNote = priced ? "" : raceTypeLockMarkup(race, ranked);
    const tempoState = window.RaceV290Orchestrator?.raceTempo?.(ranked)
      || window.RaceV290Locks?.raceTempo?.(ranked)
      || null;
    const tempoNote = tempoState?.active
      ? `<p class="hint intel-line"><strong>Yüksek Tempo (v290):</strong> ${tempoState.fronts} kaçak/ön grup at var; önde gidenler yıpranabilir. Bilgi notudur, puana eklenmez.</p>`
      : "";
    const intelligenceNote = priced ? "" : intelligenceMarkup(race, ranked);
    const ekuriCounts = new Map();
    for (const horse of race.horses) {
      const group = window.RaceEkuri.normalizeGroup(horse.couplingGroup);
      if (group) ekuriCounts.set(group, (ekuriCounts.get(group) || 0) + 1);
    }
    const ekuriPairCount = [...ekuriCounts.values()].filter((count) => count > 1).length;
    const regionalModelNote = !priced && race.countryCode && ranked.some((horse) => !horse.countryContextAvailable)
      ? "Ülke/hipodrom için doğrulanmış ayrı model verisi bulunmadığından genel model kullanılıyor."
      : "";
    const relationshipNote = `<details class="analysis-note"><summary>Veri kapsamı ve eküri notu</summary><p class="hint historical-summary">Bu analiz bülten verilerini, varsa yarış tarihinden önceki doğrulanmış geçmişi (at/jokey, pist, mesafe, sıklet, takı, rakip ve soy hattı) birlikte değerlendirir. Eşleşme yoksa alan bilinmiyor bırakılır. ${repeatedJockeyCount ? `${repeatedJockeyCount} jokey bültende birden fazla ayakta görünüyor.` : "Bültende ayaklar arasında tekrarlanan jokey yok."} Eküri yalnızca bültendeki açık eküri kodu aynı olan atlarda uygulanır; ${ekuriPairCount ? `${ekuriPairCount} eküri grubu bulundu.` : "bu bültende açık eküri kodu bulunmadı."} Eksik değerler bilinmiyor olarak bırakılır; geçmiş kayıtlarla tamamlanmaz.${regionalModelNote ? ` ${regionalModelNote}` : ""}</p></details>`;
    let metricTable = "";
    if (ranked.length) {
      const analysisTableKey = `t${analysisTableSequence++}`;
      analysisTableCache.set(analysisTableKey, ranked);
      metricTable = `<details class="analysis-details" data-analysis-table-key="${analysisTableKey}"><summary>Detaylı analiz tablosu</summary><div data-analysis-table-body></div></details>`;
    }
    const commentaryNote = priced ? "" : raceCommentaryMarkup(race, ranked);
    const dynamicsNote = raceDynamicsMarkup(race, ranked);
    return `<article class="race">${heading}${dynamicsNote}<p class="hint">${singleNote}</p>${commentaryNote}${v309StrategyMarkup(ranked)}${startRiskNote}${maidenProtectionNote}${edgeProtectionNote}${raceTypeLockNote}${tempoNote}${criteriaStatusMarkup(race, ranked)}${potentialNote}${intelligenceNote}${contextualNote}${relationshipNote}${ranked.length ? ranked.map((horse, index) => `<div class="horse"><strong class="horse-number"><small>AT NO</small>${Number.isSafeInteger(horse.number) && horse.number > 0 ? horse.number : "—"}</strong><span class="horse-info"><strong>${escapeHtml(horse.name || "İsimsiz at")}</strong>${index === 0 ? ` <small class="leader-label">${lowEvidenceLeader && !priced ? "Sıra lideri · düşük güven" : "Lider"}</small>` : ""}${horse.isCoupled ? `<small>Eküri · ${horse.members.map((member) => `#${member.number} ${escapeHtml(member.name)}`).join(" + ")}</small>` : ""}<small class="horse-jockey">Jokey: <strong>${escapeHtml(horse.jockey || "—")}</strong> ${jockeyPairBadge(horse)}</small><small>${escapeHtml(horse.signal || "Sinyal yok")}</small><small>Bağımsız model puanı ${Number.isFinite(horse.performanceScore) ? horse.performanceScore.toFixed(1) : "—"} · piyasa desteği ${Number.isFinite(horse.marketScore) ? `${horse.marketScore.toFixed(1)}/100` : "veri yok"} · piyasa hariç model sırası #${horse.reasoning?.withoutMarketRank || "—"} · piyasa sırası #${horse.marketRank || "—"}</small><small>Veri güveni: ${escapeHtml(horse.confidence || "Düşük")} · kapsam %${Number(horse.coverage) || 0} · bağımsız veri %${Number(horse.independentCoverage) || 0}</small><small>${horse.missingSignals?.length ? `Eksik sinyal: ${horse.missingSignals.map(escapeHtml).join(", ")}` : "Kullanılabilir sinyal grupları mevcut"}${horse.marketConflict ? " · AGF ve oran ayrışıyor; piyasa etkisi otomatik azaltıldı" : ""}</small><small>Sınıf kalitesi ${Number.isFinite(horse.features?.classHistory) ? horse.features.classHistory.toFixed(1) : "—"} · ${escapeHtml(formatClassMovement(horse.classMovement))}</small><small>${escapeHtml(formatLatestRaceTime(horse.recentTime))} · ${escapeHtml(formatHistoricalPace(horse.timePace))}${horse.timedStarts ? ` · ${horse.timedStarts} eşleşen start` : ""}</small><small>Soy hattı ${Number.isFinite(horse.features?.pedigree) ? `${horse.features.pedigree.toFixed(1)} · ${escapeHtml(horse.pedigreeSource || "kaynak belirtilmedi")}` : "verisi yok"}${horse.pedigreeSireSkipped ? " · genç aygır (arşivde <15 yavru), anne hattı kullanıldı" : ""}${horse.damLineProven ? ` · kanıtlanmış anne hattı${horse.damLineSibling?.name ? ` (${escapeHtml(horse.damLineSibling.name)})` : ""}` : ""}</small></span>${reasoningMarkup(horse)}${horseStrategyMarkup(horse)}<span class="score"><small>${priced ? "KAZANMA" : "MODEL PUANI"}</small>${priced ? window.RaceStrategySummary.percent(window.RaceValueLadder.chanceOf(horse)) : Number.isFinite(horse.score) ? horse.score.toFixed(1) : "—"}</span><small class="horse-meta">${horse.agf === null && !horseAgfValues(horse).length ? "AGF yok" : `AGF ${formatAgfPair(horse)}`}${horse.odds === null ? " · Oran yok" : ` · Oran ${horse.odds}`}${horse.hp === null ? " · HP yok" : ` · HP ${horse.hp}`}${Number.isFinite(horse.daysSinceLastRace) ? ` · KGS ${horse.daysSinceLastRace} gün` : " · KGS yok"}</small>${startExperienceBadge(horse)}${maidenProtectionBadge(horse)}${edgeProtectionBadge(horse)}${v290Badge(horse)}${v301Badge(horse)}${distanceWeightBadge(horse)}${transitionFormBadges(horse)}${meshSignalBadges(horse)}${v309Badges(horse)}${v309DetailMarkup(horse)}</div>`).join("") : "<p class=muted>Koşabilir at bulunamadı.</p>"}${metricTable}</article>`;
}
function yieldToBrowser() {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}
// v331 — MOBİL DİLİMLEME: görünür sekmede bir sonraki kareyi bekle (tarayıcı boyayabilsin,
// "Sayfa yanıt vermiyor" çıkmasın); gizli sekmede rAF askıya alındığı için timer'a düş.
function nextPaintSlice() {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    return new Promise((resolve) => window.setTimeout(resolve, 0));
  }
  return nextAnimationFrame();
}
function nextAnimationFrame() {
  return new Promise((resolve) => {
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(() => resolve());
    else window.setTimeout(resolve, 16);
  });
}
// v326.2 — büyük listeleri kare başına en fazla `chunkSize` kartla DOM'a ekler.
// DocumentFragment kullanır; küçük listeler tek yazımda kalır (mevcut yol birebir korunur).
async function appendMarkupInChunks(target, items, options = {}) {
  const chunkSize = Math.max(1, Number(options.chunkSize) || 8);
  const isCurrent = typeof options.isCurrent === "function" ? options.isCurrent : () => true;
  if (!Array.isArray(items) || !items.length) return;
  for (let index = 0; index < items.length; index += chunkSize) {
    if (!isCurrent()) return;
    const template = document.createElement("template");
    template.innerHTML = items.slice(index, index + chunkSize).join("");
    const fragment = document.createDocumentFragment();
    fragment.appendChild(template.content);
    target.appendChild(fragment);
    if (index + chunkSize < items.length) await nextAnimationFrame();
  }
}
async function renderAnalysis(races, targetId = "kosuSonucAlani") {
  const target = $(targetId);
  if (!target) {
    showMessage($("bultenUyariAlani"), "Analiz sonuç alanı bulunamadı; sayfayı yenileyip yeniden deneyin.", "error");
    return;
  }
  resetLazyBodies("analysis");
  // Bülten izolasyonu: aktif kimlikle eşleşmeyen (önceki bültene ait) analiz ekrana basılmaz.
  const raceBulletinId = String(races?.[0]?.bulletinId || "");
  if (raceBulletinId && activeBulletinId && !bulletinSession()?.isActive(activeBulletinId, raceBulletinId)) {
    target.replaceChildren();
    target.insertAdjacentHTML("beforeend", `<p class="alert error">Bülten değişti; önceki bültene ait analiz gösterilmedi. Yeni bülteni analiz edin.</p>`);
    return;
  }
  target.dataset.bulletinId = activeBulletinId || raceBulletinId;
  renderTrackerRobotBadge();
  const renderToken = ++analysisRenderToken;
  // Teşhis izi (v341): çizim sayısı — açılışta mükerrer çizim olup olmadığını kanıtlar.
  window.__yrStages?.push?.({ stage: "render", at: Math.round(performance.now()) });
  analysisReasoningCache.clear();
  analysisReasoningSequence = 0;
  analysisTableCache.clear();
  analysisTableSequence = 0;
  target.innerHTML = "";
  target.setAttribute("aria-busy", "true");
  try {
    let repeatedJockeyCount = 0;
    try {
      repeatedJockeyCount = window.RaceRelations.repeatedJockeysAcrossLegs(races);
    } catch (error) {
      console.error("Jockey relation render failed:", error);
    }
    const markup = [];
    const reality = lastRealityReport || window.RaceRealityGuard?.audit?.({ races }) || null;
    if (reality) {
      markup.push(`<p class="hint" data-reality-guard="1"><span class="intel-badge ${reality.ok ? "good" : "warn"}">${escapeHtml(reality.label)}</span> ${reality.ok ? `${reality.races} koşu · ${reality.runners} at denetlendi; uydurma derece/AGF/oran yok.` : `${reality.issues.length} gerçeklik uyarısı; eksik veri null bırakıldı.`}</p>`);
    }
    // v337 — KOŞU BAŞINA KARE BIRAKMA: `buildRaceMarkup` her koşu için puanlama + v309 katmanı
    // (10.000 çekiliş) + gerekçe metnini üretir; 8 koşuluk kartta tek görevde ~2,6 s (4×CPU)
    // sürüyordu. Çıktı BİREBİR aynı kalır (aynı fonksiyon, aynı sıra); yalnız koşular arasında
    // ana iş parçacığı bırakılır, böylece dokunma/sekme geçişi yanıtlanır.
    // v341 — AÇILIŞ/SEKME DONMASI: 6 koşuluk kartta 6 koşunun tamamı TEK görevde kuruluyordu
    // (ölçüm: açılışta 286 ms tek uzun görev, 4×CPU telefonda ~800 ms). Dilim eşiği 3-6 koşuyu
    // da kapsar; çıktı BİREBİR aynıdır (aynı fonksiyon, aynı sıra, tek DOM yazımı).
    const markupBatch = races.length > 1 ? 1 : 0;
    for (let index = 0; index < races.length; index += 1) {
      const race = races[index];
      if (renderToken !== analysisRenderToken) return;
      try {
        markup.push(buildRaceMarkup(race, repeatedJockeyCount));
      } catch (error) {
        console.error("Race render failed:", race?.no, error);
        markup.push(`<article class="race"><p class="alert error">${escapeHtml(String(race?.no || "—"))}. koşu görüntülenemedi; diğer koşular etkilenmedi.</p></article>`);
      }
      if (markupBatch && (index + 1) % markupBatch === 0 && index + 1 < races.length) {
        await nextPaintSlice();
        if (renderToken !== analysisRenderToken) return;
      }
    }
    // Let the busy state paint, then write the whole list in one DOM mutation. Inserting each
    // race one by one reflowed the growing list and moved the scroll position under the user.
    await yieldToBrowser();
    if (renderToken !== analysisRenderToken) return;
    if (markup.length > 12) {
      await appendMarkupInChunks(target, markup, {
        chunkSize: 8,
        isCurrent: () => renderToken === analysisRenderToken
      });
    } else {
      target.insertAdjacentHTML("beforeend", markup.join(""));
    }
  } finally {
    if (renderToken === analysisRenderToken) target.removeAttribute("aria-busy");
  }
}
// Kupon öncesi seçimler: sıralama ve koruma bayrakları. Bütçe burada kullanılmaz (KURAL A).
function buildCouponPicks(races, poolOrdinal = 0) {
  if (poolOrdinal && window.RaceForeignRace?.applyPoolAgf) {
    try {
      const changed = window.RaceForeignRace.applyPoolAgf(races, poolOrdinal);
      if (changed) {
        races.forEach((race) => scoreCache.delete(race));
        // Havuz AGF'si değişti: 10.000 çekilişli v309 katmanının önbelleği bu havuza aittir.
        // Sıfırlanmazsa 1. Altılı kuponu 2. Altılı AGF'siyle hesaplanmış çıktıyı kullanır.
        resetV309Memo();
      }
    } catch (error) {
      console.error("Foreign AGF pool mapping failed:", error);
    }
  }
  return window.RaceLiveChain.picks(races, {
    rankOf: (race) => scoreRace(race, { snapshot: analysisSnapshot }),
    foreignOf: isForeignCardRace,
    enabled: (flag) => window.RaceFeatureFlags?.isEnabled?.(flag) !== false,
    guard: (name, run, fallback) => window.RaceErrorBoundary.guard(name, run, fallback)
  });
}
function contextSelectionSummary(hints, wildcards) {
  return [
    ...wildcards.filter((entry) => entry.type === "underpriced").map((entry) => `${entry.index + 1}. ayak: AGF 3-4. sıradan kupona alınan gizli piyasa adayı #${entry.number}`),
    ...hints.map((hint, index) => (hint.inflated === undefined ? "" : `${index + 1}. ayak: şişkin AGF #${hint.inflated} tek at yapılmaz`)).filter(Boolean)
  ].join(" · ");
}
function excludedHorsesOf(pick) {
  return pick.ranked.slice(pick.count).flatMap((unit) => unit.members || [unit]);
}
function buildCoupon(races, budget, unit, poolOrdinal = 0) {
  const audit = window.BulletinQuality.auditCouponPool(races);
  if (!audit.ok) {
    if (audit.code === "finished-race" || audit.code === "race-in-progress") {
      const analysisOnly = window.CouponOptimizer.buildAnalysisOnlyPool(races, (race) => window.RaceEkuri.selectionUnits(scoreRace(race, { snapshot: analysisSnapshot })));
      return { incompleteStarted: true, races, analysisOnly, finishedNos: audit.finishedNos || [], inProgressNos: audit.inProgressNos || [] };
    }
    return { error: audit.error };
  }
  if (!Number.isFinite(unit) || unit <= 0) return { error: "Kolon birim fiyatı 0'dan büyük olmalı; Kupon ayarları bölümündeki “Kolon birim fiyatı (TL)” alanını doldurun." };
  const prepared = buildCouponPicks(races, poolOrdinal);
  if (prepared.error) return { error: prepared.error };
  let picks = prepared.picks;
  // İzole yabancı kupon kalkanı: veri eksik / satış ayaklarına tek at yasak. Bütçe verilmez;
  // tabanlar bütçeden bağımsızdır, merdiven sığdığı kadarını uygular.
  const foreignCoupon = races.some((race) => isForeignCardRace(race));
  if (foreignCoupon && window.RaceForeignEngine?.applyToPicks) {
    picks = window.RaceErrorBoundary.guard("foreignPicks", () => window.RaceForeignEngine.applyToPicks(prepared.openLegs, picks, {}), picks) || picks;
  }
  const smallSixMode = document.getElementById("smallSixMode")?.value || "form";
  // Bağlamsal işaretler: AGF 3-4. sıradaki "gizli piyasa" adayı ve "şişkin AGF" favorisi.
  const hints = contextualModulesReady()
    ? window.RaceErrorBoundary.guard("contextSelection", () => window.RaceContextSelection.hints(
      picks, picks.map((pick) => contextualReportFor({ no: pick.no, horses: pick.ranked }, pick.ranked))), [])
    : [];
  // TEK SAYAÇ KARARI. Varsayılan "en verimli dağıtım": lib/free-single.js (300 TL'nin altında her bütçenin kendi en iyi dağılımı,
  // üstünde KURAL A'lı merdiven); yabancıda 300 TL ve üstü lib/value-ladder.js; öteki modlar lib/coupon-ladder.js.
  const ladderOptions = {
    mode: smallSixMode,
    fullFill: document.getElementById("fullFillToggle")?.checked === true,
    foreign: foreignCoupon,
    hints
  };
  const allocator = window.RaceFreeSingle && window.RaceFeatureFlags?.isEnabled?.("freeSingle") !== false ? window.RaceFreeSingle : window.RaceValueLadder;
  const planned = allocator.plan(picks, budget, unit, ladderOptions);
  if (!planned.ok) return { error: planned.error };
  picks = planned.picks;
  const plan = planned.plan;
  let safeCoupon = null;
  if (planned.economy) {
    const safe = window.RaceValueLadder.plan(prepared.picks, planned.safeMinimumCost, unit, { ...ladderOptions, ladder: planned.ladder });
    if (safe.ok && !safe.economy) {
      safeCoupon = {
        picks: safe.picks.map((pick) => ({ ...pick, excludedHorses: excludedHorsesOf(pick) })),
        columns: safe.plan.columns,
        total: safe.plan.total,
        budget: planned.safeMinimumCost,
        unusedBudget: safe.plan.unusedBudget,
        nextStep: safe.plan.nextStep,
        mode: "guarded",
        autoMode: false,
        modeReason: "",
        coverageByLeg: safe.plan.coverageByLeg,
        marketCoverageByLeg: safe.plan.marketCoverageByLeg,
        probabilitySource: safe.plan.probabilitySource,
        sixLegProbability: safe.plan.sixLegProbability,
        economy: false,
        safeFloor: true,
        valueOrder: safe.ladder?.valueOrder === true,
        wildcardByLeg: safe.extras.filter((entry) => entry.selected),
        smallSixMode
      };
    }
  }
  // v311 MODÜL 3 + 4 — KUPON MÜHENDİSLİĞİ YEREL KALKANI ve BAŞ ORKESTRATÖR SON ONAY KİLİDİ.
  // Kupon mühendisliği robotu planı denetler (çift eküri, dar ayağa KGS >= 120 / %1-3 sürpriz,
  // zayıf 2. at, bütçe aşımı/alt kullanım). Baş orkestratör tüm yerel kalkanların PASS
  // sinyalini ve son onay kilitlerini arar; geçmezse en fazla 3 onarım dener. Onarımlar
  // yetmezse plan AGF sırasına göre korunur; 1 at/ayak güvenli yedeğe ASLA düşülmez.
  const analysisGuardAggregate = (() => {
    const reports = (Array.isArray(races) ? races : [])
      .map((race) => analysisGuardReports.get(Number(race?.no)))
      .filter(Boolean);
    if (!reports.length) return null;
    const errors = reports.flatMap((report) => report.errors || []);
    const repairs = reports.flatMap((report) => report.repairs || []);
    const ok = reports.every((report) => report.ok);
    const signal = ok ? "LOCAL_GUARD_PASS" : "LOCAL_GUARD_FAIL";
    return { ok, signal, errors, repairs, report: { ok, signal, errors, repairs, races: reports } };
  })();
  // Kupon kalkanı ve Baş Orkestratör son onayı yalnız DENETLER; seçimi değiştirmez. Seçim değiştiren
  // onarımlar bütçeye bağlıydı ve bütçe artınca at düşürüyordu.
  const couponAudit = window.RaceErrorBoundary.guard("couponAudit", () => window.RaceCouponEngine.inspect(picks, plan, budget, unit, { economy: planned.economy }), null);
  const masterResult = window.RaceErrorBoundary.guard("masterAuditGate", () => window.RaceMasterAuditGate.run({
    picks,
    plan,
    budget,
    unit,
    races,
    guards: { parser: lastParserGuardReport, analysis: analysisGuardAggregate, coupon: couponAudit },
    economy: planned.economy,
    maxAttempts: 0
  }), null);
  const auditReport = window.RaceAuditReport?.build
    ? window.RaceAuditReport.build({
      parser: lastParserGuardReport,
      analysis: analysisGuardAggregate,
      coupon: couponAudit,
      master: masterResult
    })
    : null;
  picks.forEach((pick) => {
    pick.budgetNarrowed = plan.budgetNarrowed;
    pick.excludedHorses = excludedHorsesOf(pick);
  });
  const wildcardByLeg = planned.extras.filter((entry) => entry.selected);
  const longshotSingles = window.CouponOptimizer.findLongshotSingles(picks);
  return {
    picks,
    columns: plan.columns,
    total: plan.total,
    budget: plan.referenceBudget,
    unusedBudget: plan.unusedBudget,
    nextStep: plan.nextStep,
    fullFill: plan.fullFill,
    valueOrder: planned.ladder?.valueOrder === true,
    freeSingle: planned.ladder?.freeSingle === true,
    maxColumns: plan.maxColumns,
    budgetNarrowed: plan.budgetNarrowed,
    budgetCoverageLimited: plan.budgetCoverageLimited,
    budgetExceeded: plan.budgetExceeded,
    finishedNos: [],
    mode: planned.selectedMode,
    autoMode: true,
    modeReason: planned.economyReason,
    coverageByLeg: plan.coverageByLeg,
    marketCoverageByLeg: plan.marketCoverageByLeg,
    probabilitySource: plan.probabilitySource,
    sixLegProbability: plan.sixLegProbability || null,
    longshotSingles,
    longshotSingleCount: longshotSingles.length,
    wildcardApplied: wildcardByLeg.length > 0,
    wildcardByLeg,
    smallSixMode,
    economy: planned.economy,
    economyReason: planned.economyReason,
    safeMinimumColumns: planned.safeMinimumColumns,
    safeMinimumCost: planned.safeMinimumCost,
    safeCoupon,
    auditReport,
    auditBadge: auditReport?.badge || masterResult?.badge || null,
    masterSafeFallback: false,
    masterDegraded: Boolean(masterResult?.degraded),
    masterAttempts: Number(masterResult?.attempts) || 0,
    engineLabels: picks.map((pick) => pick.engineLabel || ""),
    engineClasses: picks.map((pick) => pick.engineClass || ""),
    contextSelection: { applied: hints.some((hint) => hint.inflated !== undefined) || wildcardByLeg.some((entry) => entry.type === "underpriced"), summary: contextSelectionSummary(hints, wildcardByLeg) },
    guardRepairs: auditReport?.repairs || []
  };
}
function formatAgf(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? `%${number}` : "—";
}
// v330 — ÇİFT AGF: TJK aynı koşuda 1. ve 2. Altılı için iki AGF sütunu basar. Kart tek bir
// değer gösterdiğinde "kupon %28 ile kuruldu ama kart %13 diyor" çelişkisi doğuyordu. Artık iki
// değer de etiketlenir; kupon hangi havuzdaysa o havuzun değeri ilk sırada gösterilir.
function horseAgfValues(horse) {
  const values = Array.isArray(horse?.agfValues)
    ? horse.agfValues.map(Number).filter((value) => Number.isFinite(value) && value >= 0 && value <= 100)
    : [];
  const distinct = [...new Set(values)];
  return distinct.length >= 2 ? distinct : [];
}
function formatAgfPair(horse) {
  const values = horseAgfValues(horse);
  const active = Number(horse?.agf);
  if (!values.length) return formatAgf(active);
  const pool = Number(horse?.agfPool) || 0;
  const ordered = pool === 1
    ? [values[0], values[values.length - 1]]
    : [values[values.length - 1], values[0]];
  const labels = pool === 1 ? ["1. Altılı", "2. Altılı"] : ["2. Altılı", "1. Altılı"];
  const primary = Number.isFinite(active) && active > 0 ? active : ordered[0];
  return `%${primary} <small class="agf-pool-note">(${labels[0]} ${formatAgf(ordered[0])} · ${labels[1]} ${formatAgf(ordered[1])})</small>`;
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

// v311 — Çift katmanlı denetim raporu kartı. Alt robotların yerel kalkanları ve Baş
// Orkestratör son onay kilidi; her katmanın durumu ve onarım/hata notu görünür.
function auditReportMarkup(coupon) {
  const report = coupon?.auditReport;
  if (!report) return "";
  const badge = report.badge || { key: "pass", label: "Çift Katmanlı Kalkan" };
  const badgeClass = badge.key === "pass" ? "good" : "warn";
  const rows = (report.layers || []).map((layer) => {
    const status = layer.present ? (layer.ok ? "GEÇTİ" : "RED") : (layer.required ? "EKSİK" : "—");
    const cls = layer.ok ? "good" : "warn";
    const notes = [...(layer.errors || []), ...(layer.repairs || [])].slice(0, 4);
    return `<tr><td>${escapeHtml(layer.label)}</td><td><span class="intel-badge ${cls}">${status}</span></td><td>${notes.length ? notes.map((note) => escapeHtml(note)).join("<br>") : "—"}</td></tr>`;
  }).join("");
  const fallbackNote = coupon.masterDegraded
    ? `<p class="coupon-intro"><strong>Kalkan uyarısı:</strong> otomatik onarımlar yetmedi; kupon <strong>1 at/ayak güvenli tabana düşürülmedi</strong>. Planlayıcının AGF sırasına göre kurduğu normal slot dağılımı korunuyor. Detay için denetim raporuna bakın.</p>`
    : "";
  return `<details class="audit-report" open data-audit-badge="${escapeHtml(badge.key)}"><summary>🛡️ Çift Katmanlı Denetim Raporu · <span class="intel-badge ${badgeClass}">${escapeHtml(badge.label)}</span></summary><p class="hint">Alt robotların yerel kalkanları (parser · analiz · kupon) ve Baş Orkestratör son onay kilidi. Hiçbir hatalı veri UI'ya çıkmaz; onarım en fazla 3 deneme, olmazsa plan AGF sırasına göre korunur (1 at/ayak güvenli yedeğe düşülmez). Kupon slot seçiminde <strong>AGF sırası ana referanstır</strong>; puanlama çekirdeği ölçülmüş AGF/oran harmanını korur.</p>${fallbackNote}<div class="analysis-table-wrap"><table class="analysis-table"><thead><tr><th>Katman</th><th>Durum</th><th>Not</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
}

// Kuponu kuran kural, kullanıcıya tek cümleyle (lib/free-single.js; yabancıda 300 TL ve üstü lib/value-ladder.js).
function couponRuleText(coupon) {
  if (coupon.freeSingle && coupon.budget < window.RaceFreeSingle.UPPER_BUDGET) return "300 TL'nin altında para, 6/6 ihtimali en yüksek dağılıma gider: tek sayısını bu hesap belirler, karışık ayağa da tek yazabilir; bütçe değişince atlar da değişebilir.";
  if (coupon.freeSingle) return "Para, 6/6 ihtimalini en çok artıran atlara gider: tek sayısını bu hesap belirler, karışık ayağa da tek yazabilir. 300 TL'den başlayarak bütçe artınca yeni at eklenir, seçili hiçbir at çıkmaz.";
  return `${coupon.budget <= window.RaceValueLadder.LOW_BUDGET ? "En net iki ayak tek kalır." : "Her durakta 6/6 ihtimalini en çok artıran dağıtım seçilir."} Entropisi en yüksek iki ayak tek yazılmaz. ${coupon.budget < window.RaceFreeSingle?.UPPER_BUDGET ? "" : "Bütçe artınca yeni at eklenir, önceki bütçede seçilen hiçbir at çıkmaz."}`.trim();
}
// Olasılık motorunun kupon kartı: atın yanında kazanma olasılığı, ayağın altında tek cümle gerekçe. Altı ayağı
// bağlayan metin yalnız Usta Strateji Özeti'ndedir; eski merdivenin notları bu kartta tekrarlanmaz.
function formatProbabilityCoupon(coupon, poolTitle, races) {
  const engine = window.RaceStrategySummary;
  const number = (horse) => (Number.isSafeInteger(horse.number) && horse.number > 0 ? `#${horse.number}` : "No belirtilmemiş");
  const legs = coupon.picks.map((pick, index) => {
    const horses = pick.ranked.slice(0, pick.count).map((unit) => {
      const partners = unit.isCoupled && unit.members?.length > 1
        ? `<small class="coupon-coupling-note">Eküri ortağı: ${unit.members.slice(1).map((member) => `${number(member)} ${escapeHtml(member.name)}`).join(", ")}. Eküri grubu tek seçimdir; ortak kazanırsa da bu seçim kazanır.</small>` : "";
      return `<span class="coupon-horse">${number(unit)} ${escapeHtml(unit.name)} <small>${engine.percent(window.RaceValueLadder.chanceOf(unit))}</small></span>${partners}`;
    }).join("");
    return `<li class="coupon-leg"><strong>${index + 1}. Ayak - Koşu ${pick.no} · <span class="difficulty-label difficulty-${escapeHtml(pick.difficulty?.key || "unknown")}">${escapeHtml(pick.difficulty?.label || "Belirsiz")}</span></strong><div class="coupon-horses">${horses}</div><p class="coupon-leg-reason">${escapeHtml(coupon.freeSingle ? window.RaceFreeSingle.legReason(engine, pick, index) : engine.legReason(pick, index))}</p></li>`;
  }).join("");
  const usage = coupon.budget > 0
    ? `${coupon.total.toFixed(2)} TL / ${coupon.budget.toFixed(2)} TL · bütçenin %${Math.round((coupon.total / coupon.budget) * 100)}'i`
    : "Bütçe sınırı yok";
  const next = coupon.nextStep;
  const fill = coupon.budget > 0
    ? `<p class="coupon-intro coupon-budget-usage">Kullanılmayan ${Math.max(0, coupon.budget - coupon.total).toFixed(2)} TL${next ? ` · sonraki genişleme ${next.cost.toFixed(2)} TL (${next.leg}. ayak ${next.from}→${next.to})` : ""}</p>` : "";
  const floor = Number(coupon.safeMinimumCost) || 0;
  const economy = coupon.economy
    ? `<div class="alert warning" data-budget-fit="1"><strong>Girilen bütçe güvenli tabanın (${floor.toFixed(2)} TL) altındadır;</strong> bütçenize sığdırılmış kurgu aşağıdadır, bazı ayaklar zorunlu olarak tek atla geçildi. Güvenli taban ${coupon.safeMinimumColumns ?? "—"} kolon: iki tek, dört ayakta en az 2 at.${coupon.safeCoupon ? " Önerilen güvenli taban kuponu ikinci kartta." : ""}</div>` : "";
  const full = coupon.picks.filter((pick) => pick.foreignAll);
  const fullNote = full.length ? `<p class="coupon-intro coupon-foreign-full">${escapeHtml(full.map((pick) => `${pick.no}. koşu HEPSİ (H): ${pick.count} atın tamamı seçildi`).join(" · "))}</p>` : "";
  const unitPrice = coupon.columns > 0 ? coupon.total / coupon.columns : null;
  const costs = [4, 5, 6].map((target) => window.CouponOptimizer.coverageCost(coupon, target, unitPrice)).filter(Boolean);
  const notes = [
    `<p class="coupon-auto-mode"><strong>Kural.</strong> ${couponRuleText(coupon)}</p>`,
    lastPreRaceCheck,
    costs.length ? `<p class="coupon-intro">Bütün ayaklarda en az N at: ${costs.map((cost) => `${cost.target} → ${cost.columns} kolon / ${cost.total.toFixed(2)} TL`).join(" · ")}.</p>` : "",
    `<p class="coupon-intro">6/6 düşük olasılıklı bir hedeftir; dar bütçede 5/6 veya 4/6 daha gerçekçidir. Kupon getirisi garanti değildir.</p>`
  ].join("");
  commentarySources.set(poolTitle, { coupon, races, poolTitle });
  const safeCard = coupon.safeCoupon
    ? formatCoupon(coupon.safeCoupon, `Önerilen Güvenli Taban Kuponu (${Number(coupon.safeCoupon.total || 0).toFixed(2)} TL)`, races) : "";
  return `<article class="card coupon-detail"><header><h3>${escapeHtml(poolTitle)}</h3><div class="coupon-total"><strong>${coupon.columns} kolon · ${coupon.total.toFixed(2)} TL</strong><span>${usage} · gerçek bahis yapılmaz</span></div></header>${fill}${fullNote}${economy}<ol class="coupon-legs">${legs}</ol><div class="commentary-tools"><button type="button" class="btn secondary btn-small" data-copy-commentary="${escapeHtml(poolTitle)}">Özeti ve kuponu kopyala</button></div>${coupon.auditReport?.badge?.key === "pass" ? "" : auditReportMarkup(coupon)}<details class="coupon-notes"><summary>Kupon kuralı ve notlar</summary>${lazyBodySlot(notes, "coupon")}</details></article>${safeCard}`;
}
function formatCoupon(coupon, poolTitle, races = []) {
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
  if (coupon.valueOrder) return formatProbabilityCoupon(coupon, poolTitle, races);

  const safeFloorCost = Number(coupon.safeMinimumCost) || 0;
  const economyNote = coupon.economy
    ? `<div class="alert warning"><strong>Ekonomik kurgu · yüksek risk.</strong> ${escapeHtml(coupon.economyReason || "Bütçe güvenli tabanın altında.")} Güvenli taban ${coupon.safeMinimumColumns ?? "—"} kolon · ${safeFloorCost.toFixed(2)} TL. Bu kurgu bütçenize sığdırılmıştır; bazı ayaklarda tek at olabilir ve model 1. atı garanti edilmez. Bütçeyi güvenli tabana çıkarırsanız sistem korumalı iki-at kurgusuna döner.</div>`
    : "";
  // Düşük bütçe: boş ekran yok. Üstte net bilgi notu, altta bütçe içi kurgu + güvenli taban kartı.
  const budgetFitNote = coupon.economy && coupon.safeCoupon && safeFloorCost > 0
    ? `<div class="alert warning" data-budget-fit="1"><strong>Girilen bütçe güvenli tabanın (${safeFloorCost.toFixed(2)} TL) altındadır;</strong> bütçenize sığdırılmış kurgu aşağıdadır. Önerilen güvenli taban kuponu ikinci kartta.</div>`
    : "";
  const safeFloorCard = coupon.safeCoupon
    ? formatCoupon(coupon.safeCoupon, `Önerilen Güvenli Taban Kuponu (${Number(coupon.safeCoupon.total || 0).toFixed(2)} TL)`, races)
    : "";
  const protectionNote = coupon.economy
    ? ""
    : `<p class="coupon-auto-mode"><strong>${coupon.fullFill ? "En verimli dağıtım." : "Kademeli dağıtım."}</strong> Her ayağın at sırası bütçeden bağımsızdır${coupon.valueOrder ? `. Atlar kazanma olasılığı sırasıyla yazılır. ${couponRuleText(coupon)}` : "; bütçe artınca yeni at eklenir, önceki bütçede seçilen hiçbir at çıkmaz."}${coupon.valueOrder ? "" : coupon.fullFill ? " Her adımda kolon başına en çok kazanma payı ekleyen at seçildi." : ""}</p>`;
  const poolConfidence = couponPoolConfidenceLabel(coupon);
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
    ? `<p class="coupon-intro">${[formWildcardText, surpriseWildcardText, formWildcards.length ? "Arşivde (242 havuz, 600 TL) form modu 6/6'yı 15, standart mod 13 kez tuttu; fark şans sınırı içinde." : "", surpriseWildcards.length ? "Aynı ölçümde 4/6 ve üstü sürpriz modunda %50, form modunda %54." : "", `Maliyet ${coupon.total.toFixed(2)} TL.`].filter(Boolean).join(" ")}</p>`
    : (coupon.smallSixMode === "form" || coupon.smallSixMode === "form+surprise" || coupon.smallSixMode === "form+surprise4")
      ? `<p class="coupon-intro">Form ve sürpriz adayları 4. seçimden sonra eklenir; bu bütçede hiçbir ayak o genişliğe ulaşmadı, kupon standart modla aynı.</p>`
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
  const startRiskText = window.RaceStartExperience?.riskLabel?.(coupon, unitPrice, formatAgf) || "";
  const startRiskNote = startRiskText
    ? `<p class="coupon-intro coupon-start-risk">${escapeHtml(startRiskText)}</p>`
    : "";
  const longshotNote = coupon.longshotSingles?.length
    ? `<div class="alert">Uyarı: ${coupon.longshotSingles.map((entry) => `${entry.no}. koşu #${entry.number ?? "?"} ${escapeHtml(entry.name || "isimsiz at")} (piyasa sırası #${entry.marketRank})`).join(", ")} tek at seçildi ve piyasa sıralaması 4'ün dışında. Bu kupon piyasa koruması açısından güvenli değildir; bütçeyi artırıp kapsamı genişletin veya bu kuponu oynamayın.</div>`
    : "";
  const narrowedNote = coupon.budgetNarrowed && !coupon.budgetExceeded && !coupon.budgetCoverageLimited
    ? `<div class="alert">Bütçe üst sınırına uymak için bazı ayaklarda daha az at seçildi; seçim sayısı tam kapsamın altında.</div>`
    : "";
  // v290: bütçe kaos ayakları 4 atla kapatmaya yetmediğinde sistemi kilitlemez; en güvenli
  // sığan kurguyu kurar ve bunu açıkça söyler (Adım 5 / deadlock koruması).
  const chaosShort = Array.isArray(coupon.picks) && coupon.picks.some((pick) => pick && pick.chaosLeg === true && Number(pick.count) < 4);
  // Uyarı yalnızca bütçe gerçekten kısıtladığında gösterilir; normal, tam dolu planda
  // ("bütçe bitti" tek başına) her kuponda çıkıp alarm yorgunluğu yaratıyordu.
  const chaosBudgetNote = chaosShort && (coupon.economy || coupon.budgetCoverageLimited)
    ? `<div class="alert">Seçilen bütçe tüm kaos ayakları 4 atla kapatmak için yetersiz, maksimum kapsama göre optimize edildi.</div>`
    : "";
  // v291: veri eksik (yurt dışı) kartlarda AGF ilk-2 koruması ve akıllı ayak dağıtımı görünür olsun.
  const thinPicks = Array.isArray(coupon.picks) ? coupon.picks.filter((pick) => pick?.thinDataMode) : [];
  const bankoPicks = thinPicks.filter((pick) => pick?.bankoCandidate);
  const riskPicks = thinPicks.filter((pick) => pick?.riskLeg);
  const maidenPicks = thinPicks.filter((pick) => pick?.thinProfile === "maiden");
  const foreignPicks = thinPicks.filter((pick) => pick?.thinProfile !== "maiden");
  const fallbackNoteParts = [];
  if (foreignPicks.length) {
    fallbackNoteParts.push(`Veri eksik modu (${foreignPicks.length}/${coupon.picks.length} ayak): yalnız AGF + Ganyan + Son 6 + jokey/antrenör + sıklet kullanılıyor, diğer ölçütler kapatıldı.`);
  }
  if (maidenPicks.length) {
    fallbackNoteParts.push(`Maiden veri koruması (${maidenPicks.length}/${coupon.picks.length} ayak): HP/derece boş olduğu için puan galop + pedigri + AGF ağırlıklı.`);
  }
  const dataFallbackNote = thinPicks.length
    ? `<p class="coupon-auto-mode">${fallbackNoteParts.join(" ")} AGF ilk 2 atı korunuyor${bankoPicks.length ? `; banko adayı ${bankoPicks.map((pick) => `${pick.no}. koşu`).join(", ")} ayağına fazla at yazılmadı` : ""}${riskPicks.length ? `; ekstra at hakları yüksek riskli ${riskPicks.map((pick) => `${pick.no}. koşu`).join(", ")} ayaklarına aktarıldı` : ""}.</p>`
    : "";
  const warning = coupon.budgetExceeded
    ? `<div class="alert">Hesaplanan kupon bütçe üst sınırını aşıyor (${coupon.total.toFixed(2)} TL / ${coupon.budget.toFixed(2)} TL). Bu kupon bütçeye uygun değildir.</div>`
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
    // Tek at kalan ayak "Kaos ayak" olarak ETİKETLENMEZ (KURAL B). Etiket tek kaynaktan gelir:
    // coupon-protection.planProtected → v290.labelForCount (doğrulanmış banko / bütçe / sahadaki tek at).
    const singleLeg = Number(pick.count) === 1 && (pick.ranked?.length || 0) > 1;
    const legLabel = pick.difficulty?.label
      || (singleLeg ? "Tek at" : "Belirsiz");
    const legKey = pick.difficulty?.key || (singleLeg ? "banko" : "unknown");
    // v291 veri eksik modu: banko adayı ayağa fazla at yazılmaz, ekstra at yüksek riskli ayağa gider.
    const legFlags = [
      pick.bankoCandidate ? `<span class="intel-badge good" title="${escapeHtml(pick.bankoCandidateReason || "AGF lideri %45 ve üzeri veya açık ara puan farkı: bu ayağa 3'ten fazla at yazılmaz")}">Banko adayı${Number.isFinite(Number(pick.bankoCandidateShare)) && Number(pick.bankoCandidateShare) > 0 ? ` · AGF %${Number(pick.bankoCandidateShare).toFixed(0)}` : ""}</span>` : "",
      pick.riskLeg ? `<span class="intel-badge warn" title="${escapeHtml(pick.riskLegReason || "Satış/handikap veya ilk-4 AGF %12-26 bandı")}: ekstra at hakları buraya aktarılır">Yüksek riskli ayak</span>` : "",
      pick.thinDataMode ? `<span class="intel-badge" title="${pick.thinProfile === "maiden" ? "HP/derece boş: puan galop + pedigri + AGF ağırlıklı" : "Derece/idman/HP eksik: yalnız AGF + Ganyan + Son 6 + jokey/antrenör + sıklet"}">${pick.thinProfile === "maiden" ? "Maiden veri koruması" : "Veri eksik modu"}</span>` : ""
    ].filter(Boolean).join(" ");
    // v329 — TEK ETİKET KURALI: aynı ayağa iki farklı sınıflandırıcının etiketi basılmaz.
    // Önce plan etiketi (pick.difficulty ← v290.labelForCount) ile kupon motoru rozeti
    // (pick.engineLabel ← coupon-engine.labelForLeg) yan yana yazılıyordu ve iki farklı kaos
    // tanımı yüzünden "Kaos ayak" + "Bütçe Dar (1 at)" / "Kilit Ayak - Value Tek" gibi
    // çelişkiler doğuyordu. Plan etiketi tek yetkili kaynaktır; motor rozeti veri olarak kalır.
    const engineLabel = "";
    return `<li class="coupon-leg"><strong>${legIndex + 1}. Ayak - Koşu ${pick.no} · <span class="difficulty-label difficulty-${escapeHtml(legKey)}">${escapeHtml(legLabel)}</span>${engineLabel ? ` ${engineLabel}` : ""}${legFlags ? ` ${legFlags}` : ""}</strong><div class="coupon-horses">${labels}</div><details class="coupon-leg-detail"><summary>Ayak gerekçesi</summary><p class="coupon-leg-reason">${escapeHtml(window.CouponOptimizer.describeLegSelection(pick))}</p>${v309LegStrategyMarkup(pick, legIndex)}</details></li>`;
  }).join("");
  const couponIntro = "Bütçe üst sınırı içinde model önerisi. Eküri grubu tek seçim sayılır; gerçek bahis yapılmaz.";
  const detailNotes = `<p class="coupon-intro">Kupon, bütçe tam kapsamı karşılamadığında kapsam daraltılır ve tek-at seçimleri doğrulanmış/güvenli kabul edilmez.</p>${protectionNote}${narrowedNote}${lastPreRaceCheck}${marketCoverageNote}${poolQualityNote}${startRiskNote}${wildcardNote}${budgetForCoverageNote}${coverageCostNote}${expectationNote}${lowConfidenceNote}${completed}${marketFavoriteNote}${marketContenderNote}${coverageNote}${excludedNote}`;
  const extraSuggestions = singleRecommendationsMarkup(coupon);
  const commentary = couponCommentaryShell(coupon, races, poolTitle);
  // v282: bütçe kullanım oranını net göster (ör. "96 kolon · 120.00 TL / 120.00 TL · bütçenin %100'ü").
  const budgetUsage = coupon.budget > 0
    ? `${coupon.total.toFixed(2)} TL / ${coupon.budget.toFixed(2)} TL · bütçenin %${Math.round((coupon.total / coupon.budget) * 100)}'i`
    : "Bütçe sınırı yok";
  // P0-1 BÜTÇE ŞEFFAFLIĞI: kullanılmayan tutar + KURAL A yürüyüşünün durduğu adım.
  // Örnek: "Kullanılmayan: 260.00 TL · bir sonraki adım 675.00 TL (4. ayak 4→5)".
  const budgetFillNote = (() => {
    if (!(coupon.budget > 0)) return "";
    // v330 — kullanılmayan tutar HER ZAMAN bütçe − tutar (tek kaynak, plan alanına güvenilmez).
    const unused = Math.max(0, Math.round((coupon.budget - coupon.total) * 100) / 100);
    // Geçersiz/sığmayan bir sonraki adım gizlenir; kullanıcıya yanlış hedef gösterilmez.
    const rawNext = coupon.nextStep;
    const next = rawNext
      && Number.isFinite(Number(rawNext.leg)) && Number(rawNext.leg) >= 1 && Number(rawNext.leg) <= 6
      && Number.isFinite(Number(rawNext.from)) && Number.isFinite(Number(rawNext.to))
      && Number(rawNext.to) > Number(rawNext.from)
      && Number.isFinite(Number(rawNext.cost)) && Number(rawNext.cost) > 0
      && Number(rawNext.cost) > unused
      ? rawNext : null;
    if (coupon.fullFill) {
      return `En verimli dağıtım · kullanılmayan ${unused.toFixed(2)} TL${next ? ` · sonraki genişleme ${next.cost.toFixed(2)} TL (${next.leg}. ayak ${next.from}→${next.to})` : ""}`;
    }
    if (next) {
      return `Kullanılmayan: ${unused.toFixed(2)} TL · bir sonraki adım ${next.cost.toFixed(2)} TL (${next.leg}. ayak ${next.from}→${next.to})`;
    }
    if (unused > 0.005) {
      return `Kullanılmayan: ${unused.toFixed(2)} TL · tüm ayaklar tam kapsamda, genişletilecek adım kalmadı`;
    }
    return "Bütçe tamamen kullanıldı";
  })();
  const budgetFillMarkup = budgetFillNote
    ? `<p class="coupon-intro coupon-budget-usage">${escapeHtml(budgetFillNote)}</p>`
    : "";
  // Yabancı kart: en fazla 6 atlı ayakta tek at dışarıda bırakılmaz (N-1 → HEPSİ).
  const foreignFullLegs = coupon.picks.filter((pick) => pick.foreignAll);
  const foreignFullMarkup = foreignFullLegs.length
    ? `<p class="coupon-intro coupon-foreign-full">${escapeHtml(foreignFullLegs.map((pick) => `${pick.no}. koşu HEPSİ (H): ${pick.count} atın tamamı seçildi`).join(" · "))}</p>`
    : "";
  const contextualBlock = contextualCouponMarkup(coupon);
  const contextSelectionBlock = contextSelectionMarkup(coupon);
  return `<article class="card coupon-detail"><header><h3>${escapeHtml(poolTitle)}</h3><div class="coupon-total"><strong>${coupon.columns} kolon · ${coupon.total.toFixed(2)} TL</strong><span>${budgetUsage} · gerçek bahis yapılmaz</span></div><p class="coupon-intro">${couponIntro}</p>${poolConfidence ? `<p class="coupon-auto-mode">${escapeHtml(poolConfidence)}</p>` : ""}${dataFallbackNote}</header>${contextSelectionBlock}${contextualBlock}${budgetFillMarkup}${foreignFullMarkup}${budgetFitNote}${economyNote}${longshotNote}${warning}${chaosBudgetNote}${auditReportMarkup(coupon)}<ol class="coupon-legs">${legs}</ol>${commentary}<details class="coupon-notes"><summary>Kupon gerekçesi, kapsam ve ek öneriler</summary>${lazyBodySlot(`${detailNotes}${extraSuggestions}`, "coupon")}</details></article>${safeFloorCard}`;
}
// Yalnız 1. ve 2. Altılı Ganyan kurulur.
const POOL_KEYS = ["first", "second"];
const POOL_ORDINALS = ["Birinci", "İkinci"];
function getPoolKey(index) {
  return POOL_KEYS[index] || `pool${index + 1}`;
}
function getPoolLabel(poolKey) {
  const knownIndex = POOL_KEYS.indexOf(poolKey);
  if (knownIndex >= 0) return `${POOL_ORDINALS[knownIndex]} altılı`;
  const numberedPool = /^pool(\d+)$/.exec(poolKey);
  return numberedPool ? `Altılı ${numberedPool[1]}` : "Altılı";
}
// Elle yazılan birim fiyat KARTA bağlıdır: kilit, fiyatın yazıldığı bültenin kimliğine
// (`venue|ilk koşu satırı`) işaretlenir. Yeni bülten yapıştırıldığında kimlik değişir ve otomatik
// algılama devralır; aynı bültende küçük bir düzeltme yapıldığında kullanıcının değeri korunur.
let lastCardKey = "";
let manualUnitCardKey = "";
function unitPriceCardKey(venueText, rawText) {
  const firstRace = String(rawText || "").split(/\r?\n/).find((line) => /^\s*\d{1,2}\.\s*(?:Koşu|Kosu|Race)\b/i.test(line)) || "";
  return `${String(venueText || "").trim()}|${firstRace.trim().slice(0, 48)}`;
}
function updateUnitPriceHint({ apply = false, venueText = "", foreign = false, rawText = "" } = {}) {
  const input = $("birimInput");
  const hint = $("birimFiyatOneri");
  if (!input) return;
  // When the parser resolves no venue, the bulletin text still names the meeting, so it is the
  // fallback source. The optimizer ignores it for a domestic card (a Turkish course name wins).
  const hintText = String(venueText || "").trim() || String(rawText || "").slice(0, 4000);
  // v300: fiyat `config/rules.json` → unitPrices; yabancılık kararı parser ülke kodu, başlık metni
  // ve (yeni) bülten satırlarındaki ülke kodları / döviz işaretinden gelir. Hipodrom başlığı
  // yapıştırılmasa bile "(ARG)" satırları kartı Yabancı (1,00 TL) yapar.
  // The hint is advisory: a parser or module failure must never stop typing or analysis.
  const detected = window.RaceErrorBoundary?.guard
    ? window.RaceErrorBoundary.guard("unit-price", () => window.RaceUnitPrice?.resolveUnitPrice?.({ venueText: hintText, rawText, foreign }), null)
    : window.RaceUnitPrice?.resolveUnitPrice?.({ venueText: hintText, rawText, foreign });
  const recommended = detected && finiteOrNull(detected.price) !== null
    ? detected
    : { price: 1.25, label: "TJK Yerli 6'lı Ganyan (varsayılan)" };
  const kindLabel = recommended.foreign ? "Yabancı - Otomatik" : "Yerli - Otomatik";
  if (hint) hint.textContent = `Önerilen birim: ${recommended.price.toFixed(2)} TL · ${kindLabel} · ${recommended.label}`;
  lastCardKey = unitPriceCardKey(venueText || hintText, rawText);
  const current = String(input.value ?? "").trim();
  // Kilit yalnız elle yazıldığı KART için geçerlidir; kart kimliği değişince otomatik devralır.
  const manual = input.dataset.auto === "false" && current !== "" && manualUnitCardKey === lastCardKey;
  if (apply && !manual) {
    input.value = recommended.price.toFixed(2);
    input.dataset.auto = "true";
  }
}

// A manual unit price survives typing, but a new bulletin (paste or clear) re-enables
// detection so a domestic card cannot keep a foreign 1.00 TL price (or the reverse).
function resetUnitPriceAuto() {
  const input = $("birimInput");
  if (input) input.dataset.auto = "true";
  // Yeni bülten / temizleme: elle fiyat kilidi ve kart kimliği sıfırlanır.
  manualUnitCardKey = "";
  lastCardKey = "";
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

// Metin anahtarı (şerit / hipodrom önbelleği). Arşiv kaydının `bulletinFingerprint(kind, record)`
// işleviyle AYNI ADI TAŞIYAMAZ: aynı ad her yeni bülteni bir öncekinin üzerine yazdırıyordu.
function bulletinTextKey(text) {
  const value = String(text || "");
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) hash = (hash * 31 + value.charCodeAt(index)) % 2147483647;
  return `${value.length}:${hash}`;
}

function venueDetectionFor(text, metadata) {
  const key = bulletinTextKey(text);
  if (venueDetection.key === key) return venueDetection;
  const candidates = (window.RaceVenueDetection?.domesticCandidates?.(text) || []).slice(0, 3);
  const record = { key, candidates, city: "", hits: 0, total: 0, runnerUp: null, pending: null };
  venueDetection = record;
  if (candidates.length < 2) return record;
  const date = metadata?.date || "";
  if (!date) return record;
  // Parsing every runner is the expensive part of a paste, so it runs only when the header
  // really lists several candidate tracks and the card carries a date to query workouts with.
  const horseNames = (window.RaceParser?.parseRacesDetailed?.(programBulletinText(text))?.races || [])
    .flatMap((race) => (race.horses || []).map((horse) => horse.name))
    .filter(Boolean);
  if (!horseNames.length) return record;
  record.pending = (async () => {
    const workoutsByCity = {};
    await Promise.all(candidates.map(async (city) => {
      try {
        const response = await fetch(`/api/workouts?date=${encodeURIComponent(date)}&city=${encodeURIComponent(city)}`, { headers: { Accept: "application/json" } });
        if (!response.ok) return;
        const payload = await response.json();
        if (payload.status !== "unavailable" && Array.isArray(payload.rows)) workoutsByCity[city] = payload.rows;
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

// Kart başlığı (tarih, hipodrom) karşılaştırma/idman tablosunun satırlarından okunmaz.
function bulletinMetadata(text) {
  const source = String(text || "");
  return window.RaceParser.parseBulletinMetadata(window.RaceActiveTrack?.headerText?.(source) ?? source);
}
let venueMetadataCache = { key: "", metadata: null, venues: [] };
function metadataWithActiveTrack(text, metadata, venues) {
  const active = window.RaceActiveTrack?.resolve?.(text, { venues }) || null;
  if (!active?.city) return metadata;
  // The parser already resolves a single unambiguous venue. The active block only overrides it
  // when the page lists several meetings (the menu trap) or when the venue was not in the parser
  // list at all (e.g. a foreign track not in FOREIGN_VENUES).
  if (venues.length > 1 || !metadata.city || metadata.countryCode !== active.countryCode) {
    return { ...metadata, city: active.city, country: active.country, countryCode: active.countryCode, activeTrack: active.source };
  }
  return metadata;
}
function venueMetadataFor(text) {
  const key = bulletinTextKey(text);
  if (venueMetadataCache.key === key) return venueMetadataCache;
  const programText = programBulletinText(text);
  let metadata = bulletinMetadata(programText);
  // v330 — hipodrom başlığı ("İZMİR 12.09.2026") idman bloğu ayrılırken düşebiliyor. Program
  // metninde pist okunamadıysa HAM metinden de okunur; böylece doğru kart yabancı sayılıp
  // 1.00 TL'ye düşmez. Menü satırları parser tarafından zaten elenir.
  if (!metadata?.city && !metadata?.countryCode) {
    const rawMetadata = bulletinMetadata(text);
    if (rawMetadata?.city || rawMetadata?.countryCode) {
      metadata = {
        ...metadata,
        ...(rawMetadata.city ? { city: rawMetadata.city } : {}),
        ...(rawMetadata.country ? { country: rawMetadata.country } : {}),
        ...(rawMetadata.countryCode ? { countryCode: rawMetadata.countryCode } : {})
      };
    }
  }
  const venues = window.RaceParser.parseBulletinVenues?.(programText) || [];
  venueMetadataCache = { key, metadata: metadataWithActiveTrack(programText, metadata, venues), venues };
  return venueMetadataCache;
}

// The parser's country code is authoritative. When it is missing, a header whose candidate
// tracks are all foreign is still a foreign card; a mixed (Karma) header is not.
function venueIsForeign(metadata, venues) {
  const code = String(metadata?.countryCode || "").toLocaleUpperCase("tr-TR");
  if (code) return code !== "TR";
  const list = Array.isArray(venues) ? venues.filter((venue) => venue?.countryCode) : [];
  if (!list.length) return false;
  return list.every((venue) => String(venue.countryCode).toLocaleUpperCase("tr-TR") !== "TR");
}

function syncVenueFromBulletin(text, options = {}) {
  if (!window.RaceParser?.parseBulletinMetadata) return;
  // Fiyat kararı idman bloğu ayrılmadan ÖNCEKİ tam metinden verilir: splitWorkout toplantı
  // başlığını düşürebiliyor ve başlıksız yerli kart (resmî TJK CSV) yabancı sanılabiliyor.
  const priceText = String(options.rawText || text || "");
  const programText = programBulletinText(text);
  let metadata;
  let venues;
  try {
    ({ metadata, venues } = venueMetadataFor(text));
  } catch {
    setVenueNotice("Hipodrom otomatik algılanamadı; analiz hipodrom etiketi olmadan başlar.", true);
    updateUnitPriceHint({ apply: true, venueText: "", foreign: Boolean(window.RaceUnitPrice?.looksForeignBulletin?.(priceText)), rawText: priceText });
    return;
  }
  const venueText = [metadata.city, metadata.country].filter(Boolean).join(" · ");
  // v300: hipodrom başlığı yoksa kart satırlardaki ülke kodlarından (ARG/USA/…) tanınır.
  // Hipodromu bilinen yerli kart, aygırların ülke kodları ("(USA)") yüzünden yabancı fiyatına düşmez.
  const foreign = isForeignCardText(priceText, metadata, venues, metadata);
  if (metadata.city) {
    setVenueNotice(`${venueText} otomatik algılandı.`);
    updateUnitPriceHint({ apply: true, venueText, foreign, rawText: priceText });
    return;
  }
  const record = venueDetectionFor(programText, metadata);
  if (record.candidates.length > 1) {
    const describe = (detected) => {
      if (detected?.city) {
        setVenueNotice(`${detected.city} · hipodrom içerikten doğrulandı (idman listesinde ${detected.hits}/${detected.total} at eşleşti).`);
        updateUnitPriceHint({ apply: true, venueText: `${detected.city} · Türkiye`, foreign: false, rawText: priceText });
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
    updateUnitPriceHint({ apply: true, venueText: record.city ? `${record.city} · Türkiye` : venueText, foreign: record.city ? false : foreign, rawText: priceText });
    return;
  }
  setVenueNotice(venues.length > 1 ? "Bültende birden fazla hipodrom var; yarış kartından otomatik belirlenemedi, analiz hipodrom etiketi olmadan başlar." : "");
  updateUnitPriceHint({ apply: true, venueText, foreign, rawText: priceText });
}

function resolveVenue(metadata, text) {
  if (metadata.city) return { city: metadata.city, country: metadata.country || "", countryCode: metadata.countryCode || "" };
  const record = venueDetection;
  if (record?.city && (!text || record.key === bulletinTextKey(text))) {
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
  if (!analysisBelongsToActiveBulletin()) {
    return { error: "Bülten değişti; önceki bültene ait analizden kupon üretilmedi. Yeni bülteni analiz edin." };
  }
  const programText = programBulletinText(input);
  const parsed = lastParsedRaces.length
    ? { races: lastParsedRaces, warnings: [], blockingWarnings: [] }
    : parseRaces(programText);
  if (parsed.blockingWarnings.length) {
    return { error: `Bülten tam okunmadığı için altılı oluşturulmadı. ${parsed.blockingWarnings.join(" ")}` };
  }
  const venueCandidates = window.RaceParser.parseBulletinVenues?.(programText) || [];
  const metadata = metadataWithActiveTrack(programText, bulletinMetadata(programText), venueCandidates);
  const venue = resolveVenue(metadata, programText);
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
  const poolPlan = poolPlanOf(sortedRaces, input);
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
// Bitmiş veya başlamış ayağı olan altılı: kupon kurulmaz, bütçe açık altılıya kalır.
function expiredPoolMarkup(title, status) {
  const winners = status.winners.map((winner) => `${winner.no}. koşu ${winner.number ? `#${winner.number} ` : ""}${winner.name || "kazanan okunamadı"}`);
  const started = status.startedNos.map((no) => `${no}. koşu devam ediyor`);
  return `<section class="kurgu-pool" data-pool-expired="1"><h3>${escapeHtml(title)} · ${escapeHtml(window.RaceDay.EXPIRED_LABEL)}</h3><p class="muted">Bu altılı için kupon kurulmaz; bütçenin tamamı henüz koşulmamış altılıya aittir.</p><p class="hint">Sonuçlanan ayaklar: ${escapeHtml([...winners, ...started].join(" · "))}</p></section>`;
}
function kurguRecommendation(context, unit) {
  if (!context || context.error || !Array.isArray(context.poolPlan) || !context.poolPlan.length) return null;
  const pools = context.poolPlan.map(({ start, ordinal }) => {
    const poolKey = getPoolKey(ordinal - 1);
    const legs = context.sortedRaces.filter((race) => race.no >= start && race.no < start + 6);
    const complete = Array.from({ length: 6 }, (_, offset) => legs.some((race) => race.no === start + offset)).every(Boolean);
    const status = window.RaceDay.poolStatus(legs);
    return { start, ordinal, poolKey, complete: complete && !status.expired, legs, status };
  });
  if (!pools.some((pool) => pool.complete || pool.status.expired)) return null;
  return { pools, unit };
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
function formatTryAmount(value) {
  if (!Number.isFinite(value) || value <= 0) return "";
  if (value >= 1e6) return `${(value / 1e6).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} mn TL`;
  return `${Math.round(value).toLocaleString("tr-TR")} TL`;
}
function couponPoolConfidenceLabel(coupon) {
  const picks = Array.isArray(coupon?.picks) ? coupon.picks : [];
  if (picks.length !== 6) return "";
  const legs = picks.map((pick) => pick?.ranked || []);
  return window.RacePoolConfidence?.label?.(legs, coupon?.total) || "";
}
function readRankingSnapshot() {
  try {
    const raw = window.localStorage?.getItem(RANKING_SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function writeRankingSnapshot(snapshot) {
  try {
    window.localStorage?.setItem(RANKING_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // Storage may be unavailable; the warning is best-effort and must never block analysis.
  }
}
function renderRankingChangeWarning() {
  const target = $("rankingChangeWarning");
  if (!target) return;
  target.hidden = !lastRankingChangeWarning;
  target.textContent = lastRankingChangeWarning;
}
function updateRankingChangeWarning(races, date, city) {
  lastRankingChangeWarning = "";
  if (!window.RaceRankingWatch || !Array.isArray(races) || !races.length) {
    renderRankingChangeWarning();
    return;
  }
  try {
    const current = window.RaceRankingWatch.snapshotRaces(races);
    const previous = readRankingSnapshot();
    // Aynı tarih/hipodrom anahtarı farklı kartlara denk gelebilir; isim örtüşmesi yoksa
    // karşılaştırma yapılmaz (yanlış "sıralama değişti" uyarısı üretilmez).
    const comparable = previous && window.RaceRankingWatch.sameCard(previous.races, current);
    if (comparable && String(previous.date || "") === String(date || "") && normalize(previous.city || "") === normalize(city || "")) {
      const diff = window.RaceRankingWatch.diffSnapshots(previous.races, current);
      if (diff.changed) lastRankingChangeWarning = window.RaceRankingWatch.formatWarning(diff);
    }
    writeRankingSnapshot({ date, city, races: current, savedAt: new Date().toISOString() });
  } catch {
    lastRankingChangeWarning = "";
  }
  renderRankingChangeWarning();
}
// v309 — Çapraz kupon sigortası kartı (ortak ayaklar + yapılan işlemler).
// v309 — Ayağın kısa Türkçe strateji yorumu (Baş Orkestratör).
function v309LegStrategyMarkup(pick, legIndex) {
  if (activeEngineMode() !== "v309") return "";
  const selected = (pick.ranked || []).slice(0, Math.max(1, Number(pick.count) || 1));
  const payloads = selected.map(v309Payload).filter(Boolean);
  if (!payloads.length) return "";
  const leader = payloads[0];
  const count = Math.max(1, Number(pick.count) || 1);
  const solid = leader.flags?.includes("SOLID_FAVORITE");
  const surprise = selected.filter((unit) => v309Payload(unit)?.flags?.some((flag) => flag === "AMBUSH_CANDIDATE" || flag === "SMART_MONEY")).length;
  const veto = selected.filter((unit) => v309Payload(unit)?.flags?.includes("VETO")).length;
  const golden = selected.filter((unit) => v309Payload(unit)?.flags?.includes("GOLDEN_DEBUT")).length;
  const confidence = selected.reduce((sum, unit) => sum + (Number(v309Payload(unit)?.pModel) || 0), 0);
  const parts = [
    `${legIndex + 1}. ayakta ${count} at`,
    `kapsam payı %${v309Number(confidence * 100, 1)}`,
    solid ? "güçlü lider (SOLID)" : null,
    surprise ? `${surprise} pusu/smart-money adayı` : null,
    golden ? "GOLDEN_DEBUT var" : null,
    veto ? `${veto} VETO (tek ata indirilmez)` : null,
    pick.minPicks > 1 ? `taban ${pick.minPicks} at (zincir koruması)` : null
  ].filter(Boolean);
  return `<p class="coupon-leg-strategy"><strong>Orkestratör:</strong> ${escapeHtml(parts.join(" · "))}.</p>`;
}
function trackerRobotForeign() {
  if (bulletinIsForeign) return true;
  if (Array.isArray(lastParsedRaces) && lastParsedRaces.some((race) => window.RaceForeignEngine?.isForeignRace?.(race))) return true;
  return false;
}
// v321.0 — Kurgu ve Analiz sekmelerinin üstündeki takip robotu göstergesi. Bülten türüne
// göre otomatik değişir; mobil genişliği bozmamak için mevcut `.intel-badge` sınıfı kullanılır.
function trackerRobotBadgeMarkup() {
  const foreign = trackerRobotForeign();
  const label = foreign
    ? "🌍 Yabancı Analiz Robotu · Gny/Satış Kalkanı Aktif"
    : "🇹🇷 Yerli Analiz Robotu · Çekirdek Kilitli";
  const cls = foreign ? "warn" : "good";
  return `<span class="intel-badge ${cls}" data-tracker-robot="${foreign ? "foreign" : "domestic"}">${label}</span>`;
}
function trackerRobotBotsMarkup() {
  const report = window.RaceForeignEngine?.botReport?.(lastParsedRaces, { foreign: bulletinIsForeign });
  if (!report?.foreign || !Array.isArray(report.statuses) || !report.statuses.length) return "";
  const badges = report.statuses.map((bot) => `<span class="intel-badge good" data-foreign-bot="${escapeHtml(bot.id)}" data-status="${escapeHtml(bot.status)}">${escapeHtml(bot.label)}</span>`).join(" ");
  return `<span class="foreign-bots" data-foreign-bots="1" role="status" aria-label="${escapeHtml(report.summary)}">${badges}</span>`;
}
function renderTrackerRobotBadge() {
  const hasBulletin = Boolean(lastAnalyzedBulletin) || (Array.isArray(lastParsedRaces) && lastParsedRaces.length > 0);
  for (const id of ["trackerRobotKurgu", "trackerRobotAnaliz"]) {
    const target = $(id);
    if (!target) continue;
    target.innerHTML = hasBulletin ? trackerRobotBadgeMarkup() + trackerRobotBotsMarkup() : "";
  }
}
// v342 — MÜKERRER ÇİZİM YOK (SEKME GEÇİŞİ ANLIK): Kurgu sekmesine her basış aynı kuponu
// yeniden planlıyor, tüm kupon DOM'unu yeniden kuruyor, kupon arşivini yeniden yazıyor ve
// durumu diske kaydediyordu (ölçüm: ~70 ms). Çizim imzası değişmediyse ve hedef hâlâ dolu ise
// yeniden çizilmez. Planlama/kolon matematiği DEĞİŞMEZ: yalnız aynı girdinin ikinci çizimi atlanır.
let couponViewRenderedSignature = "";
function couponViewSignature() {
  const firstRun = Array.isArray(lastAnalysis) && lastAnalysis.length ? lastAnalysis[0] : null;
  return [
    activeBulletinId || "",
    String(lastAnalyzedBulletin || "").length,
    Array.isArray(lastAnalysis) ? lastAnalysis.length : 0,
    Array.isArray(lastParsedRaces) ? lastParsedRaces.length : 0,
    String(firstRun?.runId || ""),
    String($("butceInput")?.value ?? ""),
    String($("birimInput")?.value ?? ""),
    String($("smallSixMode")?.value ?? ""),
    $("fullFillToggle")?.checked ? "1" : "0",
    activeEngineMode()
  ].join("|");
}
function renderKurguCoupons() {
  // Teşhis: kaç kez gerçek kupon çizimi yapıldığı (tarayıcı kapısı mükerrer çizimi buradan ölçer).
  const target = $("kurguCoupons");
  const signature = couponViewSignature();
  if (target && target.childElementCount > 0
    && target.dataset.couponSignature === signature
    && couponViewRenderedSignature === signature) {
    return;
  }
  window.__yrCouponRenders = (window.__yrCouponRenders || 0) + 1;
  // A broken coupon view must never take the scoring screen down with it.
  try {
    renderKurguCouponsSafe();
    couponViewRenderedSignature = signature;
    if (target) target.dataset.couponSignature = signature;
  } catch (error) {
    console.error("Coupon render failed:", error);
    if (target) target.innerHTML = `<div class="alert error">Kupon görünümü oluşturulamadı; analiz sonuçları korunuyor. Sayfayı yenileyip yeniden deneyin.</div>`;
  }
  renderStrategySummary();
  renderGanyanValue();
}
// USTA STRATEJİ ÖZETİ — Kurgu ve Analiz ekranında aynı metin (lib/strategy-summary.js). Arşiv kanıtı kör
// testin özet dosyasından okunur; dosya gelmediyse kanıt cümlesi yazılmaz.
let blindSummaryData = null;
let blindSummaryRequest = null;
function loadBlindSummary() {
  if (blindSummaryData) return Promise.resolve(blindSummaryData);
  blindSummaryRequest ||= fetch("/data/coupon-blind-summary.json")
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then((data) => { blindSummaryData = data; return data; })
    .finally(() => { blindSummaryRequest = null; });
  return blindSummaryRequest;
}
function clearStrategySummary() {
  $("strategySummaryKurgu")?.replaceChildren();
  $("strategySummaryAnaliz")?.replaceChildren();
  $("ganyanValueList")?.replaceChildren();
}
// Usta Strateji Özeti'nin kaynakları: bültenin koşuları, bilgi tabanı (koşu gününden önceki sonuçlarla) ve kör test.
function strategyContext() {
  const scope = bulletinIsForeign ? "foreign" : "domestic";
  const races = lastParsedRaces || [];
  const learned = (analysisSnapshot?.raceKnowledge || raceKnowledge)?.at(scope, String(races[0]?.date || "").slice(0, 10)) || null;
  return { races, facts: learned?.facts || null, learnedTo: learned?.to || "", proof: blindSummaryData?.[scope]?.proof || null };
}
function strategySummaryNote() {
  const model = window.RaceWinModel?.[bulletinIsForeign ? "foreign" : "domestic"];
  if (!model) return "";
  const day = (value) => String(value || "").split("-").reverse().join(".");
  const date = String(lastParsedRaces?.[0]?.date || "");
  // Yerli kartı uzun geçmiş katmanı puanladıysa onun eğitim dönemi yazılır (v366).
  const history = window.RaceLongHistoryData;
  if (!bulletinIsForeign && raceLongHistory && window.RaceFeatureFlags?.isEnabled?.("longHistory") !== false && date > history.to) {
    return `Yerli olasılık modeli ${day(history.from)} – ${day(history.to)} arasındaki ${history.model.races.toLocaleString("tr-TR")} koşuyla eğitildi. 6/6 düşük olasılıklı bir hedeftir; kazanç garantisi yoktur.`;
  }
  return date && date >= model.from && date <= model.trainedTo
    ? `Bu kartın günü modelin eğitim döneminde (${day(model.from)} – ${day(model.trainedTo)}): sonuçları görmüş model bu kartta olduğundan iyi görünür.`
    : `Olasılık modeli ${day(model.from)} – ${day(model.trainedTo)} sonuçlarıyla eğitildi. 6/6 düşük olasılıklı bir hedeftir; kazanç garantisi yoktur.`;
}
function strategySummaryMarkup() {
  const engine = window.RaceStrategySummary;
  if (!engine || !lastAnalyzedBulletin || !lastAnalysis.length || !analysisBelongsToActiveBulletin()) return "";
  const context = strategyContext();
  const note = strategySummaryNote();
  const coupons = Object.values(lastCoupons).filter((coupon) => Array.isArray(coupon?.picks));
  if (coupons.length) {
    return coupons.map((coupon) => engine.markup(engine.forCoupon(coupon, context), `${POOL_ORDINALS[coupon.ordinal - 1] || coupon.ordinal} altılı · ${coupon.total.toFixed(2)} TL`, note)).join("");
  }
  const open = (lastParsedRaces || []).filter((race) => !race.finished && !race.inProgress);
  const races = open.map((race) => ({ no: race.no, ranked: window.RaceEkuri.selectionUnits(scoreRace(race, { snapshot: analysisSnapshot })) }));
  return engine.markup(engine.forRaces(races, context), `${races.length} koşu`, note);
}
function renderStrategySummary() {
  const html = window.RaceErrorBoundary.guard("strategySummary", strategySummaryMarkup, "") || "";
  for (const id of ["strategySummaryKurgu", "strategySummaryAnaliz"]) {
    const target = $(id);
    if (target && target.innerHTML !== html) target.innerHTML = html;
  }
  if (html && !blindSummaryData) loadBlindSummary().then(renderStrategySummary, () => { /* bağlantı yok: kanıt cümlesi yazılmaz, sonraki çizimde yeniden denenir */ });
}
// GANYANDA DEĞERLİ AT — yalnız yerli kart (lib/ganyan-value.js). Ekrandaki olasılığı okur; puanı, sırayı ve kuponu değiştirmez.
function ganyanValueMarkup() {
  const engine = window.RaceGanyanValue;
  if (!engine || bulletinIsForeign || window.RaceFeatureFlags?.isEnabled?.("ganyanValue") === false) return "";
  if (!lastAnalyzedBulletin || !lastAnalysis.length || !analysisBelongsToActiveBulletin()) return "";
  const history = window.RaceFeatureFlags?.isEnabled?.("longHistory") === false ? null : analysisSnapshot ? analysisSnapshot.raceLongHistory : raceLongHistory;
  const open = (lastParsedRaces || []).filter((race) => !race.finished && !race.inProgress);
  return engine.markup(engine.listOf(open.map((race) => {
    const horses = scoreRace(race, { snapshot: analysisSnapshot }).filter((horse) => horse.scratched !== true);
    // Kural yalnız uzun geçmiş modelinin olasılığıyla ölçüldü; o model koşuyu puanlayamadıysa ekrandaki olasılık v364'ündür.
    const state = history?.at(String(race.date || "").slice(0, 10));
    return { no: race.no, time: race.time, horses, measured: Boolean(state && window.RaceLongHistory?.predict(race, horses, state)) };
  })));
}
function renderGanyanValue() {
  const html = window.RaceErrorBoundary.guard("ganyanValue", ganyanValueMarkup, "") || "";
  const target = $("ganyanValueList");
  if (target && target.innerHTML !== html) target.innerHTML = html;
}
function marketPendingNote() {
  const market = window.RaceBulletinSession?.marketStatus?.(lastParsedRaces) || null;
  if (!market?.pending) return "";
  return `<p class="hint pending-market" data-market-pending="1"><span class="intel-badge warn">${escapeHtml(market.label)}</span> Kupon, piyasa verisi gelmeden mevcut bültenin model sıralamasıyla kuruldu; eski bülten verisi kullanılmadı.</p>`;
}
function renderKurguCouponsSafe() {
  const target = $("kurguCoupons");
  if (!target) return;
  resetLazyBodies("coupon");
  renderTrackerRobotBadge();
  renderRankingChangeWarning();
  // Bülten izolasyonu: Kurgu yalnız aktif bültenin analiziyle eşleşen kuponu gösterir.
  if (!analysisBelongsToActiveBulletin()) {
    lastCoupons = {};
    lastPoolCoupons = {};
    target.dataset.bulletinId = activeBulletinId || "";
    target.innerHTML = `<p class="alert error">Bülten değişti; önceki bültene ait kupon gösterilmedi. Yeni bülteni analiz edin.</p>`;
    return;
  }
  target.dataset.bulletinId = activeBulletinId || "";
  if (!lastAnalyzedBulletin) {
    target.innerHTML = `<p class="muted">Bülten sekmesinde analizi başlatınca kuponlar burada görünür.</p>`;
    return;
  }
  if (!lastAnalysis.length) {
    target.innerHTML = `<p class="muted">Bültendeki koşuların tamamı koşulmuş ya da açık koşu bulunamadı; kupon üretilmedi. Sonuçları Sonuç sekmesinden ekleyebilirsiniz.</p>`;
    return;
  }
  // v301 — KISMİ PROGRAM MODU (1–5 koşu): tam at analizi ve sıralama üretilir, Altılı kuponu
  // üretilmez. 6+ koşuda normal Altılı motoru aşağıdaki gibi çalışmaya devam eder.
  const parsedRaceCount = Array.isArray(lastParsedRaces) ? lastParsedRaces.length : 0;
  if (parsedRaceCount > 0 && parsedRaceCount <= 5) {
    lastCoupons = {};
    lastPoolCoupons = {};
    const workoutLine = lastWorkoutSummary && !lastWorkoutSummary.foreign
      ? `<p class="hint">İdman: ${lastWorkoutSummary.races}/${parsedRaceCount} koşu · ${lastWorkoutSummary.horses} at eşleşti; ${workoutEffectNote()}${Math.max(0, parsedRaceCount - Number(lastWorkoutSummary.races)) > 0 ? ` ${Math.max(0, parsedRaceCount - Number(lastWorkoutSummary.races))} koşu için idman satırı yok (sorgulanmadı).` : ""}</p>`
      : "";
    target.innerHTML = `${marketPendingNote()}<section class="kurgu-pool partial-mode"><h3>Kısmi Program Modu (${parsedRaceCount} Koşu Analiz Edildi)</h3><p class="sub">Yapıştırılan ${parsedRaceCount} koşunun tam at analizi, puanlaması ve sıralaması hazır (Analiz sekmesinde). Altılı Ganyan kuponu için en az 6 açık koşu gerekir; bu yüzden kupon üretilmedi.</p>${workoutLine}</section>`;
    return;
  }
  const context = couponContext();
  const unit = parseNumber($("birimInput")?.value);
  // Kupon kurulamıyorsa önceki bütçenin kuponu özette ve kayıtta yaşamaya devam etmez.
  if (context.error || !(unit > 0)) {
    lastCoupons = {};
    lastPoolCoupons = {};
  }
  if (context.error) {
    target.innerHTML = `<div class="alert">${escapeHtml(context.error)}</div>`;
    return;
  }
  if (!Number.isFinite(unit) || unit <= 0) {
    target.innerHTML = `<div class="alert">Bülten sekmesinde kolon birim fiyatını 0'dan büyük girin.</div>`;
    return;
  }
  const userBudget = parseBudgetAmount($("butceInput")?.value);
  // A zero or negative amount is not a budget: the planner reads 0 as "no limit" and would
  // build a full-coverage coupon labelled "0.00 TL". Treat it like an empty field instead.
  const hasUserBudget = userBudget !== null && userBudget > 0;
  const recommendation = kurguRecommendation(context, unit);
  if (!recommendation) {
    target.innerHTML = `<div class="alert">Altılı havuzu için altı açık koşu bulunamadı; kupon üretilmedi.</div>`;
    return;
  }
  lastCoupons = {};
  lastPoolCoupons = {};
  commentaryTexts.clear();
  commentarySources.clear();
  const venueNote = context.venueAmbiguous
    ? `<p class="hint">Bültende birden fazla hipodrom var; kupon hipodrom etiketi olmadan oluşturuluyor.</p>`
    : "";
  const splits = new Map();
  const poolsMarkup = recommendation.pools.map((pool) => {
    const title = `${POOL_ORDINALS[pool.ordinal - 1]} altılı · ${pool.start}–${pool.start + 5}. koşular`;
    if (pool.status.expired) return expiredPoolMarkup(title, pool.status);
    if (!pool.complete) {
      return `<section class="kurgu-pool"><h3>${escapeHtml(title)}</h3><p class="muted">Bu altılı için altı açık koşu tamamlanmadı; kupon üretilmedi.</p></section>`;
    }
    const effectiveBudget = hasUserBudget ? userBudget : DEFAULT_COUPON_BUDGET;
    const coupon = buildCoupon(pool.legs, effectiveBudget, unit, pool.ordinal);
    if (coupon && typeof coupon === "object") {
      coupon.poolKey = pool.poolKey;
      coupon.ordinal = pool.ordinal;
    }
    lastCoupons[pool.poolKey] = coupon;
    lastPoolCoupons[pool.poolKey] = { user: coupon };
    // Parçalı kupon (v374, v375) yalnız kurulmuş tek kuponu okur; bölmek kazandırmıyorsa kart çizilmez.
    const split = window.RaceFeatureFlags?.isEnabled?.("splitCoupon") === false ? null
      : window.RaceErrorBoundary.guard("splitCoupon", () => window.RaceSplitCoupon.of(coupon, effectiveBudget, { foreign: bulletinIsForeign }), null);
    splits.set(pool.poolKey, split);
    const typedBudget = String($("butceInput")?.value ?? "").trim().slice(0, 20);
    const defaultBudgetNote = hasUserBudget ? "" : typedBudget
      ? `<p class="alert" data-budget-invalid="1">“${escapeHtml(typedBudget)}” geçerli bir bütçe değil; tutar 0 TL'den büyük olmalı. Kupon varsayılan ${DEFAULT_COUPON_BUDGET.toFixed(2)} TL ile hesaplandı.</p>`
      : `<p class="hint">Bütçe girilmedi; varsayılan ${DEFAULT_COUPON_BUDGET.toFixed(2)} TL ile hesaplandı. Bülten sekmesinden kendi bütçenizi girebilirsiniz.</p>`;
    return `<section class="kurgu-pool">${defaultBudgetNote}${formatCoupon(coupon, title, pool.legs)}${splitCouponMarkup(pool, coupon, split, hasUserBudget ? userBudget : null)}${poolValueMarkup(pool.poolKey)}</section>`;
  }).join("");
  // v345.0 — KASA KORUMA (NO-BET): bir altılıda 4+ dağınık ayak varsa ve banko yoksa kupon ekranının
  // en üstünde "BUGÜN PAS GEÇ" uyarısı; her altılı ayrı değerlendirilir. Kupon üretimini ENGELLEMEZ; yalnız kasa koruma tavsiyesidir.
  const kasaGuard = window.RaceV345KasaGuard?.evaluatePools?.(Object.values(lastCoupons)) || null;
  const kasaLegs = kasaGuard?.pools.map((pool) => `${POOL_ORDINALS[pool.ordinal - 1] || pool.ordinal} altılı: ${pool.chaosLegs.map((entry) => entry.leg).join(", ")}. ayaklar dağınık`).join(" · ");
  const kasaBanner = kasaGuard
    ? `<section class="alert kasa-guard" data-kasa-no-bet="1" role="alert"><strong>${escapeHtml(kasaGuard.message)}</strong><br><span>${escapeHtml(kasaGuard.detail)}</span><br><span>${escapeHtml(kasaLegs)}</span><br><span class="sub">${escapeHtml(kasaGuard.note)}</span></section>`
    : "";
  target.innerHTML = kasaBanner + marketPendingNote() + venueNote + poolsMarkup;
  // v322.0 — PORTFÖY BÜTÇE MUHAFIZI: iki Altılı aynı bütçeyi ayrı kullanır; toplam görünür olur.
  const portfolioCoupons = Object.values(lastCoupons)
    .filter((coupon) => coupon && Number.isFinite(Number(coupon.total)))
    .map((coupon) => ({
      key: coupon.poolKey,
      ordinal: coupon.ordinal,
      total: coupon.total,
      columns: coupon.columns,
      budget: coupon.budget
    }));
  const portfolio = window.RacePortfolioBudget?.summarize?.({
    coupons: portfolioCoupons,
    budget: hasUserBudget ? userBudget : null,
    overlaps: window.RacePortfolioBudget?.overlapsOf?.(recommendation.pools.filter((pool) => pool.complete).map((pool) => pool.start)) || []
  }) || null;
  if (portfolio && (portfolio.exceeded || portfolio.overlaps.length)) {
    const overlapLine = portfolio.overlapText ? ` Ortak ayaklar: ${escapeHtml(portfolio.overlapText)}.` : "";
    target.insertAdjacentHTML("afterbegin", `<p class="hint" data-portfolio-budget="1"><span class="intel-badge ${portfolio.exceeded ? "warn" : "good"}">Portföy bütçesi</span> ${escapeHtml(portfolio.message || "")}${overlapLine}</p>`);
  }
  archiveCouponRecords(recommendation, hasUserBudget ? userBudget : null, unit, splits);
  recommendation.pools.forEach((pool) => { if (pool.complete) renderPoolValueResult(pool.poolKey); });
}

// v322.0 — Robot 4A/4B: yerli ve yabancı kurguları AYRI listelerde, eski kayıtları ezmeden arşivler.
const couponArchiveKey = () => (bulletinIsForeign ? "couponArchiveForeign" : "couponArchiveDomestic");
// Kurgu kaydının kimliği: aynı kart, aynı altılı ve aynı bütçe aynı kayıttır.
function couponIdentity(pool, budget) {
  return {
    kapsam: bulletinIsForeign ? "yabanci" : "yerli",
    date: String(lastParsedRaces?.[0]?.date || $("resultsDateInput")?.value || ""),
    time: String(lastParsedRaces?.[0]?.time || ""),
    venue: String(lastCommentaryVenue || lastAnalysis[0]?.city || ""),
    range: `${pool.start}-${pool.start + 5}`,
    budget
  };
}
function splitCouponMarkup(pool, coupon, split, budget) {
  if (!split) return "";
  return window.RaceErrorBoundary.guard("splitCouponCard", () => {
    const archive = window.RaceCouponArchive;
    const entry = archive.record({ ...couponIdentity(pool, budget), coupon, parcali: window.RaceSplitCoupon.record(split) });
    const known = (state[couponArchiveKey()] || []).filter((row) => row.kurgu_id === entry.kurgu_id);
    const previous = archive.upsert(known, entry).at(-1).parcali.onceki || null;
    return window.RaceSplitCoupon.markup(split, coupon, { foreign: bulletinIsForeign, previous, clock: clockOf(previous?.olusturuldu) });
  }, "") || "";
}
function archiveCouponRecords(recommendation, budget, unit, splits = new Map()) {
  if (!window.RaceCouponArchive || !recommendation?.pools?.length) return;
  const createdAt = new Date().toISOString();
  const changes = [];
  let changed = false;
  for (const pool of recommendation.pools) {
    if (!pool.complete) continue;
    const coupon = lastCoupons[pool.poolKey];
    if (!coupon || !Number.isFinite(Number(coupon.total))) continue;
    const entry = window.RaceCouponArchive.record({
      coupon,
      ...couponIdentity(pool, budget),
      unit,
      ordinal: pool.ordinal,
      createdAt,
      parcali: window.RaceSplitCoupon?.record(splits.get(pool.poolKey)) || null,
      run: lastAnalysis[0]?.runId,
      version: cardLockPin()?.version || APP_VERSION
    });
    const key = couponArchiveKey();
    const known = (state[key] || []).find((row) => row.kurgu_id === entry.kurgu_id);
    changes.push({ ordinal: pool.ordinal, change: couponChangeOf(known, entry) });
    // Yenilenen sayfa aynı kurguyu bütçesiz ikinci kayıt yapmaz, yarıştan önceki kaydın üstüne de yazmaz.
    if (analysisRestored && (budget === null || known)) continue;
    state[key] = window.RaceCouponArchive.upsert(Array.isArray(state[key]) ? state[key] : [], entry);
    changed = true;
  }
  if (changed) void saveState();
  $("kurguCoupons")?.insertAdjacentHTML("afterbegin", cardLockMarkup() + changes.map(({ ordinal, change }) => couponChangeMarkup(change, ordinal)).join(""));
}
// Bir analizde atların olasılığı ve AGF payı (kayıtlı tahminden): at no → { chance, market }.
function runChances(run, raceNo) {
  const race = state.predictions.find((item) => item.runId === run && Number(item.no) === Number(raceNo));
  const horses = (race?.horses || []).filter((horse) => horse.winProbability > 0 && horse.marketProbability > 0);
  return horses.length ? new Map(horses.map((horse) => [Number(horse.number), { chance: horse.winProbability, market: horse.marketProbability }])) : null;
}
// KUPON SESSİZCE DEĞİŞMEZ (v372): aynı kart, aynı altılı ve aynı bütçenin önceki kuponu başka atlarla kurulduysa fark,
// nedeni ve önceki kupon yazılır.
function couponChangeOf(known, entry) {
  const lock = window.RaceCardLock;
  if (!lock || !known) return null;
  return window.RaceErrorBoundary.guard("couponChange", () => lock.couponChange(lock.sameLegs(known.legs, entry.legs) ? known.onceki : known, entry, runChances), null);
}
const clockOf = (iso) => (iso ? new Date(iso).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }) : "");
function couponChangeMarkup(change, ordinal) {
  if (!change) return "";
  const percent = window.RaceStrategySummary.percent;
  const horse = (item) => `${item.number} ${escapeHtml(item.name)}${item.from !== null && item.to !== null ? ` (olasılık ${percent(item.from)} → ${percent(item.to)})` : ""}`;
  const rows = change.moved.map((leg) => `<li>${leg.raceNo}. koşu: ${[leg.removed.length ? `<strong>çıkan</strong> ${leg.removed.map(horse).join(", ")}` : "", leg.added.length ? `<strong>giren</strong> ${leg.added.map(horse).join(", ")}` : ""].filter(Boolean).join(" · ")}</li>`).join("");
  const before = change.legs.map((leg) => `${leg.raceNo}. koşu ${leg.horses.map((item) => item.number).join(", ")}`).join(" · ");
  return `<section class="alert warning coupon-change" data-coupon-change="1" role="status"><strong>${POOL_ORDINALS[ordinal - 1] || ordinal} altılının kuponu değişti</strong>${change.at ? ` (önceki ${clockOf(change.at)})` : ""}<ul>${rows}</ul>${change.reasons.length ? `<p class="sub">Arada değişen: ${escapeHtml(change.reasons.join(", "))}.</p>` : ""}<p class="sub">Önceki kupon: ${escapeHtml(before)}</p></section>`;
}
function cardLockMarkup() {
  const pin = cardLockPin();
  if (!pin) return "";
  return `<section class="alert" data-card-lock="1" role="status">Bu kart bugün (${clockOf(pin.at)}) ${escapeHtml(pin.version)} ile analiz edildi; uygulama arada ${escapeHtml(APP_VERSION)} oldu. Kupon yarış günü ortasında değişmesin diye ilk sürümün hesabı korunuyor, yeni AGF işleniyor. <button type="button" class="btn secondary" data-card-unlock="1">Yeni sürümle hesapla</button></section>`;
}
async function releaseCardLock() {
  if (analysisInProgress || !lastAnalyzedBulletin || !lastAnalysis.length) return;
  cardLockReleased = cardKey(lastAnalysis[0].date, lastAnalysis[0].city);
  const box = $("hamBultenInput");
  if (!box.value.trim()) box.value = lastAnalyzedBulletin;
  await analyze();
}
document.addEventListener("click", (event) => { if (event.target.closest?.("[data-card-unlock]")) void releaseCardLock(); });

// Arşiv analizden sonra geldiyse aynı bülten bir kez de onunla analiz edilir. Aksi hâlde at geçmişi olmayan kupon
// ekranda kalıyor, sayfa yenilenince başka atlarla geliyordu. Bülten değiştiyse ya da sonucu girildiyse dokunulmaz.
let archiveReanalysis = false;
// Son analiz puanlamaya başlarken arşiv var mıydı? Arşiv analiz sürerken de gelebilir; o zaman eşitleme bitmiş olur
// ama kupon yine at geçmişi olmadan kurulmuştur.
let analysisHadArchive = true;
function reanalyzeWhenArchiveArrives(text) {
  const runId = lastAnalysis[0]?.runId;
  void Promise.resolve(archiveSyncPromise).then(async () => {
    if (!runId || !syncedRaceHistoryRows.length || analysisInProgress || resultComparisonInProgress
      || lastAnalysis[0]?.runId !== runId || $("hamBultenInput").value !== text
      || state.outcomes.some((item) => item.predictionRunId === runId)) return;
    archiveReanalysis = true;
    try { await analyze(); } finally { archiveReanalysis = false; }
    // Kullanıcı hangi sekmedeyse orada kalır; o sekmenin içeriği yeni analizle dolar.
    const tab = document.querySelector('.section-nav [role="tab"][aria-selected="true"]')?.id.replace("tab-", "");
    if (tab) setTab(tab, { scroll: false });
    $("bultenUyariAlani")?.insertAdjacentHTML("beforeend", `<p class="alert success" data-archive-redone="1">Yarış arşivi geldi; analiz ve kupon at geçmişiyle yeniden kuruldu.</p>`);
  });
}
async function analyze() {
  const button = $("analyzeButton");
  if (!button || button.disabled) return;
  // BÜLTEN ODAKLI İLK İŞLEM: yeni analiz, önceki bültene ait tüm türetilmiş veriyi ve
  // ekrandaki kartları sıfırlar; eski koşu/kupon/hipodrom hiçbir sekmede kalmaz.
  resetBulletinSession();
  // v331: 300 ms kuyruğu analiz sırasında/sonrasında çalışıp taze sonucu silmesin.
  clearTimeout(venueDetectTimer);
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  const originalLabel = button.textContent;
  button.textContent = "Bülten okunuyor…";
  analysisInProgress = true;
  analysisHadArchive = true;
  try {
    // Arşiv İLK analizden önce hazırlanır; önceden sonra geldiği için sayfa her açıldığında ilk
    // kupon at geçmişi olmadan kuruluyordu. Ağ yavaşsa beklemeden devam edilir ve bu söylenir.
    if ($("hamBultenInput")?.value.trim() && !archiveCacheLoaded) {
      button.textContent = "Arşiv hazırlanıyor…";
      await waitForArchive();
      button.textContent = "Bülten okunuyor…";
    }
    await runAnalysis((completed, total) => {
      const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
      // v331 — İLERLEME: donma yerine yüzde (CSS: body[data-analysis-progress]).
      document.body.dataset.analysisProgress = String(percent);
      document.body.style.setProperty("--yr-analysis-progress", `${percent}%`);
      button.textContent = `Koşular analiz ediliyor… ${completed}/${total} · %${percent}`;
    });
    if (!analysisHadArchive && lastAnalyzedBulletin) {
      $("bultenUyariAlani")?.insertAdjacentHTML("beforeend", `<p class="alert warning" data-archive-late="1">Arşiv zamanında yüklenemedi; bu analiz at geçmişi olmadan yapıldı. Arşiv gelirse analiz kendiliğinden yenilenir; gelmezse “Analizi başlat”a yeniden basın.</p>`);
    }
  } catch (error) {
    setTab("bulten");
    showMessage($("bultenUyariAlani"), error?.message || "Analiz tamamlanamadı. Girdi ve bağlantıyı kontrol edip tekrar deneyin.", "error");
  } finally {
    analysisInProgress = false;
    delete document.body.dataset.analysisProgress;
    document.body.style.removeProperty("--yr-analysis-progress");
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.textContent = originalLabel;
  }
  const pasted = omniSplitFor($("hamBultenInput")?.value || "");
  if (pasted.resultText && pasted.bulletin) await learnPastedResults(pasted.resultText);
  scheduleResultQueue();
  if (!analysisHadArchive) reanalyzeWhenArchiveArrives($("hamBultenInput").value);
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
  const previousText = previousProgram
    ? (window.RaceWorkoutBulletin?.splitWorkout?.(previousProgram.text)?.bulletin || previousProgram.text)
    : "";
  const previousParsed = previousProgram ? window.RaceParser.parseRaces(previousText) : null;
  const previousRaces = Array.isArray(previousParsed) ? previousParsed : previousParsed?.races || [];
  // Aynı tarih/hipodrom kaydı bile farklı kart olabilir (tarihi okunamayan yapıştırma bugünün
  // tarihiyle saklanır); isim örtüşmesi yoksa karşılaştırma yapılmaz.
  const comparable = Boolean(previousProgram) && window.PreRaceCheck.sameCard(races, previousRaces);
  const changes = comparable ? window.PreRaceCheck.comparePreRaceChanges(races, previousRaces) : null;
  const notices = window.PreRaceCheck.buildNotices({
    scratches: changes?.scratches || [],
    removed: changes?.removed || [],
    jockeyChanges: changes?.jockeyChanges || [],
    compared: changes?.compared || 0,
    updateAt,
    hasPrevious: comparable
  });
  if (!notices.length) return "";
  return `<section class="alert pre-race-check" role="status"><strong>Yarış öncesi son kontrol</strong><ul>${notices.map((notice) => `<li>${escapeHtml(notice)}</li>`).join("")}</ul></section>`;
}
// v319.2 — Erken yükleme koruması: 22 mesh script'i async yüklenir. Kullanıcı analizi mesh
// hazır olmadan başlatırsa `buildCoupon` çekirdek planlayıcıya düşer ve v319.1 Maiden 3-slot
// risk tabanı kaybolur. Kısa süre beklenir; mesh hiç gelmezse çekirdek güvenli yola devam edilir.
async function waitForMeshReady(timeoutMs = 1500) {
  if (globalThis.RACE_BOTS_ENABLED !== true || window.RaceAutonomousMesh?.plan) return true;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    if (window.RaceAutonomousMesh?.plan) return true;
  }
  return false;
}

// v322.0 — FAIL-CLOSED: dört temel kalkan scripti yüklenmezse kalkansız devam YASAK.
function missingGuardModules() {
  return [
    ["RaceParserGuard", "lib/parser-guard.js"],
    ["RaceAnalysisGuard", "lib/analysis-guard.js"],
    ["RaceCouponEngine", "lib/coupon-engine.js"],
    ["RaceMasterAuditGate", "lib/master-audit-gate.js"]
  ].filter(([name]) => !window[name]).map(([, file]) => file);
}

// Aynı kutuya yapıştırılan sonuç tabloları programdaki koşuları bitirir: o ayaklar puanlanmaz,
// altılıları "Süresi Geçti / Tamamlandı" olur.
function applyPastedResults(races, resultText) {
  return window.RaceErrorBoundary.guard("raceDayResults", () => window.RaceDay.applyResults(races, parseRaces(resultText, { resultContext: true }).races), []) || [];
}
// v311 MODÜL 1 — BÜLTEN AYRIŞTIRICI YEREL KALKANI: (Koşmaz) temizliği, eküri eşleştirmesi, koşu sayısı ve
// birim fiyat kilidi (1,25 TL yerli / 1,00 TL yabancı). Başarısızsa parser yeniden çalıştırılır; hata
// bloklayıcı uyarıya yazılır ve kupon üretilmez. Analiz ve yenilenen sayfa aynı denetimden geçer.
function guardParsedBulletin(parsed, { text, metadata, venue, foreign, reparse }) {
  const unitPrice = window.RaceUnitPrice?.resolveUnitPrice?.({
    venueText: [venue.city, venue.country].filter(Boolean).join(" · "),
    rawText: text,
    foreign
  }) || null;
  const options = { metadata, unitPrice, foreign };
  let report = window.RaceParserGuard?.guard
    ? window.RaceErrorBoundary?.guard("parserGuard", () => window.RaceParserGuard.guard(parsed, options), null)
    : null;
  if (report && !report.ok && window.RaceParserGuard?.guardWithRetry) {
    report = window.RaceErrorBoundary?.guard("parserGuardRetry", () => window.RaceParserGuard.guardWithRetry({ parse: reparse, options }), report) || report;
  }
  lastParserGuardReport = report || null;
  if (report?.ok) {
    parsed.races = report.races;
    parsed.warnings = report.warnings || parsed.warnings;
    parsed.blockingWarnings = report.blockingWarnings || parsed.blockingWarnings;
  } else if (report) {
    parsed.blockingWarnings = [...new Set([...(parsed.blockingWarnings || []), ...(report.errors || [])])];
  }
  return unitPrice;
}

async function runAnalysis(onProgress) {
  // Bülten odaklı sıfırlama: token bu çağrıdan SONRA alınır, aksi hâlde sıfırlama
  // kendi analizini iptal ederdi.
  resetBulletinSession();
  const runToken = analysisRenderToken;
  analysisRestored = false;
  repairBoxText("hamBultenInput");
  const bulletinRawInput = $("hamBultenInput").value;
  const input = bulletinRawInput.trim();
  // v301: tek kutuda bülten + (varsa) idman bloğu. İdman bloğu ayrıştırmadan ÖNCE ayrılır;
  // böylece parser idman satırlarını at saymaz ve hipodrom/tarih idman başlığından etkilenmez.
  // v336: ayrım HAM metinle yapılır — şerit denetimi de ham metni kullandığı için memoize
  // edilmiş ayrım yeniden kullanılır (300 KB kopyada ~190 ms tasarruf).
  const workoutSplit = omniSplitFor(bulletinRawInput);
  const omni = workoutSplit.omni;
  const bulletinText = String(workoutSplit.bulletin || "").trim() || (workoutSplit.resultText ? "" : input);
  const workoutText = String(workoutSplit.workoutText || "").trim();
  const warning = $("bultenUyariAlani");
  if (warning) warning.innerHTML = "";
  const verificationTarget = $("dogrulamaRaporuAlani");
  if (verificationTarget) verificationTarget.innerHTML = "";
  const analysisTarget = $("kosuSonucAlani");
  if (analysisTarget) analysisTarget.innerHTML = "";
  if ($("kurguCoupons")) $("kurguCoupons").innerHTML = `<p class="muted">Bülten sekmesinde analizi başlatınca kuponlar burada görünür.</p>`;
  if (!input) {
    setTab("bulten");
    showMessage(warning, "Önce analiz etmek istediğiniz bülteni yapıştırın.", "error");
    $("hamBultenInput")?.focus();
    return;
  }
  // v330 — YALNIZ İDMAN: kullanıcı program bülteni olmadan sadece idman bloğu yapıştırırsa parser
  // 0 koşu döndürüyordu ve hiçbir uyarı çıkmıyordu (ölçüm: program:false, 0 koşu, 0 uyarı).
  // Artık neden analiz edilemediği açıkça yazılır.
  // Kutuda yalnız sonuç tablosu varsa analiz değil öğrenme yapılır.
  if (workoutSplit.resultText && !bulletinText.trim().length) {
    const learned = await learnPastedResults(workoutSplit.resultText);
    setTab("ogrenme");
    showMessage(warning, learned ? `${workoutSplit.resultRaces} koşuluk sonuç tablosu okundu ve hafızaya işlendi. Ayrıntı: Sonuç sekmesi.` : "Bu sonuç tablosu zaten işlendi.", "success");
    return;
  }
  const helperOnly = Boolean(omni?.ok && omni.blocks.program === false && (omni.blocks.workouts || omni.blocks.history || omni.blocks.stats))
    && !window.RaceParser.parseRacesDetailed(omni.programText).races.some((race) => race.horses.length);
  if (helperOnly) {
    setTab("bulten");
    showMessage(warning, omni.blocks.history || omni.blocks.stats
      ? "Kutuda yalnız idman/karşılaştırma tablosu var; analiz için koşu/at satırlarını içeren bülteni de yapıştırın. Veriler kutuda birikir."
      : "Yalnız idman (galop) bloğu bulundu; analiz için koşu/at satırlarını içeren bülten de gerekir. Bülteni de yapıştırın; veriler kutuda birikir.", "warning");
    $("hamBultenInput")?.focus();
    return;
  }
  await waitForMeshReady(1500);
  syncVenueFromBulletin(bulletinText, { rawText: input });
  // The content check needs the workout lists of the candidate venues; wait for it briefly so the
  // scoring context is built with the right venue, then carry on without it if it is slow.
  const pendingVenue = venueDetection.key === bulletinTextKey(bulletinText) ? venueDetection.pending : null;
  if (pendingVenue) await Promise.race([pendingVenue.catch(() => null), new Promise((resolve) => setTimeout(resolve, 2500))]);
  await nextPaintSlice();
  // Beklerken kutu temizlendi ya da değişti: eski metin artık analiz edilmez.
  if ($("hamBultenInput").value.trim() !== input) return;
  // Hipodrom/tarih, idman bloğu ayrılmadan ÖNCE tam metinden okunur: splitWorkout menü/toplantı
  // satırlarını atabildiği için yalnız bülten gövdesinden okumak pisti kaybettiriyordu.
  const venueCandidates = window.RaceParser.parseBulletinVenues?.(input) || [];
  const metadata = metadataWithActiveTrack(input, bulletinMetadata(input), venueCandidates);
  const venue = resolveVenue(metadata, input);
  bulletinIsForeign = isForeignCardText(input, metadata, venueCandidates, venue);
  const venueAmbiguous = !venue.city && venueCandidates.length > 1;
  const couponCity = String(venue.city || "").slice(0, 80);
  lastCommentaryVenue = couponCity || String(metadata.city || "").slice(0, 80);
  const bulletinDate = metadata.date || "";
  const couponDate = bulletinDate || currentLocalDate();
  // Bülten kimliği (ör. 18-12-2026-CRANBOURNE): Kurgu/Analiz/Sonuç bu kimlikle eşleşmeyen
  // veriyi göstermez.
  const bulletinIdentity = bulletinIdentityFor(couponDate, bulletinCityToken(couponCity, bulletinText));
  activeBulletinId = bulletinIdentity.id;
  // Bülten odaklı akış: bu metnin analizi başlar başlamaz "aktif bülten" ilan edilir; böylece
  // arka plan hafıza tazelemeleri analiz sürerken eski kaydı geri yükleyemez.
  lastAnalyzedBulletin = input;
  const knownBulletinIds = new Set(state.bulletins.filter((item) => item.status === "saved").map((item) => item.id));
  const archivedBulletin = archiveBulletin("program", { recordId: boxRecordId, text: input, date: couponDate, city: couponCity, bulletinId: activeBulletinId, budget: $("butceInput")?.value || "", unit: $("birimInput")?.value || "" });
  const parsed = parseRaces(bulletinText, { venue, alreadySplit: true });
  const printed = window.RaceDataSanity?.printedNumbers?.(parsed.races) || null;
  try {
    const scratchCleanup = window.RaceForeignRace?.applyScratches?.(parsed.races);
    if (scratchCleanup?.removed?.length) parsed.scratchedRemoved = scratchCleanup.removed;
  } catch (error) {
    console.error("Foreign scratch cleanup failed:", error);
  }
  if (workoutSplit.resultText) parsed.finishedByResults = applyPastedResults(parsed.races, workoutSplit.resultText);
  const parserGuardUnit = guardParsedBulletin(parsed, { text: bulletinText, metadata, venue, foreign: bulletinIsForeign, reparse: () => parseRaces(bulletinText, { venue, alreadySplit: true }) });
  // v322.0 — FAIL-CLOSED: kalkan modülleri eksikse analiz/kupon durur (kalkansız devam yok).
  const missingGuards = missingGuardModules();
  if (missingGuards.length) {
    parsed.blockingWarnings = [...new Set([...(parsed.blockingWarnings || []),
      `Güvenlik kalkanı yüklenemedi (${missingGuards.join(", ")}); kalkansız analiz ve kupon üretimi durduruldu. Sayfayı yenileyip yeniden deneyin.`])];
  }
  // v322.0 — YERLİ/YABANCI TEK KAYNAK DOĞRULAMASI (birim fiyat + skorlama + ülke kodu).
  const originGuard = window.RaceCardOriginGuard?.evaluate?.({
    priceDecision: parserGuardUnit,
    bulletinIsForeign,
    races: parsed.races,
    unitPrice: Number(parserGuardUnit?.price)
  }) || null;
  if (originGuard && !originGuard.ok) {
    parsed.blockingWarnings = [...new Set([...(parsed.blockingWarnings || []),
      `${originGuard.label}: ${originGuard.reasons.join(" ")} Kupon üretilmedi.`])];
  }
  // Veri sağlığı bekçisi: yarım koşu, karışmış iki kart ve çift yapıştırılmış koşu kupona ulaşmaz.
  const dataSanity = window.RaceFeatureFlags?.isEnabled?.("dataSanity") === false ? null
    : window.RaceErrorBoundary?.guard("dataSanity", () => window.RaceDataSanity.inspect({ races: parsed.races, text: bulletinText, foreign: bulletinIsForeign, printed }), null) || null;
  parsed.warnings = [...new Set([...textRepairWarnings(workoutSplit), ...(parsed.warnings || [])])];
  if (dataSanity) {
    parsed.blockingWarnings = [...new Set([...(parsed.blockingWarnings || []), ...dataSanity.blocking])];
    // Eksik koşuların hepsini ayrıştırıcı robot söylediyse aynı uyarı ikinci kez yazılmaz.
    const absent = window.RaceBulletinNormalizer?.absentRaces(workoutSplit.normalizer?.report) || [];
    const told = (message) => message.includes("koşu bültende yok") && (message.split("koşu bültende yok")[0].match(/\d+/g) || []).every((no) => absent.includes(Number(no)));
    parsed.warnings = [...new Set([...(parsed.warnings || []), ...dataSanity.warnings.filter((message) => !told(message))])];
  }
  if (!parsed.races.length) {
    state.bulletins = state.bulletins.map((item) => item.id === archivedBulletin.id ? { ...item, analysisStatus: "parse-failed", analyzedAt: new Date().toISOString(), updatedAt: new Date().toISOString() } : item);
    const saved = await saveState();
    const parseDetail = parsed.blockingWarnings?.length ? ` ${parsed.blockingWarnings.join(" ")}` : "";
    setTab("bulten");
    showMessage(warning, saved ? `Bülten metni kaydedildi ancak biçimi çözümlenemedi; eksik koşu veya at bilgisi tahmin edilmedi.${parseDetail}` : `Bülten metni çözümlenemedi ve hafızaya kaydedilemedi; yedeği indirin.${parseDetail}`, "error");
    $("hamBultenInput")?.focus();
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
    if (verificationTarget) verificationTarget.innerHTML = `<section class="card" role="alert"><h2>Bülten eksik okunmuş olabilir</h2><p>${parsed.races.length} koşu ve ${horseCount} at satırı çözümlendi.</p><ul>${parsed.blockingWarnings.map((message) => `<li>${escapeHtml(message)}</li>`).join("")}</ul><p>Bülteni kontrol edip eksik satırları düzelterek yeniden analiz edin. Eksik veriyle tahmin veya altılı oluşturulmadı.</p></section>`;
    showMessage(warning, "Okuma denetimi eksik veya hatalı at satırı buldu; güvenli olmak için analiz ve kupon üretimi durduruldu.", "error");
    showAnalysisEmptyState(false);
    setTab("analiz");
    return;
  }
  prepareRacesForScoring(parsed.races, { venue, date: couponDate, text: bulletinText, input });
  parsed.races.forEach((race) => { race.externalSignals = null; race.bulletinId = activeBulletinId; });
  lastParsedRaces = parsed.races;
  lastOmniSummary = window.RaceErrorBoundary?.guard("omniAttach", () => window.RaceOmniPaste?.attachToRaces?.(parsed.races, omni, { raceDate: couponDate }), null) || null;
  globalThis.RACE_OMNI_PASTE_ACTIVE = Boolean(lastOmniSummary && (lastOmniSummary.history || lastOmniSummary.workouts || lastOmniSummary.stats));
  // v303 hız: yapıştırılan İdman bloğu varsa TJK idman API'sini bekleme; aynı veri zaten
  // attachToRaces ile bağlanıyor. API yalnız idman bloğu yokken opsiyonel zenginleştirme yapar.
  lastWorkoutFetch = null;
  if (!workoutText) {
    await enrichWithWorkouts(parsed.races, couponDate, couponCity, venueIsForeign({ countryCode: venue.countryCode }, []));
  }
  // HAYALET ANALİZ YOK (v364.6): beklerken bülten temizlendi ya da değiştiyse kart çizilmez, mesaj yazılmaz ve
  // Kurgu'ya geçilmez. Temizleme ve değiştirme `lastAnalyzedBulletin`i boşaltır.
  const superseded = () => lastAnalyzedBulletin !== input;
  const foreignCard = bulletinIsForeign || venueIsForeign({ countryCode: venue.countryCode }, []);
  const cardForms = foreignCard ? await foreignFormsFor(parsed.races, couponDate) : null;
  if (superseded()) return;
  foreignForms = cardForms;
  // v301: yapıştırılan idman bloğu (varsa). Yabancı bültende no-op; hatalar analizi durdurmaz.
  if (workoutText) {
    lastWorkoutSummary = window.RaceErrorBoundary?.guard("workoutPaste", () => window.RaceWorkoutBulletin?.attachToRaces(parsed.races, workoutText, { raceDate: couponDate, foreign: foreignCard }) || null, null) || null;
  }
  if (workoutText && !foreignCard) archiveWorkoutText(workoutText, { date: couponDate, city: couponCity });
  // v301: analiz sonrası şerit, analizde kullanılan AYNI idman eşleşmesini gösterir.
  lastBulletinInspection = window.RaceBulletinStatus?.inspect?.({ parsed, workoutText, workoutSummary: lastWorkoutSummary, bulletinText }) || null;
  if (lastBulletinInspection) {
    bulletinStatusCache = { key: bulletinTextKey(input), inspection: lastBulletinInspection };
    updateBulletinStatusStrip();
  }
  const previousProgram = previousProgramFor(couponDate, couponCity, archivedBulletin.id);
  lastPreRaceCheck = preRaceCheckMarkup(parsed.races, bulletinText, previousProgram);
  if (lastPreRaceCheck) warning.innerHTML = lastPreRaceCheck;
  scoreCache = new WeakMap();
  window.RaceErrorBoundary.clearFailures();
  analysisHadArchive = syncedRaceHistoryRows.length > 0;
  const runSnapshot = captureAnalysisSnapshot();
  analysisSnapshot = runSnapshot;
  openCardLock(couponDate, couponCity);
  const openRaces = parsed.races.filter((race) => !race.finished);
  const results = openRaces.length ? await analyzeRaces(openRaces, onProgress, runSnapshot) : [];
  if (runToken !== analysisRenderToken) return;
  const predictionCreatedAt = new Date().toISOString();
  const runId = window.crypto?.randomUUID?.() || `run-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  lastAnalysis = openRaces.map((race, index) => ({
    no: race.no,
    date: couponDate,
    city: couponCity,
    bulletinId: activeBulletinId,
    bulletinRecordId: archivedBulletin.id,
    runId,
    predictionCreatedAt,
    country: race.country,
    countryCode: race.countryCode,
    foreign: foreignCard === true,
    surface: race.surface,
    type: race.type,
    distance: race.distance,
    modelVersion: MODEL_VERSION,
    appVersion: APP_VERSION,
    lockable: analysisHadArchive && !window.RaceErrorBoundary.failures().length && !foreignFormNotice(foreignCard),
    ...(cardLockReleased === cardKey(couponDate, couponCity) ? { lockReleased: true } : {}),
    engine: activeEngineMode(),
    contextual: window.RaceErrorBoundary?.guard("contextualSnapshot", () => window.RaceContextualReasoning?.snapshot?.(race, results[index], {
      foreign: foreignCard === true,
      learning: contextualCalibration()
    }), null) || null,
    raceFlags: results[index][0]?.v309RaceFlags ? { earlyPaceMeltdown: Boolean(results[index][0].v309RaceFlags.earlyPaceMeltdown), frontRunnerCount: Number(results[index][0].v309RaceFlags.frontRunnerCount) || 0 } : null,
    horses: results[index].map((horse) => ({ number: horse.number, name: horse.name, couplingGroup: horse.couplingGroup || "", sire: horse.sire || "", dam: horse.dam || "", damSire: horse.damSire || "", jockey: horse.jockey || "", score: horse.score, modelShare: horse.modelShare, theoreticalProbability: horse.theoreticalProbability, winProbability: horse.winProbability ?? null, marketProbability: horse.marketProbability ?? null, features: horse.features, performanceScore: horse.performanceScore, marketScore: horse.marketScore, marketAgreement: horse.marketAgreement, marketConflict: horse.marketConflict, coverage: horse.coverage, independentCoverage: horse.independentCoverage, signal: horse.signal, reasoning: horse.reasoning, timePace: horse.timePace, weight: horse.weight, startStall: horse.startStall, daysSinceLastRace: horse.daysSinceLastRace, tack: Array.isArray(horse.tack) ? horse.tack.slice() : horse.tack, tackStarts: horse.tackStarts, classMovement: horse.classMovement || null, v309: compactV309Payload(horse) }))
  }));
  updateRankingChangeWarning(lastAnalysis, couponDate, couponCity);
  state.predictions = mergePredictionHistory(state.predictions, lastAnalysis);
  // v326.0 — KARAR DEFTERİ: analizdeki tüm robotların ham sinyalleri ve Baş Orkestratör
  // kararları izole deftere yazılır. Puanlama/kupon nesneleri DEĞİŞMEZ; yalnız okunur.
  if (ensureLearningState() && window.RaceRobotTelemetry) {
    const rankedByRace = {};
    openRaces.forEach((race, index) => { rankedByRace[Number(race.no)] = results[index]; });
    state.robotLedger = window.RaceErrorBoundary?.guard("robotTelemetry", () => window.RaceRobotTelemetry.recordAnalysis({
      ledger: state.robotLedger,
      races: openRaces,
      rankedByRace,
      master: window.RaceAutonomousMesh || null,
      runId,
      date: couponDate,
      city: couponCity,
      foreign: Boolean(foreignCard),
      createdAt: predictionCreatedAt
    }), state.robotLedger) || state.robotLedger;
  }
  rememberRawBulletinMemory({
    text: input,
    parsed,
    date: couponDate,
    city: couponCity,
    countryCode: venue.countryCode || metadata.countryCode || "",
    foreign: bulletinIsForeign,
    runId
  });
  setBoxRecord(archivedBulletin.id);
  const dataCounts = {
    races: parsed.races.length,
    horses: parsed.races.reduce((total, race) => total + race.horses.length, 0),
    workouts: Number(omni?.counts?.workouts) || Number(lastWorkoutSummary?.horses) || 0,
    comparisons: (Number(omni?.counts?.history) || 0) + (Number(omni?.counts?.stats) || 0),
    results: workoutSplit.resultRaces
  };
  const memorySummary = ` Hafıza: ${knownBulletinIds.has(archivedBulletin.id) ? "kayıt güncellendi" : "1 yeni kayıt"} (${dataCounts.races} koşu, ${dataCounts.horses} at, ${dataCounts.workouts} idman, ${dataCounts.comparisons} karşılaştırma satırı).`;
  state.bulletins = state.bulletins.map((item) => item.id === archivedBulletin.id ? {
    ...item,
    budget: $("butceInput")?.value || "",
    withoutArchive: !analysisHadArchive,
    analysisStatus: "complete",
    analyzedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    analyzedRaceCount: parsed.races.length,
    predictionRaceCount: lastAnalysis.length,
    workoutArchived: window.RaceWorkoutArchive.VERSION,
    dataCounts
  } : item);
  rotateMemory();
  clearTimeout(bulletinSaveTimer);
  const locallySaved = await saveState();
  if (locallySaved) {
    clearTimeout(bulletinSaveTimer);
    state.bulletins = state.bulletins.filter((item) => item.id !== "draft-program");
    await saveState();
  }
  if (superseded()) return;
  if (locallySaved && firebaseAccount && databaseSyncReady) {
    void queueUnknownPedigreeNames(parsed.races)
      .then((queuedAncestors) => {
        if (queuedAncestors) setFirebaseStatus(`${queuedAncestors} bilinmeyen aygır/anne-babası adı kişisel hafızaya eklendi.`);
      })
      .catch(() => setFirebaseStatus("Bülten ve tahminler kaydedildi ancak bilinmeyen pedigri adları Supabase kuyruğuna yazılamadı.", true));
  }
  showAnalysisEmptyState(false);
  const analyzeButton = $("analyzeButton");
  if (analyzeButton) analyzeButton.textContent = "Sonuçlar hazırlanıyor…";
  await renderAnalysis(parsed.races);
  if (superseded()) {
    $("kosuSonucAlani")?.removeAttribute("aria-busy");
    return;
  }
  const completedCount = parsed.races.filter((race) => race.finished).length;
  const memoryStatus = !locallySaved
    ? "HATA: Analiz üretildi ancak tarayıcı hafızasına yazma doğrulanamadı; yedeği hemen indirin."
    : firebaseAccount && databaseSyncReady
      ? lastDatabaseSyncSucceeded === true
        ? "Bülten ve tahminler Supabase'te hesabınızla saklandı."
        : lastDatabaseSyncSucceeded === false
          ? "Bu cihazdaki kayıt korundu ancak Supabase eşitlemesi başarısız oldu; bağlantı düzelince yeniden eşitlenecek."
          : "Bülten ve tahminler bu cihaza kaydedildi; hesap eşitlemesi arka planda sürüyor."
      : "Bülten ve tahminler bu cihazda saklandı. Hesabınıza giriş yapınca diğer cihazlarla eşitlenir.";
  const partialModeNote = openRaces.length > 0 && openRaces.length <= 5
    ? ` Kısmi Program Modu (${openRaces.length} Koşu Analiz Edildi); Altılı kuponu için en az 6 koşu gerekir.`
    : "";
  const statusMessage = openRaces.length
    ? `${openRaces.length} açık koşu analiz edildi; ${completedCount} koşulmuş ayak tahmin dışında bırakıldı.${partialModeNote} ${memoryStatus}`
    : `${completedCount} koşunun tamamı koşulmuş; tahmin üretilmedi. ${memoryStatus}`;
  const persistenceFailed = !locallySaved;
  const detectedDate = bulletinDate
    ? new Date(`${bulletinDate}T00:00:00`).toLocaleDateString("tr-TR")
    : `${new Date(`${couponDate}T00:00:00`).toLocaleDateString("tr-TR")} (bültende tarih bulunamadı; bugün kullanıldı)`;
  const horseCount = parsed.races.reduce((total, race) => total + race.horses.length, 0);
  const warningMarkup = parsed.warnings.length
    ? `<div class="alert"><strong>Okuma kontrolü</strong><ul>${parsed.warnings.map((message) => `<li>${escapeHtml(message)}</li>`).join("")}</ul></div>`
    : "";
  const workoutNotice = workoutFetchNotice();
  const workoutNoticeMarkup = workoutNotice ? `<div class="alert" data-workout-missing="1">${escapeHtml(workoutNotice)}</div>` : foreignFormNotice(foreignCard);
  // v301: idman eşleşmesi ve kısmi mod özeti okuma kartına yazılır.
  const v301Lines = [];
  if (lastWorkoutSummary && workoutText) {
    v301Lines.push(lastWorkoutSummary.foreign
      ? "İdman verisi yabancı bültende kullanılmadı; standart v300 ağırlıkları korundu."
      : `İdman: ${lastWorkoutSummary.races}/${parsed.races.length} koşu · ${lastWorkoutSummary.horses} at eşleşti; ${workoutEffectNote()}`);
  }
  if (parsed.races.length > 0 && parsed.races.length <= 5) {
    v301Lines.push(`Kısmi Program Modu (${parsed.races.length} Koşu Analiz Edildi): Altılı Ganyan kuponu için en az 6 koşu gerekir.`);
  }
  // Çöken katman puanı eksik bırakır; kullanıcı bunu bilmeden kupona güvenmesin.
  const failedLayers = window.RaceErrorBoundary.failures();
  const failedMarkup = failedLayers.length
    ? `<div class="alert error" data-failed-layers="${failedLayers.length}">Bu analizde ${failedLayers.length} katman çalışmadı, puan onlarsız hesaplandı: ${escapeHtml(failedLayers.map((layer) => `${layer.name} (${layer.message})`).join(" · "))}</div>`
    : "";
  const sanityMarkup = dataSanity?.line ? `<p class="hint" data-data-sanity="${dataSanity.warnings.length ? "warn" : "ok"}">${escapeHtml(dataSanity.line)}</p>` : "";
  const v301Markup = v301Lines.length
    ? `<div class="hint v302-summary"><strong>v302 analiz notları:</strong> ${v301Lines.map(escapeHtml).join(" ")}</div>`
    : "";
  const pendingMarkup = (() => {
    const market = window.RaceBulletinSession?.marketStatus?.(parsed.races) || null;
    if (!market?.pending) return "";
    return `<p class="hint pending-market" data-market-pending="1"><span class="intel-badge warn">${escapeHtml(market.label)}</span> Piyasa verisi (AGF/Ganyan) henüz yayınlanmamış; analiz mevcut bültenle sıfırdan yapıldı. Sonuçlar geldiğinde aynı bülteni yeniden analiz edin.</p>`;
  })();
  if (verificationTarget) verificationTarget.innerHTML = `<section class="card" aria-live="polite" data-bulletin-id="${escapeHtml(activeBulletinId)}"><h2>Bülten okuma özeti</h2><p class="sub">${escapeHtml(couponCity || "Hipodrom bültende tanınmadı")} · ${escapeHtml(detectedDate)} · ${parsed.races.length} koşu · ${horseCount} at okundu.</p>${failedMarkup}${pendingMarkup}${workoutNoticeMarkup}${sanityMarkup}${v301Markup}${warningMarkup}</section>`;
  const dataHandlingMessage = `Eksik yarış ve at bilgileri uydurulmadı; seyrek veya çelişen sinyallerin etkisi otomatik azaltıldı.${workoutNotice ? ` ${workoutNotice}` : ""}`;
  const venueNote = venueAmbiguous ? " Bültende birden fazla hipodrom var; yarış kartından otomatik belirlenemedi, analiz hipodrom etiketi olmadan yapıldı." : "";
  showMessage(warning, `${statusMessage}${memorySummary} ${dataHandlingMessage}${venueNote}`, persistenceFailed ? "error" : "success");
  lastCoupons = {};
  try {
    renderKurguCoupons();
  } catch (error) {
    console.error("Coupon render failed:", error);
    if ($("kurguCoupons")) {
      $("kurguCoupons").innerHTML = `<div class="alert error">Kupon hesaplanamadı: ${escapeHtml(error?.message || "beklenmeyen hata")}. Analiz sonuçları korunuyor; sayfayı yenileyip yeniden deneyin.</div>`;
    }
  }
  recordCouponTelemetry({ runId, date: couponDate, city: couponCity, unit: parseNumber($("birimInput")?.value), budget: parseNumber($("butceInput")?.value) });
  renderLearningCenter();
  const couponReady = Object.values(lastCoupons).some((coupon) => !coupon.error && !coupon.completedOnly && !coupon.incompleteStarted);
  if (locallySaved && couponReady) {
    showMessage(warning, `${statusMessage}${memorySummary} ${dataHandlingMessage} Kupon üretildi; bülten alanı düzenleme için korundu.`, "success");
  }
  // Kurgu is the landing tab: the coupon is the product, and the score table is a manual check.
  if (!archiveReanalysis) setTab("kurgu");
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
  const retroCount = state.outcomes.filter((item) => item.retrospective).length;
  const retroNote = retroCount ? ` · ${retroCount.toLocaleString("tr-TR")} geriye dönük analiz (robot karnesine girer, ağırlık eğitimine ve isabet kıyasına girmez)` : "";
  const unreviewedOutcomeCount = state.outcomes.filter((item) => !item.retrospective && window.RaceLearningEvaluation.isPersonalBulletinOutcome(item) && item.reviewedByUser !== true).length;
  const comparison = window.RaceLearningEvaluation.evaluateForwardComparison(personalOutcomes, BASE_WEIGHTS);
  if (!report.sampleSize && !comparison.validated) {
    target.textContent = `Öğrenme raporu: ${personalOutcomes.length.toLocaleString("tr-TR")} onaylı kişisel sonuç · ${unreviewedOutcomeCount.toLocaleString("tr-TR")} eski/onaysız kayıt eğitime alınmadı${retroNote} · ileri tarih kıyaslaması için en az 5 ayrı yarış tarihi gerekir. ${sharedModelReportText()}`;
    return;
  }
  const currentValidation = report.validationMethod === "fixed-forward-v1";
  const modelStatus = currentValidation ? report.updated ? "Aday ağırlık sabit temel modele karşı ileri tarih doğrulamasını geçti." : report.verified ? "Yeni aday doğrulama eşiğini geçmedi; önceki aday korundu." : `Doğrulama için yeterli veri yok (en az ${MODEL_MIN_RACES} yarış).` : "Kayıtlı model eski doğrulama yöntemiyle eğitilmiş; sonraki yeni sonuçlarda sabit temel ve son iyi modelle yeniden doğrulanacak.";
  const metrics = comparison.validated ? ["learned", "favorite", "fixed"].map((key) => {
    const item = comparison.byModel[key];
    return `${key === "learned" ? "tahmin anındaki model" : key === "favorite" ? "piyasa favorisi" : "sabit temel model"}: ${item.races ? `${item.wins}/${item.races} (%${(item.hitRate * 100).toFixed(1)})` : "ölçülemedi"}`;
  }).join(" · ") : "İleri tarih karşılaştırması için henüz yeterli tarih yok.";
  const segments = comparison.byContext.filter((item) => item.eligible).map((item) => `${item.name} (${item.kind === "surface" ? "zemin" : "yarış türü"}, n=${item.races})`).join(", ");
  target.textContent = `Öğrenme raporu: ${report.sampleSize || personalOutcomes.length} onaylı kişisel yarış · ${unreviewedOutcomeCount} eski/onaysız kayıt eğitime alınmadı${retroNote} · eğitim ${report.trainingRaces || 0} · doğrulama ${report.validationRaces || 0}${report.validationStartDate ? ` (${report.validationStartDate} sonrası)` : ""}. ${modelStatus} Brier temel: ${currentValidation && Number.isFinite(report.baselineBrier) ? report.baselineBrier.toFixed(4) : "—"} · doğrulama: ${currentValidation && Number.isFinite(report.validationBrier) ? report.validationBrier.toFixed(4) : "—"}. ${comparison.validated ? `Aynı son tarih dilimi (${comparison.startDate}–${comparison.endDate}, n=${comparison.races}): ${metrics}` : "İleri tarih kıyaslaması için beş ayrı tarihe yayılmış, yarış öncesinde kaydedilmiş sonuç bulunamadı"}. Yeterli örnekli zemin/tür: ${segments || `henüz yok (eşik ${comparison.minimumContextSample})`}. Sızıntıyı önlemek için TJK arşivinden sonradan puanlanan kayıtlar bu kıyasa dahil edilmez; yalnız yarış öncesi saklanan tahminler kullanılır. Ağırlık sürümü: ${(state.modelWeightVersions || []).at(-1)?.version || 0}. ${sharedModelReportText()}`;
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
function archiveRowToOutcome(row) {
  const program = row.program || {};
  const results = row.results || {};
  const runners = Array.isArray(program.runners) ? program.runners : [];
  const resultRunners = Array.isArray(results.runners) ? results.runners : [];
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
    // Bülten akışıyla aynı alanlar: gerçek koşu türü, sıklet, kulvar, jokey. Bitiş bilgisi taşınmaz.
    type: window.RaceClassHistory.classTypeLabel(program.raceType || program.raceCategory || title),
    raceTypeCategory: window.RaceClassHistory.raceTypeCategory(program.raceType || title),
    countryCode: String(program.countryCode || "TR"),
    formKnown: runners.some((runner) => String(runner.form || "").trim()),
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
        jockey: String(runner.jockey || ""),
        weight: Number(runner.weight) > 0 ? Number(runner.weight) : null,
        weightExtra: Number(runner.weightExtra) > 0 ? Number(runner.weightExtra) : null,
        startStall: Number(runner.startStall) > 0 ? Number(runner.startStall) : null,
        daysSinceLastRace: Number(runner.daysSinceLastRace) > 0 ? Number(runner.daysSinceLastRace) : null,
        s20: Number(runner.s20) > 0 ? Number(runner.s20) : null,
        tack: Array.isArray(runner.tack) ? runner.tack : [],
        scratched: Boolean(runner.scratched)
      };
    })
  };
  const scored = scoreRace(race, { detached: true });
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
    if (!response.ok) throw new Error(memory.error || "Supabase hafızası alınamadı.");
  sharedAutomaticModel = memory.automaticModel && typeof memory.automaticModel === "object" ? memory.automaticModel : null;
  latestModelTrainingRun = Array.isArray(memory.recentTrainingRuns) ? memory.recentTrainingRuns[0] || null : null;
  scoreCache = new WeakMap();
  renderTrainingReport();
    const automated = sharedAutomaticModel;
    const automatedStatus = ` · ${automated?.report?.candidateReady ? "ortak aday model var; kör testten geçmeden canlı puana girmez" : "ortak aday model yok"} · ${liveModelNote()}`;
    const learnedContexts = Object.keys(automated?.contextWeights || {}).length;
  target.textContent = `Kalıcı arşiv: ${Number(memory.analysisEligibleRaces ?? memory.completedRaceCount ?? 0).toLocaleString("tr-TR")} analiz-edilebilir arşiv koşusu (${Number(memory.completedRaceCount || 0).toLocaleString("tr-TR")} kayıtlı, ${Number(memory.qualityExcludedRaces || 0).toLocaleString("tr-TR")} kalite dışı) · ${memory.firstDate || "—"} – ${memory.lastDate || "—"}${automatedStatus}. Otomatik model yalnızca geçmiş resmî yarış sonuçlarıyla güncellenir; değişiklikler kör testten geçmedikçe canlı puana girmez. ${learnedContexts} bağlam modeli ortak hafızada. Mevcut arşiv ve kayıtlar korunur; kişisel analiz geçmişi giriş yaptıysanız eşitlenir, aksi halde bu cihazda kalır.`;
    return memory;
  } catch {
    target.textContent = "Kalıcı arşive şu an ulaşılamıyor; bu cihazdaki kayıtlar korunuyor.";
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
        : " Arşiv yalnız yerli koşuları taşır; yabancı kayıtlar yapılandırılırsa AI Studio köprüsünden okunur.";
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
const ARCHIVE_WAIT_MS = 8000;
async function waitForArchive() {
  const sync = Promise.resolve(requestHistoricalArchiveSync({ force: archiveSyncAttempted, deferOutcomes: true })).catch(window.RaceErrorBoundary.reported("archiveSync", false));
  await Promise.race([sync, new Promise((resolve) => window.setTimeout(resolve, ARCHIVE_WAIT_MS))]);
  return archiveCacheLoaded || syncedRaceHistoryRows.length > 0;
}
const usableArchiveRows = (rows) => rows.filter((row) => !window.RaceArchiveNumbering?.suspected(row));
// Bu cihazdaki son arşiv kopyası, süresi geçmiş olsa da. "Eşitlendi" sayılmaz: yeni analiz yine tazesini ister.
async function useCachedArchive() {
  const cached = syncedRaceHistoryRows.length ? null : await readArchiveCache({ allowStale: true });
  if (cached && !syncedRaceHistoryRows.length) {
    syncedRaceHistoryRows = usableArchiveRows(cached.rows);
    indexedRaceArchive = null;
    await rebuildHistoricalIndexesSliced();
  }
  return syncedRaceHistoryRows.length > 0;
}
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
    ? projectArchiveOutcomes(context).catch(window.RaceErrorBoundary.reported("archiveProjection", false))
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
async function projectArchiveOutcomes({ usableArchive, archiveSource, archiveCloudError, archiveFromCache, suspectedCount, status }) {
  // Projecting 1.349 rows in one pass blocked the main thread for ~0.6 s on desktop and ~2.4 s on
  // a throttled phone, right after the coupon appeared. Her satır tam puanlama olduğu için
  // parça satır sayısıyla değil süreyle bölünür (40 satır ~1 sn kilit üretiyordu).
  const converted = [];
  let sliceStarted = performance.now();
  const pause = async () => {
    if (performance.now() - sliceStarted < 40) return;
    await new Promise((resolve) => window.setTimeout(resolve, analysisInProgress ? 200 : 0));
    sliceStarted = performance.now();
  };
  // v357.1 — önceki açılışta puanlanmış ve geçmişi değişmemiş koşu yeniden puanlanmaz.
  const cache = window.RaceArchiveOutcomeCache;
  await sireProfileIndexReady;
  const history = raceContextArchive;
  const sires = sireProfileIndex;
  const personalRows = (state.raceArchive || []).map(window.RaceMemoryFifo.unpackRow);
  const keys = await cache.keysFor({ rows: usableArchive, extraRows: personalRows, salt: archiveOutcomeSalt(), pause });
  const months = new Map();
  usableArchive.forEach((row, index) => {
    const month = cache.monthOf(row);
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(index);
  });
  const outcomes = new Array(usableArchive.length).fill(null);
  for (const [month, indexes] of months) {
    const stored = await readArchiveOutcomeMonth(month);
    let scored = 0;
    for (const index of indexes) {
      if (stored.has(keys[index])) { outcomes[index] = stored.get(keys[index]); continue; }
      outcomes[index] = archiveRowToOutcome(usableArchive[index]);
      scored += 1;
      await pause();
    }
    // Puanlama sürerken geçmiş değiştiyse anahtar artık bu sonuçları anlatmaz; yazılmaz.
    if (scored && history === raceContextArchive && sires === sireProfileIndex) {
      await writeArchiveOutcomeMonth(month, indexes.map((index) => [keys[index], outcomes[index]]));
    }
  }
  for (const outcome of outcomes) if (outcome) converted.push(outcome);
  // Official archive outcomes are a projection of the archive, not user history: they are
  // replaced wholesale on every sync so a changed archive can never leave a stale row.
  const previousTjkKeys = new Set(state.outcomes.filter(isArchiveOutcome).map(outcomeKey));
  let freshCount = 0;
  const mergedOutcomes = state.outcomes.filter((item) => !isArchiveOutcome(item));
  for (const item of converted) {
    if (!previousTjkKeys.has(outcomeKey(item))) freshCount += 1;
    mergedOutcomes.push(item);
  }
  state.outcomes = mergedOutcomes;
  state.archiveRaceCount = converted.length;
  state.archiveLatestDate = usableArchive.map((row) => String(row.race_date || "").slice(0, 10)).sort().at(-1) || "";
  state.archiveSyncedAt = new Date().toISOString();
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
    const sourceLabel = archiveFromCache
      ? "Bu cihazdaki arşiv önbelleğinden"
      : archiveSource.includes("supabase") ? "Yerleşik arşiv ve Supabase'den" : "Yerleşik arşivden";
    const cloudNote = archiveCloudError ? ` Supabase'e şu an ulaşılamadı (${archiveCloudError}); yalnız yerleşik arşiv kullanıldı.` : "";
    const suspectedNote = suspectedCount ? ` At numarası şüpheli ${suspectedCount.toLocaleString("tr-TR")} koşu kullanılmadı.` : "";
    status.textContent = `${sourceLabel} ${converted.length.toLocaleString("tr-TR")} sonuçlu yerli koşu alındı; ${freshCount.toLocaleString("tr-TR")} yeni. Son arşiv tarihi: ${state.archiveLatestDate || "bilinmiyor"}.${cloudNote}${suspectedNote} Yabancı koşular yalnızca o gün/hipodrom istendiğinde okunur ve model eğitimine girmez. ${state.trainingReport?.updated ? "Ayrılmış doğrulamada iyileşme görüldü; öğrenilmiş ağırlıklar etkin." : `Ağırlıklar ${MODEL_MIN_RACES} yarış ve ayrılmış doğrulama şartıyla güncellenir.`} ${persistence ? resultPersistenceNote(persistence) : "Kayıtlı sonuçlar zaten güncel; kişisel hafızada değişiklik yapılmadı."}`;
  }
  return { convertedCount: converted.length, freshCount, persistence };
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
    // Ortak model/hafıza bilgisi arşivle eşzamanlı okunur; yavaş uç, arşivi bekletmez.
    const remoteMemory = Promise.resolve(refreshRemoteMemory()).catch(window.RaceErrorBoundary.reported("remoteMemory"));
    // Only domestic rows are loaded as outcomes: they are the sample the model learns from and
    // the venue/horse history the analysis reads. Foreign meetings are millions of runners
    // behind them but play no part in scoring, so they are reported as a summary and read
    // row-by-row when a date or racecourse needs them (loadArchivedResults).
    let archive = [];
    // Vercel yanıt sınırı 4,5 MB: 500 satırlık sayfalar güvenlidir.
    const pageSize = 500;
    let archiveSource = "";
    let archiveCloudError = "";
    let archiveFromCache = false;
    let archiveCacheSavedAt = 0;
    if (!force) {
      const cached = await readArchiveCache();
      if (cached) {
        archive = cached.rows;
        archiveFromCache = true;
        archiveCacheSavedAt = cached.savedAt;
      }
    }
    if (!archiveFromCache) {
      const readPage = async (offset, only = "") => {
        const response = await window.RaceRobotRecovery.createRecoveryFetch()(`/api/race-history?scope=domestic&limit=${pageSize}&offset=${offset}&compact=1${only}`, { headers: { Accept: "application/json" } });
        const page = await response.json();
        if (!response.ok) throw new Error(page.error || "Arşiv hizmetine ulaşılamadı.");
        if (!Array.isArray(page)) throw new Error("Arşiv yanıt biçimi beklenmiyor.");
        return { page, headers: response.headers };
      };
      // İlk sayfa toplam satırı söyler; kalan sayfalar aynı anda okunur (sırayla okumak ilk
      // kuponu geciktiriyordu).
      const totalOf = ({ headers, page }) => Number(headers.get("X-Archive-Total")) || page.length;
      const readPages = async (only) => {
        const first = await readPage(0, only);
        const offsets = Array.from({ length: Math.max(0, Math.ceil(totalOf(first) / pageSize) - 1) }, (_, index) => (index + 1) * pageSize);
        // İlk sayfa Supabase'siz döndüyse kalanlar da aynı dosyadan istenir; her sayfa Supabase'i yeniden beklemez.
        const rest = first.headers.get("X-Archive-Cloud-Error") ? "&cloud=0" : only;
        return [first, ...await Promise.all(offsets.map((offset) => readPage(offset, rest)))];
      };
      const pages = await readPages();
      archiveSource = pages[0].headers.get("X-Archive-Source") || "";
      archiveCloudError = pages.map(({ headers }) => headers.get("X-Archive-Cloud-Error")).find(Boolean) || "";
      // Sayfaların yalnız bir kısmı Supabase'siz dönerse sıralama kayar: bazı koşular iki sayfada birden gelir, bazıları
      // hiçbirinde gelmez (canlıda 59 koşu). Eksikler yerleşik dosyadan tamamlanır, her koşu bir kez sayılır.
      const mixed = new Set(pages.map(totalOf)).size > 1;
      const complete = mixed ? [...await readPages("&cloud=0"), ...pages] : pages;
      archive = [...new Map(complete.flatMap(({ page }) => page).map((row) => [`${row.race_date || row.raceDate}|${row.city}|${row.race_no ?? row.raceNo}`, row])).values()];
      if (mixed) archive.sort((a, b) => String(b.race_date || b.raceDate).localeCompare(String(a.race_date || a.raceDate)) || String(a.city).localeCompare(String(b.city), "tr") || Number(a.race_no ?? a.raceNo) - Number(b.race_no ?? b.raceNo));
      void writeArchiveCache({ rows: archive, partial: Boolean(archiveCloudError) });
    }
    // A snapshot can carry finish-order numbers; those rows must not feed the model context.
    const suspectedCount = archive.filter((row) => window.RaceArchiveNumbering?.suspected(row)).length;
    const usableArchive = usableArchiveRows(archive);
    syncedRaceHistoryRows = usableArchive;
    await rebuildHistoricalIndexesSliced();
    await Promise.race([remoteMemory, new Promise((resolve) => window.setTimeout(resolve, 1500))]);
    archiveCacheLoaded = true;
    // Metadata the UI can show before the (expensive) outcome projection finishes. Scoring only
    // needs the rebuilt indexes above, so the analysis must not wait for this projection.
    state.archiveRaceCount = usableArchive.length;
    state.archiveLatestDate = usableArchive.map((row) => String(row.race_date || "").slice(0, 10)).sort().at(-1) || "";
    state.archiveSyncedAt = new Date(archiveFromCache ? archiveCacheSavedAt : Date.now()).toISOString();
    const projectionContext = { usableArchive, archiveSource, archiveCloudError, archiveFromCache, suspectedCount, status };
    if (deferOutcomes) {
      if (status) status.textContent = `${archiveFromCache ? "Bu cihazdaki arşiv önbelleğinden" : "Arşivden"} ${usableArchive.length.toLocaleString("tr-TR")} koşu alındı; sonuç özetleri arka planda hazırlanıyor.`;
      scheduleArchiveProjection(projectionContext, true);
      return true;
    }
    await scheduleArchiveProjection(projectionContext, false);
    return true;
  } catch {
    await useCachedArchive();
    if (status) status.textContent = "Yarış arşivine şu an ulaşılamadı. Bu cihazdaki kayıtlar korunuyor; bağlantı kurulduğunda arşiv yeniden kontrol edilir.";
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
    textarea.value = window.RaceResultIdentityGuard?.appendText?.(textarea.value, recognizedText)
      ?? [textarea.value.trim(), recognizedText].filter(Boolean).join("\n\n");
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
  // Tek kaynak: parser + aktif pist bloğu (venueMetadataFor memoize eder).
  const metadata = venueMetadataFor(String(text || "")).metadata || {};
  // Yalnız sonuç tablosu yapıştırıldığında program metni boştur; tarih satırı ham metinden okunur.
  // Okunmazsa kayıt, formdaki bugünün tarihiyle yanlış güne yazılıyordu.
  const rawDate = metadata.date ? "" : bulletinMetadata(text).date;
  return {
    date: String(metadata.date || rawDate || ""),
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
// v336 — sonuç metni taslağı da tuş başına yazılmaz: 300 KB'lık bir sonuç sayfasında her
// karakter `state.bulletins` dizisini kopyalayıp kayıt zamanlayıcısını sıfırlıyordu. 200 ms
// debounce uygulanır; sayfa kapanırken/gizlenirken bekleyen taslak hemen yazılır ve kaydet
// düğmesi kutunun güncel değerini doğrudan okur (taslak gecikmesi kaydı etkilemez).
let resultDraftTimer = null;
function resultDraftPayload() {
  return {
    text: $("sonucluBultenInput")?.value || "",
    date: $("resultsDateInput")?.value || "",
    city: $("resultsCityInput")?.value.trim() || ""
  };
}
function flushResultDraft() {
  clearTimeout(resultDraftTimer);
  resultDraftTimer = null;
  if (!$("sonucluBultenInput")) return;
  saveBulletinDraft("result", resultDraftPayload());
}
// Program taslağı 700 ms'ye kadar kuyrukta bekleyebilir (büyük bülten); sekme kapanırken
// bekleyen metin kaybolmasın diye hemen yazılır.
function flushBulletinDraft() {
  const input = $("hamBultenInput");
  if (!input) return;
  saveBulletinDraft("program", { text: input.value });
}
// Yalnızca gerçekten bekleyen taslak yazılır; boş kutuya "draft" kaydı açılmaz.
function flushPendingDrafts() {
  if (venueDetectTimer) {
    clearTimeout(venueDetectTimer);
    venueDetectTimer = null;
    flushBulletinDraft();
  }
  if (resultDraftTimer) flushResultDraft();
  if (bulletinSaveTimer) {
    clearTimeout(bulletinSaveTimer);
    bulletinSaveTimer = null;
    void saveState({ updateViews: false });
  }
}
function scheduleResultDraft(delay = 200) {
  clearTimeout(resultDraftTimer);
  resultDraftTimer = window.setTimeout(flushResultDraft, Math.max(60, delay));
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
async function saveResultForCorrection(submission, message, matchingStatus = "awaiting_structured_result", queued = false) {
  const preserved = { ...submission, matchingStatus, matchingNote: message, updatedAt: new Date().toISOString() };
  state.bulletins = [...state.bulletins.filter((item) => item.id !== submission.id), preserved];
  const persistence = queued ? await persistCurrentMemory() : await persistResultAndClearDraft();
  if (persistence.localSaved) rebuildHistoricalIndexes();
  if (queued) return;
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
// v309 — CANLI DOĞRULUK KARNESİ + HATA OTOPSİSİ (deterministik, ağsız).
function postRaceAuditMarkup(audit) {
  if (!audit) return "";
  const card = audit.scorecard || {};
  const fmt = (value, suffix = "%") => (value === null || value === undefined ? "—" : `${value}${suffix}`);
  const delta = (value) => (value === null || value === undefined ? "" : ` (${value >= 0 ? "+" : ""}${value})`);
  const couponRows = (card.coupon || []).map((item) => `<tr><td>${escapeHtml(item.pool)}</td><td>${item.hits}/${item.legs}</td><td>${item.hit6 ? "6/6 ✓" : "—"}</td><td>${item.columns === null ? "—" : item.columns}</td><td>${item.total === null ? "—" : `${item.total.toFixed(2)} TL`}</td></tr>`).join("");
  const failures = (audit.failures || []).map((failure) => {
    const robots = (failure.robots || []).map((robot) => `<li><strong>${escapeHtml(robot.label)}:</strong> ${escapeHtml(robot.verdict)}</li>`).join("");
    return `<details class="audit-failure ${failure.severity}" open><summary>${failure.code === "SOLID_FAVORITE_LOST" ? "🎯" : failure.code === "SURPRISE_OUTSIDE_COUPON" ? "💥" : "🕳️"} ${escapeHtml(failure.title)}</summary><p class="hint">${escapeHtml(failure.detail)}</p><ul class="hint">${robots}</ul></details>`;
  }).join("");
  const notes = (audit.notes || []).length ? `<ul class="hint">${audit.notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul>` : "";
  return `<section class="card audit-card"><h3>Doğruluk Karnesi ve Hata Otopsisi${audit.date ? ` · ${escapeHtml(audit.date)}` : ""}${audit.city ? ` · ${escapeHtml(audit.city)}` : ""}</h3>
    <p class="sub">${audit.races} koşu karşılaştırıldı. Metrikler kayıtlı tahminin model sırasıyla gerçek kazananlardan deterministik olarak hesaplanır.</p>
    <div class="analysis-table-wrap"><table class="analysis-table"><thead><tr><th>Top-1</th><th>Top-3</th><th>Top-5</th><th>Kupon tutma</th></tr></thead><tbody><tr><td><strong>${fmt(card.top1)}</strong>${delta(audit.delta?.top1)}</td><td><strong>${fmt(card.top3)}</strong>${delta(audit.delta?.top3)}</td><td>${fmt(card.top5)}</td><td>${fmt(card.couponHitRate)}</td></tr></tbody></table></div>
    <p class="hint"><strong>1.349 koşuluk kör referans bandı:</strong> Top-1 %${audit.reference.top1} · Top-3 %${audit.reference.top3} · 96 TL 6/6 %${audit.reference.hit6At96} · 180 TL 6/6 %${audit.reference.hit6At180}. Fark, bu kartın örneklemine göredir; tek gün referans bandı kanıtlamaz.</p>
    ${couponRows ? `<div class="analysis-table-wrap"><table class="analysis-table"><thead><tr><th>Kupon</th><th>Ayak</th><th>6/6</th><th>Kolon</th><th>Tutar</th></tr></thead><tbody>${couponRows}</tbody></table></div>` : `<p class="hint">Bu tarih/hipodrom için kayıtlı kupon yok.</p>`}
    ${failures ? `<h4>Hata Otopsisi (${audit.failures.length})</h4>${failures}` : `<p class="hint">Kayıtlı hata yok: model ilk-3'ü kapsadı ve kupon dışı sürpriz kazanan görülmedi.</p>`}
    ${notes}
  </section>`;
}
function renderPostRaceAudit(audit) {
  const target = $("postRaceAudit");
  if (!target) return;
  target.innerHTML = postRaceAuditMarkup(audit);
}
function runPostRaceAudit({ rankings, results, coupons, date, city }) {
  if (!window.RaceV309?.auditPostRace) return null;
  const audit = window.RaceErrorBoundary?.guard("postRaceAudit", () => window.RaceV309.auditPostRace({ rankings, results, coupons, date, city }), null) ?? null;
  if (audit) {
    state.lastPostRaceAudit = { ...audit, generatedAt: new Date().toISOString() };
    renderPostRaceAudit(audit);
  }
  return audit;
}
// Kutuya parça parça ekleme her seferinde yeni analiz turu üretir. Aynı bülten kaydının bir
// koşusu sonuçla yalnız bir kez öğrenilir: daha önce öğrenilen tur, yoksa en son tur.
function onePredictionPerBulletin(predictions) {
  const learned = new Set(state.outcomes.map((item) => item.predictionRunId).filter(Boolean));
  const rank = (item) => `${learned.has(item.runId) ? 1 : 0}|${item.predictionCreatedAt || ""}`;
  const picked = new Map();
  for (const prediction of predictions) {
    const key = prediction.bulletinRecordId || prediction;
    if (!picked.has(key) || rank(prediction) > rank(picked.get(key))) picked.set(key, prediction);
  }
  return [...picked.values()];
}
const outcomeDay = (item) => String(item?.date || item?.at || "").slice(0, 10);
// Sonucu gizli tutarak puanlar: program satırı kayıtlı bültenden, yoksa sonuç sayfasının yarış
// öncesi sütunlarından gelir. At, jokey ve pist geçmişi yalnız o günden önceki yarışlardan okunur.
async function buildRetroPredictions({ races, parsedRaces, programRaces, date, city, venue, foreign, recordId }) {
  if (!races.length) return [];
  if (!archiveCacheLoaded) await waitForArchive();
  const createdAt = new Date().toISOString();
  const predictions = [];
  for (const result of races) {
    const no = Number(result.no);
    const winners = result.horses.filter((horse) => horse.place === 1);
    if (winners.length < 1 || winners.length > 2 || parsedRaces.find((race) => Number(race.no) === no)?.raceNoInferred) continue;
    const listed = programRaces.find((race) => Number(race.no) === no);
    const source = listed
      ? window.RaceMemoryFifo.programFromBulletin(listed)
      : window.RaceMemoryFifo.programFromResult(parsedRaces.find((race) => Number(race.no) === no));
    if (!source) continue;
    const race = { ...source, no, date, city, country: venue.country || source.country, countryCode: venue.countryCode || source.countryCode };
    prepareRacesForScoring([race], { venue: { city, country: race.country, countryCode: race.countryCode }, date, text: "" });
    const ranked = window.RaceErrorBoundary.guard("retroAnalysis", () => scoreRace(race, { detached: true, foreign }), null);
    // Hiçbir yarış öncesi bilgi yoksa bütün puanlar eşittir; eşitlik tahmin diye kaydedilmez.
    if (!ranked || ranked.length < 2 || ranked.every((horse) => Number(horse.score) === Number(ranked[0].score))) continue;
    predictions.push({
      no, date, city, bulletinRecordId: recordId, runId: window.RaceMemoryFifo.RETRO_RUN_ID, retrospective: true, predictionCreatedAt: createdAt,
      country: race.country, countryCode: race.countryCode, foreign: foreign === true, surface: race.surface, type: race.type, distance: race.distance,
      modelVersion: MODEL_VERSION, horses: ranked
    });
    await nextPaintSlice();
  }
  return predictions;
}
// v352 — `queued`: kendiliğinden işlenen kayıt. Metin kutusuna, forma ve ekrandaki rapora dokunmaz;
// kullanıcı o sırada başka bir sonuç yazıyor olabilir.
async function compareResults(queued = null) {
  const target = queued ? null : $("ogrenmeLogAlani");
  const resultText = queued ? String(queued.text || "").trim() : $("sonucluBultenInput").value.trim();
  const form = queued
    ? { date: queued.date || "", city: queued.city || "" }
    : { date: $("resultsDateInput").value, city: $("resultsCityInput").value.trim() };
  if (queued && !resultText) return;
  if (!resultText && !storedResultImage?.dataUrl && !storedResultImage?.pathname) {
    showMessage(target, "Arşivlemek için sonuç metni girin veya bir fotoğraf yükleyin.", "error");
    return;
  }
  if (!resultText) {
    showMessage(target, "Fotoğrafı arşivlemeden önce Görselden metni oku düğmesine basıp sonuçları metne aktarın.", "error");
    return;
  }
  lastResultIdentityLink = null;
  lastResultAdapterReport = null;
  const parsed = parseRaces(resultText, { resultContext: true });
  // Koşulmamış bülten sonuç değildir: kaydedilmez, kazanan yazılmaz, metin kutuda kalır.
  if (!queued && window.RaceResultFormatAdapter.isUnrunProgram(resultText, parsed.races)) {
    showMessage(target, `⚠️ Bu metin koşulmamış bir bülten: ${parsed.races.length} koşunun hiçbirinde bitiş sırası yok, yalnız program ve AGF var. Sonuç olarak kaydedilmedi, kazanan yazılmadı. Metin kutuda duruyor; yarış bitince sonuç sayfasını yapıştırın. Analiz için aynı metni Bülten sekmesine yapıştırın.`, "warning");
    return;
  }
  let archivedSubmission = queued ? state.bulletins.find((item) => item.id === queued.id) : state.bulletins
    .filter((item) => item.kind === "result" && item.status === "saved" && item.text === resultText
      && String(item.date || "") === String(form.date || "")
      && normalize(item.city || "") === normalize(form.city)
      && (!storedResultImage
      || item.image?.savedAt === storedResultImage.savedAt
      || (item.image?.pathname && item.image.pathname === storedResultImage.pathname)))
    .sort((a, b) => String(b.savedAt || b.updatedAt || "").localeCompare(String(a.savedAt || a.updatedAt || "")))[0];
  if (queued && !archivedSubmission) return;
  if (!archivedSubmission) {
    archivedSubmission = archiveBulletin("result", {
      text: resultText,
      date: form.date,
      city: form.city,
      matchingStatus: "awaiting_parse",
      ...(storedResultImage ? { image: storedResultImage } : {})
    });
  }
  if (!parsed.races.length) {
    await saveState();
    const message = resultText
      ? "Sonuç bülteni ham metniyle arşivlendi; ancak koşu/at satırları okunamadı. Kayıt silinmedi ve model eğitimine katılmadı. TJK sonuç sayfasını sütun başlıklarıyla kopyalayın (S · At No · At İsmi · Derece) ya da kutudaki örnek tablo biçimini kullanın; metni düzenleyip yeniden deneyebilirsiniz."
      : "Fotoğrafı hafızaya almadan önce Görselden metni oku düğmesine basın ve sonuç tablosunun metne aktarıldığını doğrulayın.";
    showMessage(target, message, "warning");
    updateMemory();
    return;
  }
  // Daha önce doğrulanıp kaydedilmiş hipodrom, kayıt yeniden okunurken de geçerlidir.
  const reviewedCity = queued && archivedSubmission.reviewedAt ? String(archivedSubmission.city || "").trim() : "";
  archivedSubmission = { ...archivedSubmission, reviewedByUser: true, reviewedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  state.bulletins = state.bulletins.map((item) => item.id === archivedSubmission.id ? archivedSubmission : item);
  const resultVenue = resultVenueFromText(resultText);
  const resultForeign = Boolean(resultVenue.countryCode && resultVenue.countryCode.toLocaleUpperCase("tr-TR") !== "TR");
  const inferredContext = inferResultPredictionContext(parsed.races);
  const selectedContext = queued ? null : $("resultsContextInput")?.selectedOptions[0];
  const manuallySelected = Boolean(selectedContext?.dataset.date && $("resultsContextInput").closest("details")?.open);
  const parseSavedRaces = (text) => window.RaceParser.parseRaces(programBulletinText(text));
  const requestedDate = manuallySelected ? selectedContext.dataset.date : resultVenue.date || inferredContext?.date || form.date || archivedSubmission.date || "";
  const requestedCity = manuallySelected ? selectedContext.dataset.city : resultVenue.city || inferredContext?.city || form.city || archivedSubmission.city || "";
  // A result table often carries no date/venue line. The horse names are still enough to
  // find the saved program bulletin; that match supplies the date and venue, so the result
  // is recorded and can be learned even when no prediction was made for that race.
  let programContext = resultForeign && !requestedCity
    ? null
    : window.PersonalRaceArchive.findProgramContext(parsed.races, state.bulletins, parseSavedRaces, {
      date: requestedDate,
      city: requestedCity,
      resultBulletin: archivedSubmission,
      minHorseMatches: (requestedDate || requestedCity) ? 0 : 3
    });
  if (!programContext && !manuallySelected && !resultVenue.city && !resultForeign) {
    programContext = window.PersonalRaceArchive.findProgramContext(parsed.races, state.bulletins, parseSavedRaces, { resultBulletin: archivedSubmission, minHorseMatches: 3 });
  }
  // v323.0 — AT NUMARASI + AT İSMİ ile bülten bağlama: tarih/hipodrom hiç yoksa ya da yanlışsa,
  // tek bir koşuda 3+ at eşleşen kayıtlı bülten doğru bağlamı verir. Eşitlik varsa null döner
  // (uydurma yok); bulunan tarih/hipodrom ile findProgramContext yeniden denenir.
  if (!programContext && !manuallySelected) {
    const link = window.RaceErrorBoundary?.guard("resultLink", () => window.RaceResultIdentityGuard?.linkContext?.({
      parsedRaces: parsed.races,
      programs: state.bulletins
        .filter((item) => item.kind === "program" && item.status === "saved" && item.date && item.city && typeof item.text === "string" && item.text.trim())
        .map((item) => ({ bulletin: item, races: parseSavedRaces(item.text) })),
      minMatches: 3,
      resultSavedAt: archivedSubmission.savedAt || archivedSubmission.updatedAt || ""
    }), null) || null;
    if (link) {
      lastResultIdentityLink = link;
      programContext = window.PersonalRaceArchive.findProgramContext(parsed.races, state.bulletins, parseSavedRaces, {
        date: link.date,
        city: link.city,
        resultBulletin: archivedSubmission,
        minHorseMatches: 0
      });
      if (!programContext) {
        // Kısmi sonuç (tam saha değil) tam eşleştirmeyi geçemez; at no+isim kanıtı tarih/hipodromu
        // bağlamak için yeterlidir. Satır uydurulmaz: rows boş kalır, kimlik kontrolü link detayıyla yapılır.
        programContext = {
          date: link.date,
          city: link.city,
          bulletinId: link.bulletinId,
          matchedRaceCount: link.matchedRaces,
          matchedHorseCount: link.matchedHorses,
          rows: [],
          linkedBy: "horse-identity"
        };
      }
    }
  }
  const programVenue = Boolean(programContext?.date && programContext?.city);
  // The bulletin is the source of truth. A prefilled or inferred venue is only used when
  // the result text itself names one, a horse-name match confirms it, or the user
  // chose/touched the venue explicitly.
  const venueTrusted = manuallySelected || Boolean(resultVenue.city) || Boolean(inferredContext?.city) || (queued ? Boolean(reviewedCity) : resultsVenueTouched) || programVenue;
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
  const adapterUnread = (lastResultAdapterReport?.unread || []).slice(0, 3).map((entry) => `${entry.line}. satır: ${entry.reason}`).join(" · ");
  const adapterNote = lastResultAdapterReport?.stats
    ? ` Sonuç format adaptörü ${lastResultAdapterReport.stats.races} koşu / ${lastResultAdapterReport.stats.horses} at okudu${adapterUnread ? `; okunamadı → ${adapterUnread}` : ""}.`
    : "";
  const verificationNote = `${verification.summary ? ` ${verification.summary}` : ""}${adapterNote}`;
  // v322.0 — SONUÇ/OCR KİMLİK DOĞRULAMASI: numara <-> isim + koşu sayısı + mükerrer satır.
  // Program tarafı kayıtlı bültenin KENDİSİDİR; yalnız tam eşleşen koşular (rows) kullanılırsa
  // kısmi yapıştırılan koşu "bültende yok" sayılıyordu.
  const matchedProgram = programContext?.bulletinId ? state.bulletins.find((item) => item.id === programContext.bulletinId) : null;
  const savedProgramRaces = matchedProgram?.text ? parseSavedRaces(matchedProgram.text) : [];
  const programRacesForIdentity = savedProgramRaces.length
    ? savedProgramRaces.map((race) => ({ no: race.no, horses: (race.horses || []).map((horse) => ({ number: horse.number ?? horse.horseNumber ?? horse.no, name: horse.name })) }))
    : (programContext?.rows || []).length
    ? (programContext.rows || []).map((row) => ({
      no: row.race_no,
      horses: (row.program?.runners || []).map((runner) => ({ number: runner.horseNumber ?? runner.no, name: runner.name }))
    }))
    : (lastResultIdentityLink?.matchedRacesDetail || []).map((race) => ({ no: race.no, horses: race.horses }));
  const verifyIdentity = (races) => window.RaceResultIdentityGuard?.verify?.({ parsedRaces: races, programRaces: programRacesForIdentity, minMatches: 3 }) || null;
  const identityGuard = verifyIdentity(comparisonRaces);
  // Denetim koşu başınadır: kimliği tutmayan koşu öğrenmeye girmez, doğrulanan koşular girer.
  const suspiciousRaceNos = new Set(identityGuard && !identityGuard.ok
    ? comparisonRaces.filter((race) => verifyIdentity([race])?.ok === false).map((race) => Number(race.no))
    : []);
  const trustedRaces = comparisonRaces.filter((race) => !suspiciousRaceNos.has(Number(race.no)));
  const identityBlocked = suspiciousRaceNos.size > 0 && !trustedRaces.length;
  const identityNote = suspiciousRaceNos.size
    ? ` ${[...suspiciousRaceNos].join(", ")}. koşunun kimliği bültenle doğrulanamadı (${(identityGuard.reasons || []).slice(0, 2).join(" ")}); ${identityBlocked ? "öğrenme durduruldu, kayıt şüpheli işaretlendi." : "bu koşu öğrenmeye katılmadı, diğerleri işlendi."}`
    : "";
  const resultDate = manuallySelected ? selectedContext.dataset.date : resultVenue.date || programContext?.date || inferredContext?.date || requestedDate;
  const resolvedCity = manuallySelected ? selectedContext.dataset.city : venueTrusted ? (resultVenue.city || programContext?.city || inferredContext?.city || requestedCity) : "";
  const venueNote = resolvedCity ? "" : " Hipodrom bültenden okunamadı; kayıt at ve jokey geçmişi için tutuldu, hipodrom/pist istatistiklerine katılmadı.";
  const resultCity = normalize(resolvedCity);
  if (!resultDate) {
    const resultsHelp = state.predictions.length
      ? "Sonuç hafızaya işlendi; tahmin veya normal bülten arşiviyle kesin tarih/hipodrom eşleşmesi bulunamadı. Eşleşme belirsizse arşiv bağlamını elle seçin."
      : "Sonuç hafızaya işlendi; tahmin veya eşleşen normal bülten arşivi bulunamadı. Aynı hesapta bülten arşivini kontrol edin ya da doğru tarih ve hipodromu seçin.";
    await saveResultForCorrection(archivedSubmission, resultsHelp, "awaiting_match", Boolean(queued));
    return;
  }
  if (!comparisonRaces.length) {
    await saveResultForCorrection(archivedSubmission, `Sonuç bülteni ham metniyle arşivde tutuldu; tahmin karşılaştırması için bitiriş sırası okunabilen koşu bulunamadı.${verificationNote} Eşleşmeyen satırlar öğrenmeye katılmıyor.`, "awaiting_prediction_match", Boolean(queued));
    return;
  }
  if (!queued) {
    $("resultsDateInput").value = resultDate;
    $("resultsCityInput").value = resolvedCity;
    renderResultsContextOptions(resultDate, resolvedCity, true, !manuallySelected);
  }
  archivedSubmission = {
    ...archivedSubmission,
    date: resultDate,
    city: resolvedCity.trim(),
    matchingStatus: "awaiting_prediction_match",
    updatedAt: new Date().toISOString(),
    ...(programContext ? { matchedProgramBulletinId: programContext.bulletinId, matchedProgramRaceCount: programContext.matchedRaceCount } : {})
  };
  if (identityBlocked) {
    archivedSubmission = { ...archivedSubmission, matchingStatus: "suspicious", identityIssues: identityGuard.reasons || [] };
  }
  state.bulletins = state.bulletins.map((item) => item.id === archivedSubmission.id ? archivedSubmission : item);
  await saveState();
  // Aynı gün iki yabancı kartın hipodromu da boş kalabilir; tarih yetmez, atların en az yarısı aynı olmalıdır.
  const sameField = (no, horses) => {
    const result = comparisonRaces.find((race) => Number(race.no) === Number(no));
    if (!result) return true;
    const found = horses.filter((horse) => result.horses.some((runner) => window.PersonalRaceArchive.namesCompatible(horse.name, runner.name))).length;
    return found * 2 >= Math.min(horses.length, result.horses.length);
  };
  const couponOnCard = (legs) => legs.every((leg) => sameField(leg.raceNo, leg.horses || []));
  const matchingPredictions = state.predictions.filter((item) => item.date === resultDate && normalize(item.city || "") === resultCity && sameField(item.no, item.horses));
  // v352 — GERİYE DÖNÜK ANALİZ: yarış öncesinde analiz edilmemiş koşular, sonucu gizlenmiş
  // programdan puanlanır ve öğrenmeye "geriye dönük" etiketiyle girer.
  const measuredRaces = new Set([
    ...matchingPredictions.map((item) => Number(item.no)),
    ...state.outcomes.filter((item) => !item.retrospective && !isArchiveOutcome(item) && outcomeDay(item) === resultDate && normalize(item.city || "") === resultCity).map((item) => Number(item.raceNo))
  ]);
  const retroPredictions = identityBlocked || !resolvedCity ? [] : await buildRetroPredictions({
    races: trustedRaces.filter((race) => !measuredRaces.has(Number(race.no))),
    parsedRaces: parsed.races,
    programRaces: matchedProgram?.text ? parseRaces(matchedProgram.text).races : [],
    date: resultDate,
    city: resolvedCity,
    venue: resultVenue,
    foreign: resultForeign || matchedProgram?.foreign === true,
    recordId: archivedSubmission.id
  });
  matchingPredictions.push(...retroPredictions);
  const retroNote = retroPredictions.length
    ? ` ${retroPredictions.length} koşu yarış öncesinde analiz edilmemişti; sonuç gizlenerek geriye dönük analiz edildi ve robot karnesine işlendi. Bu kayıtlar gerçek tahmin sayılmaz, ağırlık eğitimine girmez.`
    : "";
  if (!matchingPredictions.length) {
    const archivedRaceCount = comparisonRaces.length;
    const archivedHorseCount = comparisonRaces.reduce((sum, race) => sum + race.horses.length, 0);
    if (programContext?.rows.length) {
      const matchedMessage = `${programContext.matchedRaceCount}/${parsed.races.length} koşu normal bültenle tarih, hipodrom, koşu numarası ve at no+isim üzerinden doğrulandı. ${archivedRaceCount} koşu ve ${archivedHorseCount} at kişisel arşive eklendi; at, jokey, hipodrom, mesafe, pist ve yarış sonuçları sonraki kurgularda kullanılacak. Kayıtlı tahmin olmadığı için tahmin isabeti veya model ağırlığı güncellenmedi.${verificationNote}`;
      await saveResultForCorrection(archivedSubmission, matchedMessage, "program_matched_no_prediction", Boolean(queued));
    } else {
      const contextMessage = `Sonuç kişisel arşive eklendi: ${archivedRaceCount} koşu, ${archivedHorseCount} at. Bu atların, jokeylerin, hipodromun ve pistin geçmişi sonraki analizlerde kullanılacak. Kayıtlı tahmin olmadığı için isabet istatistiği ve model ağırlıkları değişmedi.${venueNote}${verificationNote}`;
      await saveResultForCorrection(archivedSubmission, contextMessage, "context_archive_only", Boolean(queued));
    }
    return;
  }
  let couponsWithNumberingMismatch = 0;
  for (const coupon of state.coupons) {
    if (coupon.date === resultDate && normalize(coupon.city || "") === resultCity) {
      const identity = window.CouponResults.detectCouponNumberingMismatch(coupon, comparisonRaces, {
        namesMatch: (left, right) => window.PersonalRaceArchive.namesCompatible(left, right, { minLength: 2, numberVerified: true })
      });
      if (identity.mismatches.length) {
        coupon.numberingMismatch = { at: new Date().toISOString(), mismatches: identity.mismatches, resolvedBy: "name" };
        couponsWithNumberingMismatch += 1;
        // v323.0 — Numara farkı öğrenmeyi TAMAMEN kapatmaz: kazanan, isim eşleşmesiyle kuponun
        // kendi at numarasına bağlanır; ayak isabeti ve hata yakalama akışı sürer.
        window.RaceErrorBoundary?.guard("couponNameSync", () => window.CouponResults.synchronizeCouponResultsByName(coupon, comparisonRaces, {
          namesMatch: (left, right) => window.PersonalRaceArchive.namesCompatible(left, right, { minLength: 2, numberVerified: true })
        }), null);
      } else {
        coupon.numberingMismatch = null;
        window.CouponResults.synchronizeCouponResults(coupon, comparisonRaces);
      }
    }
  }
  // v323.0 — Kurgu arşivindeki kuponlar da gerçek sonuçla kıyaslanır: tutan/yatan ayak,
  // numara farkında isim eşleşmesi ve hata otopsisi kayda yazılır. Öğrenme havuzuyla aynı
  // run'ı kullanır; kayıt upsert olduğu için mükerrer yazma yoktur.
  let archivedCouponsEvaluated = 0;
  const splitHits = [];
  const judgeLegs = (legs) => {
    const identity = window.CouponResults.detectCouponNumberingMismatch({ legs }, comparisonRaces, {
      namesMatch: (left, right) => window.PersonalRaceArchive.namesCompatible(left, right, { minLength: 2, numberVerified: true })
    });
    const scratch = { legs, legResults: [] };
    const numbered = identity.mismatches.length
      ? window.CouponResults.synchronizeCouponResultsByName(scratch, comparisonRaces, {
        namesMatch: (left, right) => window.PersonalRaceArchive.namesCompatible(left, right, { minLength: 2, numberVerified: true })
      })
      : window.CouponResults.synchronizeCouponResults(scratch, comparisonRaces);
    return numbered ? { identity, scratch, evaluation: window.CouponResults.evaluateCouponLegs(scratch.legs, scratch.legResults) } : null;
  };
  // Parçalı kuponda sonuç, en çok ayak bilen kuponundur.
  const judgeSplit = (entry) => {
    const tickets = (entry.parcali?.kuponlar || []).map((ticket) => ({ ticket, evaluation: judgeLegs(ticket.legs)?.evaluation || null }));
    if (!tickets.length || tickets.some(({ evaluation }) => !evaluation)) return {};
    const hits = Math.max(...tickets.map(({ evaluation }) => evaluation.hits));
    splitHits.push(`${entry.kosu_araligi}. koşular ${entry.parcali.toplam.toFixed(2)} TL: en iyi kupon ${hits}/${tickets[0].evaluation.completed}`);
    return { parcali: { ...entry.parcali, isabet: hits, kuponlar: tickets.map(({ ticket, evaluation }) => ({ ...ticket, isabet: evaluation.hits })) } };
  };
  const syncArchivedCoupon = (entry) => {
    if (!Array.isArray(entry?.legs) || !entry.legs.length) return entry;
    if (String(entry.tarih || "") !== resultDate || normalize(entry.hipodrom || "") !== resultCity || !couponOnCard(entry.legs)) return entry;
    const judged = judgeLegs(entry.legs);
    if (!judged) return entry;
    const { identity, scratch, evaluation } = judged;
    archivedCouponsEvaluated += 1;
    return {
      ...entry,
      ...judgeSplit(entry),
      legResults: scratch.legResults,
      isabet: evaluation.hits,
      tamamlanan_ayak: evaluation.completed,
      numberingMismatch: identity.mismatches.length
        ? { at: new Date().toISOString(), mismatches: identity.mismatches, resolvedBy: "name" }
        : null,
      degerlendirildi: new Date().toISOString()
    };
  };
  state.couponArchiveDomestic = window.RaceErrorBoundary?.guard("couponArchiveResults", () => (Array.isArray(state.couponArchiveDomestic) ? state.couponArchiveDomestic : []).map(syncArchivedCoupon), state.couponArchiveDomestic || []);
  state.couponArchiveForeign = window.RaceErrorBoundary?.guard("couponArchiveResults", () => (Array.isArray(state.couponArchiveForeign) ? state.couponArchiveForeign : []).map(syncArchivedCoupon), state.couponArchiveForeign || []);
  const couponMismatchNote = couponsWithNumberingMismatch
    ? `${couponsWithNumberingMismatch} kuponun at numarası sonuçla uyuşmadı; numara farkı uyarı olarak raporlandı, kazanan isim eşleşmesiyle kupona bağlandı ve ayak sonucu öğrenme/hata akışına işlendi.`
    : "";
  const archivedCouponNote = archivedCouponsEvaluated
    ? ` Kurgu arşivindeki ${archivedCouponsEvaluated} kupon gerçek sonuçla kıyaslandı; tutan/yatan ayaklar ve hata otopsisi kayda işlendi.${splitHits.length ? ` Parçalı kupon: ${splitHits.join(" · ")}.` : ""}`
    : "";
  const latestRankings = comparisonRaces.map((race) => {
    const runs = matchingPredictions
      .filter((item) => !item.retrospective && Number(item.no) === Number(race.no))
      .sort((a, b) => String(a.predictionCreatedAt || "").localeCompare(String(b.predictionCreatedAt || "")));
    return runs.at(-1) || null;
  }).filter(Boolean);
  const winnerRows = trustedRaces.map((race) => {
    const winners = race.horses.filter((horse) => horse.place === 1);
    return winners.length === 1 || winners.length === 2
      ? { no: race.no, winner: Number(winners[0].number), winnerName: winners[0].name }
      : null;
  }).filter((row) => row && Number.isSafeInteger(row.winner));
  const couponSelfAudit = latestRankings.length && window.RaceCouponSelfAudit?.evaluate
    ? window.RaceCouponSelfAudit.evaluate({ rankings: latestRankings, coupons: state.coupons, results: winnerRows, date: resultDate, city: resolvedCity })
    : null;
  const couponSelfAuditMarkup = couponSelfAudit ? window.RaceCouponSelfAudit.formatMarkup(couponSelfAudit) : "";
  if (couponSelfAudit) state.lastCouponSelfAudit = couponSelfAudit.summary;
  // v309 — karne + otopsi: kayıtlı tahmin sırası, gerçek kazananlar ve bu günün kuponları.
  // Eski tarihli bir kayıt kendiliğinden işlenirken ekrandaki daha yeni karnenin üstüne yazılmaz.
  if (latestRankings.length && !(queued && String(state.lastPostRaceAudit?.date || "") > resultDate)) runPostRaceAudit({
    rankings: latestRankings.map((prediction) => ({ no: prediction.no, horses: prediction.horses, raceFlags: prediction.raceFlags || null })),
    results: winnerRows,
    coupons: state.coupons.filter((coupon) => coupon.date === resultDate && normalize(coupon.city || "") === resultCity),
    date: resultDate,
    city: resolvedCity
  });
  const timestamp = new Date().toISOString();
  const outcomes = [];
  let racesWithoutWinner = 0;
  let racesWithoutPrediction = 0;
  let racesWithWinnerMismatch = 0;
  for (const race of trustedRaces) {
    const winners = race.horses.filter((horse) => horse.place === 1);
    // Başa baş biten koşunun iki kazananı da gerçektir; tek kazanan tutan kayıt ilk yazılanı alır.
    const winner = winners.length === 1 || winners.length === 2 ? winners[0] : null;
    const racePredictions = onePredictionPerBulletin(matchingPredictions.filter((item) => Number(item.no) === Number(race.no)));
    if (!winner || !Number.isSafeInteger(Number(winner.number)) || Number(winner.number) < 1) { racesWithoutWinner += 1; continue; }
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
      const raceDynamics = window.RaceErrorBoundary?.guard("outcomeDynamics", () => window.RaceDynamicsEngine?.summarizeRace?.(prediction, prediction.horses), null) || null;
      const dynamicsAudit = raceDynamics
        ? window.RaceErrorBoundary?.guard("outcomeDynamicsAudit", () => window.RaceDynamicsEngine.auditOutcome({ race: prediction, ranked: prediction.horses, winner, scenario: raceDynamics }), null) || null
        : null;
      outcomes.push({
        reviewedByUser: prediction.retrospective ? null : true,
        ...(prediction.retrospective ? { retrospective: true, analyzedAt: prediction.predictionCreatedAt } : {}),
        // Robot karnesi sonucu karar defteriyle tarih + hipodrom + koşu no üzerinden eşler.
        date: String(prediction.date || resultDate).slice(0, 10),
        foreign: predictionIsForeign(prediction),
        city: prediction.city || "",
        raceNo: race.no,
        predictionRunId: prediction.runId || null,
        predictionCreatedAt: prediction.predictionCreatedAt || null,
        contextual: prediction.contextual || null,
        sourceKey: `${prediction.date || resultDate}:${prediction.city || ""}:${race.no}${prediction.runId ? `:${prediction.runId}` : ""}`,
        winner: winner.number,
        winnerName: winner.name,
        predictionAccuracy: {
          winnerProbability: finiteOrNull(winnerPrediction?.modelShare) !== null ? Number(winnerPrediction.modelShare) : null,
          multiclassBrier: prediction.horses.every((horse) => finiteOrNull(horse.modelShare) !== null)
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
        countryCode: prediction.countryCode || null,
        raceDynamics: raceDynamics ? {
          scenario: raceDynamics.scenario,
          label: raceDynamics.label,
          note: raceDynamics.note,
          front: raceDynamics.front ?? null,
          closer: raceDynamics.closer ?? null,
          proxy: raceDynamics.proxy === true,
          roles: (raceDynamics.roles || []).slice(0, 20),
          tactical: (raceDynamics.tactical || []).slice(0, 20)
        } : null,
        dynamicsAudit,
        at: `${prediction.date || timestamp.slice(0, 10)}T12:00:00.000Z`
      });
    }
  }
  if (!outcomes.length) {
    const mismatchNote = `${racesWithWinnerMismatch ? ` Kazananın numarası aynı olsa da at adı ${racesWithWinnerMismatch} koşuda tahminle uyuşmadı; bu koşular isabet istatistiğine katılmadı.` : ""}${couponMismatchNote ? ` ${couponMismatchNote}` : ""}`;
    const archiveMatchNote = programContext?.rows?.length
      ? ` ${programContext.matchedRaceCount}/${parsed.races.length} koşu normal bültenle tarih, hipodrom, koşu numarası ve at no+isim üzerinden doğrulandı.`
      : "";
    const persistence = queued ? await persistCurrentMemory() : await persistResultAndClearDraft();
    if (persistence.localSaved) rebuildHistoricalIndexes();
    const note = resultPersistenceNote(persistence);
    const statusMessage = persistence.localSaved
      ? `✅ Sonuç kişisel arşive kaydedildi; at, jokey ve hipodrom geçmişi sonraki analizlerde kullanılacak. Tahminlerle güvenilir eşleşme kurulamadığı için isabet istatistiği ve model ağırlıkları güncellenmedi.${archiveMatchNote} ${racesWithoutWinner} koşuda birincilik tekil/doğrulanabilir değil, ${racesWithoutPrediction} koşu eşleşmedi.${mismatchNote}${identityNote} Sonuç arşivde saklandı; ekran temizlendi. ${note}`
      : `❌ Sonuç arşivlendi ancak kalıcı hafıza kaydı doğrulanamadı. ${racesWithoutWinner} koşuda birincilik tekil/doğrulanabilir değil, ${racesWithoutPrediction} koşu eşleşmedi.${mismatchNote} Metin kaybolmaması için kutuda bırakıldı. ${note}`;
    showMessage(target, statusMessage, persistence.localSaved ? "warning" : "error");
    updateMemory();
    return;
  }
  const merged = window.RaceLearningEvaluation.mergeOutcomes(state.outcomes, outcomes);
  state.outcomes = window.RaceMemoryFifo.dropSupersededRetro(merged.outcomes);
  // v334.0 — ÖĞRENME HAFIZASI: hangi bağlam sinyali kazandırdı/kaybettirdi? Yalnız sayım ve
  // sınırlı çarpan; çekirdek ağırlıklara, kupon matematiğine ve bütçeye dokunmaz.
  if (window.RaceContextualLearning && typeof window.RaceContextualLearning.recordOutcomes === "function") {
    const learned = window.RaceErrorBoundary?.guard("contextualLearning", () => window.RaceContextualLearning.recordOutcomes(state.contextualMemory, outcomes, new Date().toISOString()), null) || null;
    if (learned && learned.memory) {
      state.contextualMemory = learned.memory;
      contextualCalibrationCache = null;
    }
  }
  lastDynamicsAudit = window.RaceErrorBoundary?.guard("dynamicsPostRace", () => window.RaceDynamicsEngine?.postRaceAudit?.({
    entries: state.outcomes.map((outcome) => ({
      date: outcome.at ? String(outcome.at).slice(0, 10) : outcome.date,
      city: outcome.city,
      raceNo: outcome.raceNo,
      countryCode: outcome.countryCode,
      foreign: outcome.foreign === true || Boolean(outcome.countryCode && String(outcome.countryCode).toUpperCase() !== "TR"),
      dynamics: outcome.raceDynamics,
      horses: outcome.horses
    })),
    outcomes: state.outcomes
  }), null) || null;
  if (lastDynamicsAudit) state.lastDynamicsAudit = lastDynamicsAudit;
  feedRawBulletinResults();
  scheduleLearningUpdate();
  archivedSubmission = { ...archivedSubmission, matchingStatus: outcomes.every((item) => item.retrospective) ? "retro_analyzed" : "matched", matchingNote: `Sonuçlar ${outcomes.every((item) => item.retrospective) ? "geriye dönük analizle" : "kayıtlı tahminlerle"} otomatik eşleştirildi.${identityNote}`, matchedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  state.bulletins = state.bulletins.map((item) => item.id === archivedSubmission.id ? archivedSubmission : item);
  // Geriye dönük kayıt ağırlık eğitimini başlatmaz: ağırlık yalnız yarış öncesi tahminle ölçülür.
  const newLearningData = (merged.added > 0 || merged.corrected > 0) && outcomes.some((item) => !item.retrospective);
  // v322.0 — ROBOT 0 gerçeklik kapısı: en az 3 tam gerçek yarış + doğrulanmış sonuç kimliği.
  // Sonuçlar parça parça girilebilir: kapı yalnız bu yapıştırmayı değil, kayıtlı doğrulanmış
  // kişisel sonuçların tamamını sayar.
  const learnedRaces = [...new Map(state.outcomes
    .filter((item) => !isArchiveOutcome(item) && !item.retrospective && Array.isArray(item.horses) && item.horses.length >= 2)
    .map((item) => [`${String(item.at || "").slice(0, 10)}|${normalize(item.city || "")}|${Number(item.raceNo)}`, {
      no: item.raceNo,
      horses: item.horses.map((horse) => ({ number: horse.number, place: Number(horse.number) === Number(item.winner) ? 1 : null }))
    }])).values()];
  const realityGate = window.RaceRealityGuard?.canLearn?.({ outcomes: state.outcomes, results: learnedRaces }) || null;
  const learningBlocked = identityBlocked || Boolean(realityGate && !realityGate.ok);
  const learningGateNote = identityBlocked
    ? "Sonuç kimliği şüpheli olduğu için öğrenme durduruldu."
    : (realityGate && !realityGate.ok ? `Gerçeklik kapısı: ${realityGate.reason}` : "");
  if (newLearningData && !learningBlocked) trainModel();
  // v323.0 — blind-trainer tarayıcıda AKTİF: kayıtlı yarış öncesi puanlarla kronolojik kör test.
  // Yeni ağırlık/puan yazmaz; yalnızca teşhis raporu üretir ve RaceErrorBoundary ile korunur.
  const blindReport = window.RaceErrorBoundary?.guard("blindTrainer", () => window.RaceAutonomousMesh?.blindTrain?.({ outcomes: state.outcomes.filter((item) => !item.retrospective) }), null) || null;
  if (blindReport) state.lastBlindTrainerReport = { ...blindReport, generatedAt: new Date().toISOString() };
  const blindNote = blindReport?.ok ? `${blindReport.label}.` : "";
  const persistence = await persistCurrentMemory();
  const locallySaved = persistence.localSaved;
  if (locallySaved) {
    rebuildHistoricalIndexes();
    if (!queued) state.bulletins = state.bulletins.filter((item) => item.id !== "draft-result");
    if (queued) await saveState();
    else if (await saveState()) clearResultForm();
    else scheduleMemoryRetry();
  }
  if (queued) return;
  const duplicates = outcomes.length - merged.added - merged.corrected;
  const winnerMismatchNote = racesWithWinnerMismatch ? `${racesWithWinnerMismatch} koşu kazanan at kimliği uyuşmadığı için dışarıda bırakıldı.` : "";
  const report = state.trainingReport || {};
  const learningDateCount = new Set(state.outcomes
    .filter((item) => window.RaceLearningEvaluation.isPersonalBulletinOutcome(item) && item.reviewedByUser === true)
    .map((item) => String(item.at || "").slice(0, 10))
    .filter(Boolean)).size;
  const onlyRetro = outcomes.every((item) => item.retrospective);
  const learningStatus = onlyRetro
    ? "Model ağırlıkları değiştirilmedi."
    : learningGateNote
    ? `${learningGateNote} Ağırlıklar değiştirilmedi.`
    : !newLearningData
    ? "Bu sonuçlar daha önce öğrenme hafızasına alınmış; yeni eğitim yapılmadı ve model ağırlıkları değiştirilmedi."
    : report.updated
      ? "İleri tarih doğrulaması geçti; aday ağırlık kaydedildi. Kör testten geçmeden canlı puana girmez."
      : report.verified
        ? "Yeni sonuçlar öğrenme arşivine eklendi; doğrulama eşiği geçilmediği için aday ağırlık değişmedi."
        : `Yeni sonuçlar öğrenme arşivine eklendi; model henüz güncellenmedi. Gerekli eşik: en az ${MODEL_MIN_RACES} eğitim yarışı, 5 ileri-tarih doğrulama yarışı ve 5 ayrı yarış günü. Şu an ${report.sampleSize || 0} uygun yarış / ${learningDateCount} ayrı gün var.`;
  const auditRaces = trustedRaces.flatMap((race) => {
    const runs = matchingPredictions.filter((item) => Number(item.no) === Number(race.no)).sort((a, b) => String(a.predictionCreatedAt || "").localeCompare(String(b.predictionCreatedAt || "")));
    const winners = race.horses.filter((horse) => horse.place === 1);
    // Başa baş biten koşunun iki kazananı da gerçektir; tek kazanan tutan kayıt ilk yazılanı alır.
    const winner = winners.length === 1 || winners.length === 2 ? winners[0] : null;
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
    return [`<div class="alert"><strong>${race.no}. koşu · ${latestHit ? "İsabet" : "Kaçan koşu"}</strong><br>Kazanan #${winner.number} ${escapeHtml(winner.name)} · ${comment}<br>${winnerSignals}<br>${latest.retrospective ? "Geriye dönük analiz · gerçek tahmin değildir" : `${runs.length} analiz · ${runPath} · son kayıt ${time}`}</div>`];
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
  const outcomeDetails = `<details class="result-comparison-details"><summary>Koşu ayrıntılarını göster · ${evaluatedRaceCount} koşu</summary><section class="card"><h3>Karşılaştırma raporu</h3><p class="sub">${outcomes.length} tahmin sürümü · ${stableRaceCount}/${evaluatedRaceCount} koşuda model lideri sabit · ilk tercih ${leadersCorrect}/${outcomes.length}. ${blindNote}</p><p class="sub">${merged.added} yeni · ${merged.corrected} düzeltilen · ${duplicates} yinelenen · ${racesWithoutWinner + racesWithoutPrediction} atlanan tahmin sonucu. ${escapeHtml(winnerMismatchNote)} ${couponMismatchNote ? `${escapeHtml(couponMismatchNote)} ` : ""}${escapeHtml(archivedCouponNote)}${escapeHtml(learningStatus)}${escapeHtml(identityNote)}</p>${auditRaces}</section></details>${couponSelfAuditMarkup}`;
  // Yalnız gerçekten saklanan koşu "eklendi" sayılır; bitiş sırası olmayan koşu hiçbir yere yazılmaz.
  const storedRaceNos = new Set((state.raceArchive || []).map(window.RaceMemoryFifo.unpackRow)
    .filter((row) => String(row.race_date || "").slice(0, 10) === resultDate && normalize(row.city || "") === resultCity)
    .map((row) => Number(row.race_no)));
  const otherRaceNos = [...new Set(parsed.races.map((race) => Number(race.no)))].filter((no) => !evaluatedRaceNos.has(no));
  const archivedOnlyCount = otherRaceNos.filter((no) => storedRaceNos.has(no)).length;
  const unrunRaceNos = otherRaceNos.filter((no) => !storedRaceNos.has(no));
  const unmatchedRaceNote = evaluatedRaceCount < parsed.races.length
    ? ` ${evaluatedRaceCount}/${parsed.races.length} koşu kayıtlı tahminle eşleşti.${archivedOnlyCount ? ` ${archivedOnlyCount} koşu kişisel arşive ve at/jokey geçmişine eklendi.` : ""}${unrunRaceNos.length ? ` Bitiş sırası olmayan ${unrunRaceNos.length} koşu (${unrunRaceNos.join(", ")}) kaydedilmedi.` : ""}`
    : "";
  const summaryText = locallySaved
    ? `✅ Sonuç hafızaya kaydedildi ve ${evaluatedRaceCount} koşu karşılaştırıldı · ${onlyRetro ? `geriye dönük analizde ilk tercih ${leadersCorrect}/${outcomes.length} koşuda kazandı` : `ilk tercih ${leadersCorrect}/${outcomes.length} tahmin sürümünde isabet etti`}.${unmatchedRaceNote}${retroNote} ${resultPersistenceNote(persistence)} ${couponMismatchNote ? `${couponMismatchNote} ` : ""}${archivedCouponNote}${blindNote ? `${blindNote} ` : ""}${learningStatus}`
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
    // En eski tarihten yeniye: bekleyen daha eski sonuçlar, yeni sonuçtan önce işlenir.
    repairBoxText("sonucluBultenInput");
    const text = $("sonucluBultenInput").value;
    const day = text.trim() ? resultVenueFromText(text).date || $("resultsDateInput").value : "";
    if (day) await processResultQueue({ before: day }).catch(window.RaceErrorBoundary.reported("resultQueue"));
    await withResultLock(() => compareResults());
  } catch (error) {
    window.RaceErrorBoundary.report("compareResults", error);
    let persistence = { localSaved: false };
    try {
      persistence = await persistCurrentMemory();
    } catch (saveError) {
      // The fallback save is best-effort; the user message below reports the real state.
      window.RaceErrorBoundary.report("persistCurrentMemory", saveError);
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
    scheduleResultQueue();
  }
}

const COUPON_STATUS_LABELS = { suggested: "Öneri · oynanmadı", pending: "Oynandı · sonuç bekleniyor", won: "Ödeme aldı", lost: "İsabetsiz", carryover: "Devretti" };
function createCouponId() {
  return window.crypto?.randomUUID?.() || `coupon-${Date.now()}-${Math.random().toString(36).slice(2)}`;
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
  // v324.0 — KAÇAN DEĞER (VALUE) TEŞHİS ÖZETİ: kaçan ayakların nedeni kapsam mı, bilgi sınırı mı?
  const valueDiagnosis = (() => {
    if (!matchedLegDiagnostics.length) return null;
    const hits = matchedLegDiagnostics.filter((item) => item.category === 'kupon-isabeti').length;
    const coverage = matchedLegDiagnostics.filter((item) => item.category === 'model-top3-kupon-dışı').length;
    const behind = matchedLegDiagnostics.filter((item) => item.category === 'model-sıralaması-geride').length;
    return { hits, coverage, behind, total: matchedLegDiagnostics.length };
  })();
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
    if (valueDiagnosis) {
      const diagnosis = document.createElement("p");
      diagnosis.className = "sub";
      diagnosis.dataset.valueDiagnosis = "1";
      diagnosis.textContent = `Kaçan Değer (Value) Teşhis Özeti: ${valueDiagnosis.total} eşleşen ayağın ${valueDiagnosis.hits} tanesi kupon isabeti, ${valueDiagnosis.coverage} tanesi model ilk 3'te olup kupona alınmamış (kapsam/dar bütçe), ${valueDiagnosis.behind} tanesi model sıralaması geride (bilgi sınırı). Bu teşhis yalnız kayıtlı sonuçlardan üretilir; puanlama ve kupon matematiği değişmez.`;
      sixLegTarget.append(diagnosis);
    }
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
    const legs = Array.isArray(record.legs) && record.legs.length ? `<p>Seçimler: ${record.legs.map((leg) => `${Number(leg.raceNo)}. ayak #${leg.horses.map((horse) => Number(horse.number)).join(", #")}`).join(" · ")}</p>` : "";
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
    const payout = finiteOrNull(record.payout) !== null ? ` · ödeme ${money(Number(record.payout))}` : "";
    const numberingWarning = record.numberingMismatch
      ? `<p class="coupon-leg-learning">Bülten/sonuç numaralandırması uyuşmuyor: ${(record.numberingMismatch.mismatches || []).slice(0, 3).map((item) => `${item.raceNo}. ayak #${item.number} kupon “${escapeHtml(item.couponName || "?")}”, sonuç “${escapeHtml(item.resultName || "?")}”`).join(" · ")}. Bu kupon isabet ve öğrenme hesabına katılmadı.</p>`
      : "";
    return `<article class="coupon-record"><h3>${pool} · ${date}${venue}</h3><p>${escapeHtml(record.source || "Kupon")} · ${ticket} · ${escapeHtml(status)}${payout}</p>${legs}${numberingWarning}${legSummary}${legLearningReport}</article>`;
  }).join("") + (records.length > visibleRecords.length
    ? `<p class="sub">En yeni ${visibleRecords.length} kupon gösteriliyor; toplam ${records.length.toLocaleString("tr-TR")} kayıt var.</p>`
    : "");
}

// ============================================================================
// v326.0 — ÖĞRENME MERKEZİ, HİBRİT HAFIZA VE DOĞRULUK TESTİ
// ----------------------------------------------------------------------------
// Tüm ağır işler setTimeout/async ile parçalanır; arayüz kilitlenmez. Bu katman
// scoring.js ağırlıklarını, KURAL A bütçe dağıtımını, kupon matematiğini ve
// arşiv veri şemasını DEĞİŞTİRMEZ. Yalnız kendi öğrenme kayıtlarını saklar.
// ============================================================================
let learningStore = null;
let learningUpdateRunning = false;
let learningUpdatePending = false;
let pendingRetryRunning = false;
let lastLearningSource = "empty";
let lastLearningCloudError = null;

function learningModulesReady() {
  return Boolean(window.RaceLearningRotation && window.RaceLearningStorage && window.RaceRobotTelemetry && window.RaceLearningEngine && window.RaceLearningDiagnostics);
}

// ============================================================================
// v334.0 — BAĞLAMSAL MUHAKEME + BAĞLAM HAFIZASI (yalnız danışmanlık)
// Puanlama ağırlıklarına, kupon matematiğine, kolon dağıtımına ve bütçeye DOKUNMAZ.
// Gerekçe (madde), doğrulanmış şekil önerisi ve öğrenme çarpanı üretir; uygulanan
// kuponu her zaman deterministik motor (`lib/coupon-protection.js`) kurar.
// ============================================================================
const contextualReportCache = new WeakMap();
let contextualCalibrationCache = null;

function contextualModulesReady() {
  return Boolean(window.RaceContextualReasoning && window.RaceContextualLearning);
}

function contextualCalibration() {
  if (!contextualModulesReady() || !state.contextualMemory || typeof state.contextualMemory !== "object") return null;
  if (!contextualCalibrationCache) {
    contextualCalibrationCache = window.RaceErrorBoundary?.guard("contextualCalibrate", () => window.RaceContextualLearning.calibrate(state.contextualMemory), null) || null;
  }
  return contextualCalibrationCache;
}

function contextualReportFor(race, ranked) {
  if (!contextualModulesReady() || typeof window.RaceContextualReasoning?.analyzeRace !== "function") return null;
  const units = Array.isArray(ranked) ? ranked : [];
  const cached = units.length ? contextualReportCache.get(units) : null;
  if (cached) return cached;
  const report = window.RaceErrorBoundary?.guard("contextualReasoning", () => window.RaceContextualReasoning.analyzeRace(race, units, {
    foreign: bulletinIsForeign === true,
    learning: contextualCalibration()
  }), null) || null;
  if (report && units.length) contextualReportCache.set(units, report);
  return report;
}

function contextualListMarkup(reasons, title, open = false) {
  const rows = (Array.isArray(reasons) ? reasons : []).filter(Boolean);
  if (!rows.length) return "";
  return `<details class="analysis-note" data-contextual="1"${open ? " open" : ""}><summary>${escapeHtml(title)} · ${rows.length} madde</summary><ul class="contextual-reasons">${rows.map((row) => `<li>${escapeHtml(row)}</li>`).join("")}</ul><p class="hint">Bu katman yalnız gerekçe üretir; puanlama ağırlıkları ve kupon matematiği değişmez. Uygulanan kuponu deterministik motor kurar.</p></details>`;
}

function contextualRaceMarkup(race, ranked) {
  const report = contextualReportFor(race, ranked);
  if (!report) return "";
  return contextualListMarkup(report.reasons, "Bağlamsal muhakeme");
}

function contextualCouponMarkup(coupon) {
  if (!contextualModulesReady() || !coupon || !Array.isArray(coupon.picks) || !coupon.picks.length) return "";
  const unit = Number(coupon.unit) > 0 ? Number(coupon.unit) : (coupon.columns > 0 ? coupon.total / coupon.columns : 0);
  const reports = [];
  for (const pick of coupon.picks) {
    const units = Array.isArray(pick && pick.ranked) ? pick.ranked : [];
    if (!units.length) continue;
    const report = contextualReportFor({ no: pick.no, horses: units }, units);
    if (!report) continue;
    reports.push({ ...report, applied: Number(pick.count) || 0 });
  }
  if (!reports.length) return "";
  const pool = window.RaceErrorBoundary?.guard("contextualPool", () => window.RaceContextualReasoning.analyzePool(reports, {
    budget: Number(coupon.budget) || 0,
    unit
  }), null) || null;
  const reasons = [];
  for (const report of reports) {
    const appliedText = `${report.raceNo}. ayak · uygulanan seçim ${report.applied}`;
    if (!report.signals.length) {
      reasons.push(`${appliedText}; belirgin bağlam sinyali yok.`);
      continue;
    }
    for (const signal of report.signals.slice(0, 2)) reasons.push(`${report.raceNo}. ayak: ${signal.text} (${appliedText})`);
  }
  if (coupon.contextSelection?.applied && coupon.contextSelection.summary) {
    reasons.unshift(`ANA KUPONA UYGULANDI (sec): ${coupon.contextSelection.summary}`);
  }
  if (pool && pool.reasons.length) reasons.push(...pool.reasons);
  const shape = pool && pool.shape;
  if (shape && shape.ok) reasons.push(`Öneri şekli: ${shape.counts.join("-")} = ${shape.columns} kolon (${Number(shape.total).toFixed(2)} TL) · uygulanan ${coupon.columns} kolon.`);
  return contextualListMarkup(reasons, "Bağlamsal muhakeme · karar nedenleri");
}

function contextSelectionMarkup(coupon) {
  const selection = coupon && coupon.contextSelection;
  if (!selection || !selection.applied || !selection.summary) return "";
  return `<p class="coupon-intro coupon-context-sec"><strong>Ana kupona uygulandı (sec):</strong> ${escapeHtml(selection.summary)}</p>`;
}

function contextualLearningStatusMarkup() {
  if (!contextualModulesReady() || typeof window.RaceContextualLearning?.summarize !== "function") return "";
  const summary = window.RaceErrorBoundary?.guard("contextualSummary", () => window.RaceContextualLearning.summarize(state.contextualMemory), null) || null;
  if (!summary) return "";
  const rows = summary.rows.map((row) => {
    const rate = row.samples ? `%${Math.round(row.rate * 100)}` : "—";
    return `<li>${escapeHtml(row.label)}: ${row.samples} örnek · doğruluk ${rate} · çarpan ${row.ready ? row.multiplier.toFixed(2) : "1.00 (örneklem bekliyor)"}</li>`;
  }).join("");
  const updated = summary.updatedAt ? new Date(summary.updatedAt).toLocaleString("tr-TR") : "henüz yok";
  return `<p class="hint" data-contextual-learning="1"><strong>Bağlam hafızası:</strong> ${summary.totalSamples} sinyal kaydı · ${summary.calibrated}/${summary.rows.length} sinyal kalibre · güncelleme ${escapeHtml(updated)}. Çarpan yalnız bağlamsal öneriyi sıralar; çekirdek ağırlıklar ve kupon matematiği değişmez.</p><ul class="contextual-reasons">${rows}</ul>`;
}

function ensureLearningState() {
  if (!learningModulesReady()) return false;
  if (!state.learningState || typeof state.learningState !== "object") {
    state.learningState = window.RaceLearningStorage.emptyState();
  }
  if (!state.robotLedger || typeof state.robotLedger !== "object") {
    state.robotLedger = window.RaceRobotTelemetry.emptyLedger();
  }
  return true;
}

function resilientLearningLocalAdapter() {
  const lib = window.RaceLearningStorage;
  // Kapalı depoda adaptör kurulamaz: okuma boş döner, yazma "kaydedilemedi" der.
  const adapter = (create) => {
    try { return create(); } catch { return { available: false, get: async () => null, set: async () => false, del: async () => true }; }
  };
  const idb = adapter(() => lib.createIndexedDbAdapter({ indexedDB: window.indexedDB }));
  const ls = adapter(() => lib.createLocalStorageAdapter());
  return {
    name: idb.available ? "indexeddb" : "localstorage",
    available: Boolean(idb.available || ls.available),
    async get(key) {
      let primary = null;
      let spare = null;
      if (idb.available) {
        try { primary = (await idb.get(key)) ?? null; } catch (error) { window.RaceErrorBoundary.report("learningIdbRead", error); }
      }
      try { spare = (await ls.get(key)) ?? null; } catch (error) { window.RaceErrorBoundary.report("learningLocalRead", error); }
      if (primary === null || spare === null) return primary ?? spare;
      // IndexedDB yazamadığı için yedeğe düşen kayıt daha yeni olabilir; eskisi onu ezemez.
      return String(spare.updatedAt || "") > String(primary.updatedAt || "") ? spare : primary;
    },
    async set(key, value) {
      if (idb.available) {
        try {
          await idb.set(key, value);
          try { await ls.del(key); } catch { /* localStorage kapalı: silinecek yedek de yok. */ }
          return true;
        } catch (error) { window.RaceErrorBoundary.report("learningIdbWrite", error); }
      }
      try { return (await ls.set(key, value)) !== false; } catch (error) { window.RaceErrorBoundary.report("learningLocalWrite", error); return false; }
    },
    async del(key) {
      let removed = true;
      if (idb.available) {
        try { await idb.del(key); } catch (error) { removed = false; window.RaceErrorBoundary.report("learningIdbDelete", error); }
      }
      try { return (await ls.del(key)) !== false && removed; } catch { return removed && idb.available; }
    }
  };
}

function learningStoreInstance() {
  if (learningStore) return learningStore;
  if (!window.RaceLearningStorage) return null;
  learningStore = window.RaceLearningStorage.createHybridStore({
    local: resilientLearningLocalAdapter(),
    cloud: window.RaceLearningStorage.createCloudAdapter({ endpoint: "/api/learning-sync", getAuthToken: learningAuthToken })
  });
  return learningStore;
}

// v346.2 — bulut öğrenme kaydı hesaba bağlıdır. Oturum yoksa null döner (ağ beklemesi yok);
// öğrenme hafızası bu cihazda çalışmaya devam eder. YAZMA, hesabın bulut kaydı okunup cihazdakiyle
// birleştirilmeden açılmaz; aksi hâlde eksik yerel kayıt hesabın kaydını ezerdi.
let learningMergedUid = null;
async function learningAuthToken(purpose = "read") {
  if (!firebaseAccount?.getIdToken) return null;
  if (purpose === "write" && learningMergedUid !== firebaseAccount.uid) return null;
  return firebaseAccount.getIdToken();
}

async function syncLearningWithAccount() {
  // Oturum açılmadan başlamış okuma varsa onun bitmesi beklenir (hesap kaydını görmemiştir).
  if (learningHydrationPromise) await learningHydrationPromise;
  await hydrateLearningState();
  if (firebaseAccount && learningMergedUid === firebaseAccount.uid) await persistLearningState();
  renderLearningCenter();
}

let learningHydrationPromise = null;
async function hydrateLearningState() {
  if (!ensureLearningState()) return;
  const store = learningStoreInstance();
  if (!store) return;
  // v341 — TEK UÇUŞ: açılış, geç birleştirme ve kayıt sonrası çağrılar aynı okumayı paylaşır;
  // böylece mükerrer GET + mükerrer `renderLearningCenter` çizimi olmaz.
  if (learningHydrationPromise) return learningHydrationPromise;
  learningHydrationPromise = (async () => {
  const accountUid = firebaseAccount?.uid || null;
  try {
    const loaded = await store.load();
    if (loaded?.state && (loaded.state.updatedAt || (loaded.state.samples?.outcomes || 0) > 0)) {
      state.learningState = window.RaceLearningStorage.mergeLearningStates(state.learningState, loaded.state);
    }
    lastLearningSource = loaded?.source || "empty";
    lastLearningCloudError = loaded?.cloudError || null;
    if (accountUid && !lastLearningCloudError && firebaseAccount?.uid === accountUid) learningMergedUid = accountUid;
  } catch (error) {
    lastLearningSource = "error";
    lastLearningCloudError = String(error?.message || error);
  }
  renderLearningCenter();
  window.__yrStages?.push?.({ stage: "learning-end", at: Math.round(performance.now()) });
  })();
  try {
    return await learningHydrationPromise;
  } finally {
    learningHydrationPromise = null;
  }
}

async function persistLearningState() {
  if (!ensureLearningState()) return null;
  const store = learningStoreInstance();
  if (!store) return null;
  try {
    // Öğrenerek kaydırma: pencereden çıkan bülten, öğrenilmemişse çıkmadan hemen önce öğrenilir.
    state.learningState = window.RaceLearningRotation.rotate(state.learningState, {
      engine: window.RaceLearningEngine,
      inputs: window.RaceMemoryCompact.learningInputs,
      now: new Date().toISOString()
    }).state;
    const saved = await store.save(state.learningState);
    lastLearningSource = saved?.source || lastLearningSource;
    lastLearningCloudError = saved?.cloudError || null;
    if (lastLearningCloudError && firebaseAccount) scheduleCloudRetry();
    return saved;
  } catch (error) {
    lastLearningCloudError = String(error?.message || error);
    if (firebaseAccount) scheduleCloudRetry();
    return null;
  }
}

function recordCouponTelemetry({ runId, date, city, unit, budget } = {}) {
  if (!ensureLearningState() || !window.RaceRobotTelemetry) return;
  const coupons = Object.values(lastCoupons || {}).filter((coupon) => coupon && !coupon.error && Array.isArray(coupon.picks) && coupon.picks.length);
  if (!coupons.length) return;
  state.robotLedger = window.RaceErrorBoundary?.guard("couponTelemetry", () => window.RaceRobotTelemetry.recordCoupons({
    ledger: state.robotLedger,
    coupons,
    runId,
    date,
    city,
    unit,
    budget
  }), state.robotLedger) || state.robotLedger;
  void persistStateLocally({ refreshViews: false });
}

function rememberRawBulletinMemory({ text, parsed, date, city, countryCode, foreign, runId } = {}) {
  if (!ensureLearningState() || !window.RaceBulletinAutoFeeder || !text) return null;
  const now = new Date().toISOString();
  const result = window.RaceErrorBoundary?.guard("bulletinAutoFeed", () => window.RaceBulletinAutoFeeder.recordBulletin({
    bulletins: state.learningState.bulletins,
    text,
    date,
    city,
    countryCode,
    foreign,
    parsedRaces: parsed?.races || [],
    analysis: lastAnalysis,
    ledger: state.robotLedger,
    runId,
    now
  }), null) || null;
  if (result?.bulletins) {
    state.learningState.bulletins = result.bulletins;
    state.learningState.updatedAt = now;
    void persistLearningState();
  }
  return result;
}

function feedRawBulletinResults() {
  if (!ensureLearningState() || !window.RaceBulletinAutoFeeder) return null;
  const now = new Date().toISOString();
  const result = window.RaceErrorBoundary?.guard("bulletinResultFeed", () => window.RaceBulletinAutoFeeder.feedResults({
    bulletins: state.learningState.bulletins,
    outcomes: state.outcomes,
    now
  }), null) || null;
  if (result?.bulletins) {
    state.learningState.bulletins = result.bulletins;
    state.learningState.updatedAt = now;
    state.lastBulletinFeed = { linked: result.linked, at: now };
    // Kayıt burada yapılmaz: hemen ardından gelen öğrenme güncellemesi önce bu sonucu öğrenir,
    // sonra pencereyi kaydırıp tek seferde yazar.
  }
  return result;
}

// Kaydedilen her sonucun tam bitiriş sırası (at, jokey, pist) kalıcı öğrenme özetine işlenir.
// Aynı koşu ikinci kez sayılmaz; bu yüzden açılışta ve her kayıttan sonra güvenle çağrılır.
let personalResultRows = [];
function absorbPersonalResults(rows) {
  personalResultRows = rows;
  if (!ensureLearningState()) return 0;
  const result = window.RaceErrorBoundary?.guard("learningAbsorb", () => window.RaceLearningRotation.absorb(state.learningState.memory, rows, {
    isForeign: (row) => window.RaceMemoryCompact.archiveRowIdentity(row).foreign
  }), null) || null;
  if (!result?.learned) return 0;
  state.learningState = { ...state.learningState, memory: result.memory, updatedAt: new Date().toISOString() };
  scheduleLearningUpdate();
  return result.learned;
}

let learningUpdateToken = 0;
function scheduleLearningUpdate(delay = 1200) {
  if (!ensureLearningState()) return;
  // v341 — ÖĞRENME GÜNCELLEMESİ BOŞTA: analizden ~1,2 s sonra ana iş parçacığına giren arşiv
  // taraması canlıda ~1,5 s'lik tek blok üretiyordu (kullanıcı tam o anda sekme değiştiriyordu).
  // Aynı hesap, aynı kayıt; yalnız tarayıcı boştayken çalışır ve eskiyen plan iptal edilir.
  const token = ++learningUpdateToken;
  scheduleIdleTask(() => {
    if (token !== learningUpdateToken) return;
    void runLearningUpdate();
  }, Math.max(delay, 1500));
}

async function runLearningUpdate() {
  if (!ensureLearningState()) return;
  if (learningUpdateRunning) {
    learningUpdatePending = true;
    return;
  }
  learningUpdateRunning = true;
  try {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    const engine = window.RaceLearningEngine;
    const inputs = window.RaceMemoryCompact.learningInputs({ predictions: state.predictions, outcomes: state.outcomes, ledger: state.robotLedger });
    const archive = engine.learnFromArchive({
      predictions: inputs.predictions,
      outcomes: inputs.outcomes,
      previousState: state.learningState,
      ledger: inputs.ledger,
      baseWeights: BASE_WEIGHTS
    });
    await nextPaintSlice();
    const ledger = engine.learnFromTelemetry({
      ledger: inputs.ledger,
      outcomes: inputs.outcomes,
      previousState: archive.state
    });
    state.learningState = ledger.state;
    // Başka cihazın özeti birleşmiş olabilir; eksik kalan koşular ham kayıttan tamamlanır.
    absorbPersonalResults(personalResultRows);
    await nextPaintSlice();
    await saveState({ updateViews: false });
    await persistLearningState();
  } catch (error) {
    console.error("Learning update failed:", error);
  } finally {
    learningUpdateRunning = false;
    if (learningUpdatePending) {
      learningUpdatePending = false;
      scheduleLearningUpdate(300);
    }
  }
  renderLearningCenter();
}

function percentText(value) {
  const number = finiteOrNull(value);
  return number === null ? "—" : `%${(number * 100).toFixed(1)}`;
}

// Arşiv karnesi (türetilir, saklanmaz): her ölçütün geçmiş sonuçlardaki gerçek isabeti.
function archiveScorecardMarkup() {
  const archive = state.outcomes.filter(isArchiveOutcome);
  const card = window.RaceLearningEngine.archiveScorecard(archive);
  if (!card.rows.length) return "";
  const body = card.rows.map((row) => `<tr><td>${escapeHtml(FEATURE_LABELS[row.key] || row.label)}</td><td>${row.samples.toLocaleString("tr-TR")}</td><td>${percentText(row.top1Rate)}</td><td>${percentText(row.top3Rate)}</td><td>${percentText(row.chanceTop3)}</td><td>${row.lift.toFixed(2).replace(".", ",")}×</td></tr>`).join("");
  return `<h3>Arşiv karnesi · ${card.races.toLocaleString("tr-TR")} koşu</h3><p class="hint">Her ölçüt tek başına sıralasaydı kazananı bulma oranı. Atların geçmişi yalnız o koşudan önceki tarihlerden okunur.</p><div class="analysis-table-wrap"><table class="analysis-table" data-archive-scorecard="1"><thead><tr><th>Ölçüt</th><th>Koşu</th><th>1. sırada</th><th>İlk 3'te</th><th>Şans</th><th>Katkı</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
function learningRobotRowsMarkup(rows, limit = 14, title = "") {
  const list = (Array.isArray(rows) ? rows : []).filter((row) => Number(row.samples) >= 3).slice(0, limit);
  const heading = title ? `<h3>${escapeHtml(title)}</h3>` : "";
  if (!list.length) {
    return `${heading}<p class="hint">Henüz 3+ örneklemli robot karnesi yok. Sonuçlar girdikçe her robotun hipodrom/pist/sınıf bazında isabeti burada oluşur.</p>`;
  }
  const body = list.map((row) => `<tr><td>${escapeHtml(row.label || row.botId)}</td><td>${Number(row.samples) || 0}</td><td>${percentText(row.hitRate)}</td><td>${row.expectedRate === null || row.expectedRate === undefined ? "—" : percentText(row.expectedRate)}</td><td>${Number(row.factor).toFixed(3)}</td><td>${escapeHtml(row.bestContext?.label || "—")}</td></tr>`).join("");
  return `${heading}<div class="analysis-table-wrap"><table class="analysis-table"><thead><tr><th>Robot</th><th>Örnek</th><th>İsabet</th><th>Şans payı</th><th>Katsayı</th><th>En iyi bağlam</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

function pendingResultRecords() {
  return window.RaceResultFormatAdapter?.pendingResultRecords?.(state.bulletins) || [];
}

// Sonuç kayıtları tek sırada işlenir: kullanıcının kaydı ile arka plan kuyruğu birbirine karışmaz.
let resultLock = Promise.resolve();
function withResultLock(run) {
  const result = resultLock.then(run);
  resultLock = result.catch(() => null);
  return result;
}

const RESULT_QUEUE_BATCH = 25;
// v352 — BUTONSUZ FIFO: bekleyen sonuçlar en eski yarış gününden yeniye okunur, eşleşen tahminle ya da
// geriye dönük analizle öğrenilir ve kişisel at veritabanına yazılır. Denenen kayıt işaretlenir.
async function processResultQueue({ force = false, before = "" } = {}) {
  if (pendingRetryRunning || analysisInProgress) return null;
  const queue = window.RaceMemoryFifo.resultQueue(state.bulletins, { force, before, dayOf: (item) => resultVenueFromText(item.text).date || item.date });
  if (!queue.length) return { processed: 0, waiting: 0, remaining: 0, rejected: [] };
  pendingRetryRunning = true;
  const status = $("pendingResultsStatus");
  const report = { processed: 0, waiting: 0, remaining: Math.max(0, queue.length - RESULT_QUEUE_BATCH), rejected: [] };
  try {
    for (const [index, item] of queue.slice(0, RESULT_QUEUE_BATCH).entries()) {
      if (analysisInProgress) { report.remaining += Math.min(queue.length, RESULT_QUEUE_BATCH) - index; break; }
      if (status) status.textContent = `Bekleyen sonuçlar en eskiden yeniye işleniyor… ${index + 1}/${queue.length}`;
      let failure = "";
      await withResultLock(() => compareResults(item)).catch((error) => { failure = String(error?.message || error); });
      const record = state.bulletins.find((entry) => entry.id === item.id);
      const waiting = failure || pendingResultRecords().some((entry) => entry.id === item.id);
      if (record) {
        const adapter = lastResultAdapterReport;
        const reason = failure || (waiting ? adapter?.unread?.[0]?.reason || "bitiriş sırası okunamadı" : "");
        state.bulletins = state.bulletins.map((entry) => entry.id === item.id ? {
          ...entry,
          updatedAt: new Date().toISOString(),
          queue: { v: window.RaceMemoryFifo.QUEUE_VERSION, at: new Date().toISOString(), ...(reason ? { reason } : {}) }
        } : entry);
        if (waiting) report.rejected.push(`${item.date || "tarihsiz"}: ${reason}`);
      }
      if (waiting) report.waiting += 1; else report.processed += 1;
      await nextPaintSlice();
    }
    await saveState();
    await runLearningUpdate();
  } finally {
    pendingRetryRunning = false;
    if (status) {
      const details = report.rejected.length ? ` Okunamayan: ${report.rejected.slice(0, 3).join(" · ")}` : "";
      status.textContent = `${report.processed} sonuç kaydı en eskiden yeniye kendiliğinden işlendi, ${report.waiting} kayıt okunamadığı için beklemede.${report.remaining ? ` ${report.remaining} kayıt sırada.` : ""}${details}`;
    }
    renderLearningCenter();
  }
  return report;
}

let resultQueueTimer = null;
// Sayfa açılışı, Sonuç sekmesi, analiz sonu ve hesap eşitlemesi bu kuyruğu tetikler; düğme gerekmez.
function scheduleResultQueue(delay = 400) {
  window.clearTimeout(resultQueueTimer);
  resultQueueTimer = window.setTimeout(() => scheduleIdleTask(async () => {
    // Açılış ve analiz bitince yeniden tetiklenir; burada beklenmez.
    if (!startupHeavyDone || analysisInProgress) return;
    await repairBulletinHeaders().catch((error) => console.error("Bulletin header repair failed:", error));
    const report = await processResultQueue().catch((error) => { console.error("Result queue failed:", error); return null; });
    const workoutsLeft = await backfillWorkoutArchive().catch((error) => { console.error("Workout backfill failed:", error); return 0; });
    if (report?.remaining || workoutsLeft) scheduleResultQueue();
  }, 1500), delay);
}

async function retryPendingResults() {
  const target = $("pendingResultsStatus");
  if (analysisInProgress) {
    if (target) target.textContent = "Analiz sürüyor; bekleyen sonuçlar analiz bitince kendiliğinden işlenir.";
    return;
  }
  const report = await processResultQueue({ force: true });
  if (target && report && !report.processed && !report.waiting) target.textContent = "Bekleyen sonuç kaydı yok.";
}

// Bu cihazın hafızasında biriken veri (kayıtlı bülten ve sonuç kayıtlarından sayılır).
function memoryTotals() {
  const saved = state.bulletins.filter((item) => item.status === "saved");
  const programs = saved.filter((item) => item.kind === "program");
  const memory = window.RaceMemoryFifo.summary(state);
  const gallops = window.RaceWorkoutArchive.summary(state.workoutArchive);
  const sum = (key) => programs.reduce((total, item) => total + (Number(item.dataCounts?.[key]) || 0), 0).toLocaleString("tr-TR");
  return [
    ["Analiz hafızası (dolunca en eski çıkar)", `${memory.analyses}/${memory.analysisCapacity}`],
    ["Sonuç hafızası (dolunca en eski çıkar)", `${memory.results}/${memory.resultCapacity}`],
    ["Kişisel at veritabanı", `${memory.races.toLocaleString("tr-TR")} koşu · ${memory.horses.toLocaleString("tr-TR")} at`],
    ["Galop arşivi (yalnız toplanıyor, puana girmez)", `${gallops.meetings.toLocaleString("tr-TR")} toplantı · ${gallops.horses.toLocaleString("tr-TR")} at · ${gallops.workouts.toLocaleString("tr-TR")} idman`],
    ["At satırı", sum("horses")],
    ["İdman satırı", sum("workouts")],
    ["Karşılaştırma satırı", sum("comparisons")]
  ];
}

// Kalıcı öğrenme özeti: pencereden çıkan bültenlerden geriye kalan bilgi, yerli ve yabancı ayrı.
function learningRotationMarkup(rotation) {
  return [["Yerli", rotation.domestic], ["Yabancı", rotation.foreign]].map(([label, scope]) => {
    const jockeys = scope.topJockeys.map((row) => `${escapeHtml(row.name)} ${row.wins}/${row.starts}`).join(" · ");
    return `<p class="hint" data-learning-rotation="${label}"><strong>${label} kalıcı özet:</strong> ${scope.races.toLocaleString("tr-TR")} sonuçlu koşu · ${scope.horses.toLocaleString("tr-TR")} at · ${scope.jockeys.toLocaleString("tr-TR")} jokey · ${scope.tracks} pist · pencereden çıkan ${scope.evicted} bülten (${scope.learnedAtExit} koşu çıkarken öğrenildi).${jockeys ? ` En çok kazananlar (10+ biniş): ${jockeys}.` : ""}</p>`;
  }).join("");
}

// Öğrenme denetçisi: girilen sonuçlar puanlamanın okuduğu at geçmişine gerçekten ulaşmış mı?
function learningAuditMarkup() {
  if (window.RaceFeatureFlags?.isEnabled?.("learningAudit") === false) return "";
  const report = window.RaceErrorBoundary?.guard("learningAudit", () => {
    // Arşiv açılırken dizin boştur; o anda "geçmişe girmedi" demek yanlış olurdu.
    if (!raceContextArchive.size) return null;
    return window.RaceLearningAudit.audit({
      outcomes: state.outcomes.filter((outcome) => !isArchiveOutcome(outcome)),
      findStarts: (name, before) => window.RaceContextPerformance.findHorseStarts(raceContextArchive, name, before),
      currentRaces: lastAnalysis || [],
      pending: pendingResultRecords().length,
      model: { source: liveModel().source, candidate: window.RaceModelSelection.hasCandidate({ modelWeights: state.modelWeights, contextWeights: state.contextWeights, baseWeights: BASE_WEIGHTS }) }
    });
  }, null) || null;
  if (!report) return "";
  return `<div class="${report.status === "warn" ? "alert warning" : "hint"}" data-learning-audit="${report.status}"><strong>Öğrenme denetimi</strong><ul>${window.RaceLearningAudit.linesOf(report).map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul></div>`;
}

// v356 — KAYIP KARNESİ: robotun kurduğu altılılar gerçek sonuçla karşılaştırılır. Yalnız okur.
let lossScorecardSignature = "";
function lossScorecardMarkup(report) {
  const card = window.RaceLossScorecard;
  const decimal = (value) => Number(value).toLocaleString("tr-TR", { maximumFractionDigits: 1 });
  const table = (title, groups) => {
    const reasons = (group) => card.REASONS.filter((reason) => group[reason]).map((reason) => `${card.REASON_LABELS[reason]}: ${group[reason]}`).join("<br>") || "—";
    const rows = groups.slice(0, 12).map((group) => `<tr><td>${escapeHtml(group.name)}<br><small>${group.races} koşu${group.enough ? "" : " · örnek yetersiz"}</small></td><td>${group.hits}/${group.legs}</td><td>${group.measured ? `${decimal(group.expected)}${group.measured < group.legs ? `<br><small>${group.measured} ayakta</small>` : ""}` : "—"}</td><td>${reasons(group)}</td></tr>`).join("");
    return `<div class="analysis-table-wrap"><table class="analysis-table"><thead><tr><th>${title}</th><th>Tutan ayak</th><th>AGF'ye göre beklenen</th><th>Neden yattı</th></tr></thead><tbody>${rows}</tbody></table></div>${groups.length > 12 ? `<p class="hint">En çok koşusu olan 12 satır gösteriliyor (toplam ${groups.length}).</p>` : ""}`;
  };
  const scope = (label, data) => {
    if (!data.total.legs) return `<p class="hint" data-loss-scope="${label}"><strong>${label}:</strong> Sonucu girilmiş kayıtlı altılı yok.${data.waiting ? ` ${data.waiting} altılı sonuç bekliyor.` : ""}</p>`;
    const lost = card.REASONS.filter((reason) => data.lastLeg[reason]).map((reason) => `${card.REASON_LABELS[reason].toLocaleLowerCase("tr-TR")} ${data.lastLeg[reason]}`).join(" · ");
    return `<section data-loss-scope="${label}"><h3>${label}</h3><p class="sub">${data.coupons} altılı sonuçlandı: 6/6 <strong>${data.hit6}</strong> · 5/6 ve üstü <strong>${data.hit5}</strong> · 4/6 ve üstü <strong>${data.hit4}</strong>.${data.waiting ? ` ${data.waiting} altılının sonucu eksik.` : ""}${lost ? ` 5'te kalanları yakan ayak: ${lost}.` : ""}</p>${table("Hipodrom", data.venues)}${table("Koşu türü", data.types)}</section>`;
  };
  return `${scope("Yerli", report.domestic)}${scope("Yabancı", report.foreign)}<p class="hint"><strong>Kupona sığmadı:</strong> kazanan AGF'de ilk ${card.MARKET_DEPTH} attaydı ama yazılmadı. <strong>Piyasa da görmedi:</strong> kazanan AGF'de ${card.MARKET_DEPTH + 1}. veya daha gerideydi. Aynı altılı birkaç bütçeyle kurulduysa son kurgu sayılır; iki altılının ortak ayağı ikisinde de sayılır. ${report.minRaces} koşudan az satırdan sonuç çıkarmayın.</p>`;
}
function renderLossScorecard() {
  const target = $("lossScorecard");
  if (!target || window.RaceFeatureFlags?.isEnabled?.("lossScorecard") === false) return;
  const coupons = [...(state.couponArchiveDomestic || []), ...(state.couponArchiveForeign || [])];
  const latest = (key) => coupons.reduce((last, item) => (String(item[key] || "") > last ? String(item[key]) : last), "");
  const archive = state.raceArchive || [];
  const signature = [coupons.length, latest("olusturuldu"), latest("degerlendirildi"), archive.length, archive.at(-1)?.d, archive.at(-1)?.n].join("|");
  if (signature === lossScorecardSignature && target.innerHTML) return;
  const report = window.RaceErrorBoundary?.guard("lossScorecard", () => window.RaceLossScorecard.build({
    domestic: state.couponArchiveDomestic, foreign: state.couponArchiveForeign, raceArchive: archive
  }), null) || null;
  target.innerHTML = report ? lossScorecardMarkup(report) : `<p class="hint">Kayıp karnesi hesaplanamadı.</p>`;
  lossScorecardSignature = report ? signature : "";
}

// v356 — KUPON KÖR TESTİ: scripts/coupon-blind-summary.js'in yazdığı son ölçüm. Ekranda hesap yapılmaz.
function couponBlindSummaryMarkup(summary) {
  const amount = (value) => Number(value).toLocaleString("tr-TR");
  const day = (value) => String(value || "").split("-").reverse().join(".");
  const share = (hits, pools) => `${hits}<br><small>%${(100 * hits / pools).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}</small>`;
  // Tek sayısı bütçeyle değişir; iki isabet oranı bu yüzden ayrı yazılır.
  const singles = (data) => data.budgets.filter((row) => row.budget === 150 || row.budget === 300).map((row) => `${amount(row.budget)} TL'de ${amount(row.singles)} ayağın ${amount(row.singleHits)} tanesinde`).join(", ");
  const scope = (label, data) => `<section data-blind-scope="${label}"><h4>${label} · ${amount(data.budgets[0].pools)} altılı · ${day(data.from)} – ${day(data.to)}</h4><div class="analysis-table-wrap"><table class="analysis-table"><thead><tr><th>Bütçe</th><th>6/6</th><th>5/6+</th><th>4/6+</th><th>100 TL'nin dönüşü</th></tr></thead><tbody>${data.budgets.map((row) => `<tr><td>${amount(row.budget)} TL</td><td>${share(row.hit6, row.pools)}</td><td>${share(row.hit5, row.pools)}</td><td>${share(row.hit4, row.pools)}</td><td>${row.returnRate === null ? "—" : `${amount(Math.round(row.returnRate))} TL`}</td></tr>`).join("")}</tbody></table></div><p class="hint">Tek yazılan at ${singles(data)} kazandı.</p></section>`;
  // v370: %100'ü yalnız tek bir büyük ikramiyeyle geçen bütçe kârlı sayılmaz; neden geçtiği yazılır.
  const rest = (row) => (100 * (row.returned - (row.largest || 0))) / row.spent;
  const above = [["Yerli", summary.domestic], ["Yabancı", summary.foreign]].flatMap(([label, data]) => data.budgets.filter((row) => row.returnRate > 100).map((row) => [label, row]));
  const lucky = above.filter(([, row]) => rest(row) <= 100).map(([label, row]) => ` ${label} ${amount(row.budget)} TL'nin dönüşü tek bir ${amount(Math.round(row.largest))} TL'lik ikramiyeden geliyor; o çıkınca 100 TL'nin dönüşü ${amount(Math.round(rest(row)))} TL.`).join("");
  const profitable = above.some(([, row]) => rest(row) > 100);
  return `${scope("Yerli", summary.domestic)}${scope("Yabancı", summary.foreign)}<p class="hint">Ölçüm tarihi ${day(summary.measuredAt)}. Dönüş, ödenen gerçek altılı ikramiyesiyle hesaplandı; birkaç büyük ikramiyeye bağlı olduğu için çok oynar.${lucky}${profitable ? "" : " Hiçbir bütçe kâr etmiyor."}</p>`;
}
let couponBlindSummaryRequested = false;
async function loadCouponBlindSummary() {
  const target = $("couponBlindSummary");
  if (!target || couponBlindSummaryRequested) return;
  couponBlindSummaryRequested = true;
  try {
    target.innerHTML = couponBlindSummaryMarkup(await loadBlindSummary());
  } catch {
    // Bağlantı yoksa sekme yeniden açılınca tekrar denenir.
    couponBlindSummaryRequested = false;
    target.innerHTML = `<p class="hint">Kupon kör testi yüklenemedi. Bağlantı gelince bu sekmeyi yeniden açın.</p>`;
  }
}

let learningCenterSignature = "";
function renderLearningCenter() {
  renderLossScorecard();
  const status = $("learningCenterStatus");
  const stats = $("learningCenterStats");
  const table = $("learningRobotTable");
  if (!status && !stats && !table) return;
  // v341 — GEREKSİZ YENİDEN ÇİZİM YOK: aynı girdilerle (durum sürümü, kaynak, sayaçlar)
  // ikinci kez çizilmez. İçerik birebir aynı kalır; yalnız DOM yazımı atlanır.
  const signature = [
    state.learningState?.updatedAt || "",
    lastLearningSource || "",
    lastLearningCloudError ? "err" : "",
    firebaseAccount ? "account" : "",
    state.outcomes.length,
    state.predictions.length,
    raceContextArchive.size,
    lastAnalysis?.[0]?.runId || "",
    state.bulletins.map((item) => item.updatedAt || "").sort().at(-1) || "",
    Object.keys(state.robotLedger?.races || {}).length,
    Object.keys(state.robotLedger?.coupons || {}).length
  ].join("|");
  if (signature === learningCenterSignature && (status?.innerHTML || stats?.innerHTML || table?.innerHTML)) return;
  if (!learningModulesReady()) {
    if (status) status.textContent = "Öğrenme modülleri yüklenemedi; sayfayı yenileyip yeniden deneyin.";
    return;
  }
  ensureLearningState();
  const contextualEl = $("contextualLearningStatus");
  if (contextualEl) contextualEl.innerHTML = contextualLearningStatusMarkup();
  const engine = window.RaceLearningEngine;
  const summary = engine.summarizeState(state.learningState);
  const pools = summary.pools || {};
  const domesticSummary = pools.domestic || { calibratedRobots: 0, robots: 0, orchestrator: {} };
  const foreignSummary = pools.foreign || { calibratedRobots: 0, robots: 0, orchestrator: {} };
  const ledger = window.RaceRobotTelemetry.summarize(state.robotLedger);
  const rotation = window.RaceLearningRotation.summary(state.learningState);
  const cloudLabel = !firebaseAccount
    ? "Bu cihazda (yerel); buluta eşitlemek için hesabınıza giriş yapın"
    : lastLearningCloudError
    ? "Bulut bağlı değil; yerel IndexedDB/JSON yedeği aktif"
    : lastLearningSource === "cloud"
      ? "Bulut DB bağlı"
      : "Yerel IndexedDB/JSON yedeği aktif";
  if (status) {
    status.innerHTML = `<strong>Hafıza:</strong> ${escapeHtml(cloudLabel)} · <strong>Taranan:</strong> ${Number(state.outcomes.length).toLocaleString("tr-TR")} sonuç · ${Number(state.predictions.length).toLocaleString("tr-TR")} tahmin · <strong>Robot:</strong> ${summary.calibratedRobots}/${summary.robots} kalibre · <strong>Yerli:</strong> ${domesticSummary.calibratedRobots}/${domesticSummary.robots} · <strong>Yabancı:</strong> ${foreignSummary.calibratedRobots}/${foreignSummary.robots} · <strong>Orkestratör:</strong> ${summary.orchestrator.samples ? `${percentText(summary.orchestrator.top1Rate)} top-1 (${summary.orchestrator.samples} koşu)` : "örneklem bekliyor"} · <strong>Karar defteri:</strong> ${ledger.races} koşu / ${ledger.coupons} kupon · <strong>Ham bülten penceresi:</strong> yerli ${rotation.domestic.window}/${rotation.domestic.size} · yabancı ${rotation.foreign.window}/${rotation.foreign.size} (${rotation.domestic.linked + rotation.foreign.linked} sonuç bağlı)`;
  }
  if (stats) {
    const items = [
      ["Arşiv yarışı", Number(state.outcomes.length).toLocaleString("tr-TR")],
      ["Kalibre robot", `${summary.calibratedRobots}/${summary.robots}`],
      ["Yerli robot", `${domesticSummary.calibratedRobots}/${domesticSummary.robots}`],
      ["Yabancı robot", `${foreignSummary.calibratedRobots}/${foreignSummary.robots}`],
      ["Orkestratör top-1", summary.orchestrator.samples ? percentText(summary.orchestrator.top1Rate) : "—"],
      ["Karar kaydı", `${ledger.races} koşu`],
      ["Risk eşiği", String(summary.riskThresholds)],
      ["Kalıcı özet (yerli)", `${rotation.domestic.races.toLocaleString("tr-TR")} koşu`],
      ["Kalıcı özet (yabancı)", `${rotation.foreign.races.toLocaleString("tr-TR")} koşu`],
      ...memoryTotals(),
      ["Öğrenme güncellemesi", state.learningState?.updatedAt ? new Date(state.learningState.updatedAt).toLocaleString("tr-TR") : "henüz yok"]
    ];
    stats.innerHTML = items.map(([label, value]) => `<div class="stat"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`).join("");
  }
  if (table) {
    const domesticRows = engine.scorecardTable(state.learningState, "domestic");
    const foreignRows = engine.scorecardTable(state.learningState, "foreign");
    const dynamics = state.lastDynamicsAudit || null;
    const dynamicsLine = dynamics
      ? `<p class="hint" data-dynamics-audit="1"><strong>Taktik otopsi:</strong> Yerli senaryo uyumu ${dynamics.domestic?.rate === null || dynamics.domestic?.rate === undefined ? "—" : percentText(dynamics.domestic.rate)} (${Number(dynamics.domestic?.samples) || 0}) · Yabancı ${dynamics.foreign?.rate === null || dynamics.foreign?.rate === undefined ? "—" : percentText(dynamics.foreign.rate)} (${Number(dynamics.foreign?.samples) || 0}).</p>`
      : "";
    let latestForeign = null;
    for (let index = state.predictions.length - 1; index >= 0; index -= 1) {
      if (engine.scopeOf(state.predictions[index]) === "foreign") { latestForeign = state.predictions[index]; break; }
    }
    const compensation = engine.compensationFor(latestForeign || {}, latestForeign?.horses || []);
    const compensationLine = `<p class="hint" data-foreign-compensation="1"><strong>Yabancı eksik veri kompanzasyonu:</strong> ${escapeHtml(compensation.note)}</p>`;
    table.innerHTML = `${learningAuditMarkup()}${learningRotationMarkup(rotation)}${learningRobotRowsMarkup(domesticRows, 14, "Yerli Karnesi")}${learningRobotRowsMarkup(foreignRows, 14, "Yabancı Karnesi")}${archiveScorecardMarkup()}${compensationLine}${dynamicsLine}`;
  }
  const pending = pendingResultRecords();
  const retryButton = $("retryPendingResultsBtn");
  if (retryButton) {
    retryButton.disabled = pendingRetryRunning || analysisInProgress || !pending.length;
    retryButton.textContent = pending.length ? `Bekleyen sonuçları yeniden ayrıştır (${pending.length})` : "Bekleyen sonuç yok";
  }
  const pendingStatus = $("pendingResultsStatus");
  if (pendingStatus && !pendingRetryRunning && !pendingStatus.textContent) {
    pendingStatus.textContent = pending.length
      ? `${pending.length} ham sonuç kaydının bitiriş sırası okunamadı; aynı güne ait bülten gelince ya da okuma kuralı yenilenince kendiliğinden yeniden denenir.`
      : "Bekleyen ham sonuç kaydı yok.";
  }
  learningCenterSignature = signature;
}

function learningDiagnosticsMarkup(report) {
  if (!report) return "";
  const memory = report.memory || null;
  const accuracy = report.accuracy || null;
  const stepRows = memory?.steps?.length
    ? memory.steps.map((step) => `<tr><td>${escapeHtml(step.layer || "yerel")}</td><td>${escapeHtml(step.step)}</td><td><span class="intel-badge ${step.ok ? "good" : "warn"}">${step.ok ? "GEÇTİ" : "HATA"}</span></td><td>${escapeHtml(step.note || "—")}</td></tr>`).join("")
    : "";
  const memoryBlock = memory
    ? `<h3>Hafıza kayıt &amp; kalıcılık testi</h3><p class="sub"><strong>${escapeHtml(memory.active)}</strong> · gecikme ${Number(memory.latencyMs) || 0} ms · ${Number(memory.recordCount?.races) || 0} yarış · ${Number(memory.recordCount?.robots) || 0} robot · ${Number(memory.recordCount?.ledger) || 0} karar kaydı${memory.error ? ` · <span class="intel-badge warn">${escapeHtml(memory.error)}</span>` : ""}</p>${stepRows ? `<div class="analysis-table-wrap"><table class="analysis-table"><thead><tr><th>Katman</th><th>Adım</th><th>Durum</th><th>Not</th></tr></thead><tbody>${stepRows}</tbody></table></div>` : ""}`
    : "";
  let accuracyBlock = "";
  if (accuracy?.ok) {
    accuracyBlock = `<h3>Öğrenme doğruluk &amp; geriye dönük başarı testi</h3><p class="sub">Eğitim ${accuracy.trainRaces} yarış · test ${accuracy.testRaces} yarış · orkestratör sapması ${accuracy.drift?.excludedWinners ?? 0} kaçırılan kazanan / ${accuracy.drift?.wrongSingles ?? 0} yanlış tek-banko</p><div class="analysis-table-wrap"><table class="analysis-table"><thead><tr><th>Motor</th><th>Top-1 / tek</th><th>Top-2 / kupon</th><th>Top-3</th></tr></thead><tbody><tr><td>Ham çekirdek</td><td>${percentText(accuracy.raw.top1)}</td><td>${percentText(accuracy.raw.top2)}</td><td>${percentText(accuracy.raw.top3)}</td></tr><tr><td><strong>Öğrenen motor</strong></td><td>${percentText(accuracy.learned.top1)}</td><td>${percentText(accuracy.learned.top2)}</td><td>${percentText(accuracy.learned.top3)}</td></tr><tr><td><strong>İyileşme</strong></td><td>${accuracy.improvement.top1 === null ? "—" : `${(accuracy.improvement.top1 * 100).toFixed(1)} puan`}</td><td>${accuracy.improvement.top2 === null ? "—" : `${(accuracy.improvement.top2 * 100).toFixed(1)} puan`}</td><td>${accuracy.improvement.top3 === null ? "—" : `${(accuracy.improvement.top3 * 100).toFixed(1)} puan`}</td></tr></tbody></table></div>`;
    if (Array.isArray(accuracy.rootCauses) && accuracy.rootCauses.length) {
      accuracyBlock += `<p class="hint"><strong>Kök nedenler:</strong> ${accuracy.rootCauses.map((entry) => `${escapeHtml(entry.reason)} (${entry.count})`).join(" · ")}</p>`;
    }
  } else if (accuracy) {
    accuracyBlock = `<h3>Öğrenme doğruluk testi</h3><p class="alert">${escapeHtml(accuracy.message || "Yeterli eşleşmiş yarış yok.")}</p>`;
  }
  return `${memoryBlock}${accuracyBlock}`;
}

async function runLearningDiagnostics() {
  const button = $("runLearningDiagnosticsBtn");
  const target = $("learningDiagnosticsResult");
  if (!button || button.disabled) return;
  if (!learningModulesReady()) {
    if (target) target.innerHTML = `<p class="alert error">Öğrenme modülleri yüklenemedi; sayfayı yenileyip yeniden deneyin.</p>`;
    return;
  }
  button.disabled = true;
  const original = button.textContent;
  button.textContent = "Test çalışıyor…";
  if (target) target.innerHTML = `<p class="sub">Hafıza yazma/okuma ve geriye dönük doğruluk testi çalışıyor; arayüz kilitlenmez.</p>`;
  try {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    ensureLearningState();
    const report = await window.RaceLearningDiagnostics.runAll({
      store: learningStoreInstance(),
      ...window.RaceMemoryCompact.learningInputs({ predictions: state.predictions, outcomes: state.outcomes }),
      baseWeights: BASE_WEIGHTS,
      previousState: state.learningState
    });
    if (target) target.innerHTML = learningDiagnosticsMarkup(report);
    renderLearningCenter();
  } catch (error) {
    if (target) target.innerHTML = `<p class="alert error">Teşhis çalıştırılamadı: ${escapeHtml(error?.message || "beklenmeyen hata")}</p>`;
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

function exportLearningMemory() {
  if (!ensureLearningState()) return;
  const blob = new Blob([window.RaceLearningStorage.exportJson(state.learningState)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `ogrenme-hafizasi-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
  showMessage($("ogrenmeLogAlani"), "Öğrenme hafızası JSON olarak indirildi; bulut kapalıyken bu dosya yedektir.", "success");
}

function importLearningMemory(file) {
  if (!file || !window.RaceLearningStorage) return;
  if (!window.confirm("Bu öğrenme yedeği mevcut robot karnesi ve katsayılarının üzerine birleştirilsin mi?")) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const imported = window.RaceLearningStorage.importJson(String(reader.result || ""));
    if (!imported.ok) {
      showMessage($("ogrenmeLogAlani"), imported.error || "Öğrenme yedeği okunamadı.", "error");
      return;
    }
    ensureLearningState();
    state.learningState = window.RaceLearningStorage.mergeLearningStates(state.learningState, imported.state);
    await saveState({ updateViews: false });
    await persistLearningState();
    renderLearningCenter();
    showMessage($("ogrenmeLogAlani"), "Öğrenme hafızası geri yüklendi; robot karnesi ve katsayılar birleştirildi.", "success");
  };
  reader.readAsText(file);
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
      const { profiles: _legacyProfiles, shadowComparisons: _legacyShadowComparisons, detective: _legacyObservation, ...importedState } = imported;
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
    return `<article class="memory-note"><div class="memory-note-heading"><strong>${escapeHtml(category)}</strong><time datetime="${escapeHtml(note.createdAt || "")}">${escapeHtml(date)}</time></div><details><summary>Notu görüntüle</summary><p class="memory-note-content">${escapeHtml(note.content || "")}</p></details><div class="memory-note-buttons"><button class="btn secondary" type="button" data-memory-action="delete" data-memory-id="${escapeHtml(note.id || "")}" aria-label="${escapeHtml(category)} kaydını sil">Sil</button></div></article>`;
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
        ? lastDatabaseSyncSucceeded === true ? "Bu cihaz ve Supabase hesabınızla eşitlendi." : "Bu cihazda kaydedildi; Supabase eşitleme durumu yukarıda gösteriliyor."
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
    if (finiteOrNull(brier) !== null) probabilityFeedback.push(Number(brier));
  }
  const contextCount = Object.keys(state.contextWeights || {}).length;
  const report = state.trainingReport;
  const meanProbabilityBrier = probabilityFeedback.length ? probabilityFeedback.reduce((sum, value) => sum + value, 0) / probabilityFeedback.length : null;
  const statsArea = $("statsArea");
  if (statsArea) statsArea.innerHTML = n
    ? `<div class="stats"><div class="stat"><b>${n}</b><span>ölçülen koşu</span></div><div class="stat"><b>%${Math.round(top3 / n * 100)}</b><span>ilk 3 içi isabet oranı</span></div><div class="stat"><b>%${Math.round(top1 / n * 100)}</b><span>model lideri isabeti</span></div></div><div class="meter" aria-label="İlk üç isabet oranı"><span style="width:${Math.round(top3 / n * 100)}%"></span></div><p class="hint">Kişisel karşılaştırmalar bu cihazdaki kayıtlarla ve resmî yarış arşiviyle birlikte değerlendirilir. ${trainable < MODEL_MIN_RACES ? `Ağırlık kalibrasyonu için ${MODEL_MIN_RACES} uygun yarış gerekir; şu an ${trainable} var.` : !report?.validatedAt ? "En az 5 ayrı tarihli eğitim/doğrulama ayrımı henüz oluşmadı; aday ağırlık yok." : report.updated ? `Aday ağırlık zamana göre ayrılmış doğrulama diliminde iyileşti (Brier ${report.baselineBrier.toFixed(3)} → ${report.validationBrier.toFixed(3)}; doğrulama ${report.validationRaces} koşu).` : "Ayrılmış tarih doğrulamasında en az %2 iyileşme görülmedi; aday değişmedi."} ${escapeHtml(liveModelNote())} Tek seçim eşiği geçmişi: ${singleHits}/${singleResults}${singleResults < 30 ? " (örnek yetersiz: 30’dan az aday)" : ""}; aday pist/koşu türü ağırlığı: ${contextCount}. ${meanProbabilityBrier === null ? "Henüz eşleşmiş analitik model sonucu yok." : `Eşleşmiş ${probabilityFeedback.length} yarışta çok sınıflı Brier ${meanProbabilityBrier.toFixed(3)} (düşük daha iyi); ${surpriseFeedbackCount} sürpriz kazananın tahmin anındaki özellik gerekçesi kaydedildi.`} Tahmin olasılığı garanti değildir.</p>`
    : `<p class="muted">Henüz ölçülmüş sonuç yok. Yüzde hesaplamak için tahminleri gerçek sonuçlarla karşılaştırın.</p>`;
  const historyArea = $("historyArea");
  if (historyArea) historyArea.innerHTML = n ? `<table class="table"><thead><tr><th>Hipodrom / koşu</th><th>Kazanan</th><th>İlk üç</th><th>Lider</th><th>Tarih</th></tr></thead><tbody>${state.outcomes.slice(-30).reverse().map((item) => `<tr><td>${escapeHtml(item.city || "Manuel")} · ${item.raceNo}${item.retrospective ? " · geriye dönük" : ""}</td><td>#${item.winner} ${escapeHtml(item.winnerName)}</td><td>${item.top3Hit ? "Evet" : "Hayır"}</td><td>${item.top1Hit ? "Evet" : "Hayır"}</td><td>${new Date(item.at).toLocaleDateString("tr-TR")}</td></tr>`).join("")}</tbody></table>` : `<p class="muted">Karşılaştırma geçmişi henüz yok.</p>`;
  renderMemoryNotes();
  renderCouponHistory();
  renderLearningCenter();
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
  lastRankingChangeWarning = "";
  renderRankingChangeWarning();
  analysisRenderToken += 1;
  analysisReasoningCache.clear();
  analysisTableCache.clear();
  saveState();
  void persistLearningState();
  renderLearningCenter();
  $("ogrenmeLogAlani").innerHTML = "";
  showMessage($("ogrenmeLogAlani"), "Öğrenme geçmişi varsayılanlara döndürüldü.", "success");
}
document.addEventListener("DOMContentLoaded", async () => {
  window.__bootHandlerStart = performance.now();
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

  const archiveSignalControls = $("archiveSignalControls");
  if (archiveSignalControls) {
    [$("refreshArchiveBtn"), $("archiveStatus")].filter(Boolean).forEach((element) => archiveSignalControls.append(element));
  }
  // Boot must never wait for IndexedDB. The compact localStorage copy is synchronous and is
  // enough to paint the interface; the richer IndexedDB state is merged in the background.
  setBootStep("● Yerel hafıza okunuyor…", 20);
  let restoreFailed = false;
  try {
    state = loadLegacyState();
  } catch {
    state = normalizeState(null);
    restoreFailed = true;
  }
  // v342 — ANINDA ETKİLEŞİM: yerel kopya okunur okunmaz kabuk `inert`ten çıkar ve ağır açılış
  // işleri (kayıtlı analiz, arşiv indeksleri, hafıza/öğrenme panelleri) planlanır. Bu işler
  // iki kare + boşta kalan zamandan sonra dilim dilim çalışır; kabuk beklemez. Önceki sürümde
  // `inert` yalnızca işleyicinin SONUNDA kaldırılıyordu, yani tüm teller bağlanana kadar
  // arayüz kilitliydi.
  document.querySelector(".shell")?.removeAttribute("inert");
  window.__bootInertAt = performance.now();
  scheduleStartupHeavyWork();
  setBootStep("● Arayüz hazırlanıyor…", 40);
  initializeMemoryNotes();
  // v341 — ÖĞRENME HİDRASYONU BOŞTA: sabit 150 ms zamanlayıcı, kullanıcının ilk dokunuşuyla
  // (veya ağır açılış işiyle) çakışıp iki ağır görev üst üste biniyordu. Artık ağır açılış
  // bitince/boşta çalışır; panel metni zaten "ilk analizde okunur" diyor. İçerik değişmez.
  scheduleIdleTask(() => { void hydrateLearningState(); }, 2500);
  if (stateRepairNotice) {
    const noticeTarget = $("bultenUyariAlani");
    if (noticeTarget && !noticeTarget.querySelector("[data-state-repair]")) {
      noticeTarget.insertAdjacentHTML("beforeend", `<p class="alert" data-state-repair="1">${escapeHtml(stateRepairNotice)} Puanlama ve kupon varsayılan kurallarla çalışmaya devam eder.</p>`);
    }
    stateRepairNotice = "";
  }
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
  // Kutu temiz başlar: tarayıcının form geri yüklemesi de eski bülteni getiremez. İki istisna (index.html açılış
  // bekçisi): uygulama yüklenirken yapıştırılan bülten ve sürüm/bağlantı yenilemesinden önce analiz edilmemiş bülten.
  const carriedBulletin = window.RaceBoot?.carried() || "";
  const earlyBulletin = window.RaceBoot?.typed() ? $("hamBultenInput").value : carriedBulletin;
  $("hamBultenInput").value = earlyBulletin;
  setBoxRecord("");
  restoreBulletinDraftInputs();
  restoreLatestPredictionTarget();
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
    bulletinStatusCache = { key: "", inspection: null };
    updateBulletinStatusStrip();
    if (resolvedDraft.budget) { $("butceInput").value = resolvedDraft.budget; rememberTypedBudget(); }
    if (resolvedDraft.unit) {
      $("birimInput").value = resolvedDraft.unit;
      $("birimInput").dataset.auto = "false";
    }
    renderDraftConflictNotice(resolvedDraft);
    await saveState();
    showMessage($("bultenUyariAlani"), "Seçtiğiniz bülten sürümü geri yüklendi ve eşzamanlı düzenleme çözüldü.", "success");
  });
  // v331 — ANA İŞ PARÇACIĞI KORUMASI: yapıştırılan dev TJK metninde her tuş vuruşu TAM bülten
  // ayrıştırması + hafıza yazımı + DOM temizliği tetikliyordu (mobilde saniyelerce donma).
  // Artık ağır işler TEK 300 ms debounce kuyruğunda bir kez çalışır; yazarken yalnız iki ucuz
  // kontrol yapılır. `scheduleVenueDetection` ve `scheduleBulletinStatus` aynı kuyruğa yazar,
  // böylece bülten tuş başına değil, bir kez ayrıştırılır.
  const scheduleBulletinWork = (delay = 300) => {
    clearTimeout(venueDetectTimer);
    venueDetectTimer = window.setTimeout(async () => {
      repairBoxText("hamBultenInput");
      const text = $("hamBultenInput")?.value || "";
      saveBulletinDraft("program", { text });
      syncVenueFromBulletin(text);
      // v336 — İKİNCİ AĞIR ADIM AYRI GÖREVDE: şerit denetimi tam bülten ayrıştırması yapar ve
      // 300 KB'lık TJK kopyasında ~0,5 s sürüyordu. Bir kare beklendikten sonra çalışır; böylece
      // yazma karesi ve ilk boya kilitlenmez (tek 900 ms'lik uzun görev yerine iki kısa görev).
      await nextPaintSlice();
      updateBulletinStatusStrip();
      // Analiz edilmiş metin değişmediyse taze analizi/kuponu geçersizleştirme.
      if (text.trim() !== String(lastAnalyzedBulletin || "").trim()) invalidateAnalyzedCoupon();
    }, Math.max(60, delay));
  };
  const scheduleVenueDetection = (delay) => scheduleBulletinWork(delay);
  const scheduleBulletinStatus = (delay) => scheduleBulletinWork(delay);
  let previousBulletinText = $("hamBultenInput")?.value || "";
  // v336 — BÜYÜK YAPIŞTIRMADA DAHA UZUN KUYRUK: 120 KB üstü TJK kopyasında tam ayrıştırma
  // ~300 ms sürüyor. Eşik altında 300 ms debounce korunur; üstünde 700 ms beklenir, böylece
  // yazma akışı hiç kesilmez (taslak pagehide'da yine yazılır).
  const LARGE_BULLETIN_CHARS = 120000;
  // Yapıştırma kendi kuyruğunu (0 ms) kurar; ardından gelen `input` olayı bu kuyruğu daha uzun
  // bir gecikmeyle EZMEZ — aksi hâlde büyük kopyada şerit denetimi analiz başlarken iptal edilirdi.
  let pasteQueuePending = false;
  $("hamBultenInput")?.addEventListener("input", () => {
    const bulletinText = $("hamBultenInput").value;
    // Typing the first character of a new bulletin is a new card: detection takes over again.
    if (!previousBulletinText.trim() && bulletinText.trim()) resetUnitPriceAuto();
    previousBulletinText = bulletinText;
    if (pasteQueuePending) {
      pasteQueuePending = false;
      return;
    }
    if (bulletinText.length > LARGE_BULLETIN_CHARS) scheduleBulletinWork(700);
    else scheduleBulletinWork(300);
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
  // `onpaste`, aşağıdaki dinleyiciden önce kaydedildiği için önce çalışır.
  if ($("hamBultenInput")) $("hamBultenInput").onpaste = accumulatePaste;
  $("hamBultenInput")?.addEventListener("paste", () => {
    // The box changed: drop every derived value (races, coupons, venue id, caches) and
    // detect price and venue again, so a manual price from an older card cannot survive.
    resetBulletinSession();
    resetUnitPriceAuto();
    pasteQueuePending = true;
    scheduleVenueDetection(0);
    scheduleBulletinStatus(0);
    clearTimeout(autoAnalyzeTimer);
    // v340.0 — YAPIŞTIRMA TEK OLAYDIR: 600 ms beklemek yalnız gecikme üretiyordu (ölçüm:
    // yapıştırma→kupon 1.307 ms; bekleme 480 ms'ye kadar düşürüldü → 827 ms). 200 ms,
    // metnin DOM'a yazılması ve 0 ms'lik bülten kuyruğunun kurulması için yeterli.
    autoAnalyzeTimer = window.setTimeout(tryAutoAnalyze, 200);
  });
  syncVenueFromBulletin("");
  updateBulletinStatusStrip();
  let invalidateTimer = null;
  const renderInvalidatedBulletin = () => {
    renderRankingChangeWarning();
    $("kosuSonucAlani")?.replaceChildren();
    $("bultenOnizleme")?.replaceChildren();
    renderKurguCoupons();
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
  };
  const invalidateAnalyzedCoupon = ({ immediate = false } = {}) => {
    const hadAnalysis = Boolean(lastAnalyzedBulletin || lastAnalysis.length || Object.keys(lastCoupons || {}).length);
    analysisSnapshot = null;
    lastAnalyzedBulletin = "";
    activeBulletinId = "";
    lastCoupons = {};
    lastPoolCoupons = {};
    lastAnalysis = [];
    lastParsedRaces = [];
    lastWorkoutSummary = null;
    lastOmniSummary = null;
    globalThis.RACE_OMNI_PASTE_ACTIVE = false;
    lastBulletinInspection = null;
    lastRankingChangeWarning = "";
    analysisRenderToken += 1;
    analysisReasoningCache.clear();
    analysisTableCache.clear();
    poolValueInputs = {};
    singleEvidenceCache = null;
    // Nothing was rendered from a previous bulletin, so a keystroke must not rebuild the
    // coupon/analysis DOM (that was the per-character re-render that made pasting feel slow).
    if (!hadAnalysis) return;
    clearTimeout(invalidateTimer);
    if (immediate) {
      renderInvalidatedBulletin();
    } else {
      invalidateTimer = window.setTimeout(renderInvalidatedBulletin, 120);
    }
  };
  // v331: `invalidateAnalyzedCoupon` artık 300 ms kuyruğunun içinde çağrılır; tuş başına
  // DOM temizliği/yeniden çizim yok.
  let couponRecalcTimer;
  let couponRenderFrame = 0;
  const refreshKurgu = () => {
    if (analysisInProgress) return;
    if (!lastAnalyzedBulletin || !lastAnalysis.length) return;
    // v332 — ağır kupon çizimi giriş karesinden SONRAYA bırakılır: yazma/dokunma karesi
    // kilitlenmez, çizim bir sonraki karede tek seferde yapılır (önceki kare iptal edilir).
    if (couponRenderFrame) cancelAnimationFrame(couponRenderFrame);
    couponRenderFrame = requestAnimationFrame(() => {
      couponRenderFrame = 0;
      if (analysisInProgress || !lastAnalyzedBulletin || !lastAnalysis.length) return;
      renderKurguCoupons();
    });
  };
  $("butceInput")?.addEventListener("input", () => {
    rememberTypedBudget();
    saveBulletinDraft("program", { text: $("hamBultenInput").value, budget: $("butceInput").value });
    clearTimeout(couponRecalcTimer);
    couponRecalcTimer = setTimeout(refreshKurgu, 400);
  });
  $("birimInput")?.addEventListener("input", () => {
    $("birimInput").dataset.auto = "false";
    // Kilidi bu bültene bağla: başka bir kart yapıştırılınca otomatik algılama geri gelir.
    manualUnitCardKey = lastCardKey;
    saveBulletinDraft("program", { text: $("hamBultenInput").value, unit: $("birimInput").value });
    clearTimeout(couponRecalcTimer);
    couponRecalcTimer = setTimeout(refreshKurgu, 400);
  });
  $("smallSixMode")?.addEventListener("change", refreshKurgu);
  // P0-1: "Bütçeyi tam doldur" anahtarı kuponu yeniden kurar (varsayılan kapalı).
  $("fullFillToggle")?.addEventListener("change", refreshKurgu);
  // v342 — ZAMANLAYICI HİJYENİ: sekme kapanırken bekleyen çizim/analiz/kuyruk zamanlayıcıları
  // iptal edilir. Önceki sürümde bu zamanlayıcılar kapanan sayfada da tetiklenebiliyordu;
  // taslak yazımı global `flushPendingDrafts` ile aynen korunur (bu dinleyici ondan sonra çalışır).
  window.addEventListener("pagehide", () => {
    clearTimeout(autoAnalyzeTimer);
    clearTimeout(invalidateTimer);
    clearTimeout(couponRecalcTimer);
    clearTimeout(venueDetectTimer);
    if (couponRenderFrame) cancelAnimationFrame(couponRenderFrame);
    couponRenderFrame = 0;
  }, { once: true });
  const onPoolValueInput = (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const poolKey = input.getAttribute("data-pool-amount") || input.getAttribute("data-pool-carry");
    if (!poolKey) return;
    renderPoolValueResult(poolKey);
  };
  $("kurguCoupons")?.addEventListener("input", onPoolValueInput);
  $("kurguCoupons")?.addEventListener("change", onPoolValueInput);
  $("kurguCoupons")?.addEventListener("click", async (event) => {
    const openButton = event.target?.closest?.("[data-open-commentary]");
    if (openButton) {
      ensureCouponCommentary(openButton);
      return;
    }
    const button = event.target?.closest?.("[data-copy-commentary]");
    if (!button) return;
    const text = ensureCouponCommentary(button);
    if (!text) return;
    const original = button.textContent;
    const fallbackCopy = () => {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    };
    try {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
        } catch (clipboardError) {
          fallbackCopy();
        }
      } else {
        fallbackCopy();
      }
      button.textContent = "Kopyalandı";
      window.setTimeout(() => { button.textContent = original; }, 1500);
    } catch (error) {
      console.error("Commentary copy failed:", error);
      button.textContent = "Kopyalanamadı";
      window.setTimeout(() => { button.textContent = original; }, 1500);
    }
  });
  $("sonucluBultenInput")?.addEventListener("input", () => {
      repairBoxText("sonucluBultenInput");
      scheduleResultVenueSync();
      scheduleResultDraft();
  });
  $("resultsDateInput")?.addEventListener("change", () => {
    flushResultDraft();
  });
  $("resultsCityInput")?.addEventListener("input", () => {
    resultsVenueTouched = true;
    scheduleResultDraft();
  });
  $("manualCouponForm")?.addEventListener("submit", addManualCoupon);
  $("analyzeButton")?.addEventListener("click", () => void analyze());
  // v309 motor anahtarı (varsayılan v309; seçim cihazda saklanır).
  engineMode = readStoredEngineMode();
  syncEngineSwitch();
  document.querySelectorAll("[data-engine]").forEach((button) => {
    button.addEventListener("click", () => setEngineMode(button.dataset.engine));
  });
  if (engineMode === "v309" && !engineAvailable()) {
    engineMode = "v308";
    syncEngineSwitch();
  }
  $("clearButton")?.addEventListener("click", () => {
    $("hamBultenInput").value = "";
    previousBulletinText = "";
    lastPasteNote = null;
    setBoxRecord("");
    lastPastedResultKey = "";
    // Clearing the bulletin is a hard reset of the current bulletin session: no derived value
    // from the previous card may survive in any tab.
    resetBulletinSession();
    // A cleared bulletin is a fresh start: detection is active again and the price returns to
    // the domestic default instead of keeping the last card's value.
    resetUnitPriceAuto();
    venueDetection = { key: "", candidates: [], city: "", hits: 0, total: 0, runnerUp: null, pending: null };
    venueMetadataCache = { key: "", metadata: null, venues: [] };
    bulletinStatusCache = { key: "", inspection: null };
    updateUnitPriceHint({ apply: true, venueText: "", foreign: false });
    setVenueNotice("");
    updateBulletinStatusStrip();
    $("bultenUyariAlani").innerHTML = "";
    state.bulletins = state.bulletins.filter((item) => item.id !== "draft-program");
    clearTimeout(bulletinSaveTimer);
    void saveState({ updateViews: false });
    boxEncodingRepairs = 0;
    invalidateAnalyzedCoupon({ immediate: true });
    // Oturum yukarıda sıfırlandığı için o çağrı ekranı çizmez; Kurgu ve Analiz boş kalmayıp "önce bülten ekleyin"e döner.
    renderInvalidatedBulletin();
    showAnalysisEmptyState(true);
  });
  $("temizCiktiKutusu")?.addEventListener("toggle", (event) => {
    if (event.target.open) $("temizCikti").textContent = cleanBulletinText();
  });
  $("temizCiktiKopyala")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const text = cleanBulletinText();
    const copied = text ? await copyPlainText(text).catch(() => false) : false;
    button.textContent = copied ? "Kopyalandı" : "Kopyalanamadı";
    window.setTimeout(() => { button.textContent = "Temiz Çıktı Kopyala"; }, 1500);
  });
  $("omniPasteBadges")?.addEventListener("click", (event) => {
    const incoming = lastPasteNote?.incoming;
    const repaired = lastPasteNote?.repaired || 0;
    if (!event.target.closest("[data-keep-new]") || !incoming) return;
    lastPasteNote = null;
    boxEncodingRepairs = repaired;
    setBoxRecord("");
    $("hamBultenInput").value = window.RaceSmartPaste.accumulate("", incoming).text;
    previousBulletinText = $("hamBultenInput").value;
    resetBulletinSession();
    resetUnitPriceAuto();
    scheduleVenueDetection(0);
    scheduleBulletinStatus(0);
    void analyze();
  });
  $("chooseResultsImageButton")?.addEventListener("click", () => $("resultsImageInput")?.click());
  $("resultsImageInput")?.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const unsupported = !/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size > 15 * 1024 * 1024;
    const huge = unsupported ? null : await oversizedImage(file).catch(() => null);
    if (unsupported || huge) {
      selectedResultImage = null;
      storedResultImage = null;
      $("readResultsImageButton").disabled = true;
      hideResultImagePreview();
      setResultImageStatus(huge
        ? `Görsel çok büyük (${huge.width} × ${huge.height} piksel); telefonun belleğini doldurmamak için açılmadı. En çok 70 megapiksellik bir görsel seçin.`
        : "JPG, PNG veya WebP biçiminde ve 15 MB’tan küçük bir görsel seçin.", true);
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
        } catch (error) { window.RaceErrorBoundary.report("resultImageUpload", error); }
      }
      saveBulletinDraft("result", { text: $("sonucluBultenInput").value, date: $("resultsDateInput").value, city: $("resultsCityInput").value.trim(), image: storedResultImage });
      $("readResultsImageButton").disabled = false;
      setResultImageStatus(blobSaved ? `${file.name} fotoğrafı özel Blob hafızasına kaydedildi.` : `${file.name} fotoğrafı bu cihazın hafızasına kaydedildi.`);
    } catch (error) {
      selectedResultImage = null;
      storedResultImage = null;
      hideResultImagePreview();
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
  $("runLearningDiagnosticsBtn")?.addEventListener("click", () => void runLearningDiagnostics());
  $("retryPendingResultsBtn")?.addEventListener("click", () => void retryPendingResults());
  $("exportLearningBtn")?.addEventListener("click", exportLearningMemory);
  $("importLearningInput")?.addEventListener("change", (event) => {
    importLearningMemory(event.target.files?.[0]);
    event.target.value = "";
  });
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
  setBootStep("● Hazır", 100);
  window.RaceBoot?.ready();
  const reloadTab = takeReloadTab();
  if (reloadTab && !earlyBulletin.trim()) setTab(reloadTab);
  if (earlyBulletin.trim()) {
    scheduleBulletinWork(0);
    if (earlyBulletin.includes("\n")) autoAnalyzeTimer = window.setTimeout(tryAutoAnalyze, 200);
  }
  if (restoreFailed) {
    const appStatus = $("appStatus");
    if (appStatus) {
      appStatus.textContent = "● Yerel yedek kullanılıyor";
      appStatus.title = "Ana hafıza yüklenemedi; tarayıcı yedeğiyle devam ediliyor.";
    }
  }
  initializeMemoryBroadcastChannel();
  // v342 — KABUK ZATEN ETKİLEŞİMDE (açılış işleyicisinin başında `inert` kaldırıldı). Burada
  // yalnız arka plan hafıza okuması planlanır; hiçbir ağır iş ilk dokunuşla yarışmaz.
  const revisionAtFallback = localStateRevision;
  let restoreSettled = false;
  // v342 — "HAZIR"DAN GERİ DÖNÜŞ YOK: arka plan eşitlemesi durum metnini ve ilerlemeyi geri
  // çekmiyordu (kullanıcı "Hazır" gördükten sonra tekrar "eşitleniyor" okuyordu). Yavaş disk
  // bilgisi yalnız ipucu (title) olarak yazılır; arayüz etkileşimde kalır.
  const restoreStatusTimer = window.setTimeout(() => {
    if (restoreSettled) return;
    const status = $("appStatus");
    if (status) status.title = "Yerel hafıza arka planda eşitleniyor; arayüz kullanılabilir.";
  }, 3000);
  // v342 — HAFIZA TARAMASI İLK ETKİLEŞİMDEN SONRA: IndexedDB/Supabase okuması ve birleştirmesi
  // ilk kareyi beklemez; boşta kalan zamanda (idle yoksa 600 ms sonra) başlar.
  const startBackgroundMemoryRestore = () => {
    void restoreState().then((restoredState) => {
      restoreSettled = true;
      window.clearTimeout(restoreStatusTimer);
      if (restoredState) void applyLateStartupRestore(restoredState, revisionAtFallback);
      setBootStep("● Hazır", 100);
    }).catch(() => {
      restoreSettled = true;
      window.clearTimeout(restoreStatusTimer);
      const appStatus = $("appStatus");
      if (appStatus) {
        appStatus.textContent = "● Yerel yedek kullanılıyor";
        appStatus.title = "Ana hafıza yüklenemedi; tarayıcı yedeğiyle devam ediliyor.";
      }
      setBootStep("", 100);
    });
  };
  scheduleIdleTask(startBackgroundMemoryRestore, 600);
  // v322.0 — İZOLE ÖĞRENME PANELLERİ: yerli ve yabancı arşiv AYRI değerlendirilir.
  function renderIsolatedLearning(scope) {
    const status = $("isolatedLearningStatus");
    if (!status) return;
    const rows = personalResultRows;
    const report = window.RaceArchiveLearningReport?.report?.({ rows, scope }) || null;
    if (!report) {
      status.textContent = "Öğrenme raporu modülü yüklenemedi; sayfayı yenileyin.";
      return;
    }
    status.innerHTML = `<strong>${escapeHtml(report.label)}</strong> · ${report.races} koşu · ${report.completeRaces} tam · ${report.horses} at · AGF kapsamı %${report.agfCoverage ?? "—"} · piyasa favorisi %${report.favouriteHitRate ?? "—"} · ilk-3 %${report.top3HitRate ?? "—"}. ${escapeHtml(report.note)}`;
  }
  $("learnDomesticArchiveBtn")?.addEventListener("click", () => renderIsolatedLearning("yerli"));
  $("learnForeignArchiveBtn")?.addEventListener("click", () => renderIsolatedLearning("yabanci"));

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    // Yeni sürüm devreye girince sayfa yenilenir; süren analiz veya sonuç kaydı yarıda kesilmez.
    // İlk kurulumun kendi controllerchange olayı güncelleme değildir; ondan sonrakiler öyledir.
    let controlled = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    const reloadWhenIdle = () => {
      // Analiz edilmemiş bülten yenilemeden sonra kutuya geri konur; saklanamıyorsa sayfa onun üstüne yenilenmez.
      const text = $("hamBultenInput")?.value || "";
      const pendingText = text.trim() && text.trim() !== lastAnalyzedBulletin;
      if (pendingRetryRunning || analysisInProgress || resultComparisonInProgress || learningUpdateRunning) window.setTimeout(reloadWhenIdle, 1000);
      else if (pendingText && !window.RaceBoot?.carry(text)) window.setTimeout(reloadWhenIdle, 5000);
      else if (openCardOnScreen()) {
        // Kupona bakılırken sayfa kendiliğinden yenilenip boş Bülten sekmesine dönüyordu (v372): uygulama arkaya alınınca yenilenir.
        $("appStatus").textContent = "● Yeni sürüm hazır · uygulamadan çıkınca açılır";
        window.setTimeout(reloadWhenIdle, 5000);
      } else {
        rememberReloadTab();
        location.reload();
      }
    };
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!controlled) { controlled = true; return; }
      if (reloading) return;
      reloading = true;
      reloadWhenIdle();
    });
    document.addEventListener("visibilitychange", () => { if (reloading && document.visibilityState === "hidden") reloadWhenIdle(); });
    navigator.serviceWorker.register("./service-worker.js", { updateViaCache: "none" })
      .then((registration) => {
        // v328.0: standalone PWA ön plana dönünce yeni worker'ı beklemeden devreye al.
        const activateWaiting = () => {
          const waiting = registration.waiting;
          if (waiting) waiting.postMessage({ type: "SKIP_WAITING" });
        };
        const checkForUpdate = () => {
          void registration.update()
            .then(activateWaiting)
            .catch((error) => console.warn("Sürüm denetimi yapılamadı:", error?.message || error));
        };
        checkForUpdate();
        activateWaiting();
        window.addEventListener("online", checkForUpdate);
        // Hiç gizlenmeyen sekme (masaüstünde açık bırakılan) yeni sürümü ancak yenilenince görüyordu.
        window.setInterval(checkForUpdate, 30 * 60 * 1000);
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") checkForUpdate();
        });
        // v322.0 — takılan eski worker / başarısız yeni sürüm kullanıcıya bildirilir.
        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "redundant") {
              showMessage($("appStatus"), "Yeni sürüm indirilemedi; eski önbellek çalışıyor. Sayfayı yenileyip yeniden deneyin.", "warning");
            }
          });
        });
      })
      .catch(() => {
        showMessage($("appStatus"), "Çevrimdışı önbellek (Service Worker) kurulamadı; çevrimdışıyken kalkan modülleri yüklenemez ve kupon üretilmez.", "warning");
      });
  }
  const archiveStatus = $("archiveStatus");
  if (archiveStatus) archiveStatus.textContent = "Yarış geçmişi, bülten analizi başladığında veya elle eşitlediğinizde yüklenir.";
});

