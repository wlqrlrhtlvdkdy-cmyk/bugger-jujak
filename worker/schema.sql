CREATE TABLE IF NOT EXISTS draw_history (
  id TEXT PRIMARY KEY,
  secret_token TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  completed_at INTEGER,
  status TEXT NOT NULL DEFAULT 'in_progress',
  winner_count INTEGER NOT NULL,
  target_duration INTEGER NOT NULL,
  participant_count INTEGER NOT NULL,
  participants_json TEXT NOT NULL,
  winners_json TEXT,
  eliminated_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_draw_history_started_at
  ON draw_history(started_at DESC);

CREATE INDEX IF NOT EXISTS idx_draw_history_status_started
  ON draw_history(status, started_at);
