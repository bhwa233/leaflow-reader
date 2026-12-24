import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
const db = new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys=ON");
for (const f of readdirSync("migrations").sort()) {
  if (f.startsWith("0008_"))
    db.exec(`
 INSERT INTO feeds(id,url,title,created,checked) VALUES ('1','https://rsshub.app/example','Original','2025',123);
 INSERT INTO items(id,feed,guid,title,published,inserted,seen,star) VALUES ('2','1','x','Preserved','2025','2025',1,'2025');
 INSERT INTO reading_history VALUES('2',123,0.42);
 `);
  db.exec(readFileSync("migrations/" + f, "utf8"));
}
const row = db
  .prepare(
    "SELECT f.url,fetch_url,last_success,seen,star,progress FROM feeds f JOIN items i ON i.feed=f.id JOIN reading_history h ON h.entry=i.id",
  )
  .get();
assert.deepEqual(
  { ...row },
  {
    url: "https://rsshub.app/example",
    fetch_url: null,
    last_success: 123,
    seen: 1,
    star: "2025",
    progress: 0.42,
  },
);
assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
for (const [query, index] of [
  [
    "SELECT id FROM feeds WHERE active=1 AND lease<=123 AND next<=123 ORDER BY next,id LIMIT 6",
    "due_active",
  ],
  [
    "SELECT id FROM items WHERE feed='1' ORDER BY published DESC,id DESC LIMIT 40",
    "feed_timeline",
  ],
  [
    "SELECT id FROM items WHERE star IS NOT NULL ORDER BY star DESC,id DESC LIMIT 40",
    "starred_timeline",
  ],
]) {
  const plan = db
    .prepare("EXPLAIN QUERY PLAN " + query)
    .all()
    .map((r) => r.detail)
    .join(" ");
  console.log(plan);
  assert.ok(plan.includes(index));
}
db.close();
console.log(
  "PASS upgrade from 0007 preserves feeds, read state, bookmarks and progress",
);
