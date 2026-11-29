-- beets import state per picked release; NULL while no import was attempted yet.
ALTER TABLE wanted_releases ADD COLUMN import_status TEXT;
ALTER TABLE wanted_releases ADD COLUMN import_message TEXT;
ALTER TABLE wanted_releases ADD COLUMN import_path TEXT;
ALTER TABLE wanted_releases ADD COLUMN import_mbid TEXT;
ALTER TABLE wanted_releases ADD COLUMN import_attempted_at TEXT;
