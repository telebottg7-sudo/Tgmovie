CREATE TABLE IF NOT EXISTS catalog_sync_state (
  category TEXT NOT NULL,
  chunk INTEGER NOT NULL,
  imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(category, chunk)
);
