PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS titles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  original_title TEXT,
  synopsis TEXT NOT NULL DEFAULT '',
  poster_url TEXT,
  release_year INTEGER,
  content_type TEXT NOT NULL CHECK (content_type IN ('movie','series')),
  category TEXT NOT NULL DEFAULT 'Other',
  language TEXT NOT NULL DEFAULT 'Unknown',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS seasons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  season_number INTEGER NOT NULL,
  name TEXT,
  UNIQUE(title_id, season_number)
);

CREATE TABLE IF NOT EXISTS episodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  episode_number INTEGER NOT NULL,
  title TEXT,
  synopsis TEXT NOT NULL DEFAULT '',
  UNIQUE(season_id, episode_number)
);

CREATE TABLE IF NOT EXISTS media_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  episode_id INTEGER REFERENCES episodes(id) ON DELETE CASCADE,
  quality TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'Unknown',
  format TEXT NOT NULL DEFAULT 'Unknown',
  source_label TEXT NOT NULL DEFAULT 'Source',
  url TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_titles_search ON titles(title, original_title, category);
CREATE INDEX IF NOT EXISTS idx_links_title ON media_links(title_id, quality);
CREATE INDEX IF NOT EXISTS idx_episodes_season ON episodes(season_id, episode_number);
