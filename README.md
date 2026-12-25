# SMC Sniper AI — V1

Browser-based research and paper-trading application for Binance USDⓈ-M USDT perpetual futures. No exchange credentials, real orders, paid APIs, or server-side trading. The strategy is experimental; 90% win rate at 1:2 reward/risk is a research aspiration, not a measured result or promise.

## Deploy to Vercel (free personal Hobby plan)

1. Extract this ZIP. Open the extracted folder; the root contains package.json, package-lock.json, vercel.json and src/.
2. Create a GitHub repository and upload the root files and folders. Do not upload node_modules (not included).
3. In Vercel, choose Add New → Project → Import your repository.
4. Framework: Vite. Root directory: repository root (or the folder containing package.json). Build command: npm run build. Output directory: dist. Install: npm ci. Node 20+.
5. Deploy. No environment variables, API keys, account authentication or Python installation are needed for the hosted app.
6. Open the deployed URL, click **Connect live**, and observe the connection status. Click **Demo mode** for a clearly labelled synthetic UI example if no connection is available. Demo never writes live paper trades.

Vercel configuration is included. The project is not already deployed. The actual Binance endpoint and WebSocket connectivity must be tested from your own browser/region; exchange restrictions, CORS, rate limits, and internet access may prevent connection. Do not bypass restrictions. If connectivity fails, the app shows the error and does not substitute synthetic prices. The included dist folder is a prebuilt static alternative if you prefer direct static hosting; source builds remain the recommended workflow.

## Local development

Install Node.js 20 or newer.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

## Operating the app

- Overview has paper account metrics, chart, setup analysis, and top market watch.
- Market scanner sorts by quote-volume rank, rule score, or 24h movement. Click a market to open its terminal.
- Terminal uses official TradingView Lightweight Charts 5.0.9, with candlesticks, volume and planned entry, take profit, stop, FVG boundary, liquidity and structure lines.
- Paper trading records simulated entries/exits and actual realised net P&L (simulated fees included), win rate and drawdown.
- Backtesting downloads one symbol at a time with 20 days' warm-up. Choose 7, 30, 90 or 365 days. Large downloads may take time or encounter exchange limits. Replay executes in a Web Worker.
- Settings controls the rule threshold, risk, position limits, estimated fee/slippage, expiry, and a separately trained ML filter. Settings and live paper ledger persist via IndexedDB, local to that browser and origin. Export data before clearing browser storage. Demo account is in-memory and separate.
- The top 20 are selected on live connection by 24h quote volume, active USDT perpetuals only. Reconnect to refresh the universe. Existing paper positions outside the top 20 stay tracked for recovery/execution.
- Live data uses public REST and combined market WebSocket streams. Signals use confirmed 5m candles and the latest finalized 15m, 1h, 4h bars. Aggregate trades track simulated entries/exit. The scanner stops accepting signals when either stream is stale or interrupted; click Connect live to reinitialize.
- Browser must remain open, awake and connected. Reconnect attempts to reconcile previously open/pending paper trades with available completed 1m candles for up to seven days, without opening retroactive new signals. Recovery is approximate: the partially elapsed first minute and current open minute cannot be reconstructed precisely. Same-candle TP/SL ambiguity is treated conservatively. Export/reset if recovery fails; no invented results.

## Strategy specification

- 1H trend from two most recent confirmed swing highs and lows; 4H cannot oppose. Neutral 4H reduces score.
- 15M most recent confirmed swing liquidity known before the 5M sweep.
- 5M wick crosses the level and closes back through it; subsequent candle closes through a confirmed pre-sweep pivot with ATR body displacement.
- Directional three-candle FVG within three bars of the MSS, minimum ATR gap. Entry is midpoint; stop beyond sweep plus 0.1 ATR. TP exactly 2x planned distance. Optional hard opposing-liquidity obstruction filter.
- Quality points: trend up to 20, sweep 15, MSS 15, FVG 15, relative volume 10, simple order-block overlap 10, premium/discount 10, volatility 5. Default 90/100 is a strict heuristic, not 90% win probability. A high threshold can produce zero trades.
- Order blocks are approximated by the preceding opposite-direction candle overlapping the FVG. No institutional order inference. Equal highs/lows, independent breakout BOS/CHoCH annotations and shaded FVG rectangles are not separate V1 overlays. Liquidity uses confirmed swing levels.
- Signals deduplicated per symbol/sweep for live account. No new trades if paper limits are reached. Pending orders expire; max hold closes at simulated market. New settings do not alter already submitted trade parameters.
- Simulated position sizing includes fee estimates, max total risk, maximum concurrent positions, a daily equity lock and 95% unleveraged exposure cap. The ledger uses fractional quantities, no futures minimum lot/tick enforcement, no live leverage, no funding or liquidation model. Stop gaps may exceed risk. Funding and full exchange-specific execution fidelity are future work. Simulated P&L is not a claim about executable futures results.
- Historical replay uses same detect and paper functions. It tests one symbol at a time, and uses 5m OHLC with conservative ordering; a new fill cannot receive same-candle TP credit, but may receive a stop. Incomplete positions remain open / pending at dataset end, not counted as wins. Backtests are single-market, not historical top-20 portfolio selection; avoid survivorship bias when selecting multiple symbols manually.
- The historical replay is event-time causal; no future candles used in structure confirmation. Test models only on data not used to train; do not use a replay of training data as an out-of-sample result.

## Optional ML research workflow (no paid services)

**No trained model is shipped.** The rule engine is fully usable without it. A genuine trainable logistic classifier, independent validation calibration and browser inference are included, rather than fake confidence. Models predict an eligible candidate reaching TP before SL/timeout, conditional on fill; expired unfilled and unfinished trades are excluded. This metric is different from net-profitable trades after costs.

1. Run real Binance historical backtests on several markets/time periods. Export ML labels (not available for synthetic demo) from each completed replay.
2. Transfer label JSON files to a local folder. Install Python 3.10+ and create a virtual environment:
```sh
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r ml/requirements.txt
python ml/train_model.py labels1.json labels2.json --out model.json
```
3. The script deduplicates by symbol/time, splits chronologically 60/20/20, purges outcomes overlapping split boundaries, scales on train only, fits logistic regression, calibrates on validation, measures untouched test precision, coverage and Brier score. Minimum 300 unique labels, 50 per split after purge and both outcomes required. It refuses an unapproved model for UI import; the gate requires 20 accepted test samples and precision better than the unfiltered baseline. This minimal research gate is not proof of profitability.
4. Settings → Import validated model JSON. Review metrics, then explicitly enable the ML filter. Imported score is a model estimate, not guaranteed accuracy. Never use synthetic labels. Changing the rule filters or probability cutoff after testing requires fresh holdout validation.
5. Evaluate on new time periods and paper trading. Train from scratch on larger datasets as needed; do not repeatedly optimize the same holdout. XGBoost comparison, multi-coin portfolio backtest and automatic retraining are planned extensions, not implemented in V1.

## Validation

- npm run build: production build and bundled chart.
- npm test: confirmed pivots, completed aggregation, long/short fills, risk and RR, duplicate suppression, fees, expiry, conservative candle sequencing, model schema, deterministic historical replay and positive SMC fixture. Tests use deterministic synthetic fixtures, not empirical market profitability.
- The source includes Vite configuration and pinned dependencies with lockfile. Deployment itself and real Binance futures data availability must be checked after deployment.
- TradingView Lightweight Charts: https://www.tradingview.com/lightweight-charts/ (Apache-2.0; chart attribution shown).
- Binance official API catalog: https://developers.binance.com/en/docs/catalog (public market data only).

## Safety

Research and education only; no guaranteed returns. Paper trading cannot reproduce all live order-book conditions. No private API, wallet, authentication or real-order routes exist in this app. 
