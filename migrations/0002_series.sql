-- Series hierarchy and episode-level link support. Existing title/media_links schema remains unchanged.
CREATE TABLE IF NOT EXISTS seasons (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
 season_number INTEGER NOT NULL CHECK(season_number > 0),
 name TEXT,
 UNIQUE(title_id, season_number)
);
CREATE TABLE IF NOT EXISTS episodes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
 episode_number INTEGER NOT NULL CHECK(episode_number > 0),
 title TEXT,
 synopsis TEXT NOT NULL DEFAULT '',
 UNIQUE(season_id, episode_number)
);
ALTER TABLE media_links ADD COLUMN episode_id INTEGER REFERENCES episodes(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_seasons_title_id ON seasons(title_id);
CREATE INDEX IF NOT EXISTS idx_episodes_season_id ON episodes(season_id);
CREATE INDEX IF NOT EXISTS idx_media_links_episode_id ON media_links(episode_id);
