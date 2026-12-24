CREATE TABLE content_cache (entry TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE, kind TEXT NOT NULL, value TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(entry,kind));
CREATE INDEX cache_expiry ON content_cache(expires);
CREATE TABLE cron_runs (started INTEGER PRIMARY KEY, finished INTEGER NOT NULL, attempted INTEGER NOT NULL, succeeded INTEGER NOT NULL, delay INTEGER NOT NULL);
CREATE TRIGGER invalidate_content AFTER UPDATE OF content,url,title,description ON items BEGIN DELETE FROM content_cache WHERE entry=NEW.id; END;
