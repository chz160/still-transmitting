-- The checksum of the save in `data`, so that a phone replaces only the copy that it knows, and not a later one from another phone.
-- `updated_at` is the day of the last backup, counted from 1970. Nothing finer is kept.
ALTER TABLE backups ADD COLUMN sum TEXT NOT NULL DEFAULT '';
