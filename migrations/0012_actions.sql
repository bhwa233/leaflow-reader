CREATE TABLE automation(id INTEGER PRIMARY KEY CHECK(id=1), rules TEXT NOT NULL DEFAULT '[]', minutes INTEGER NOT NULL DEFAULT 60, capacity INTEGER NOT NULL DEFAULT 6, revision INTEGER NOT NULL DEFAULT 0);
INSERT INTO automation(id) VALUES(1);
ALTER TABLE items ADD COLUMN actions TEXT NOT NULL DEFAULT '{}';
CREATE TABLE automation_log(id INTEGER PRIMARY KEY,entry TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,rule TEXT NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,due INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL DEFAULT (unixepoch()*1000));
CREATE INDEX action_due ON automation_log(state,due);
CREATE INDEX action_entry ON automation_log(entry);
CREATE INDEX action_created ON automation_log(created);
CREATE TRIGGER apply_actions AFTER INSERT ON items WHEN json_array_length(NEW.actions,'$.jobs')>0 BEGIN UPDATE items SET seen=coalesce(json_extract(NEW.actions,'$.read'),0),star=CASE WHEN json_extract(NEW.actions,'$.star') THEN NEW.inserted END WHERE id=NEW.id; INSERT INTO automation_log(entry,rule,kind,state) SELECT NEW.id,json_extract(value,'$.id'),json_extract(value,'$.kind'),CASE WHEN json_extract(value,'$.kind')='local' THEN 'done' ELSE 'pending' END FROM json_each(NEW.actions,'$.jobs'); END;
CREATE TRIGGER action_revision AFTER UPDATE OF actions ON items WHEN NEW.actions<>OLD.actions BEGIN UPDATE items SET offline_revision=OLD.offline_revision+1 WHERE id=NEW.id; END;
