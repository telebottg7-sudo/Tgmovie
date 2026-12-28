ALTER TABLE titles ADD COLUMN source_id TEXT;
ALTER TABLE titles ADD COLUMN source_category TEXT;
ALTER TABLE titles ADD COLUMN tmdb_id INTEGER;
ALTER TABLE titles ADD COLUMN rating REAL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_titles_source_identity
ON titles(source_category, source_id);
