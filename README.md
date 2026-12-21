# MrTradeAssassin Signal Server

Independent Cloudflare Worker + D1 service for canonical signals. It is not yet connected to the MrTradeAssassin production application.

## Production resources
- Worker: `mrtradeassassin-signal-server`
- Base URL: `https://mrtradeassassin-signal-server.jaredalfayo5.workers.dev`
- D1 database: `mrtradeassassin-signals`
- D1 ID: `3e66bc2f-bdb8-4f69-9152-9ecfea3794d1`

## API
- `GET /v1/health` (public diagnostics)
- `GET /v1/engine/status` (Bearer `SIGNAL_READER_KEY`; per-market precision-ready tick coverage)
- `GET /v1/engine/evaluate?market=...&contract_type=EVEN_ODD` (Bearer `SIGNAL_READER_KEY`; validation-only candidate evaluation, does not publish)
- `GET /v1/engine/metrics` (Bearer `SIGNAL_READER_KEY`; measured WIN/LOSS results with Wilson confidence intervals)
- `GET /v1/markets/summary` (Bearer `SIGNAL_READER_KEY`; precision-valid data only)
- `GET /v1/signals/latest` (Bearer `SIGNAL_READER_KEY`)
- `GET /v1/signals/history` (Bearer `SIGNAL_READER_KEY`)
- `GET /v1/signals/{signal_id}` (Bearer `SIGNAL_READER_KEY`)
- `POST /v1/signals/publish` (Bearer `SIGNAL_INGEST_KEY`)
- `POST /v1/outcomes` (Bearer `SIGNAL_INGEST_KEY`)

Worker secrets `SIGNAL_READER_KEY` and `SIGNAL_INGEST_KEY` are provisioned in Cloudflare. Their values are intentionally not stored in this repository or exposed in chat. Never put either key in browser code.

## Live market feed
- A SQLite-backed Durable Object connects to Deriv's public Options WebSocket endpoint.
- It requests the official `active_symbols: "full"` catalogue first, obtains each symbol's official `pip_size`, then subscribes to all 13 approved markets.
- Every stored tick includes market, quote, exchange epoch, receipt timestamp, and decimal precision.
- The feed requests up to 6,000 historical ticks per symbol in three 2,000-tick pages; the model uses the latest 5,000 on first connection, then subscribes to live updates.
- A unique index on `(market, epoch)` deduplicates historical/live overlap and duplicate WebSocket deliveries. Historical paging resumes from the oldest returned epoch after reconnect.
- A one-minute Cron Trigger is the reconnect watchdog; a 30-second Durable Object alarm sends a keepalive ping. The feed reuses cached/previously validated precision and sends one `ticks` subscription per market, paced to avoid bursts.
- The corrected `MarketFeedV9` namespace uses connection-identity guards to prevent stale WebSocket events from opening duplicate streams.
- The active feed object is placed with an APAC location hint (the retired WEUR object is stopped); Deriv HTTP 429 responses trigger persisted exponential reconnect backoff up to 15 minutes. `tick.symbol` is optional in Deriv responses, so market identity is resolved from `echo_req.ticks` or the subscription request ID when absent.
- Historical rows written by retired precision-blind versions have `pip_size=0`; they are excluded from precision-ready summaries and model training.

## Prediction model development
- `engine.js` contains `hybrid-digit-ensemble-wf-4`: first-order Markov, second-order context, recency-weighted and blended candidates. All candidates use chronological train/calibration/holdout splits, Platt calibration, confidence-subset accuracy, expected calibration error, and Brier skill versus a base-rate predictor.
- The model requires at least 5,000 valid ticks per market for automatic candidate selection and independent confirmation, at least 150 confident holdout predictions, at least 80% confident holdout accuracy, ECE no greater than 0.05, Brier skill of at least 0.05, and current forecast confidence of at least 0.80.
- If any gate fails, the model returns no prediction and no confidence value.
- `engine.test.mjs` checks insufficient history, random data, invalid barriers, and a synthetic persistent sequence. Random data and a synthetic regime shift must be rejected; a stable predictable fixture must pass the model gates.
- Run the regression checks with `node engine.test.mjs`.
- The Worker evaluates four model families across ten contract candidates for a market, throttled to one evaluation every five seconds once 5,000 valid ticks are available. It selects candidates on the first 80% of the chronological sample and confirms the selected contract on a separate final 20% holdout. It selects the strongest approved candidate and automatically publishes at most one unexpired signal per market. Each signal expires after 15 seconds. Raw Deriv ticks are automatically pruned after 24 hours; the service retains its own signal and outcome records.
- Automatic publication is gated by the same out-of-sample metrics and live confidence threshold; when no candidate passes, no signal is created. The read-only evaluate endpoint never publishes.
- The automatic publisher is enabled, but a live signal is counted as generated only when a row appears in the `signals` table and its runtime event is logged.

## Scope and safety
- Approved symbols: `1HZ10V`, `1HZ15V`, `1HZ25V`, `1HZ30V`, `1HZ50V`, `1HZ75V`, `1HZ90V`, `1HZ100V`, `R_10`, `R_25`, `R_50`, `R_75`, `R_100`.
- Initial contracts: EVEN_ODD and OVER_UNDER.
- Publish validation recomputes the candidate model from recent server-side ticks and rejects stale data, failed holdout gates, prediction mismatches, confidence mismatches, unsupported markets/contracts, malformed timestamps, and signal lifetimes longer than 15 seconds.
- `/v1/health` reports `degraded` and disables signal generation when live ticks are older than 15 seconds or any market has fewer than 5,000 precision-valid ticks. The confidence threshold is not a guarantee of future win rate.
- No server-side trade execution.
- MrTradeAssassin consumes approved EVEN_ODD and OVER_UNDER signals through a same-origin Vercel API proxy. The proxy reads `SIGNAL_SERVER_READER_KEY` only on the server; the browser never receives the bearer credential. Set that variable in the MrTradeAssassin Vercel project for production, preview and development.
