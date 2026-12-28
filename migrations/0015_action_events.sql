CREATE TABLE action_events(id INTEGER PRIMARY KEY,entry TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,event TEXT NOT NULL,revision INTEGER NOT NULL,UNIQUE(entry,event));
CREATE TRIGGER action_read AFTER UPDATE OF seen ON items WHEN NEW.seen=1 AND OLD.seen=0 AND NEW.actions=OLD.actions BEGIN INSERT OR IGNORE INTO action_events(entry,event,revision) SELECT NEW.id,'read',revision FROM automation WHERE instr(rules,'"status"')>0; END;
CREATE TRIGGER action_star AFTER UPDATE OF star ON items WHEN NEW.star IS NOT NULL AND OLD.star IS NULL AND NEW.actions=OLD.actions BEGIN INSERT OR IGNORE INTO action_events(entry,event,revision) SELECT NEW.id,'collected',revision FROM automation WHERE instr(rules,'"status"')>0; END;
CREATE TABLE push_config(id INTEGER PRIMARY KEY CHECK(id=1),public TEXT NOT NULL,private TEXT NOT NULL);
CREATE TABLE push_devices(endpoint TEXT PRIMARY KEY,subscription TEXT NOT NULL);
