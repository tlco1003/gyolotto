# ADEV → GYO reviewed handoff (2026-12-25)

Scope: user-authorized handoff only; no independent GYO model training, new market data collection, real trades, paid provider calls, or deployment. ADEV can reuse the result; keep the existing GYO localhost provider and credential boundary.

Source: tlco1003/whthu, claude/merge-main-branch-lAd9P, docs/claude/2026-12-24/adev_os/checkpoint/invest_engine/gyo/HANDOFF_TO_GYO.md blob 7734b2e8e8637ced801f68eb9fc21187ded05970. All five repro files were checked against Git blobs before execution. GYO base 37a118bc69d2f74fd09b4ed6d08a45b130ebd2d5; original engine SHA256 27576e9c43228fe4a8ba82b429d88ff9b3c002734ef4e7b0f774afb81ea17e26.

## Reproduction on the original Windows checkout, Node 22.23.5
- All L01–L22 executed; exact UTF-8 JSON SHA256 b04cb93f8d89d9793ddcf0f4eba1e5028c7c34b9fbdcb01c7a4d8ba717454ec3 (private local evidence, not raw financial data). PowerShell redirection corrupted the first Korean text capture; reran only that reproduction with direct UTF-8 subprocess output.
- All six proposed before/after results reproduced:
  - VaR wrong ranks: 16/9905 to 0/9905.
  - Nominal 80% interval: 67.46% to 84.27% on synthetic inputs (1558 forecasts).
  - Forty-asset portfolio sample annual volatility: 8.26871% to 8.23809% (in-sample, not future performance).
  - Drift uncertainty: 20/60/252-day empirical coverage 79/78/70% to 80/81.5/80.25%.
  - Flat-price walk-forward with 1% one-way cost: -1% to -1.99%.
  - Seasonal lag=4 annual growth: 197.29% to 5%, acceleration 0 (rounded).
- Adopted six changes with independent guard on very small alpha: proposed fixed absolute subtraction could cause index -1 and NaN. The actual patch uses epsilon-scaled tolerance with a nonnegative rank index. Clarified rolling lookback, liquidation and drift uncertainty labels.
- Adopted conditional-risk as a separate one-day research module, not an engine export or ranking/trading signal. Preserved the existing unconditional risk and display both. Independently found invalid burn could output "calculated" with NaN and zero-initial-variance candidates could win due to nonfinite likelihood. Added input validation, finite likelihood/variance/Student-t-tail gates and explicit indeterminate state; no artificial variance floor. Constant, short/stale samples remain indeterminate; finite baseline displayed with warning. UI labels individual/Korean samples unverified, no investment advice. No changes to lottery engine.
- HMM, change-point forecasting, block-length selection, signal likelihood, R1–R4 not adopted. Do not use the revealed 2017–2026 holdout as a new untouched validation segment. No actual independent market backtest was run; 400-day results remain research only.

## Regression
`node --test tests/*.test.cjs` on Windows Node 22.23.5: 85/85 PASS, 0 fail, 0 skipped, including real Windows XBRL parser and eight new direct contract/browser-VM tests. No real provider calls or orders. Current local server process was deliberately not restarted; new server asset mapping requires a coordinated restart for ADEV to see it. No cloud release.
