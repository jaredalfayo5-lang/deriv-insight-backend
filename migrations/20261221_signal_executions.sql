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
