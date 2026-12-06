# Yarış Robotu — working notes

## Stack and commands
- Node 22, vanilla JS UMD modules, Vercel serverless API, PostgreSQL/Neon, Firebase.
- Local dev: `vercel dev --listen 8080`.
- Tests: `npm test` (Node test runner; 466 tests at v108).
- Production: https://yaris-robotu.vercel.app
- Sandbox: https://work-1-ibjhdsybqhjloinq.prod-runtime.all-hands.dev/

## Current state (v108)
- Cache: `race-analysis-shell-v108`.
- v108 removes the class of regressions where the same idea had two implementations and only one was live. Contracts are now pinned by `lib/model-contracts.test.js` (466 tests total).
- **One weight set.** `BULLETIN_WEIGHTS` is deleted; it was unreachable because every caller passed explicit weights. `BASE_WEIGHTS` is derived from readable `BASE_WEIGHT_POINTS` and normalized to sum 1, so a published weight is the real share of the score. Relative ratios are unchanged, so scores and probabilities are numerically identical.
- **One probability definition for metrics.** `brierScore`/`fitModelWeights` validation now scores with `theoreticalWinProbabilities` (the live model), not softmax. Softmax remains only the smooth gradient surrogate. Predictions now store `marketAgreement`/`marketConflict` so stored outcomes can be re-ranked exactly, and `rankForWeights` uses `weightedFeatureScore` instead of a plain weighted average.
- **Difficulty classes are readable on the calibrated scale.** Probabilities are shrunk toward uniform (0.75), so in an 8+ runner field the leader tops out near 0.34 and entropy stays above 0.9; the old thresholds (`entropy >= 0.86`, `leaderShare >= 0.52`) made `easy`, `hard` and `trap` unreachable for big fields and labelled every leg chaos. Difficulty is now `chaos` when three picks cover less than half the win mass (or independent coverage < 25), otherwise `trap` by score shape, `easy` at leader ≥ 0.34 with a 0.08 gap and coverage ≥ 55, else `hard`.
- **Chaos is a target, not a floor.** The balanced plan no longer forces 3 picks on a chaos leg; the DP bonus still prefers 3. `budgetCoverageLimited` now means a leg fell below the safe floor (2 picks, or 1 on a validated single) and a forced single was needed; `budgetNarrowed` still means "not the whole field". `selectCouponMode` refuses `sixHunter` when its structural floor (3 on chaos legs) does not fit the budget. On the production archive at 150/300/600 TL this yields 96/216/432-column plans with no false "coverage limited" flag; 1200 TL selects the hunter at 729 columns.
- **The daily cron cannot starve its own last step.** `/api/model-refresh` accepts `?step=all|prepare|sync|repair|refresh`, returns per-step timings and the failure code, and `vercel.json` runs `/api/cron-prepare` (sync+repair) at 19:40 UTC and `/api/cron-refresh` (refresh) at 20:10 UTC via rewrites. Sync diagnostics include `from`, `to`, `fetchedCompleteRaces`, `writtenRaces`, `warningCount`.
- **Walk-forward comparisons share one sample.** `byModelComparable`, `comparableRaces` and `plackettLuceRankingComparable` restrict every model to races where AGF exists; the UI reports that common sample first and states the full-sample size separately.
- **Service worker cache version is a deploy step.** The worker is cache-first, so `CACHE_NAME` must be bumped for a release to reach clients; a stale version silently serves the previous `script.js`.

## Current state (v107)
- Cache: `race-analysis-shell-v107`.
- v107 adds `marketResidual` to `lib/advanced-model-evaluation.js`: it anchors on normalized AGF market probabilities and adds a regularized model-logit residual, with the tilt strength selected on earlier calibration races. On the production 5-fold walk-forward (73 AGF-complete races) it selects strength 0 in all five folds, so it matches pure market at top-1 37.0%, Brier 0.796, log-loss 1.900; it is **not promoted** and live weights are unchanged. The walk-forward UI shows it as “Piyasa + model artığı (deneme)”.
- `jockeyVenueFit` now uses field-relative performance (`expected mid-field rank - actual place`) instead of raw win/top-3 rate, with the same shrinkage and weight 0. On the production walk-forward it covers 26 races and scores 15.4% top-1 versus the 23.1% fixed baseline; it still does not beat the baseline and stays experimental.
- Coupon cards now run `findLongshotSingles` after allocation: a budget-limited single whose public market rank is worse than 4 triggers a hard warning that the coupon is not market-safe. The v105 market floor normally prevents this; the warning is a regression guard, not a replacement for the floor.
- TJK imports normalize `countryCode`/`surface` before `partitionRecordsForUpsert`, so new archive rows stay canonical.

## Current state (v106)
- Cache: `race-analysis-shell-v106`.
- v106 implements the two diagnostic follow-ups. **Real fixes:** (1) `lib/archive-normalization.js` normalizes archive metadata: Turkish courses with missing/`?` `countryCode` become `TR`/`Türkiye`, and `kum`/`sentetik`/`cim` surface casing becomes `Kum`/`Sentetik`/`Çim`; `/api/race-history` and `/api/backtest` apply it on read, and `import-tjk-history.js` applies it to new TJK records before `partitionRecordsForUpsert`, so older 2026-11-13→23 rows no longer look foreign or split the surface report and future imports stay canonical. (2) Result tracking now shows a winner-vs-model-top-pick feature comparison (`lib/result-evidence.js` → `comparePredictionFeatures`), naming the signals that favoured the winner and those that favoured the model leader. (3) Coupon cards state that 6/6 is low-probability and 5/6 or 4/6 is the realistic target at a tight budget. **Experiments (not live weights):** `lib/advanced-model-evaluation.js` evaluates an `EXPERIMENTAL_MARKET_HEAVY_WEIGHTS` set (market 37.3%, rating 13.7%, form 9.8%) in walk-forward only; on the production archive it gives top-1 32.9%, Brier 0.817, log-loss 2.042 vs fixed 28.9%/0.852/2.134, still behind pure market 37.0%/0.796/1.900, so it is not promoted. `lib/race-context.js` now computes `jockeyVenueFit` (smoothed jockey win/top-3 rate at the same course+surface) as a weight-0 diagnostic; on 26 eligible walk-forward races it scores 15.4% top-1, below the fixed baseline 23.1%, so it must stay at weight 0. The detailed table shows it as “Jokey × hipodrom (deneme)”; the walk-forward report labels the market-heavy model and the jockey-venue signal as experiments and marks signals that fail to beat the fixed baseline.

## Current state (v105)
- Cache: `race-analysis-shell-v105`.
- v105 makes coupon construction market-anchored while the shared model is not validated. `lib/coupon-optimizer.js` now exports `applyCouponMarketFloor`: it always puts the public AGF/odds favourite first, so a budget-limited single can never be a longshot. When `activeModel.source !== 'shared-validated'`, it also reorders each leg to a 4–6 horse public-contender shortlist before applying the model order; the model still ranks inside that shortlist, and the analysis table keeps the pure model order. `buildCoupon` passes `marketFirst` and carries the floor/shortlist flags; the coupon card shows “Piyasa öncelikli kupon” and `describeLegSelection` explains any favourite override. Evidence: the 5-fold walk-forward on 2026-12-01→05 (76 races) gives market top-1 36.99% and Brier 0.796, versus fixed/learned top-1 28.95% and Brier 0.852; the shared model failed every promotion gate. No model weights changed. The change targets the observed coupon failure mode (longshot-only legs and budget singles on low-AGF horses) without hard-coding pool-specific rules.
- v104 removes the manual `venueSelect` dropdown ("Otomatik algıla" / "Yarış yeri / hipodrom") from the coupon settings. Venue detection is fully automatic: `syncVenueFromBulletin` reads `parseBulletinMetadata` whenever the bulletin changes, shows the detected city/country in `venueNotice`, and applies the venue-specific unit-price recommendation when the user has not typed a price. `resolveVenue` reads only parsed metadata, so analysis and coupons can no longer be labelled by a stale manual choice. Ambiguous multi-venue bulletins proceed with an empty venue label and a passive warning; the user is no longer told to select a racecourse. Restored drafts keep auto pricing only when the saved unit equals the venue recommendation (`isRecommendedUnitPrice`); custom prices stay fixed. `restoreBulletinDraftInputs` re-runs `syncVenueFromBulletin` so the notice and unit price match the saved bulletin.
- v103 repairs archive numbering before upsert and in the daily `/api/model-refresh` cron: `lib/archive-repair.js` matches program runners to result runners by cleaned name, fixes shifted/duplicate/unnumbered program numbers, and leaves unresolved records out of the archive. On the 2026-12-06 archive snapshot this resolves 39 of 45 flagged races (323 → 362 analysis-eligible; 6 genuinely merged/corrupt races stay quarantined). `repair-archive.js` is a dry-run-first backfill (`npm run repair:archive`, then `--apply`). Result-only personal rows are explicitly blocked from `raceToTrainingExample`. The detailed analysis table now hides feature columns that are empty for every runner, reducing visual noise without changing scoring.
- v102 adds an oracle coverage diagnostic to `sixLegPlanEvaluation`: for each complete 6-leg pool it reports the minimum columns needed to cover every winner (`winnerRanks`, `columns`, `cost`) and how many pools fit each budget. This separates ranking/coverage ceilings from allocation misses; it does not change coupon plans or weights. The training report lists the oracle budget feasibility and a per-pool detail section for small-scenario work.
- v101 makes `/api/history/` compute the quality summary from current `raceHistory` rows instead of the stale audit table, and `/api/model-memory` now exposes `analysisEligibleRaces`, `qualityExcludedRaces`, and `qualitySummary`. The UI shows the archive as `368 kayıtlı · 323 analiz` and the model status as `323 analiz-edilebilir (368 kayıtlı, 45 kalite dışı)`. The helper caches for 60 seconds; the 45 flagged rows stay excluded from training/backtest until the re-import/repair plan is executed.
- v100 archives saved result bulletins even when no program bulletin matches. `PersonalRaceArchive.buildArchive` now creates a `resultOnly` row from the result text (names, numbers, finish positions, date, city, distance/surface when present), so horses remain trackable in future analyses and Kurgu Studio. A matched program+result row still takes precedence; result-only is a fallback, not a replacement. Result-only rows require at least two unique named runners and a winner; duplicate names or incomplete results are skipped. Kurgu Studio now falls back to the source bulletin's parsed date for the history cutoff when no saved program matches.
- v99 fixes the multi-venue block: `inferVenueFromRaceCard` now folds the race-card text before looking for the prize marker, so the real TJK `İkramiye:` (Turkish capital İ) is found and the `$`/`£`/`€`/`TL` currency narrows the venue candidates. Before this, `/ikramiye/i` never matched `İkramiye:` and a foreign card among TJK navigation tracks stayed ambiguous. Header labels (`HİPODROM`, `ŞEHİR`, `YARIŞ YERİ`, `ÜLKE`, `PİST KONFİGÜRASYONU`) are also matched through `fold`, so uppercase Turkish labels no longer leave the venue empty. If the venue is still ambiguous, analysis and coupon generation proceed with an empty venue label and a warning instead of stopping; the user is told to select the racecourse and rerun analysis for correct labels.
- Result form clearing is gated on the local device save (`persistence.localSaved`), not on cloud sync. A signed-in user whose Neon/Firebase sync fails still gets a cleared result form because the bulletin is safely archived on the device; `resultPersistenceNote` reports the pending cloud sync. The result textarea placeholder is a short instruction so a cleared form is visibly empty. A `Formu temizle` button clears the result draft and inputs without deleting archived records; it covers the deliberate keep-for-correction cases (unparsed raw archive, missing date/venue).
- v98 fixes the result-entry help example (it advertised an inline "1. Koşu — #3 AT ADI — 1." format the parser cannot read); the example is now a table the parser accepts and `ui.test.js` parses it. The coupon "Piyasa koruması" summary now says "kupona alındı" or "kapsam dışında kaldı" per leg instead of always claiming inclusion. An invalid unit price now points at the coupon settings field.
- Bulletin reader: reads race headers, horse rows, eküri notes, pool markers, and metadata; ignores betting-menu lines (GANYAN, İKİLİ, ...), prize lines, footer, and the compact `1. Koşu 09.45 2. Koşu 11.40 ...` navigation summary (that line no longer creates an empty race). A second AGF value printed on the next line is kept even when the row omits the trailing İdm cell.
- Horse numbers: always use the N column (the program/betting number). The parenthetical after the name is the start number before the race and the finish position on the results page; the newspaper lists horses by N and shows the gate in the St column. The old domestic N→parenthetical swap was removed because it turned GELİLEO (N=12) into #1 and broke coupon/result matching and eküri grouping.
- `bestTimeFit` is a new scoring feature (the newspaper's “En İyi D.” column): normalized within the race, fastest 100, slowest 0, no time null. It is wired through `analyzeBulletinRace` and `buildScoreBreakdown`, but its weight is 0 in `BASE_WEIGHTS`/`BULLETIN_WEIGHTS` until walk-forward/champion–challenger validates a positive weight. `hasCompleteWeights` now allows zero weights (a disabled feature) as long as at least one weight is positive. `lib/personal-race-archive.js` stores `bestTime`; the TJK import has no best-time column, so `bestTimeFit` coverage comes from newspaper/personal-archive rows. A horse with no time keeps `bestTimeFit: null`; the weighted score excludes the feature and renormalizes, so it is not treated as a slow horse.
- Chaos legs (`difficulty.key === 'chaos'` or leaderShare ≤ 0.22) get a 3-pick target in the flexible plan and a structural minimum of 3 in the six-hunter plan when the budget allows; a tight budget still falls back and marks `budgetCoverageLimited`.
- Coupon result sync verifies horse-name identity per race (`detectCouponNumberingMismatch`). A coupon whose stored horse number maps to a different name in the result is flagged, excluded from `evaluateSixLegCoupons`, and its `legResults` are not written. This is a general guard against bulletin/result numbering mismatches; it does not flag the 05.12.2026 Toowoomba coupon (that one was correctly the 2nd Altılı).
- `api/backtest.js` returns `sixLegPoolProxy` and `sixLegPlanEvaluation`.
- `lib/six-leg-plan-backtest.js` evaluates balanced vs `sixHunter` plans on archived 1–6 and 3–8 pools.
- Backtest client timeout is 55s; `api/backtest.js` maxDuration is 60s.
- Coupon mode is selected automatically by `selectCouponMode`; the manual selector was removed.

## Correctness fixes in v85/v86
- `getSixHunterPlan` keeps the v84 budget-limited plan, then re-runs with the protected market favorite/contender floor only when the original plan would be rejected as non-budget-limited; if the floor cannot fit, it marks `budgetCoverageLimited`.
- Both coupon plan functions reject an empty leg instead of returning an invalid 1-column plan.
- `getSixHunterPlan` short-circuits to full coverage when the budget can cover every ranked unit, avoiding a large-budget DP search.
- Regression tests cover all three cases.
- `preRaceCheckMarkup` uses `RaceParser.parseRaces` array output directly; the app-level `parseRaces` wrapper returns `{ races }`, so reading `.races` from the parser call produced an empty previous program and always warned that horse numbers/names could not be matched. v89 fixes this and adds name-based matching for renumbered runners.
- v90 prevents background memory refreshes from re-rendering stored analysis while a new analysis is running. `restoreStoredAnalysis` now returns early when `analysisInProgress`; otherwise its `renderAnalysis` incremented `analysisRenderToken` and the new run aborted before saving predictions/coupons. Restored analyses now keep `lastAnalyzedBulletin`/`lastParsedRaces`, so “Kuponu yeniden hesapla” works after a reload. Hydration uses `latestPredictionRun` instead of the full prediction history so coupon run IDs and the manual coupon date use the latest run.
- v91 sets `analysisInProgress` before the archive-sync await, so a background `saveState` during archive preparation cannot restore the old analysis and steal the render token.
- v92 recognizes Turfway Park, Charles Town, and Selangor as foreign venues; `parseBulletinMetadata` prefers an explicit Turkish racecourse over TJK navigation venues and infers the race card from prize currency/surface when the header lists many tracks. Every parsed horse now carries `trainer`; the venue selector auto-selects the detected track and warns when the user must choose. Dam country suffixes such as `(GB)` are no longer misread as the dam sire.
- The detailed analysis table escapes the raw `last6` form string, closing a stored/self-XSS sink from pasted bulletins.
- Pool start detection accepts Altılı markers and explicit start numbers, including markers in a preamble.
- Auto mode falls back to balanced if the 6/6 hunter cannot produce a valid plan.
- Budget/coverage notices no longer claim a single-at narrowing unless the plan actually uses one.

## Automatic coupon mode
- Budget below 240 columns (300 TL at 1.25 TL): balanced.
- At 240+ columns, if there are at least 2 strong favorites and 2 chaotic legs: 6/6 hunter.
- At 240+ columns, if there are at least 3 easy legs and 2 hard legs: 6/6 hunter.
- Otherwise: balanced. The selected mode and reason are shown on the coupon card.

## Audit findings (2026-12-05)
- Per-horse calibration is reasonable on 310 races: leader predicted 21.8%, observed top-1 24.8%, Brier 0.856, log-loss 2.1432.
- Walk-forward is not validated: 22 dates / 4 folds; 63 races. Market still leads: top-1 32.8%, Brier 0.833, log-loss 1.985.
- Coupon-level 6/6 estimates are conservative in the small plan backtest: at 300 TL predicted 0.894% vs observed 4% (1/25); at 1,286.25 TL predicted 2.374% vs observed 8% (2/25). Do not treat the estimate as calibrated.
- Feature coverage is thin: dosageDistanceFit, rivalFit, jockeyPairFit, speed, workoutFit, marketMovementFit are 0% in the current archive. The model is mostly rating, market, weight, jockey, form/class/rest, and pedigree.
- The second Altılı high-budget sample favors balanced 2/16 vs sixHunter 0/16; the first Altılı favors sixHunter 2/25 vs balanced 0/25. Combined 2/41 vs 2/41. Do not hard-code pool-specific mode rules on this sample.

## Calibration and model decisions
- Probability calibration uses `uniform_shrink` with shrink 0.75 for 10+ runner fields.
- v81 improved Brier (0.8737 → 0.8560) and log loss (2.2207 → 2.1432) on 310 races.
- Top-1 winner hit rate stayed 24.8%; ROI stayed negative (-21.4%). Market model still leads: top-1 32.8%, Brier 0.833, log loss 1.985.
- Walk-forward is not validated yet: 22 dates / 4 folds; requires 18 training days and 5 evidence folds.
- Do not change thresholds or weights based on a single race day. Only genuine code bugs + regression tests should ship outside the walk-forward process.

## 6/6 hunter historical evidence (2026-11-13 to 2026-12-04)
- First Altılı: 25 complete pools.
  - 80 TL: 0/25 6/6 (balanced 0/25); average 2.64 legs.
  - 120 TL: 0/25 6/6; average 2.76 legs.
  - 300 TL: 1/25 6/6; average 3.08 legs.
  - 1,286.25 TL: 2/25 6/6; average 3.72 legs.
- Second Altılı: 16 complete pools.
  - 80–300 TL: 0/16 6/6.
  - 1,286.25 TL: balanced 2/16 6/6; six hunter 0/16 6/6 but 4 5/6, average 3.69 legs.
- Conclusion: 05.12.2026 first Altılı 6/6 at 80 TL was an outlier, not a repeatable 80 TL result. The six hunter mode improves allocation/average legs at high budget but cannot overcome the model's winner-ranking bottleneck. Do not present it as a guaranteed 6/6 tool.

## 05.12.2026 coupon check (13 coupons, 840 TL staked, 0 TL returned)
- İstanbul: 4/6 (1st Altılı, lost R2/R3) and 4/6 (2nd Altılı, lost R7/R8). Payouts 728 / 48,416 TL.
- Fair Grounds 2nd Altılı: 5/6 on both plans, only R7 RAFAROO (19.45) missed. Payout 1,786 TL.
- Charles Town: 4/6 both, lost R3 (POPPY MAC) and R5 (RECURRING REVENUE). Payout 622 TL.
- Turfway 1st Altılı: 1/6 on all three plans; 2nd Altılı plans 0/4 before their unknown last two legs. No 6/6 (carryover).
- Toowoomba: the bulletin puts the 1st 6'lı at race 1 and the 2nd at race 3. The generated coupon covers races 3–8, so it is the **2nd Altılı**, not the 1st. Correct score: 2/6 on both plans (DOITLIKEMAXWELL at race 4, TWO MINDS at race 7); it lost. At 11:32 the 1st pool already contained finished race 1 (09:45), so generating only the 2nd pool was correct. There was no race-number shift; the earlier "shift" reading came from comparing the coupon to the 1st Altılı result block.
- In the pasted audit text, coupon 1 headers repeat coupon 2's Tutar/Bahis while listing one pick fewer (5 of 13). Score from the listed picks; those header totals are unreliable. The two variants differ only in the leg where the pick was dropped, so the hit counts are still exact.
- Pattern: 6 of 13 coupons reached 4/6 or better (İstanbul, Fair Grounds, Charles Town) and each lost on one or two legs to a mid/wide outsider. Turfway (1/6) and Toowoomba (2/6) failed broadly. Consistent with the winner-ranking bottleneck, not with an allocation problem.

## Next evidence step
- Wait for 23+ distinct dates / 5 folds, then rerun the same walk-forward and champion–challenger comparison.
- Build a mode-specific scorecard over a larger archive before changing defaults.

## Complexity and data-health policy (v103)
- Active scoring features: rating, form, market, pedigree, groupFit, classHistory, timeFit, venueFit, weatherFit, trackFit, jockeyFit, distanceFit, restFit, weightFit, tackFit. `bestTimeFit` stays at weight 0 until walk-forward proves a positive contribution.
- Context-only / unvalidated: dosageDistanceFit, rivalFit, jockeyPairFit, speed, workoutFit, marketMovementFit. They may appear in context but must not be promoted to active weights without a held-out improvement across at least 5 folds.
- Every new active feature must improve held-out Brier/log-loss or 5/6–6/6 on the same walk-forward slice; otherwise keep it disabled. Every new diagnostic must replace an existing one or live inside the training report; do not add another top-level panel.
- Archive imports run through `partitionRecordsForUpsert`: name-based number repair first, unresolved quality failures are skipped. Result-only personal rows are context-only and are explicitly blocked from `raceToTrainingExample`.
- After a bulk import, run `npm run repair:archive` (dry run) and then `npm run repair:archive -- --apply`. The daily `/api/model-refresh` cron also repairs before training.
