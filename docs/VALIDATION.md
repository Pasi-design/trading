# V2 validation summary

- Production Vite build: passed.
- Node strategy/paper tests: 14 passed, including four distinct setup families, exact planned 2R, 3m/5m candidates, no entry before confirmation, completed candle aggregation, replay/comparison invariants, correlation, cooldown, limit fills, fees and ambiguity.
- Browser smoke test: production build, 30-market synthetic demo, responsive chart and 3m historical replay with comparison table, setup configuration, scanner search, all six pages at 768px and 390px, mocked Binance HTTP 503 outage reporting; no page errors. Desktop overview and comparison visually inspected.
- Python script compiled successfully; no real-data model was trained or validated.
- Real Binance Futures connectivity and profitability have not been verified. Test in deployed browser, and use real historical and forward testing for performance evidence.
- Independent V2 local ledger. No pre-trained AI, real order execution, funding, liquidation, exchange lots or multi-symbol portfolio replay. See README.
