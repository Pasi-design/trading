# SMC Sniper AI — V2

Free browser-based research and paper-trading application for Binance USDⓈ-M USDT perpetual futures. No real orders, exchange credentials, paid APIs or continuously running server. The 90% win-rate target remains unproven; this version adds entry opportunities and tools for measuring results, not a profit guarantee.

## Deploy to Vercel

1. Extract the ZIP. The root contains package.json, package-lock.json, vercel.json and src/.
2. Upload the extracted files to your GitHub repository (do not upload node_modules). For an existing V1 repo, replace the old source files with this new project; keep a backup/branch first.
3. Import the repository into Vercel, or redeploy your existing connected Vercel project after pushing the update.
4. Framework: Vite. Root directory: folder containing package.json. Build command: npm run build. Install: npm ci. Output: dist. Node 20+.
5. No environment variables, API credentials or Python are needed for hosting/operating the main app.
6. Open the website and click Connect live. Demo mode is explicitly synthetic; it cannot open real live paper positions.

V2 has its own IndexedDB database (smc-sniper-v2). For safety, it starts with a separate paper ledger, settings and ML model. It does not overwrite or automatically migrate V1 active positions, model, or past trade history. Export V1 history before switching. Theme preference is shared in localStorage. The ZIP also includes prebuilt dist for static hosting.

## Local development

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

## What's new

- Select top 20, 30, 40 or 50 active USDT perpetual contracts by 24h quote volume. Reconnect (or restart demo) to refresh coverage; current ranking is not used for old historical portfolio selection.
- Native Binance 3m and 5m entry candles; select either or both. Chart also offers 15m, 1h, 4h.
- Four selectable strategy families; each has a separate deterministic detector:
  - **Liquidity reversal:** 15m confirmed swing sweep, 5m/3m confirmed market structure shift, directional three-candle FVG with midpoint entry.
  - **Trend continuation:** confirmed past pivot breakout with displacement, nearby directional FVG, midpoint entry and invalidation beyond local/confirmed opposite structure.
  - **Order block retest:** displacement through a known pivot, retest of an approximated opposite-direction origin candle, directional rejection, midpoint limit entry.
  - **Breakout retest:** displacement beyond a known pivot followed by a confirmed directional retest/rejection, limit entry at breakout level.
- 1h structure supplies direction, 4h must not oppose. 15m efficiency ratio labels trending/ranging; excessive ATR/price volatility pauses candidates. Market regime contributes to quality rather than permitting countertrend trading.
- Score uses 45 structural points plus confirmation points for 1h/4h alignment, relative volume, unbroken opposing liquidity, market regime, premium/discount and volatility. Default 80/100 (V1 was 90) is an experimental quality threshold, not probability. Adjust via Settings.
- Target-room filter no longer treats opposing levels that were already crossed as untouched obstructions. Estimated after-fee RR floor defaults to 1.2 (configurable) and considers entry/exit fees and estimated stop slippage. The *planned price* RR remains exactly 1:2.
- Scanner counts unique candidates, eligible signals, submitted paper orders and eligible-but-risk-blocked orders per connection. The paper journal separately shows actual simulated fills and completed trades. These are different metrics.
- Default 15 min same-symbol cooldown, no simultaneous orders on the same symbol, risk limits, and optional 0.80 same-direction 5m return-correlation filter against active paper positions. Correlation requires at least 25 matched returns; unavailable correlation is not proof of diversification.
- Setup family, timeframe, regime and estimated net RR shown for candidates; alternative candidates listed.
- Data recovery now attempts to refill missing candles on affected stream, suppresses retroactive orders, and stops on unrecoverable data / stale feeds.
- Historical comparison reports an earlier 70% and later 30% chronological period across five thresholds (70/75/80/85/90), each of the four individual setups at your selected threshold, and V2 sweep-only at 90. This is a V2 sweep control, **not an exact reproduction of V1 scoring**. All comparison runs disable ML and hold fee/risk settings constant. No configuration is automatically selected or applied.
- V2 model schema includes family and timeframe features; real holdout stats and eligibility per setup family.

## How to use

- Overview: account and signal summary, chart and market watch.
- Market scanner: volume-ranked markets, 1h direction, regime, setup family and score; filter or search; click market to open terminal. Signal funnel counts start at zero on each live connection. Demo counts do not imply live trades.
- Trading terminal: interactive TradingView Lightweight Charts, volume, price lines for planned entry, stop, target, structural reference, FVG/order-zone boundaries. Lines are planned levels, not proof of actual fills.
- Paper trading: pending/open positions, completed outcomes, realised net P&L, win rate, drawdown, export.
- Backtesting: select a market, 3m or 5m, date lookback (7, 30, 90 or 365 days), real Binance historical or synthetic. The engine downloads 20 days of warm-up and rejects insufficient or gapped history. A worker performs causal replay and compares configurations. Large requests are subject to API limits and browser resources.
- Settings: coverage, entry timeframes, individual model toggles, score, fee/slippage, minimum estimated net RR, cooldown, correlation filter, virtual balance, risk/position limits and model import. Changing config affects new signals only.

Defaults: 20 markets, both 3m and 5m, all four families, 80 score, 1.2 estimated net RR minimum, 1:2 planned RR, $25 simulated starting balance, 1% risk per trade, two concurrent positions, 2% total open risk, 2% daily equity lock, 1x fractional exposure cap. These are research settings, not verified optimal trade parameters.

## Validation and limitations

- Live market data uses public Binance REST and combined market WebSocket streams, native intervals. Actual exchange connectivity from your region/browser MUST be tested. No fabricated fallback; if exchange access fails the app reports offline. Browser must remain open and awake; interruptions can miss ticks. A reconnect recovers active ledger positions approximately from available 1m bars (up to seven days), not retroactive new signals.
- Historical replay is one symbol and one entry timeframe per run, not a concurrent 20–50 coin portfolio backtest. Cross-market correlation filtering is live-only. Comparative windows reset paper accounts and do not carry positions across the split; unfinished trades do not count as wins. Selecting parameters from the later period invalidates it as an untouched holdout; revalidate on fresh periods.
- Paper fills use market ticks in live mode and conservative OHLC in replay. Same-candle SL/TP ambiguity is resolved conservatively; no same-bar TP credit when entry is first filled. Entries use fractional 1x notional sizing; exchange minimum lot/tick, funding, liquidation, actual order-book queue and leveraged execution are not simulated. Fees and estimated slippage included; actual results may differ.
- The four models are heuristic SMC approximations, not proof of institutional orders. Narrow entries and additional models may improve count but can reduce accuracy; no claim of 90% or any real-data performance.
- Demo market and historical values are synthetic, used solely for functional testing. Demo label export is disabled.
- Training model is not pre-trained. It is optional and disabled until real labels and validation evidence exist.

## Optional machine learning (free)

1. Run historical Binance replays across several markets and timeframes. Export real ML label JSON files. Label target is TP before SL/timeout conditional on simulated fill (unfilled/unfinished excluded), not net profitable win rate. The classifier uses family one-hot features and timeframe, and evaluation is split chronologically across all labels.
2. Install Python 3.10+, then:
```sh
python -m venv .venv
# Windows: .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r ml/requirements.txt
python ml/train_model.py labels1.json labels2.json --out model.json
```
3. The trainer deduplicates by symbol/time/family/timeframe; needs at least 300 distinct labels, 50 per purged split and both outcomes. Fits and scales logistic regression on the earliest 60%, calibrates on the next 20%, and evaluates on the last 20%. Outcome labels crossing boundaries are purged. Reports test precision, coverage, Brier score and per-setup metrics. Requires at least 20 accepted holdout predictions overall and an improved precision baseline; each eligible setup needs at least 10 accepted holdout predictions and improved precision over its own baseline. This gate does not establish profitability; it only rejects setups with insufficient evidence.
4. Settings → Import validated model JSON. Review the per-family metrics, then explicitly enable the filter. V1 models incompatible with V2. Changing threshold or features after training requires new unseen evaluation. Only approved families pass when ML is enabled; unapproved families may still be tested in rule-only mode.
5. Run forward paper testing on new data. Do not repeatedly tune using the same holdout. No 90% guarantee.

## Where to find source and tests

- src/core/strategy.js — four detectors, score, net RR, probability and correlation
- src/core/paper.js — risk, fill, exit and statistics
- src/core/backtest.js — chronological replay, comparison, label export
- src/core/market.js and useEngine.js — public market data, scanner and recovery
- src/main.jsx and src/components/TerminalChart.jsx — UI
- ml/train_model.py — optional calibration and model export
- tests/core.test.js — deterministic test fixtures
- docs/VALIDATION.md — performed checks
- AGENTS.md — instructions for future development

Official chart library: https://www.tradingview.com/lightweight-charts/ (Apache-2.0; attribution displayed).
Binance USDT Futures market streams: https://developers.binance.com/en/docs/catalog (public market data only). No private/account API endpoints in this project.
