const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('index.html keeps element IDs unique and retains the coupon result controls', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);

  assert.deepEqual([...new Set(duplicates)], []);
  assert.match(html, /id="manualCouponForm"/);
  assert.match(html, /id="ogrenmeLogAlani"/);
  assert.equal((html.match(/<option value="(?:first|second|third|fourth|fifth|sixth)"/g) || []).length, 6);
  assert.match(html, /<option value="suggested">/);
});

test('every static element id referenced by script.js exists in index.html', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  const references = new Set([...script.matchAll(/\$\("([^"]+)"\)/g)].map((match) => match[1]));

  assert.deepEqual([...references].filter((id) => !ids.has(id)), []);
});

test('browser race-day defaults follow the Turkey calendar', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /function currentLocalDate\(\) \{[\s\S]*timeZone: "Europe\/Istanbul"/);
  assert.doesNotMatch(script, /function currentLocalDate\(\) \{\s*const now = new Date\(\);\s*return new Date\(now\.getTime\(\) - now\.getTimezoneOffset\(\)/);
});

test('analysis UI renders progressively and keeps reasoning details lazy', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const pipelineSource = fs.readFileSync(require('node:path').join(__dirname, 'lib', 'pipeline.js'), 'utf8');

  assert.match(script, /async function renderAnalysis/);
  // The list is built first and written in one mutation so scrolling does not jump mid-render.
  assert.match(script, /markup\.push\(buildRaceMarkup\(race, repeatedJockeyCount\)\)/);
  assert.match(script, /insertAdjacentHTML\("beforeend", markup\.join\(""\)\)/);
  assert.match(script, /data-reasoning-body/);
  assert.match(script, /loadReasoningDetails/);
  assert.match(script, /data-analysis-table-body/);
  assert.match(script, /loadAnalysisTable/);
  assert.match(script, /Kupon üretildi; bülten alanı düzenleme için korundu/);
  assert.match(script, /function clearResultForm/);
  assert.match(script, /if \(persistence\.localSaved\) clearResultForm\(\);\s*else scheduleMemoryRetry\(\);/);
  assert.doesNotMatch(script, /state\.bulletins = previousBulletins/);
  assert.match(script, /function scheduleMemoryRetry/);
  assert.match(script, /const locallySaved = persistence\.localSaved/);
  assert.match(script, /showMessage\(target, statusMessage, persistence\.localSaved \? "warning" : "error"\)/);
  assert.doesNotMatch(script, /if \(persistence\.saved\) \{\s*clearResultForm\(\)/);
  assert.match(html, /id="sonucluBultenInput"[^>]*placeholder="Sonuç tablosunu buraya yapıştırın/);
  assert.match(html, /id="clearResultFormButton"[^>]*>Formu temizle</);
  assert.match(script, /clearResultFormButton"\)\?\.addEventListener\("click"/);
  assert.match(script, /Sonuç formu temizlendi; arşivdeki kayıtlar silinmedi/);
  assert.match(script, /Arşiv servisi geçici olarak kullanılamıyor/);
  assert.match(script, /window\.RaceArchiveNumbering\?\.suspected/);
  assert.match(script, /şüpheli at numarası nedeniyle yüklenmedi/);
  assert.match(html, /lib\/archive-numbering\.js/);
  assert.match(script, /function horseStrategyMarkup/);
  assert.match(script, /headToHeadAgainstField/);
  assert.match(script, /At geçmişi \/ strateji/);
  assert.match(script, /Bülten potansiyeli/);
  assert.match(script, /Eküri grubu tek seçimdir/);
  assert.match(script, /Soy yatkınlığı profili/);
  assert.match(script, /Uyum profili/);
  assert.match(script, /Dosaj mesafe/);
  assert.match(script, /Geçmiş mesafe/);
  assert.match(html, /pedigree-dosage\.js/);
  assert.match(html, /lib\/result-context\.js/);
  const serviceWorker = fs.readFileSync(require('node:path').join(__dirname, 'service-worker.js'), 'utf8');
  assert.match(serviceWorker, /lib\/model-version\.js/);
  assert.match(serviceWorker, /lib\/pedigree-dosage\.js/);
  assert.match(serviceWorker, /lib\/result-context\.js/);
  assert.match(serviceWorker, /lib\/pre-race-check\.js/);
  assert.match(serviceWorker, /kurgu\/app\.js/);
  assert.match(serviceWorker, /race-analysis-shell-v\d+/);
  assert.doesNotMatch(html, /id="recalculateCouponButton"/);
  assert.doesNotMatch(html, /id="couponModeInput"/);
  assert.doesNotMatch(html, /Dengeli · 4\/6 istikrar/);
  assert.match(html, /id="couponModeNote"/);
  assert.match(html, /Kupon, her koşunun model sıralaması korunarak bütçeye göre kurulur/);
  assert.match(html, /id="tab-kurgu"/);
  assert.match(html, /id="panel-kurgu"/);
  assert.match(html, /id="backtestScope"/);
  const kurguPanel = html.match(/<section class="panel" id="panel-kurgu"[\s\S]*?<\/section>/)?.[0] || '';
  assert.match(kurguPanel, /id="kurguCoupons"/);
  assert.doesNotMatch(kurguPanel, /id="butceInput"/);
  assert.doesNotMatch(kurguPanel, /id="budgetLadderInput"/);
  assert.doesNotMatch(html, /id="kuponAlani"|id="couponBuilderCard"|id="couponCreateStatus"/);
  assert.match(script, /window\.RacePipeline\.planCoupon/);
  // P0-2: tek dağıtıcı — pipeline artık canlı koruma planlayıcısına delege eder; eski
  // coupon-optimizer planlayıcıları canlı akışta çağrılmaz (yalnız six-leg-plan-backtest kıyası).
  assert.match(pipelineSource, /protection\.planCoupon\(picks, budget, unit, mode, options\)/);
  assert.doesNotMatch(pipelineSource, /getFlexibleCouponPlan|getSixHunterPlan|getBreakPlan/);
  assert.match(script, /bütçe tam kapsamı karşılamadığında kapsam daraltılır/);
  assert.doesNotMatch(pipelineSource, /selectCouponMode/, 'mod seçimi canlı akıştan çıktı (tek dağıtıcı)');
  assert.match(script, /modeReason/);
  assert.match(script, /sixLegPlanEvaluation/);
  assert.match(script, /escapeHtml\(horse\.last6 \|\| "—"\)/);
  assert.doesNotMatch(script, /\$\{horse\.last6 \|\| "—"\}/);
  assert.match(script, /createRecoveryFetch\(\{ timeoutMs: 125000, maxRetries: 0 \}\)\(`\/api\/backtest/);
  assert.match(script, /Kupon planları · bütçeli geçmiş test/);
  // The backtest must report the LIVE coupon (coupon-protection planProtected), not only the older
  // balanced/hunter plans, so its hit rate matches the coupon the app actually prints.
  assert.match(script, /Kupon koruması \(canlı kupon\)/);
  assert.match(script, /const guarded = row\.guarded \|\| \{\}/);
  assert.doesNotMatch(html, /id="venueSelect"/);
  assert.doesNotMatch(html, /Otomatik algıla/);
  assert.match(html, /id="venueNotice"/);
  assert.match(html, /id="hamBultenInput"[^>]*spellcheck="false"/);
  // The bulletin has one entry point: paste. The TJK fetch button, the CSV file picker and the
  // /api/bulletin proxy were removed on request, so neither the controls nor their client code
  // may come back.
  assert.doesNotMatch(html, /id="bulletinFileInput"/);
  assert.doesNotMatch(html, /id="tjkFetchDate"/);
  assert.doesNotMatch(html, /id="tjkFetchCity"/);
  assert.doesNotMatch(html, /id="tjkFetchButton"/);
  assert.doesNotMatch(html, /id="tjkFetchStatus"/);
  assert.doesNotMatch(script, /loadBulletinText/);
  assert.doesNotMatch(script, /\/api\/bulletin/);
  assert.doesNotMatch(html, /TJK'dan getir/);
  assert.doesNotMatch(html, /CSV dosyası yükle/);
  assert.match(script, /parseBulletinVenues/);
  assert.match(script, /function venueDetectionFor/);
  assert.match(script, /RaceVenueDetection\?\.pickVenueByWorkouts/);
  assert.match(script, /hipodrom içerikten doğrulandı/);
  assert.match(script, /resolveVenue\(metadata, input\)/);
  assert.ok(html.indexOf('<script src="/lib/venue-detection.js">') > -1, 'the venue module must be loaded');
  assert.ok(html.indexOf('<script src="/lib/venue-detection.js">') < html.indexOf('<script src="/script.js"'),
    'the venue module must load before script.js');

  assert.match(script, /function syncVenueFromBulletin/);
  assert.match(script, /setVenueNotice/);
  assert.match(script, /Bültende birden fazla hipodrom var/);
  assert.doesNotMatch(script, /Yanlış hipodrom etiketiyle analiz başlatılmadı/);
  assert.match(script, /analiz hipodrom etiketi olmadan başlar/);
  assert.match(script, /kupon hipodrom etiketi olmadan oluşturuluyor/);
  assert.doesNotMatch(script, /venueSelect/);
  assert.doesNotMatch(script, /bulletinText\.trim\(\) && !archiveSyncAttempted/);
  assert.match(script, /isRecommendedUnitPrice/);
  // v337 — taslak metni tek yerden okunur (startupDraftText) ve türetilmiş ipucu ertelenebilir.
  assert.match(script, /syncVenueFromBulletin\(draftText\)/);
  assert.match(script, /venueDetectTimer/);
  assert.match(script, /singleRecommendationsMarkup/);
  assert.match(script, /Tek önerileri · Tek güven skoru/);
  assert.match(script, /resolveUnitPrice/);
  assert.match(html, /id="birimFiyatOneri"/);
  assert.doesNotMatch(script, /sonucluBultenInput"\)\?\.addEventListener\("paste"/);
  assert.doesNotMatch(script, /Altılı başlangıçları çakışıyor/);
  assert.match(script, /captureAnalysisSnapshot/);
  assert.match(script, /runSnapshot/);
  assert.match(script, /runToken !== analysisRenderToken/);
  assert.match(script, /function resultVenueFromText/);
  assert.doesNotMatch(script, /window\.RaceParser\.parseRaces\([^)]*\)\.races/);
  assert.match(script, /Array\.isArray\(previousParsed\)/);
  assert.match(script, /function latestPredictionRun/);
  assert.doesNotMatch(script, /lastAnalysis = state\.predictions;/);
  assert.match(script, /lastAnalyzedBulletin = String\(source\.text \|\| ""\)\.trim\(\)/);
  assert.match(script, /if \(analysisInProgress\) return;/);
  assert.match(script, /analysisInProgress = true;/);
  assert.match(script, /analysisInProgress = false;/);
  assert.match(script, /window\.ResultContext\.inferPredictionContext/);
  assert.match(script, /venueTrusted/);
  // Scroll stability: no rubber-band overscroll, no skipped painting, dynamic viewport height.
  assert.match(html, /overscroll-behavior-y:none/);
  assert.match(html, /min-height:100dvh/);
  assert.match(html, /html,body\{overflow-x:clip\}/);
  // v326.2: viewport dışı kartlar content-visibility:auto + auto intrinsic size ile atlanır.
  assert.match(html, /\.race[^{]*\{[^}]*content-visibility:auto/);
  assert.match(html, /\.coupon-detail[^{]*\{[^}]*content-visibility:auto/);
  assert.match(html, /contain-intrinsic-size:auto 420px/);
  assert.match(html, /contain-intrinsic-size:auto 180px/);
  assert.match(html, /\.commentary-horse p,\.coupon-leg-reason,\.pool-value-line\{content-visibility:auto/);
});

test('main app links to the Kurgu Studio and its assets are present', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const studioHtml = fs.readFileSync(require('node:path').join(__dirname, 'kurgu/index.html'), 'utf8');
  const studioApp = fs.readFileSync(require('node:path').join(__dirname, 'kurgu/app.js'), 'utf8');

  assert.match(html, /href="\/kurgu\/"/);
  assert.match(studioHtml, /id="outlineButton"/);
  assert.match(studioHtml, /id="createDraftButton"/);
  assert.match(studioHtml, /id="googleSignInButton"/);
  assert.match(studioHtml, /id="passwordInput"/);
  assert.match(studioHtml, /id="passwordSignInButton"/);
  assert.match(studioHtml, /id="passwordSignUpButton"/);
  assert.match(studioApp, /signInWithGoogle/);
  assert.match(studioApp, /signInWithPassword/);
  assert.match(studioApp, /createUserWithPassword/);
  assert.match(studioApp, /async function createDraftText/);
  assert.match(studioApp, /elements\.createDraftButton\.addEventListener\('click', createDraftText\)/);
});

test('only release branches are merged to main and trigger Vercel production', () => {
  const workflow = fs.readFileSync(require('node:path').join(__dirname, '.github/workflows/auto-deploy.yml'), 'utf8');

  assert.match(workflow, /push:\s*\n\s*branches:\s*\n\s*- 'release\/\*\*'\s*\n/);
  assert.doesNotMatch(workflow, /branches-ignore/, 'a work-in-progress branch must never reach production');
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /npm test/);
  assert.match(workflow, /git push origin main/);
  assert.match(workflow, /VERCEL_DEPLOY_HOOK/);
  assert.match(workflow, /curl .*--request POST/);
});

test('the result-entry help example uses a table format the parser accepts', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const { parseRacesDetailed } = require('./parser');
  const help = html.match(/id="resultsEntryHelp"[^>]*>([\s\S]*?)<\/p>/);
  assert.ok(help, 'resultsEntryHelp block is missing');
  const lines = [...help[1].matchAll(/<code>(.*?)<\/code>/g)]
    .map((match) => match[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  assert.ok(lines.length >= 4, 'the example must show a race heading, a header row, and runner rows');

  const parsed = parseRacesDetailed(lines.join('\n'), { resultContext: true });
  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(parsed.races[0].horses.map((horse) => [horse.horseNumber, horse.name, horse.rank]), [
    [3, 'KIR AT', 1],
    [5, 'KARA AT', 2]
  ]);
});

test('coupon market-protection summary reflects whether the contender was actually selected', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');

  assert.match(script, /const included = pick\.count > pick\.marketContenderIndex/);
  assert.match(script, /piyasa adayı olarak kupona alındı/);
  assert.match(script, /bütçe nedeniyle kapsam dışında kaldı/);
  assert.doesNotMatch(script, /piyasa adayı olarak kapsama alındı/);
});

test('an invalid unit price error points the user to the coupon settings field', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');

  assert.match(script, /Kupon ayarları bölümündeki “Kolon birim fiyatı \(TL\)” alanını doldurun/);
});

test('the result-save venue note is declared after the city it reads', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const venueNoteIndex = script.indexOf('const venueNote = resolvedCity');
  const resolvedCityIndex = script.indexOf('const resolvedCity = manuallySelected');
  assert.ok(resolvedCityIndex > 0 && venueNoteIndex > 0);
  assert.ok(resolvedCityIndex < venueNoteIndex, 'venueNote reads resolvedCity, so it must be declared after it');
});

test('the Kurgu tab waits for the analysis before rendering coupons', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');

  assert.match(script, /function renderKurguCoupons\(\) \{[\s\S]*?if \(!lastAnalyzedBulletin\) \{/);
  assert.match(script, /if \(!lastAnalysis\.length\) \{\s*target\.innerHTML = `<p class="muted">Bültendeki koşuların tamamı koşulmuş ya da açık koşu bulunamadı/);
  assert.doesNotMatch(script, /openFullCoupon/);
  assert.match(script, /formatCoupon\(coupon, title, pool\.legs\)/);
  assert.match(script, /const refreshKurgu = \(\) => \{\s*if \(analysisInProgress\) return;\s*if \(!lastAnalyzedBulletin \|\| !lastAnalysis\.length\) return;/);
  assert.match(script, /const tryAutoAnalyze = \(\) => \{/);
  assert.match(script, /addEventListener\("paste", \(\) => \{[\s\S]*?setTimeout\(tryAutoAnalyze, 200\)/);
  assert.match(script, /tryAutoAnalyze[\s\S]*?void analyze\(\)/);
  // A completed analysis always lands on Kurgu; the score table is a manual check.
  // v338.0: Kurgu'ya geçtikten sonra Baş Orkestratör Şef çağrısı yalnız PLANLANIR (await yok).
  assert.match(script, /setTab\("kurgu"\);\s*\/\/ v338\.0[\s\S]*?scheduleAstraRefresh\(400\);\s*\}\s*\n\nfunction softmaxScores/);
  assert.doesNotMatch(script, /await scheduleAstraRefresh/);
  assert.doesNotMatch(script, /setTab\(couponReady \?/);
  assert.match(script, /clearButton[\s\S]*?invalidateAnalyzedCoupon\(\{ immediate: true \}\)/);
});

test('the tab order is Bülten, Kurgu, Analiz, Sonuç in the nav and the panel DOM', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const nav = html.match(/<nav class="section-nav"[\s\S]*?<\/nav>/)?.[0] || "";
  const tabIds = [...nav.matchAll(/id="tab-([a-z]+)"/g)].map((match) => match[1]);
  assert.deepEqual(tabIds, ['bulten', 'kurgu', 'analiz', 'ogrenme']);
  const panelIds = [...html.matchAll(/id="panel-([a-z]+)" role="tabpanel"/g)].map((match) => match[1]);
  assert.deepEqual(panelIds, ['bulten', 'kurgu', 'analiz', 'ogrenme']);
  // Each tab must control the panel at the same position.
  const controls = [...nav.matchAll(/aria-controls="panel-([a-z]+)"/g)].map((match) => match[1]);
  assert.deepEqual(controls, ['bulten', 'kurgu', 'analiz', 'ogrenme']);
});

test('the simplified UI keeps budget and unit on Bülten and two coupons per Altılı on Kurgu', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const nav = html.match(/<nav class="section-nav"[\s\S]*?<\/nav>/)?.[0] || "";
  assert.ok(nav.indexOf('id="tab-bulten"') < nav.indexOf('id="tab-kurgu"'));
  assert.ok(nav.indexOf('id="tab-kurgu"') < nav.indexOf('id="tab-analiz"'));
  assert.ok(nav.indexOf('id="tab-analiz"') < nav.indexOf('id="tab-ogrenme"'));
  assert.ok(html.indexOf('id="panel-kurgu"') < html.indexOf('id="panel-analiz"'));

  const bultenPanel = html.match(/<section class="panel active" id="panel-bulten"[\s\S]*?<\/section>/)?.[0] || '';
  assert.match(bultenPanel, /id="butceInput"/);
  assert.match(bultenPanel, /id="birimInput"/);
  assert.doesNotMatch(bultenPanel, /bulletinBudgetInput/);

  const kurguPanel = html.slice(html.indexOf('id="panel-kurgu"'), html.indexOf('id="panel-analiz"'));
  assert.doesNotMatch(kurguPanel, /id="butceInput"|id="birimInput"|bulletinBudgetInput/);
  assert.match(kurguPanel, /id="kurguCoupons"/);
  assert.match(html, /id="couponModeNote"/);

  const analizPanel = html.slice(html.indexOf('id="panel-analiz"'), html.indexOf('id="panel-ogrenme"'));
  assert.doesNotMatch(analizPanel, /horseMemoryQueryForm|Safkan hafıza sorgusu/);
  assert.doesNotMatch(script, /renderHorseMemoryQuery|horseMemoryQueryForm/);
  assert.match(analizPanel, /id="kosuSonucAlani"/);

  assert.match(script, /function kurguRecommendation/);
  assert.match(script, /function renderKurguCoupons/);
  assert.match(script, /Benim bütçem/);
  assert.match(script, /formatCoupon\(coupon, title, pool\.legs\)/);
  assert.match(script, /kurguRecommendation\(context, unit\)/);
  assert.doesNotMatch(script, /openFullCoupon|Tam kuponu aç|data-coupon-pool|Yarış Robotu önerisi|robotCapped|robotBudget/);
  // A 1.00 TL foreign column must fit the requested 64 columns into 64 TL.
  assert.match(script, /foreign/);
});

test('an empty or zero budget uses a safe default instead of an unlimited coupon', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  // The planner reads budget 0 as "no limit"; the UI must never print a full-coverage coupon
  // labelled "0.00 TL". With no budget it shows both Altılı coupons at a safe 80 TL default.
  assert.match(script, /const hasUserBudget = userBudget !== null && userBudget > 0;/);
  assert.match(script, /const DEFAULT_COUPON_BUDGET = 80;/);
  assert.match(script, /const effectiveBudget = hasUserBudget \? userBudget : DEFAULT_COUPON_BUDGET;/);
  assert.match(script, /Bütçe girilmedi; varsayılan \$\{DEFAULT_COUPON_BUDGET\.toFixed\(2\)\} TL ile hesaplandı/);
  assert.doesNotMatch(script, /hasUserBudget = userBudget !== null && userBudget >= 0/);
  assert.doesNotMatch(script, /openFullCoupon/);
});


test('coupon payout and expected return come from the pool-value block, not a dead card label', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  // The full-coupon card that once printed these inline was removed; the economics now live in
  // the pool-value block. The old label helpers were orphaned dead code, so they must stay gone.
  assert.doesNotMatch(script, /function couponPayoutLabel\(coupon\)/);
  assert.doesNotMatch(script, /function couponReturnLabel\(coupon\)/);
  assert.match(script, /function poolValueCouponLine\(/);
  assert.match(script, /tahmini getiri \$\{value\.expectedReturn\.toFixed\(2\)\} TL/);
  assert.match(script, /en olası kombinasyonda kolona ~\$\{formatTryAmount\(value\.payoutPerWinner\)\}/);
  assert.match(script, /window\.RacePoolValue\.STAKE_TAKEOUT/);
  assert.doesNotMatch(script, /function featureCoverageOf\(races\)/);
});

test('the coupon card names the source of its 6/6 estimate', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /function couponProbabilityLabel\(coupon, value\)/);
  assert.match(script, /marketBased \? "piyasa bazlı" : "model kapsamına göre"/);
  assert.match(script, /coverages\.every\(\(entry\) => Number\.isFinite\(entry\) && entry > 0\)/);
  assert.doesNotMatch(script, /`tahmini 6\/6 %\$\{\(probability \* 100\)\.toFixed\(2\)\}`/);
});

test('the coupon card states what full coverage would cost, from the live coverage note', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  // Coverage cost is rendered inline by coverageCostNote; the old couponCoverageGapLabel was
  // orphaned dead code and must not come back.
  assert.doesNotMatch(script, /function couponCoverageGapLabel\(coupon\)/);
  assert.match(script, /Kapsam maliyeti \(tüm ayaklarda en az N at\)/);
  assert.match(script, /window\.CouponOptimizer\.coverageCost\(coupon, target, unitPrice\)/);
});

test('the coupon card states whether the market is concentrated or diffuse', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  assert.match(script, /function couponPoolConfidenceLabel\(coupon\)/);
  assert.match(script, /window\.RacePoolConfidence\?\.label\?\.\(legs, coupon\?\.total\)/);
  assert.match(script, /couponPoolConfidenceLabel\(coupon\)/);
  assert.match(script, /poolConfidence \? `<p class="coupon-auto-mode">/);
  assert.match(html, /<script src="\/lib\/pool-confidence\.js"><\/script>[\s\S]*<script src="\/script\.js"/, 'modül script.js\'ten önce yüklenmeli');
  assert.match(html, /\.coupon-auto-mode\{/);
});

test('the protected coupon is labelled Kupon koruması, never Kırılma kurgusu', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  // planProtected sets plan.mode = "break" only so its single-horse legs pass verifyPlan; the
  // descriptive label must come from selectedMode ("guarded"). Reading plan.mode first made the
  // protected coupon call itself "Kırılma kurgusu" while its own description said "Kupon koruması".
  assert.match(script, /mode: selectedMode \|\| plan\.mode/);
  assert.doesNotMatch(script, /mode: plan\.mode \|\| selectedMode/);
  // Exactly one explanation per mode: the guarded plan gets the "Kupon koruması" note and no
  // duplicate "Sistem seçimi" line; fallback modes get the "Sistem seçimi" line and no false
  // "Kupon koruması" claim.
  assert.match(script, /coupon\.autoMode && coupon\.mode !== "guarded"/);
  assert.match(script, /coupon\.mode === "guarded"/);
  assert.match(script, /<strong>Kupon koruması\.<\/strong>/);
});

test('the archive and learning panels never open with a loading label that cannot resolve', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  // Both panels are filled only when an analysis or a manual sync runs, so the opening text must
  // say when they load instead of "yükleniyor…" (which stayed on screen forever on a fresh page).
  assert.match(html, /id="cloudMemoryArea"[^>]*>Neon kalıcı hafızası, ilk analiz başladığında/);
  assert.doesNotMatch(html, /id="modelLearningStatus"/);
  assert.doesNotMatch(html, /Neon kalıcı hafızası yükleniyor/);
  assert.doesNotMatch(html, /Öğrenme durumu yükleniyor/);
});

test('the analysis table shows the calibrated probability and the Harville second-place column', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /"Model %", "İkili %"/, 'tablo başlığında İkili % olmalı');
  assert.match(script, /window\.RaceProbabilityCalibration\?\.calibrate\?\.\(rawProbabilities\)/);
  assert.match(script, /window\.RaceHarville\?\.secondPlace\?\.\(calibratedProbabilities\)/);
  assert.match(script, /γ=1,3 ile keskinleştirilmiş kalibre olasılık/, 'kart γ=1,3 kaynağını yazmalı');
});

test('the calibration and Harville modules load before the app script and are precached', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const worker = fs.readFileSync(require('node:path').join(__dirname, 'service-worker.js'), 'utf8');
  const calAt = html.indexOf('/lib/probability-calibration.js');
  const harvilleAt = html.indexOf('/lib/harville.js');
  const scriptAt = html.indexOf('src="/script.js"');
  assert.ok(calAt > 0 && harvilleAt > 0, 'iki modül de index.html içinde olmalı');
  assert.ok(calAt < scriptAt && harvilleAt < scriptAt, 'modüller script.js ten önce yüklenmeli');
  assert.match(worker, /\.\/lib\/probability-calibration\.js/);
  assert.match(worker, /\.\/lib\/harville\.js/);
});

test('the parsed bulletin is shown as a verification table before the coupon is trusted', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');

  assert.match(html, /id="bultenOnizleme"/, 'önizleme alanı HTML içinde olmalı');
  assert.match(script, /function renderBulletinPreview\(/, 'önizleme üreticisi bulunmalı');
  assert.match(script, /renderBulletinPreview\(parsed\);/, 'analiz başlarken önizleme çağrılmalı');
  for (const header of ['At No', 'At Adı', 'Sıklet', 'HP', 's20', 'Son 6', 'AGF']) {
    assert.ok(script.includes(`<th>${header}</th>`), `${header} sütunu önizlemede olmalı`);
  }
  assert.match(script, /Okunan bülten · görsel kontrol/, 'önizleme başlığı kullanıcıya ne yaptığını söylemeli');
});

test('legacy list-order and break-mode toggles are removed from the UI', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.doesNotMatch(html, /listOrderToggle|breakModeToggle|couponProtectionMode/);
  assert.doesNotMatch(script, /listOrderToggle|breakModeToggle|couponProtectionMode|protectionMode/);
});

test('the tempo proxy labels the field from timePace without inventing style data', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const sw = fs.readFileSync(require('node:path').join(__dirname, 'service-worker.js'), 'utf8');
  assert.match(html, /lib\/tempo-proxy\.js/);
  assert.match(script, /RaceTempoProxy\?\.tempoProxy\?\.\(ranked\)/);
  assert.match(script, /Tempo vekili/);
  assert.match(script, /geniş kurgu önerilir/);
  assert.match(sw, /\.\/lib\/tempo-proxy\.js/);
});

test('the coupon card states the fixed top-N protection rule', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /Kupon koruması/);
  assert.match(script, /model puanına göre sabittir/);
  assert.match(script, /Kolonlar AGF kapsamına göre en geniş ayağa yığılır/);
  assert.match(script, /güçlü piyasa favorileri tek-iki ata iner/);
});

test('the archive sync pages at 500 rows and labels a snapshot fallback', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /const pageSize = 500;/);
  assert.doesNotMatch(script, /const pageSize = 5000;/);
  assert.match(script, /X-Archive-File-Quality/);
  assert.match(script, /Yerleşik arşiv anlık görüntüsünden/);
  assert.match(script, /numaralandırma şüpheli koşu bağlama alınmadı/);
  // The cold sync asks for compact rows and reuses the IndexedDB snapshot instead of reparsing
  // the full archive on every visit.
  assert.match(script, /scope=domestic&limit=\$\{pageSize\}&offset=\$\{offset\}&compact=1/);
  assert.match(script, /async function readArchiveCache/);
  assert.match(script, /writeArchiveCache\(\{ rows: archive, quality: archiveFileQuality, foreignSummary \}\)/);
  assert.match(script, /Yerleşik arşiv önbelleğinden/);
  // Projection persistence and the large stats panel are moved out of the coupon paint.
  assert.match(script, /function runWhenIdle/);
  assert.match(script, /archiveChanged \? await runWhenIdle\(\(\) => persistCurrentMemory\(\)\)/);
});

test('the simplified layout keeps advanced tools and the spec out of the primary flow', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  // One stylesheet, no stacked override blocks.
  assert.equal((html.match(/<style>/g) || []).length, 1);
  // Hidden controls must really be hidden (the install button used to leak through flex layout).
  assert.match(html, /\[hidden\]\{display:none!important\}/);
  // The memory panel is appended inside the collapsed "Diğer araçlar" area, never prepended.
  assert.doesNotMatch(script, /learningContent\.prepend\(memoryPanel\)/);
  assert.match(script, /\.results-tools \.results-tools-content/);
  // The dead TJK importer card is gone and the archive summary writes to archiveStatus.
  assert.doesNotMatch(html, /id="historyFrom"/);
  assert.doesNotMatch(html, /id="historyStatus"/);
  assert.doesNotMatch(script, /historyFrom|historyTo|historyStatus|historyProgress|importHistoryButton|stopHistoryButton/);
  assert.match(script, /const status = \$?\("archiveStatus"\)/);
  // Startup can never leave the shell inert.
  assert.match(script, /removeAttribute\("inert"\), 4000\)/);
  // Display-only cards are gone: no formula lab, spec, consensus or second-opinion surface.
  assert.doesNotMatch(html, /id="formulaLab"/);
  assert.doesNotMatch(html, /id="systemSpec"/);
  assert.doesNotMatch(script, /renderFormulaLab/);
  assert.doesNotMatch(script, /consensusRankingMarkup/);
  assert.match(script, /createRecoveryFetch\(\{ maxRetries: 0 \}\)\("\/api\/model-memory"/);
  assert.doesNotMatch(script, /scope=foreign&summary=1/);
  // Arşiv taraması süreyle bölünür: her ~40 ms'de ana iş parçacığı bırakılır.
  assert.match(script, /for \(const row of usableArchive\)[\s\S]{0,200}performance\.now\(\) - sliceStarted < 40/);
  assert.match(script, /setTimeout\(resolve, analysisInProgress \? 200 : 0\)/);
  assert.match(script, /requestHistoricalArchiveSync\(\{ force: archiveSyncAttempted, deferOutcomes: true \}\)/);
  assert.match(script, /async function projectArchiveOutcomes/);
  assert.match(script, /scheduleArchiveProjection\(projectionContext, true\)/);
});

test('the main document has balanced div and details tags', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const count = (pattern) => (html.match(pattern) || []).length;
  assert.equal(count(/<div\b/g), count(/<\/div>/g), 'div tags must balance');
  assert.equal(count(/<details\b/g), count(/<\/details>/g), 'details tags must balance');
  assert.equal(count(/<section\b/g), count(/<\/section>/g), 'section tags must balance');
});

test('the image helper used by OCR and memory upload is defined and bounded', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /async function readImageAsJpeg\(file,/);
  assert.match(script, /new FileReader\(\)/);
  assert.match(script, /canvas\.toDataURL\("image\/jpeg"/);
  assert.match(script, /if \(output\.length \* 0\.75 <=/);
});

test('the result image status helper is defined', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /function setResultImageStatus\(message, isError = false\)/);
  assert.match(script, /resultsImageStatus/);
});

test('a failed paste returns to the bulletin tab with the parser detail', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /if \(!input\) \{\s*setTab\("bulten"\)/);
  assert.match(script, /if \(!parsed\.races\.length\)[\s\S]{0,900}setTab\("bulten"\)/);
  assert.match(script, /parseDetail = parsed\.blockingWarnings/);
  assert.match(script, /catch \(error\) \{\s*setTab\("bulten"\)[\s\S]{0,250}Analiz tamamlanamadı/);
});

test('analysis and coupon rendering cannot abort on a missing DOM target', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /async function renderAnalysis\(races, targetId = "kosuSonucAlani"\) \{\s*const target = \$\(targetId\);\s*if \(!target\)/);
  assert.match(script, /const warning = \$\("bultenUyariAlani"\);\s*if \(warning\) warning\.innerHTML/);
  assert.match(script, /const verificationTarget = \$\("dogrulamaRaporuAlani"\);\s*if \(verificationTarget\)/);
  assert.match(script, /const analysisTarget = \$\("kosuSonucAlani"\);\s*if \(analysisTarget\)/);
  assert.match(script, /const statsArea = \$\("statsArea"\);\s*if \(statsArea\)/);
  assert.match(script, /const historyArea = \$\("historyArea"\);\s*if \(historyArea\)/);
  assert.match(script, /const appStatus = \$\("appStatus"\);\s*if \(appStatus\)/);
  assert.match(script, /function showMessage\(target, text, type = ""\) \{\s*if \(!target\) return;/);
  assert.match(script, /Coupon render failed:/);
  assert.match(script, /Kupon hesaplanamadı:[\s\S]{0,200}Analiz sonuçları korunuyor/);
});

test('coupon protection, ranking-change warning and post-race self-audit are wired without mode remnants', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const sw = fs.readFileSync(require('node:path').join(__dirname, 'service-worker.js'), 'utf8');
  const watch = fs.readFileSync(require('node:path').join(__dirname, 'lib/ranking-change-watch.js'), 'utf8');
  assert.doesNotMatch(html, /V-A|V-B|couponProtectionMode/);
  assert.doesNotMatch(script, /V-A|V-B|couponProtectionMode|protectionMode/);
  assert.match(html, /id="rankingChangeWarning"/);
  assert.match(script, /window\.RaceCouponProtection/);
  assert.match(script, /window\.RaceRankingWatch/);
  assert.match(script, /updateRankingChangeWarning\(lastAnalysis/);
  assert.match(script, /window\.RaceCouponSelfAudit/);
  assert.match(script, /couponSelfAuditMarkup/);
  assert.match(watch, /Veri Güncellemesi Nedeniyle Sıralama Değişti/);
  assert.match(sw, /\.\/lib\/coupon-protection\.js/);
  assert.match(sw, /\.\/lib\/ranking-change-watch\.js/);
  assert.match(sw, /\.\/lib\/coupon-self-audit\.js/);
});

test('the detailed table shows real galop, tempo, ideal distance and history values instead of duplicate form labels', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /key: "workoutFit", label: "Galop"/);
  assert.match(script, /key: "speed", label: "Hız"/);
  assert.match(script, /key: "tempo", label: "Tempo vekili"/);
  assert.match(script, /key: "idealDistance", label: "İdeal mesafe"/);
  assert.match(script, /key: "veri", label: "Veri"/);
  assert.match(script, /horse\?\.tempoProxy\?\.label/);
  assert.match(script, /horse\.pedigreeDosage\.idealDistance/);
  assert.doesNotMatch(script, /label: "Form", value:[\s\S]{0,80}label: "Form", value:/);
  assert.match(script, /const dnaLabel = dna\?\.matched/);
  assert.match(script, /const dnaNote = !dna\?\.matched/);
  assert.match(script, /RaceDosageLive\?\.genellestirAnalizVerisi/);
  assert.match(script, /Canlı birleşim \(tanılama\)/);
  assert.match(fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8'), /lib\/dosage-live\.js/);
});

test('a budget below the two-pick floor builds a budget-fit coupon and the safe-floor card', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  // v310: the protected planner refuses below the safe floor (Cranbourne 80 TL / 144 columns).
  // The UI must not dead-end a small budget: it builds the budget-fit plan (economy, high risk)
  // and attaches the protected safe-floor coupon as a second card.
  assert.match(script, /const floorBlocked = Number\.isFinite\(planned\.minimumColumns\) && Number\.isFinite\(planned\.maxColumns\)/);
  assert.match(script, /window\.RaceBudgetFit\.build\(picks, budget, unit\)/);
  assert.match(script, /economy: true,/);
  assert.match(script, /safeMinimumColumns/);
  assert.match(script, /safeCoupon/);
  assert.match(script, /Girilen bütçe güvenli tabanın/);
  assert.match(script, /Önerilen Güvenli Taban Kuponu/);
  assert.match(script, /data-budget-fit="1"/);
  assert.match(script, /Ekonomik kurgu · yüksek risk/);
  assert.match(script, /Ekonomik kurgu\.<\/strong> Bütçe iki-at güvenli tabanının altında/);
});


test('the low-start risk layer is wired, visible and never scored', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const sw = fs.readFileSync(require('node:path').join(__dirname, 'service-worker.js'), 'utf8');
  assert.match(html, /<script src="\/lib\/start-experience\.js"><\/script>[\s\S]*<script src="\/script\.js"/, "modül script.js'ten önce yüklenmeli");
  assert.match(sw, /"\.\/lib\/start-experience\.js"/);
  assert.match(script, /function startExperienceBadge\(horse\)/);
  assert.match(script, /function startRiskMarkup\(ranked\)/);
  assert.match(script, /const startRiskNote = startRiskMarkup\(ranked\)/);
  assert.match(script, /\$\{startRiskNote\}/);
  assert.match(script, /\$\{startExperienceBadge\(horse\)\}/);
  assert.match(script, /key: "starts", label: "Start \(form\)"/);
  assert.match(script, /window\.RaceStartExperience\?\.riskLabel\?\.\(coupon, unitPrice, formatAgf\)/);
  assert.match(script, /\$\{startRiskNote\}/);
  assert.match(html, /\.horse-experience\.low\{color:#f5c451\}/);
  assert.match(html, /\.start-risk\{border-left:3px solid #f5c451/);
  // The layer is diagnostic: it must not touch weights or scoring.
  assert.doesNotMatch(script, /BASE_WEIGHTS\s*=\s*\{[\s\S]{0,200}startExperience/);
});

test("v346: the horse list is the model order, so no market-order note is rendered", () => {
  // v116–v345 kartı piyasa sırasına dizip "liste piyasa sırasındadır" notunu basıyordu.
  // v346 tek sıralama anahtarı model puanıdır: not ve piyasa-sırası başlığı kaldırıldı.
  const source = fs.readFileSync(require("node:path").join(__dirname, "script.js"), "utf8");
  assert.doesNotMatch(source, /const orderNote = ranked\.marketFirst/);
  assert.doesNotMatch(source, /piyasa \(AGF\/oran\) sırasına<\/strong> göre dizilir/);
  assert.match(source, /\$\{commentaryNote\}\$\{v309StrategyMarkup\(ranked\)\}\$\{startRiskNote\}/);
});

test("v346: the display is ordered by MODEL score, never by AGF/market rank", () => {
  // v116, paylaşılan model doğrulanmadığı sürece tabloyu piyasa sırasına göre diziyordu
  // (sortByMarketRank). v346 bu davranışı kaldırdı: tek sıralama anahtarı model puanıdır ve
  // AGF'si olmayan atlar en sona atılmaz. Sıralama yalnız model puanı + deterministik eşitlik.
  const source = fs.readFileSync(require("node:path").join(__dirname, "script.js"), "utf8");
  assert.doesNotMatch(source, /sortByMarketRank\(/, "piyasa sıralaması sıralama anahtarı olamaz");
  assert.doesNotMatch(source, /ranked\.marketFirst = /, "piyasa-sırası notu kaldırıldı");
  assert.match(source, /const displayRanked = engineRanked;/, 'sıralama doğrudan model puanı sırasıdır');
});

test('the unit price is detected on paste and reset on paste and clear', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  // The hint must name the detected tariff explicitly: "1.25 TL · Yerli - Otomatik" / "1.00 TL · Yabancı - Otomatik".
  assert.match(script, /const kindLabel = recommended\.foreign \? "Yabancı - Otomatik" : "Yerli - Otomatik"/);
  assert.match(script, /`Önerilen birim: \$\{recommended\.price\.toFixed\(2\)\} TL · \$\{kindLabel\} · \$\{recommended\.label\}`/);
  // A manual price is bound to the CARD it was typed on: a new bulletin changes the card key and
  // detection takes over (no `paste` event needed), while a small edit on the same card keeps it.
  assert.match(script, /let manualUnitCardKey = ""/);
  assert.match(script, /function unitPriceCardKey\(venueText, rawText\)/);
  assert.match(script, /const manual = input\.dataset\.auto === "false" && current !== "" && manualUnitCardKey === lastCardKey/);
  assert.match(script, /manualUnitCardKey = lastCardKey;/);
  assert.match(script, /function resetUnitPriceAuto\(\) \{[\s\S]{0,220}manualUnitCardKey = ""/);
  assert.match(script, /function resetUnitPriceAuto\(\)/);
  // A pasted card re-enables detection before the venue is read.
  const paste = script.slice(script.indexOf('addEventListener("paste", () => {'));
  assert.ok(paste.indexOf('resetUnitPriceAuto();') > -1 && paste.indexOf('resetUnitPriceAuto();') < paste.indexOf('scheduleVenueDetection(0);'),
    'the paste handler must reset the manual override before detecting the venue');
  // Clearing the bulletin resets detection, the venue cache and the stored draft.
  const clear = script.slice(script.indexOf('$("clearButton")?.addEventListener'));
  assert.match(clear, /resetUnitPriceAuto\(\);/);
  assert.match(clear, /venueDetection = \{ key: "", candidates: \[\]/);
  assert.match(clear, /venueMetadataCache = \{ key: "", metadata: null, venues: \[\] \}/);
  assert.match(clear, /updateUnitPriceHint\(\{ apply: true, venueText: "", foreign: false \}\)/);
  assert.match(clear, /state\.bulletins = state\.bulletins\.filter\(\(item\) => item\.id !== "draft-program"\)/);
  assert.match(clear, /invalidateAnalyzedCoupon\(\{ immediate: true \}\)/);
});

test('the unit price hint cannot break the app and the venue metadata is memoized', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  // A parser/module failure keeps the safe 1.25 TL default instead of throwing.
  assert.match(script, /window\.RaceErrorBoundary\.guard\("unit-price"/);
  assert.match(script, /price: 1\.25, label: "TJK Yerli 6'lı Ganyan \(varsayılan\)"/);
  assert.match(script, /function venueMetadataFor\(text\) \{[\s\S]*?venueMetadataCache\.key === key/);
  assert.match(script, /function venueIsForeign\(metadata, venues\)/);
  assert.match(script, /Hipodrom otomatik algılanamadı; analiz hipodrom etiketi olmadan başlar\./);
});

test('typing a bulletin does not rebuild the coupon DOM on every keystroke', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  // The invalidation now skips rendering when nothing was analyzed and debounces the rest.
  assert.match(script, /const hadAnalysis = Boolean\(lastAnalyzedBulletin \|\| lastAnalysis\.length \|\| Object\.keys\(lastCoupons \|\| \{\}\)\.length\)/);
  assert.match(script, /if \(!hadAnalysis\) return;/);
  assert.match(script, /invalidateTimer = window\.setTimeout\(renderInvalidatedBulletin, 120\)/);
  assert.match(script, /const renderInvalidatedBulletin = \(\) => \{/);
  assert.match(script, /const refreshKurgu = \(\) => \{\n    if \(analysisInProgress\) return;/);
  // The multi-venue horse-name parse only runs when a date exists (it used to run first).
  const detection = script.slice(script.indexOf('function venueDetectionFor'));
  assert.ok(detection.indexOf('const date = metadata?.date') < detection.indexOf('parseRacesDetailed'),
    'the cheap date check must come before the full bulletin parse');
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /\.race\{[^}]*contain:layout style[^}]*content-visibility:auto/);
  assert.match(html, /\.coupon,\.coupon-record,\.coupon-detail,\.kurgu-pool\{contain:layout style\}/);
  assert.match(html, /scroll-padding-top:76px/);
  assert.match(html, /\.btn:active:not\(:disabled\)\{transform:translateY\(1px\)/);
  // v320.0: legacy -webkit-overflow-scrolling ve contain:paint kaldırıldı; yatay kaydırıcı
  // dikey sayfa kaydırmasını kilitlemez (touch-action: pan-x pan-y).
  assert.doesNotMatch(html, /-webkit-overflow-scrolling:touch/);
  assert.doesNotMatch(html, /\.analysis-table-wrap\{[^}]*contain:paint/);
  assert.match(html, /\.analysis-table-wrap\{[^}]*touch-action:pan-x pan-y/);
  // Nested scrollers must not hand the scroll back to the page (that was the rubber-band feel).
  assert.match(html, /\.table-scroll\{overflow:auto;overscroll-behavior:contain/);
  // Any future scroll handler must stay passive so it cannot block the main thread mid-scroll.
  for (const match of script.matchAll(/addEventListener\(\s*["'](scroll|touchmove|wheel)["']\s*,\s*([^)]*)\)/g)) {
    assert.match(match[2], /passive:\s*true/, `${match[1]} listener must be registered with { passive: true }`);
  }
});

test('boot never waits for IndexedDB and uses a transform-only progress bar', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  assert.match(script, /state = loadLegacyState\(\);/);
  assert.match(script, /void restoreState\(\)\.then/);
  assert.doesNotMatch(script, /await Promise\.race\(\[\s*restorePromise/);
  assert.match(script, /setBootStep\("● Yerel hafıza okunuyor…", 20\)/);
  assert.match(script, /window\.__bootHandlerStart/);
  assert.match(script, /window\.__bootInertAt/);
  assert.match(html, /id="bootProgress"/);
  assert.match(html, /\.boot-progress>span\{[^}]*transform:scaleX\(var\(--boot-progress/);
  assert.match(html, /\.boot-progress\.done\{opacity:0\}/);
});

test('the intelligence layer is loaded, isolated and rendered behind a guard', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const sw = fs.readFileSync(require('node:path').join(__dirname, 'service-worker.js'), 'utf8');
  const modules = ['support', 'draw', 'start-class', 'coupling', 'bloodline', 'surprise', 'drawWeightAnalyzer', 'foreignRaceAnalyzer', 'domesticRaceAnalyzer', 'index'];
  for (const name of modules) {
    assert.match(html, new RegExp(`<script src="/lib/intelligence/${name}\\.js"></script>`), `${name}.js yüklenmeli`);
    assert.match(sw, new RegExp(`\\./lib/intelligence/${name}\\.js`), `${name}.js ön önbellekte olmalı`);
  }
  assert.doesNotMatch(html, /connections\.js/, 'kaldırılan soyadı modülü yüklenmemeli');
  assert.doesNotMatch(sw, /connections\.js/, 'kaldırılan soyadı modülü ön önbellekte olmamalı');
  assert.doesNotMatch(script, /intelligenceBulletinMarkup|Aile\/ekip bağı|Aynı soyadlı jokeyler|Kan hattı \(bültende\)/);
  assert.doesNotMatch(script, /RaceIntel\.siblings|modules\.connections/);
  assert.match(script, /markMorningLine/);
  assert.match(script, /overbetRisk/);
  assert.match(script, /Maiden satış koşusu/);
  assert.match(script, /Sahte favori \/ overbet/);
  assert.match(script, /Taze dönüş/);
  assert.match(script, /Gelişim \/ sıçrama adayı/);
  const supportAt = html.indexOf('/lib/intelligence/support.js');
  const indexAt = html.indexOf('/lib/intelligence/index.js');
  const scriptAt = html.indexOf('/script.js');
  assert.ok(supportAt > 0 && supportAt < indexAt && indexAt < scriptAt, 'modül sırası support → index → script olmalı');
  // Both render hooks are isolated: a module failure must not break scoring or the coupon screen.
  assert.match(script, /function intelligenceMarkup\(race, ranked\) \{[\s\S]*?try \{/);
  assert.match(script, /console\.error\("Race intelligence render failed:", error\)/);
  assert.match(script, /const intelligenceNote = intelligenceMarkup\(race, ranked\)/);
  assert.match(script, /hasFormColumn: \/son\\s\*6\/i\.test\(lastAnalyzedBulletin \|\| ""\)/);
  assert.match(html, /\.intel-note\{/);
  assert.match(html, /\.intel-badge\{/);
  assert.match(html, /\.intel-badge\.good\{/);
  assert.match(html, /\.intel-badge\.warn\{/);
  assert.match(html, /<script src="\/lib\/active-track\.js"><\/script>/);
  assert.match(sw, /"\.\/lib\/active-track\.js"/);
  assert.match(script, /function metadataWithActiveTrack\(text, metadata, venues\)/);
  assert.match(script, /window\.RaceActiveTrack\?\.resolve\?\.\(text, \{ venues \}\)/);
  assert.match(script, /window\.RaceForeignRace\?\.applyScratches\?\.\(parsed\.races\)/);
  assert.match(script, /window\.RaceForeignRace\?\.applyPoolAgf/);
  assert.match(script, /buildCoupon\(pool\.legs, effectiveBudget, unit, "auto", pool\.ordinal, prepared\?\.picks \? \{ picks: prepared\.picks \} : \{\}\)/);
  assert.match(script, /Kulvar \+ kilo/);
  assert.match(script, /Yabancı yarış sinyali/);
  assert.match(script, /Satış koşusu:/);
  assert.match(script, /Tek\/banko önerilmez/);
  assert.match(script, /const domestic = intel\.domestic/);
  assert.match(script, /Yerli koşu türü/);
  assert.match(script, /Yerli dinamik:/);
  assert.match(script, /Resmi eküri:/);
});

test('the edge protection layer is visible, isolated and loaded before script.js', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(__dirname, 'script.js'), 'utf8');
  const worker = fs.readFileSync(path.join(__dirname, 'service-worker.js'), 'utf8');
  assert.match(html, /<script src="\/lib\/race-edge-protection\.js"><\/script>/);
  assert.ok(html.indexOf('/lib/race-edge-protection.js') < html.indexOf('/script.js'), 'modül script.js\'ten önce yüklenmeli');
  assert.match(worker, /"\.\/lib\/race-edge-protection\.js"/);
  assert.match(html, /\.edge-protection\{/);
  assert.match(html, /\.edge-protection-badge\{/);
  assert.match(script, /const edgeProtectedRanked = window\.RaceFeatureFlags && window\.RaceFeatureFlags\.isEnabled\("raceEdgeProtection"\) === false/);
  assert.match(script, /window\.RaceErrorBoundary\?\.guard\("raceEdgeProtection", \(\) => window\.RaceEdgeProtection\?\.protectRanking/);
  assert.match(script, /window\.RaceErrorBoundary\?\.guard\("raceEdgeProtectionLeg", \(\) => window\.RaceEdgeProtection\?\.protectLeg/);
  assert.match(script, /window\.RaceErrorBoundary\?\.guard\("raceEdgeProtectionPicks", \(\) => window\.RaceEdgeProtection\.applyToPicks/);
  assert.match(script, /const edgeProtectionNote = edgeProtectionMarkup\(ranked\)/);
  assert.match(script, /\$\{edgeProtectionNote\}/);
  assert.match(script, /\$\{edgeProtectionBadge\(horse\)\}/);
});

test('the coupon card shows the budget usage ratio and the version badge matches the cache', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const script = fs.readFileSync(path.join(__dirname, 'script.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const worker = fs.readFileSync(path.join(__dirname, 'service-worker.js'), 'utf8');
  // v290: bütçe kullanım oranı kupon kartında net gösterilir; v293 veri eksik modu rozetleri ekler; v300 sürümü.
  assert.match(script, /bütçenin %\$\{Math\.round\(\(coupon\.total \/ coupon\.budget\) \* 100\)\}'i/);
  assert.match(script, /const budgetUsage = coupon\.budget > 0/);
  const cacheName = (worker.match(/const CACHE_NAME = "([^"]+)"/) || [])[1];
  const buildVersion = String(cacheName || '').replace('race-analysis-shell-', '');
  assert.ok(buildVersion, 'the service worker must declare a cache name');
  assert.match(worker, new RegExp(cacheName));
  assert.match(html, new RegExp(`Sürüm ${buildVersion}`));
});

test('the service worker removes older shell caches after the new cache is complete', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const worker = fs.readFileSync(path.join(__dirname, 'service-worker.js'), 'utf8');
  assert.match(worker, /const complete = \(await current\.keys\(\)\)\.length >= APP_FILES\.length/);
  assert.match(worker, /key\.startsWith\("race-analysis-shell-"\)/);
  assert.match(worker, /caches\.delete\(key\)/);
  assert.match(worker, /self\.clients\.claim\(\)/);
});

test('the coupon card reports the unused budget and the opt-in full-fill toggle exists', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const script = fs.readFileSync(path.join(__dirname, 'script.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  // P0-1: şeffaflık satırı "Kullanılmayan: X TL · bir sonraki adım Y TL (N. ayak a→b)".
  assert.match(script, /Kullanılmayan: \$\{unused\.toFixed\(2\)\} TL · bir sonraki adım \$\{next\.cost\.toFixed\(2\)\} TL \(\$\{next\.leg\}\. ayak \$\{next\.from\}→\$\{next\.to\}\)/);
  assert.match(script, /const budgetFillMarkup = budgetFillNote/);
  assert.match(script, /\$\{budgetFillMarkup\}/);
  assert.match(script, /unusedBudget: Number\.isFinite\(plan\.unusedBudget\) \? plan\.unusedBudget : null, nextStep: plan\.nextStep \|\| null, fullFill: Boolean\(plan\.fullFill\)/);
  // P0-1: opt-in anahtar (varsayılan KAPALI) ve planOptions'a taşınması.
  assert.match(html, /id="fullFillToggle" type="checkbox"/);
  assert.match(html, /Bütçeyi tam doldur \(maksimum kapsam\)/);
  assert.match(script, /const fullFill = document\.getElementById\("fullFillToggle"\)\?\.checked === true/);
  // v309 dolguyu devralır: anahtar v300 fillAllocate yerine DP hedefini sıkılaştırır.
  assert.match(script, /const v309Filling = activeEngineMode\(\) === "v309" && Boolean\(window\.RaceV309\?\.fillBudget\)/);
  assert.match(script, /const planOptions = \{ smallSix: smallSixMode, surpriseCount, fullFill: v309Filling \? false : fullFill \};/);
  assert.match(script, /\$\("fullFillToggle"\)\?\.addEventListener\("change", refreshKurgu\)/);
  // Varsayılan koruma notu hâlâ yazılı (KURAL A kapanmıyor).
  assert.match(html, /KURAL A/);
});

test('v302: single-box stacked workout entry, live status strip and unlimited bulletin textarea', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(__dirname, 'script.js'), 'utf8');
  const worker = fs.readFileSync(path.join(__dirname, 'service-worker.js'), 'utf8');
  // Tek ekran: bülten kartında TEK metin kutusu var; idman için ikinci büyük kutu YOK.
  const bulletinCard = html.match(/<div class="card bulletin-card">[\s\S]*?<\/section>/)?.[0] || '';
  assert.equal((bulletinCard.match(/<textarea/g) || []).length, 1, 'the bulletin card must keep a single textarea');
  // Karakter sınırı yok (limitsiz; 500.000 karakterlik iki bülten kırpılmaz).
  assert.doesNotMatch(bulletinCard, /<textarea[^>]*maxlength=/, 'the bulletin textarea must not truncate input');
  assert.match(html, /id="bultenDogrulamaSeridi"[^>]*class="bulletin-status-strip"[^>]*role="status"/);
  // v302: ayrı "+ İdman Yapıştır" butonu YOK; kullanıcı tek kutuya altlı-üstlü yapıştırır.
  assert.doesNotMatch(html, /pasteWorkoutButton/);
  assert.doesNotMatch(html, /\+ İdman Yapıştır/);
  assert.doesNotMatch(script, /pasteWorkoutButton/);
  // Canlı doğrulama şeridi: koşu/at sayısı, idman eşleşmesi ve yarım kopyalama uyarısı.
  assert.match(script, /function updateBulletinStatusStrip/);
  assert.match(script, /function scheduleBulletinStatus/);
  // v331: şerit + hipodrom + taslak aynı 300 ms kuyruğunda birleşti (tuş başına ayrıştırma yok).
  assert.match(script, /scheduleBulletinWork\(300\)/);
  assert.match(script, /Bülten: \$\{inspection\.raceCount\} Koşu \(\$\{inspection\.horseCount\} At\)/);
  assert.match(script, /İdman: \$\{workout\.races\}\/\$\{workout\.totalRaces\} koşu · \$\{workout\.horses\} at eşleşti/);
  assert.match(script, /inspection\.truncations/);
  assert.match(script, /inspection\.workoutMissing/);
  // Yeni modüller yüklenir ve ön önbelleğe alınır (index sırası script.js'ten önce).
  for (const file of ['lib/workout-bulletin.js', 'lib/distance-time-estimate.js', 'lib/bulletin-status.js', 'lib/race-commentary.js']) {
    assert.ok(html.indexOf(`<script src="/${file}">`) > -1 && html.indexOf(`<script src="/${file}">`) < html.indexOf('<script src="/script.js"'), `${file} must load before script.js`);
    assert.ok(worker.includes(`./${file}`), `${file} must be precached`);
  }
});

test('v303: deterministic race commentary is wired into analysis and coupon cards', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(__dirname, 'script.js'), 'utf8');
  const worker = fs.readFileSync(path.join(__dirname, 'service-worker.js'), 'utf8');
  const module = fs.readFileSync(path.join(__dirname, 'lib/race-commentary.js'), 'utf8');
  // Modül script.js'ten önce yüklenir ve ön önbelleğe alınır.
  assert.ok(html.indexOf('<script src="/lib/race-commentary.js">') > -1 && html.indexOf('<script src="/lib/race-commentary.js">') < html.indexOf('<script src="/script.js"'), 'race-commentary must load before script.js');
  assert.ok(worker.includes('./lib/race-commentary.js'));
  // Koşu ve kupon yorumu görüntü katmanıdır; deterministik ve ağsızdır.
  assert.match(module, /const VERSION = 'v306\.0'/);
  assert.match(module, /function raceSummary/);
  assert.match(module, /function couponCommentary/);
  assert.doesNotMatch(module, /Math\.random|fetch\(|https?:\/\//);
  assert.match(script, /function raceCommentaryMarkup/);
  assert.match(script, /function couponCommentaryMarkup/);
  assert.match(script, /window\.RaceCommentary\?\.raceSummary\?\./);
  assert.match(script, /window\.RaceCommentary\?\.couponCommentary\?\./);
  assert.match(script, /const commentaryNote = raceCommentaryMarkup\(race, ranked\)/);
  assert.match(script, /\$\{commentaryNote\}/);
  assert.match(script, /formatCoupon\(coupon, title, pool\.legs\)/);
  assert.match(script, /data-copy-commentary/);
  assert.match(script, /Yorumlu Kopyala/);
  assert.match(script, /commentaryTexts\.get/);
  // Mobil uyumlu görünüm ve açılır panel sınıfları.
  assert.match(html, /\.race-commentary/);
  assert.match(html, /\.coupon-commentary/);
  assert.match(html, /\.commentary-horse/);
});

test('v303 final: analysis starts without waiting for the archive and caps banko legs at two', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const script = fs.readFileSync(path.join(__dirname, 'script.js'), 'utf8');
  const bankoCap = fs.readFileSync(path.join(__dirname, 'lib/banko-cap.js'), 'utf8');
  const commentary = fs.readFileSync(path.join(__dirname, 'lib/race-commentary.js'), 'utf8');
  assert.match(bankoCap, /const MAX_BANKO_LEGS = 2/);
  assert.match(bankoCap, /slice\(0, MAX_BANKO_LEGS\)/);
  assert.match(script, /window\.RaceBankoCap\.cap\(picks\)/);
  assert.match(script, /Arşiv arka planda hazırlanacak; analiz başlıyor/);
  assert.doesNotMatch(script, /archiveTimedOut|Geçmiş analiz verisi hazırlanıyor/);
  assert.match(script, /if \(!workoutText\) \{\s*await enrichWithWorkouts/);
  assert.match(script, /raceSummary\?\.\(race, ranked, \{ foreign, venue: lastCommentaryVenue \}\)/);
  assert.match(script, /couponCommentary\?\.\(coupon, commentaryRaces, \{ foreign, venue: lastCommentaryVenue \}\)/);
  assert.match(commentary, /function raceTimeOf/);
  assert.match(commentary, /Yabancı bültede idman\/HP yoksa uydurma yok/);
});

test('v301: workout and missing-time layers are additive and never bypass the guards', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const script = fs.readFileSync(path.join(__dirname, 'script.js'), 'utf8');
  // İdman katmanı v290'dan SONRA, kupon/eküri yolundan ÖNCE çalışır ve hata sınırıyla sarılır.
  assert.match(script, /const workoutRanked = window\.RaceFeatureFlags\?\.isEnabled\?\.\("workoutBoost"\) === false/);
  assert.match(script, /guard\("workoutBoost", \(\) => window\.RaceWorkoutBulletin\?\.protectRanking/);
  assert.match(script, /guard\("missingTimeEstimate", \(\) => window\.RaceDistanceEstimate\?\.protectRanking/);
  // v307: yan sinyal tavanı (capSideSignals) idman/tahmin katmanlarından SONRA uygulanır ve
  // gösterim sırası bu çıktıdan üretilir.
  assert.match(script, /const cappedRanked = window\.RaceEdgeProtection\?\.capSideSignals/);
  assert.match(script, /const engineRanked = applyV309Stage\(race, cappedRanked\)/);
  assert.match(script, /const displayRanked = engineRanked;/);
  // Yapıştırılan idman ayrıştırmadan önce ayrılır; parser idman satırlarını at saymaz.
  assert.match(script, /omniSplitFor\(bulletinRawInput\)/);
  assert.match(script, /const parsed = parseRaces\(bulletinText, \{ venue, alreadySplit: true \}\)/);
  assert.match(script, /window\.RaceWorkoutBulletin\?\.attachToRaces\(parsed\.races, workoutText/);
  assert.match(script, /window\.RaceDistanceEstimate\?\.attachToRaces\(parsed\.races/);
  assert.match(script, /findHorseStarts\?\.\(raceContextArchive, name, couponDate\)/);
  // Rozetler yalnız gösterim; puan zaten v301 katmanında.
  assert.match(script, /function v301Badge\(horse\)/);
  assert.match(script, /\$\{v301Badge\(horse\)\}/);
});

test('v301: partial 1–5 race mode is reported instead of a coupon error', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const script = fs.readFileSync(path.join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /const parsedRaceCount = Array\.isArray\(lastParsedRaces\) \? lastParsedRaces\.length : 0/);
  assert.match(script, /if \(parsedRaceCount > 0 && parsedRaceCount <= 5\)/);
  assert.match(script, /Kısmi Program Modu \(\$\{parsedRaceCount\} Koşu Analiz Edildi\)/);
  assert.match(script, /class="kurgu-pool partial-mode"/);
  // 6+ koşuda normal Altılı motoru çalışmaya devam eder (erken dönüş yalnız 1–5 için).
  assert.match(script, /const recommendation = kurguRecommendation\(context, unit\)/);
});
