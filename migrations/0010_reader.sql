ALTER TABLE feeds ADD COLUMN rules TEXT NOT NULL DEFAULT '{}';
ALTER TABLE items ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]';
ALTER TABLE items ADD COLUMN undo_group TEXT;
CREATE INDEX items_undo ON items(undo_group) WHERE undo_group IS NOT NULL;
CREATE INDEX item_url ON items(url,feed,published,id);
