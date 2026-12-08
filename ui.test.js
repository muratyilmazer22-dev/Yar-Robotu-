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
  assert.match(html, /id="recalculateCouponButton"/);
  assert.doesNotMatch(html, /id="couponModeInput"/);
  assert.doesNotMatch(html, /Dengeli · 4\/6 istikrar/);
  assert.match(html, /id="couponModeNote"/);
  assert.match(html, /Kupon modu otomatik seçilir/);
  assert.match(html, /id="tab-kurgu"/);
  assert.match(html, /id="panel-kurgu"/);
  assert.match(html, /id="budgetLadderArea"/);
  assert.match(html, /id="budgetLadderButton"/);
  assert.match(html, /id="backtestScope"/);
  const kurguPanel = html.match(/<section class="panel" id="panel-kurgu"[\s\S]*?<\/section>/)?.[0] || '';
  assert.match(kurguPanel, /id="kuponAlani"/);
  assert.match(kurguPanel, /id="butceInput"/);
  assert.match(kurguPanel, /id="budgetLadderInput"/);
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
  assert.match(script, /parseBulletinVenues/);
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
  assert.match(script, /Zincir bağlantı · ortak ayak uyarısı/);
  assert.match(script, /getPoolOverlaps/);
  assert.match(script, /analyzeSharedLegs/);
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

test('the budget ladder stays visible while an analysis is in flight', () => {
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');

  assert.match(script, /if \(analysisInProgress\) \{\s*showMessage\(status, "Analiz sürüyor; bittiğinde kurgular hazırlanacak\./);
  assert.match(script, /Analiz sürüyor; bittiğinde Kurgu sekmesinde hazırlanacak\./);
  assert.match(script, /Analiz henüz tamamlanmadı; kupon için birkaç saniye sonra tekrar deneyin\./);
});

test('the simplified UI keeps the budget on Bülten and one robot coupon on Kurgu', () => {
  const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(require('node:path').join(__dirname, 'script.js'), 'utf8');

  // Budget is restored on the Bülten tab and mirrored with the Kurgu budget field.
  const bultenPanel = html.match(/<section class="panel active" id="panel-bulten"[\s\S]*?<\/section>/)?.[0] || '';
  assert.match(bultenPanel, /id="bulletinBudgetInput"/);
  assert.match(script, /function syncBudgetMirror/);
  assert.match(script, /\["butceInput", "bulletinBudgetInput"\]/);

  // The Analiz tab is scoring only: the horse-memory query is gone.
  const analizPanel = html.slice(html.indexOf('id="panel-analiz"'), html.indexOf('id="panel-kurgu"'));
  assert.doesNotMatch(analizPanel, /horseMemoryQueryForm|Safkan hafıza sorgusu/);
  assert.doesNotMatch(script, /renderHorseMemoryQuery|horseMemoryQueryForm/);
  assert.match(analizPanel, /id="kosuSonucAlani"/);

  // Kurgu names a single final robot coupon and keeps the compact budget plan.
  assert.match(html, /id="robotCouponCard"/);
  assert.match(html, /id="robotCouponArea"/);
  assert.match(html, /Yarış Robotu nihai önerisi/);
  assert.match(script, /function coverageRecommendation/);
  assert.match(script, /function robotRecommendationMarkup/);
  assert.match(script, /function renderRobotCoupon/);
  assert.match(script, /en az 2 at/);
  assert.match(script, /3\. at, 4\. attan daha yüksek kapsam artışı verir/);
  assert.match(script, /data-robot-budget="\$\{budget\}">Robot kuponunu aç/);
  assert.match(script, /data-user-budget="1">Kendi bütçemle aç/);
  assert.match(script, /data-budget="\$\{budget\}">Bu bütçeyi kullan/);
  assert.match(script, /function generateCouponSuggestions\(options = \{\}\)/);
  assert.match(script, /source === "robot"/);
  assert.match(script, /budget-plan-row/);
  assert.match(script, /budget-plan-badge/);
  // A 1.00 TL foreign column must fit the requested 64 columns into 64 TL.
  assert.match(script, /foreign/);
});
