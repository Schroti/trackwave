-- Weekly playlists: one row per generated playlist, its songs (with why they were picked) and the
-- artists that should never be suggested again.
CREATE TABLE IF NOT EXISTS weekly_playlists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deezer_playlist_id TEXT,
  deezer_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_weekly_playlists_week ON weekly_playlists(week_key);

CREATE TABLE IF NOT EXISTS weekly_tracks (
  playlist_id INTEGER NOT NULL,
  position INTEGER NOT NULL,
  track_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  PRIMARY KEY (playlist_id, position)
);

CREATE INDEX IF NOT EXISTS idx_weekly_tracks_track ON weekly_tracks(track_id);

CREATE TABLE IF NOT EXISTS recommendation_bans (
  provider TEXT NOT NULL,
  artist_id TEXT NOT NULL,
  artist_name TEXT NOT NULL,
  banned_at TEXT NOT NULL,
  PRIMARY KEY (provider, artist_id)
);
