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
  assert.match(script, /insertAdjacentHTML\("beforeend", buildRaceMarkup/);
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
  assert.match(script, /consensusRankingMarkup/);
  assert.match(script, /Değer \/ konsensüs sıralaması/);
  assert.match(script, /Uyum profili/);
  assert.match(script, /function distanceDosageMarkup/);
  assert.match(script, /Mesafe \/ dozaj analizi/);
  assert.match(script, /Dosaj mesafe/);
  assert.match(script, /Geçmiş mesafe/);
  assert.match(script, /Aşırı stayer profili/);
  assert.match(script, /DI\/CD hesaplanamadı/);
  assert.match(html, /pedigree-dosage\.js/);
  assert.match(html, /lib\/consensus\.js/);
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
  assert.match(html, /Kupon modu otomatik seçilir/);
  assert.match(html, /id="tab-kurgu"/);
  assert.match(html, /id="panel-kurgu"/);
  assert.match(html, /id="backtestScope"/);
  const kurguPanel = html.match(/<section class="panel" id="panel-kurgu"[\s\S]*?<\/section>/)?.[0] || '';
  assert.match(kurguPanel, /id="kurguCoupons"/);
  assert.doesNotMatch(kurguPanel, /id="butceInput"/);
  assert.doesNotMatch(kurguPanel, /id="budgetLadderInput"/);
  assert.match(html, /id="kuponAlani"/);
  assert.match(html, /6\/6 avcısı/);
  assert.match(script, /window\.RacePipeline\.planCoupon/);
  assert.match(pipelineSource, /getSixHunterPlan/);
  assert.match(pipelineSource, /6\/6 avcısı planı uygulanamadı; dengeli plana geçildi/);
  assert.match(script, /bütçe tam kapsamı karşılamadığında kapsam daraltılır/);
  assert.match(pipelineSource, /selectCouponMode/);
  assert.match(script, /modeReason/);
  assert.match(script, /sixLegPlanEvaluation/);
  assert.match(script, /escapeHtml\(horse\.last6 \|\| "—"\)/);
  assert.doesNotMatch(script, /\$\{horse\.last6 \|\| "—"\}/);
  assert.match(script, /createRecoveryFetch\(\{ timeoutMs: 125000, maxRetries: 0 \}\)\(`\/api\/backtest/);
  assert.match(script, /6\/6 avcısı · bütçeli geçmiş test/);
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
  assert.match(script, /new Event\("input", \{ bubbles: true \}\)/);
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
  assert.match(script, /syncVenueFromBulletin\(savedProgramDraft\.text \|\| ""\)/);
  assert.match(script, /venueDetectTimer/);
  assert.match(script, /singleRecommendationsMarkup/);
  assert.match(script, /Tek önerileri · Tek güven skoru/);
  assert.match(script, /recommendedUnitPrice/);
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
  assert.match(html, /content-visibility:auto/);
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

test('branch pushes are tested, merged to main, and can trigger Vercel production', () => {
  const workflow = fs.readFileSync(require('node:path').join(__dirname, '.github/workflows/auto-deploy.yml'), 'utf8');

  assert.match(workflow, /branches-ignore:\s*\n\s*- main/);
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

  assert.match(script, /function renderKurguCoupons\(\) \{\s*const target = \$\("kurguCoupons"\);\s*if \(!target\) return;\s*if \(!lastAnalyzedBulletin\) \{/);
  assert.match(script, /if \(!lastAnalysis\.length\) \{\s*target\.innerHTML = `<p class="muted">Bültendeki koşuların tamamı koşulmuş ya da açık koşu bulunamadı/);
  assert.match(script, /async function openFullCoupon\(poolKey, source\) \{[\s\S]*?if \(!lastAnalyzedBulletin \|\| !lastAnalysis\.length\) \{/);
  assert.match(script, /const refreshKurgu = \(\) => \{\s*if \(!lastAnalyzedBulletin \|\| !lastAnalysis\.length\) return;/);
  assert.match(script, /const tryAutoAnalyze = \(\) => \{/);
  assert.match(script, /addEventListener\("paste", \(\) => \{[\s\S]*?setTimeout\(tryAutoAnalyze, 600\)/);
  assert.match(script, /tryAutoAnalyze[\s\S]*?void analyze\(\)/);
  // A completed analysis always lands on Kurgu; the score table is a manual check.
  assert.match(script, /setTab\("kurgu"\);\s*\}\s*\n\nfunction softmaxScores/);
  assert.doesNotMatch(script, /setTab\(couponReady \?/);
  assert.match(script, /clearButton[\s\S]*?invalidateAnalyzedCoupon\(\)/);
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
  assert.match(script, /async function openFullCoupon/);
  assert.match(script, /Benim bütçem/);
  assert.match(script, /Yarış Robotu önerisi/);
  assert.match(script, /data-coupon-pool="\$\{poolKey\}" data-coupon-source="\$\{source\}"/);
  assert.match(script, /Tam kuponu aç/);
  assert.doesNotMatch(script, /data-robot-budget|data-user-budget|budget-plan-row|budgetLadder|robotCouponArea/);
  // A 1.00 TL foreign column must fit the requested 64 columns into 64 TL.
  assert.match(script, /foreign/);
  // The robot recommendation must never exceed the budget the user typed: when its natural plan
  // costs more, it is capped to the user budget so the planner returns a within-budget coupon.
  assert.match(script, /const robotBudget = Number\(userBudget\) > 0[\s\S]*Math\.min\(naturalRobotBudget, roundBudget\(userBudget\)\)/);
  assert.match(script, /robotCapped: robotBudget < naturalRobotBudget/);
  assert.match(script, /kurguRecommendation\(context, unit, hasUserBudget \? userBudget : 0\)/);
});

test('a zero or negative user budget asks for a budget instead of building an unlimited coupon', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  // The planner reads budget 0 as "no limit" and would print a full-coverage coupon labelled
  // "0.00 TL"; the UI must require a positive amount and fall back to the "enter a budget" hint.
  assert.match(script, /const hasUserBudget = userBudget !== null && userBudget > 0;/);
  assert.match(script, /if \(budget === null \|\| budget <= 0\) \{ showMessage\(status, "Bülten sekmesinde kupon bütçesi girin\."/);
  assert.doesNotMatch(script, /hasUserBudget = userBudget !== null && userBudget >= 0/);
  assert.doesNotMatch(script, /budget === null \|\| budget < 0/);
});


test('the coupon card shows the payout range and the model inventory states its coverage', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /function couponPayoutLabel\(coupon\)/);
  assert.match(script, /coupon\?\.payoutRange/);
  assert.match(script, /tutarsa tahmini ikramiye/);
  assert.match(script, /couponPayoutLabel\(coupon\)/);
  assert.match(script, /bu bültende \$\{filled\.size\}\/\$\{features\.length\} ölçüt dolu/);
  assert.match(script, /function featureCoverageOf\(races\)/);
});

test('the model inventory reads the scored features, not the raw parsed horses', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const body = script.match(/function featureCoverageOf\(races\) \{([\s\S]*?)\n\}/)?.[1] || '';
  // Parsed horses carry no `features`; reading them reported "0/22 ölçüt dolu" while the
  // bulletin preview showed HP, form and AGF.
  assert.match(body, /scoreRace\(race, \{ snapshot: analysisSnapshot \}\)/);
  assert.match(body, /scored\.length \? scored :/);
});

test('the coupon payout line says when even the best case pays less than the cost', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  // `low` is the most popular pick winning every leg; below the coupon's own cost a 6/6 loses money.
  assert.match(script, /const payout = `tutarsa tahmini ikramiye/);
  assert.match(script, /low < total \? `\$\{payout\} · en iyi durumda bile maliyetin altında` : payout/);
});

test('the coupon card states the long-run expected return of its cost', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /function couponReturnLabel\(coupon\)/);
  assert.match(script, /window\.CouponOptimizer\?\.STAKE_TAKEOUT/);
  assert.match(script, /uzun vadeli beklenen getiri/);
  assert.match(script, /couponReturnLabel\(coupon\)/);
});

test('the coupon card names the source of its 6/6 estimate', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /function couponProbabilityLabel\(coupon, value\)/);
  assert.match(script, /marketBased \? "piyasa bazlı" : "model kapsamına göre"/);
  assert.match(script, /coverages\.every\(\(entry\) => Number\.isFinite\(entry\) && entry > 0\)/);
  assert.doesNotMatch(script, /`tahmini 6\/6 %\$\{\(probability \* 100\)\.toFixed\(2\)\}`/);
});

test('the coupon card states what full coverage would cost', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(script, /function couponCoverageGapLabel\(coupon\)/);
  assert.match(script, /Tam kapsam \(her ayakta \$\{target\} at\)/);
  assert.match(script, /window\.CouponOptimizer\?\.coverageCost\?\.\(coupon, target, total \/ columns\)/);
  assert.match(script, /couponCoverageGapLabel\(coupon\)/);
});

test('the coupon card states whether the market is concentrated or diffuse', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  assert.match(script, /function couponPoolConfidenceLabel\(coupon\)/);
  assert.match(script, /window\.RacePoolConfidence\?\.label\?\.\(legs, coupon\?\.total\)/);
  assert.match(script, /couponPoolConfidenceLabel\(coupon\)/);
  assert.match(script, /class="coupon-choice-confidence"/);
  assert.match(html, /<script src="\/lib\/pool-confidence\.js"><\/script>[\s\S]*<script src="\/script\.js"/, 'modül script.js\'ten önce yüklenmeli');
  assert.match(html, /\.coupon-choice-confidence\{/);
});

test('the archive and learning panels never open with a loading label that cannot resolve', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  // Both panels are filled only when an analysis or a manual sync runs, so the opening text must
  // say when they load instead of "yükleniyor…" (which stayed on screen forever on a fresh page).
  assert.match(html, /id="cloudMemoryArea"[^>]*>Neon kalıcı hafızası, ilk analiz başladığında/);
  assert.match(html, /id="modelLearningStatus"[^>]*>Ortak model öğrenme durumu, arşiv eşitlendiğinde okunur\./);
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

test('the list-order toggle is wired to the coupon builder', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(html, /id="listOrderToggle" type="checkbox"/);
  assert.match(script, /getElementById\("listOrderToggle"\)\?\.checked !== false/);
  assert.match(script, /listFirst/);
  assert.match(script, /Liste sırası:/);
  assert.match(script, /\$\("listOrderToggle"\)\?\.addEventListener\("change", refreshKurgu\)/);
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

test('the break-mode toggle feeds the coupon planner and the card states the compass rule', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(html, /id="breakModeToggle"[^>]*checked/);
  assert.match(script, /breakModeToggle/);
  assert.match(script, /breakMode\s*\}/);
  assert.match(script, /Kırılma kurgusu/);
  assert.match(script, /Formüller pusula/);
});

test('formula lab is present and runs on the parsed bulletin', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(html, /id="formulaLab"/);
  assert.match(html, /lib\/formula-lab\.js/);
  assert.match(script, /function renderFormulaLab/);
  assert.match(script, /FormulaLab\.benter/);
  assert.match(script, /formulaLabRun/);
});

test('formula lab exposes custom weights and the Harville top-2 column', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  assert.match(html, /id="formulaRatingWeight"/);
  assert.match(html, /id="formulaFormWeight"/);
  assert.match(html, /id="formulaMarketWeight"/);
  assert.match(script, /RaceScoring\?\.weightedFeatureScore/);
  assert.match(script, /RaceHarville\?\.secondPlace/);
  assert.match(script, /İlk-2 %/);
});

test('the formula lab follows the pasted bulletin and tracks its own record', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');
  const analysisBody = script.slice(script.indexOf('async function renderAnalysis'), script.indexOf('function couponLegsForRaces'));

  assert.match(html, /id="formulaLabRecord"/);
  assert.match(analysisBody, /renderFormulaLab\(\)/);
  assert.match(script, /document\.querySelectorAll\("#formulaLab input"\)/);
  assert.match(script, /formulaLabRuns: Array\.isArray/);
  assert.match(script, /function recordFormulaLabRaces/);
  assert.match(script, /if \(existing\?\.evaluated\) continue;/);
  assert.match(script, /function evaluateFormulaLabRun/);
  assert.match(script, /evaluateFormulaLabRun\(resultDate, resolvedCity, race\.no, winner\)/);
  assert.match(script, /FormulaLab\.summarizeRuns/);
  assert.match(script, /function formulaLabNumber/);
  assert.match(script, /beta: formulaLabNumber\("formulaBenterBeta", 0\.9\)/);
  assert.match(script, /AGF\/oran yok; Benter sütunu özel modele eşitlenir/);
  const invalidate = script.slice(script.indexOf('const invalidateAnalyzedCoupon'), script.indexOf('$("hamBultenInput")?.addEventListener("input", invalidateAnalyzedCoupon)'));
  assert.match(invalidate, /lastAnalysis = \[\];/);
  assert.match(invalidate, /renderFormulaLab\(\);/);
  assert.match(invalidate, /bultenOnizleme"\)\?\.replaceChildren/);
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
  assert.match(script, /const status = \$?\("archiveStatus"\)/);
  // Startup can never leave the shell inert.
  assert.match(script, /removeAttribute\("inert"\), 4000\)/);
  // The system specification is visible in the analysis tab.
  assert.match(html, /id="systemSpec"/);
  assert.match(html, /Sistem şartnamesi/);
  assert.match(html, /lib\/system-spec\.js/);
  assert.match(script, /renderSystemSpecStatus\(\);/);
  assert.match(script, /createRecoveryFetch\(\{ maxRetries: 0 \}\)\("\/api\/model-memory"/);
  assert.match(script, /createRecoveryFetch\(\{ maxRetries: 0 \}\)\("\/api\/race-history\?scope=foreign&summary=1"/);
  assert.match(script, /for \(let index = 0; index < usableArchive\.length; index \+= 40\)/);
  assert.match(script, /setTimeout\(resolve, 0\)/);
  assert.match(script, /requestHistoricalArchiveSync\(\{ force: archiveSyncAttempted, deferOutcomes: true \}\)/);
  assert.match(script, /async function projectArchiveOutcomes/);
  assert.match(script, /scheduleArchiveProjection\(projectionContext, true\)/);
  assert.match(script, /benter: blended\[index\] \* 100/);
  assert.match(script, /RaceProbabilityCalibration\?\.calibrate\?\.\(model\)/);
  assert.match(script, /tarih\/hipodrom okunamadığı için koşular izlemeye alınamadı/);
});
