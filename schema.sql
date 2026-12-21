CREATE TABLE IF NOT EXISTS signals (
  signal_id TEXT PRIMARY KEY,
  market TEXT NOT NULL CHECK(market IN ('1HZ10V','1HZ15V','1HZ25V','1HZ30V','1HZ50V','1HZ75V','1HZ90V','1HZ100V','R_10','R_25','R_50','R_75','R_100')),
  contract_type TEXT NOT NULL CHECK(contract_type IN ('EVEN_ODD','OVER_UNDER','MATCHES_DIFFERS','RISE_FALL')),
  prediction TEXT NOT NULL CHECK(
    (contract_type='EVEN_ODD' AND prediction IN ('EVEN','ODD')) OR
    (contract_type='OVER_UNDER' AND prediction IN ('OVER','UNDER')) OR
    (contract_type='MATCHES_DIFFERS' AND prediction IN ('MATCHES','DIFFERS')) OR
    (contract_type='RISE_FALL' AND prediction IN ('RISE','FALL'))
  ),
  barrier REAL,
  entry_quote REAL,
  confidence REAL NOT NULL CHECK(confidence BETWEEN 0 AND 1),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  model_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('APPROVED','EXPIRED','REJECTED')),
  outcome TEXT,
  outcome_recorded_at TEXT,
  CHECK(
    (contract_type='OVER_UNDER' AND barrier BETWEEN 0 AND 8) OR
    (contract_type='MATCHES_DIFFERS' AND barrier BETWEEN 0 AND 9) OR
    (contract_type IN ('EVEN_ODD','RISE_FALL') AND barrier IS NULL)
  ),
  CHECK(contract_type!='RISE_FALL' OR entry_quote IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_signals_created ON signals(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_signals_market_created ON signals(market,created_at DESC);
CREATE TABLE IF NOT EXISTS market_ticks (id INTEGER PRIMARY KEY AUTOINCREMENT, market TEXT NOT NULL, quote REAL NOT NULL, epoch INTEGER NOT NULL, received_at TEXT NOT NULL,pip_size INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_ticks_market_epoch ON market_ticks(market,epoch DESC);
CREATE TABLE IF NOT EXISTS engine_events (id INTEGER PRIMARY KEY AUTOINCREMENT,event_type TEXT NOT NULL,details TEXT NOT NULL,created_at TEXT NOT NULL);CREATE UNIQUE INDEX IF NOT EXISTS idx_ticks_market_epoch_unique ON market_ticks(market,epoch);
CREATE INDEX IF NOT EXISTS idx_ticks_epoch ON market_ticks(epoch);

CREATE TABLE IF NOT EXISTS signal_executions (
  execution_id TEXT PRIMARY KEY,
  signal_id TEXT NOT NULL,
  contract_id TEXT NOT NULL,
  market TEXT NOT NULL,
  contract_type TEXT NOT NULL,
  barrier TEXT,
  purchased_at TEXT NOT NULL,
  buy_price REAL,
  payout REAL,
  settled_at TEXT,
  outcome TEXT CHECK(outcome IS NULL OR outcome IN ('WIN','LOSS','VOID')),
  profit REAL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(signal_id) REFERENCES signals(signal_id)
);
CREATE INDEX IF NOT EXISTS idx_signal_executions_signal ON signal_executions(signal_id);
CREATE INDEX IF NOT EXISTS idx_signal_executions_settled ON signal_executions(settled_at DESC);
