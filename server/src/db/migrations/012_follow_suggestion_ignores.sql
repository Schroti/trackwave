-- Artists the user doesn't want suggested for following. Keyed by the normalized name, because
-- the suggestions come from Navidrome and Maloja, which only know artist names.
CREATE TABLE IF NOT EXISTS follow_suggestion_ignores (
  artist_key TEXT PRIMARY KEY,
  artist_name TEXT NOT NULL,
  ignored_at TEXT NOT NULL
);
