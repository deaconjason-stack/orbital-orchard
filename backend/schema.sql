-- Orbital Orchard accounts + scoreboard schema (Cloudflare D1 / SQLite).
-- Adapted from the game's Pitch Kit contract (Postgres-flavored there):
-- citext -> username_lower unique column, jsonb -> TEXT, timestamptz -> TEXT ISO.
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL CHECK (length(username) BETWEEN 3 AND 20),
  username_lower TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 2 AND 18),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  board_opt_in INTEGER NOT NULL DEFAULT 0,
  snapshot TEXT,
  snapshot_updated_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id);
CREATE TABLE IF NOT EXISTS scores (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  board TEXT NOT NULL CHECK (board IN ('daily','festival','endless','rush')),
  period TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score > 0),
  difficulty TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (account_id, board, period)
);
CREATE INDEX IF NOT EXISTS scores_board_period_score ON scores(board, period, score DESC);
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
