CREATE TABLE reading_history(entry TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE, opened INTEGER NOT NULL);
CREATE INDEX recent_reads ON reading_history(opened DESC,entry DESC);
CREATE TABLE preferences(tab TEXT PRIMARY KEY, payload TEXT NOT NULL, updated TEXT NOT NULL);
