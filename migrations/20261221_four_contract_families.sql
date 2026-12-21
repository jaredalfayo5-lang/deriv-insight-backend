-- Expand the canonical signal store to all four supported Deriv contract families.
-- Preserve existing signals and execution history while rebuilding the CHECK constraints.
CREATE TABLE signals_new (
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
INSERT INTO signals_new (signal_id,market,contract_type,prediction,barrier,entry_quote,confidence,created_at,expires_at,model_version,status,outcome,outcome_recorded_at)
SELECT signal_id,market,contract_type,prediction,barrier,NULL,confidence,created_at,expires_at,model_version,status,outcome,outcome_recorded_at FROM signals;
CREATE TABLE signal_executions_copy AS SELECT * FROM signal_executions;
DROP TABLE signal_executions;
DROP TABLE signals;
ALTER TABLE signals_new RENAME TO signals;
CREATE INDEX idx_signals_created ON signals(created_at DESC);
CREATE INDEX idx_signals_market_created ON signals(market,created_at DESC);
CREATE TABLE signal_executions (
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
INSERT INTO signal_executions SELECT * FROM signal_executions_copy;
DROP TABLE signal_executions_copy;
CREATE INDEX idx_signal_executions_signal ON signal_executions(signal_id);
CREATE INDEX idx_signal_executions_settled ON signal_executions(settled_at DESC);
