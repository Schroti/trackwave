-- Set when the user confirmed importing a release that has no cover in the Cover Art Archive.
ALTER TABLE wanted_releases ADD COLUMN import_without_cover INTEGER NOT NULL DEFAULT 0;
