-- Tracks Trackwave took over from the playlist (as opposed to the ones that were already there when it
-- was set up), and when a downloaded one was removed from the Deezer playlist again.
ALTER TABLE playlist_watch_tracks ADD COLUMN taken_over INTEGER NOT NULL DEFAULT 0;
ALTER TABLE playlist_watch_tracks ADD COLUMN removed_at TEXT;
