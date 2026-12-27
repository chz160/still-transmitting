-- Optional cloud copies of saves. Only a hash of the recovery code is kept, never the code itself.
CREATE TABLE backups (
  code_hash TEXT PRIMARY KEY,
  data BLOB NOT NULL,
  updated_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX backups_updated ON backups (updated_at);
