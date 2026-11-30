-- Tracks of the watched discovery playlist that Trackwave has already handled, or that were already in
-- the playlist when it was set up. Only tracks missing here count as new.
CREATE TABLE IF NOT EXISTS playlist_watch_tracks (
  playlist_id TEXT NOT NULL,
  track_id TEXT NOT NULL,
  album_id TEXT,
  handled_at TEXT NOT NULL,
  PRIMARY KEY (playlist_id, track_id)
);
