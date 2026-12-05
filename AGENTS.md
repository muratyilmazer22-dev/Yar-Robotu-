# Yarış Robotu — working notes

## Stack and commands
- Node 22, vanilla JS UMD modules, Vercel serverless API, PostgreSQL/Neon, Firebase.
- Local dev: `vercel dev --listen 8080`.
- Tests: `npm test` (Node test runner; 391 tests at v84).
- Production: https://yaris-robotu.vercel.app
- Sandbox: https://work-1-ibjhdsybqhjloinq.prod-runtime.all-hands.dev/

## Current state (v84)
- Cache: `race-analysis-shell-v84`.
- `api/backtest.js` returns `sixLegPoolProxy` and `sixLegPlanEvaluation`.
- `lib/six-leg-plan-backtest.js` evaluates balanced vs `sixHunter` plans on archived 1–6 and 3–8 pools.
- Backtest client timeout is 55s; `api/backtest.js` maxDuration is 60s.
- Coupon mode is selected automatically by `selectCouponMode`; the manual selector was removed.

## Automatic coupon mode
- Budget below 240 columns (300 TL at 1.25 TL): balanced.
- At 240+ columns, if there are at least 2 strong favorites and 2 chaotic legs: 6/6 hunter.
- At 240+ columns, if there are at least 3 easy legs and 2 hard legs: 6/6 hunter.
- Otherwise: balanced. The selected mode and reason are shown on the coupon card.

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

## Next evidence step
- Wait for 23+ distinct dates / 5 folds, then rerun the same walk-forward and champion–challenger comparison.
- Build a mode-specific scorecard over a larger archive before changing defaults.
