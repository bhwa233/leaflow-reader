CREATE TABLE briefings (day TEXT PRIMARY KEY, report TEXT, fingerprint TEXT, automatic INTEGER NOT NULL DEFAULT 0, lease INTEGER NOT NULL DEFAULT 0, owner TEXT, failures INTEGER NOT NULL DEFAULT 0);
CREATE INDEX items_received ON items(inserted DESC,id DESC);
