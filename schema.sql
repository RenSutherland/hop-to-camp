CREATE TABLE IF NOT EXISTS pack_shared_lists (
  id TEXT PRIMARY KEY,
  guest_hash TEXT NOT NULL,
  owner_hash TEXT NOT NULL,
  title TEXT NOT NULL,
  items TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  expires INTEGER NOT NULL,
  race TEXT
);
CREATE INDEX IF NOT EXISTS pack_shared_expiry ON pack_shared_lists(expires);
