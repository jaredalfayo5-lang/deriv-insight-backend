# MrTradeAssassin Signal Server

Independent Cloudflare Worker + D1 service for canonical signals.

## Production resources
- Worker: `mrtradeassassin-signal-server`
- Base URL: `https://mrtradeassassin-signal-server.jaredalfayo5.workers.dev`
- D1 database: `mrtradeassassin-signals`
- D1 ID: `3e66bc2f-bdb8-4f69-9152-9ecfea3794d1`

## API
- `GET /v1/health` (public diagnostics)
- `GET /v1/signals/latest` (Bearer SIGNAL_READER_KEY)
- `GET /v1/signals/history` (Bearer SIGNAL_READER_KEY)
- `GET /v1/signals/{signal_id}` (Bearer SIGNAL_READER_KEY)
- `POST /v1/signals/publish` (Bearer SIGNAL_INGEST_KEY)
- `POST /v1/outcomes` (Bearer SIGNAL_INGEST_KEY)

Worker secrets `SIGNAL_READER_KEY` and `SIGNAL_INGEST_KEY` have been provisioned in Cloudflare. Their values are intentionally not stored in this repository or exposed in chat. Never put either key in browser code.

## Scope and safety
13 approved volatility symbols. Initial contracts: EVEN_ODD and OVER_UNDER. The publish endpoint rejects unsupported markets/contracts, confidence below 0.80, malformed timestamps and signal lifetimes longer than 15 seconds. This confidence gate is not a win-rate guarantee.

## Current implementation boundary
This release provides the persisted signal API and validation boundary. Live Deriv WebSocket ingestion, feature extraction, calibrated prediction models, automated outcome reconciliation, and Telegram delivery are NOT implemented or enabled yet. Health reports market_feed=not_connected and prediction_engine=not_started. Do not connect bots or treat this service as a live signal producer until those subsystems are implemented and tested.
