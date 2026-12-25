# Project instructions
- Preserve free personal hosting and browser-only scanning. No paid external APIs, wallet connections, secrets, real-order endpoints, or unattended background trading.
- Never fabricate live data, test performance, AI models, or win probabilities. Label demo/synthetic data and keep its ledger separate.
- Maintain deterministic causal strategy functions in src/core/strategy.js and shared execution in src/core/paper.js. Use completed candles and never future information.
- Planned reward/risk must remain 2:1 before trading costs. Keep configurable fees, risk limits, duplicate prevention, data freshness and conservative candle fill rules. Disclose missing execution features.
- Use official TradingView Lightweight Charts with attribution and a distinct UI. Maintain desktop/tablet/mobile layouts and keyboard-friendly controls.
- Run npm test and npm run build after code changes; validate demo and disconnect behavior in a browser when available. Update README and tests if strategy changes.
- An ML filter must use real labels, chronological purged validation and separate held-out testing. Do not claim 90% accuracy. Do not silently enable an unvalidated model.
