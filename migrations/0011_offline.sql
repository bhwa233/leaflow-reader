ALTER TABLE items ADD COLUMN seen_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN star_at INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER items_seen_at AFTER UPDATE OF seen ON items WHEN NEW.seen IS NOT OLD.seen AND NEW.seen_at=OLD.seen_at BEGIN UPDATE items SET seen_at=CAST((julianday('now')-2440587.5)*86400000 AS INTEGER) WHERE id=NEW.id; END;
CREATE TRIGGER items_star_at AFTER UPDATE OF star ON items WHEN NEW.star IS NOT OLD.star AND NEW.star_at=OLD.star_at BEGIN UPDATE items SET star_at=CAST((julianday('now')-2440587.5)*86400000 AS INTEGER) WHERE id=NEW.id; END;
ALTER TABLE items ADD COLUMN offline_revision INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER items_offline_revision AFTER UPDATE OF content,title,url,author,description,attachments ON items BEGIN UPDATE items SET offline_revision=OLD.offline_revision+1 WHERE id=NEW.id; END;
