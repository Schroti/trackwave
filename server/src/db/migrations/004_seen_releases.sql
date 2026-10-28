CREATE TABLE IF NOT EXISTS seen_releases (
  provider TEXT NOT NULL,
  release_id TEXT NOT NULL,
  seen_at TEXT NOT NULL,
  PRIMARY KEY (provider, release_id)
);
