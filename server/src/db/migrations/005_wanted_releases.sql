CREATE TABLE IF NOT EXISTS wanted_releases (
  provider TEXT NOT NULL,
  release_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  added_at TEXT NOT NULL,
  queued_at TEXT,
  last_error TEXT,
  PRIMARY KEY (provider, release_id)
);
