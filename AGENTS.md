# Yarış Robotu — working notes

## Stack and commands
- Node 22, vanilla JS UMD modules, Vercel serverless API, PostgreSQL/Neon, Firebase.
- Local dev: `vercel dev --listen 8080`.
- Tests: `npm test` (Node test runner; 424 tests at v98, plus v99 venue regression tests).
- Production: https://yaris-robotu.vercel.app
- Sandbox: https://work-1-ibjhdsybqhjloinq.prod-runtime.all-hands.dev/

## Current state (v99)
- Cache: `race-analysis-shell-v99`.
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
