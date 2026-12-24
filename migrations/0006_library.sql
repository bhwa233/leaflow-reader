ALTER TABLE feeds ADD COLUMN checked INTEGER;
ALTER TABLE reading_history ADD COLUMN progress REAL NOT NULL DEFAULT 0;
CREATE TABLE reader_options(id INTEGER PRIMARY KEY CHECK(id=1), oldest INTEGER NOT NULL DEFAULT 0, days INTEGER NOT NULL DEFAULT 0, keep_unread INTEGER NOT NULL DEFAULT 1);
INSERT INTO reader_options(id) VALUES(1);
CREATE VIRTUAL TABLE article_index USING fts5(title,description,content,tokenize='trigram');
INSERT INTO article_index(rowid,title,description,content) SELECT (CASE WHEN id GLOB '[0-9]*' THEN CAST(id AS INTEGER) ELSE -rowid END),title,description,content FROM items;
CREATE TRIGGER search_insert AFTER INSERT ON items BEGIN INSERT INTO article_index(rowid,title,description,content) VALUES((CASE WHEN new.id GLOB '[0-9]*' THEN CAST(new.id AS INTEGER) ELSE -new.rowid END),new.title,new.description,new.content); END;
CREATE TRIGGER search_delete AFTER DELETE ON items BEGIN DELETE FROM article_index WHERE rowid=(CASE WHEN old.id GLOB '[0-9]*' THEN CAST(old.id AS INTEGER) ELSE -old.rowid END); END;
CREATE TRIGGER search_update AFTER UPDATE OF title,description,content ON items BEGIN DELETE FROM article_index WHERE rowid=(CASE WHEN old.id GLOB '[0-9]*' THEN CAST(old.id AS INTEGER) ELSE -old.rowid END); INSERT INTO article_index(rowid,title,description,content) VALUES((CASE WHEN new.id GLOB '[0-9]*' THEN CAST(new.id AS INTEGER) ELSE -new.rowid END),new.title,new.description,new.content); END;
