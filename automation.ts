import { z } from "zod";
import { minutes, rule, settings } from "./actionSchema.ts";
import {
  compileRules,
  config,
  type Candidate,
  type Effects,
} from "./actions.ts";
import { sql, all } from "./store.ts";
import { source, invalid } from "./feeds.ts";
import { prepareAI } from "./content.ts";
import type { App, Bindings } from "./types.ts";

const path = "/library/automation";
const history = z.object({
  rule,
  ids: z
    .array(z.string().regex(/^\d{18}$/))
    .max(20)
    .optional(),
  offset: z.number().int().min(0).optional(),
});
const selection = z.object({
  ids: z.array(z.string().regex(/^\d{18}$/)).min(1),
  minutes: minutes.nullable(),
});
export function automationRoutes(app: App) {
  app.get(path, async (c) => {
    const db = c.env.DB;
    const logs = await all(
      db,
      "SELECT l.id,l.created,l.rule,l.kind,l.state,i.title FROM automation_log l JOIN items i ON i.id=l.entry ORDER BY l.id DESC LIMIT 30",
    );
    return c.json({ ...(await config(db)), logs });
  });
  app.put(path, async (c) => {
    const cfg = settings.parse(await c.req.json());
    compileRules(cfg.rules, c.env);
    const db = c.env.DB;
    const [result] = await db.batch([
      sql(
        db,
        "UPDATE automation SET minutes=?,capacity=?,rules=?,revision=revision+1 WHERE revision=? RETURNING revision",
        cfg.minutes,
        cfg.capacity,
        JSON.stringify(cfg.rules),
        cfg.revision,
      ),
      sql(
        db,
        "UPDATE feeds SET next=min(next,unixepoch()*1000+?*60000) WHERE changes()>0 AND active=1 AND failures=0 AND minutes IS NULL",
        cfg.minutes,
      ),
    ]);
    if (!result.results.length) return c.json({ error: "conflict" }, 409);
    return c.json({ ok: true });
  });
  app.put(path + "/interval", async (c) => {
    const { ids, minutes: m } = selection.parse(await c.req.json());
    await sql(
      c.env.DB,
      "UPDATE feeds SET minutes=?,next=CASE WHEN failures>0 OR next=0 THEN next ELSE coalesce(checked,unixepoch()*1000)+coalesce(?,(SELECT minutes FROM automation))*60000 END WHERE active=1 AND id IN(SELECT value FROM json_each(?))",
      m,
      m,
      JSON.stringify(ids),
    ).run();
    return c.json({ ok: true });
  });
  app.post(path + "/preview", async (c) => {
    const { rule: r, ids, offset } = history.parse(await c.req.json());
    const match = compileRules([{ ...r, enabled: true }], c.env),
      db = c.env.DB;
    const rows = await all<Candidate & { id: string; actions: string }>(
      db,
      `SELECT i.id,i.title,i.url,i.author,i.description,i.content,i.attachments,i.published,i.feed,i.actions,coalesce(f.alias,f.title) sourceName,f.category,f.view FROM items i JOIN feeds f ON f.id=i.feed WHERE f.active=1 ${ids ? "AND i.id IN (SELECT value FROM json_each(?))" : ""} ORDER BY i.published DESC,i.id DESC LIMIT 20 OFFSET ?`,
      ...(ids ? [JSON.stringify(ids)] : []),
      offset || 0,
    );
    const hits = [],
      cmds = [];
    for (const row of rows) {
      const e = match(row);
      if (!e.jobs) continue;
      hits.push({ id: row.id, title: row.title, source: row.sourceName });
      if (ids) {
        const old = JSON.parse(row.actions) as Effects;
        const tags = [...new Set([...(old.tags || []), ...(e.tags || [])])];
        cmds.push(
          sql(
            db,
            `UPDATE items SET seen=max(seen,?),star=CASE WHEN ? THEN coalesce(star,?) ELSE star END,actions=? WHERE id=? AND actions=?`,
            Number(!!e.read),
            Number(!!e.star),
            new Date().toISOString(),
            JSON.stringify({
              ...old,
              tags,
              hide: old.hide || e.hide,
              full: old.full || e.full,
            }),
            row.id,
            row.actions,
          ),
        );
      }
    }
    if (cmds.length) await db.batch(cmds);
    return c.json({ hits, count: rows.length });
  });
  app.get(path + "/hidden", async (c) =>
    c.json({
      items: await all(
        c.env.DB,
        "SELECT id,title FROM items WHERE json_extract(actions,'$.hide')=1 ORDER BY published DESC LIMIT 50",
      ),
    }),
  );
  app.post(path + "/show", async (c) => {
    const { id } = z
      .object({ id: z.string().regex(/^\d{18}$/) })
      .parse(await c.req.json());
    await sql(
      c.env.DB,
      "UPDATE items SET actions=json_remove(actions,'$.hide') WHERE id=?",
      id,
    ).run();
    return c.json({ ok: true });
  });
}

type Job = {
  id: number;
  entry: string;
  rule: string;
  kind: string;
  attempts: number;
};
export async function runJobs(env: Bindings) {
  const db = env.DB;
  const jobs = await all<Job>(
    db,
    "UPDATE automation_log SET attempts=attempts+1,due=? WHERE id IN (SELECT id FROM automation_log WHERE state='pending' AND due<=? ORDER BY due,id LIMIT 3) RETURNING *",
    Date.now() + 900000,
    Date.now(),
  );
  if (!jobs.length) return;
  const cfg = await config(db);
  for (const j of jobs) {
    let state = "done";
    try {
      const r = cfg.rules.find((r) => r.id === j.rule && r.enabled);
      if (
        !r ||
        !(j.kind === "webhook"
          ? r.webhook
          : r.actions.some((a) => a === j.kind))
      )
        state = "cancelled";
      else if (j.attempts > 3) state = "failed";
      else {
        const row = await sql(
          db,
          "SELECT i.id,i.url,i.title,i.author,i.description,i.published,i.actions,f.title source FROM items i JOIN feeds f ON i.feed=f.id WHERE i.id=? AND f.active=1",
          j.entry,
        ).first<{ actions: string; id: string }>();
        if (!row) state = "cancelled";
        else if (j.kind === "webhook") {
          const url = source(r.webhook, env);
          if (!url.startsWith("https://")) invalid();
          const { actions, ...entry } = row;
          const response = await fetch(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": j.rule + "-" + j.entry,
            },
            redirect: "error",
            signal: AbortSignal.timeout(8000),
            body: JSON.stringify({
              entry,
              rule: r.name,
              tags: JSON.parse(actions).tags,
            }),
          });
          await response.body?.cancel();
          if (!response.ok) throw Error("Webhook failed");
        } else {
          const label = await prepareAI(
            env,
            j.entry,
            j.kind,
            r.language,
            !!JSON.parse(row.actions).full,
          );
          if (label)
            await sql(
              db,
              "UPDATE items SET actions=json_insert(actions,'$.tags[#]',?) WHERE id=? AND NOT EXISTS(SELECT 1 FROM json_each(actions,'$.tags') WHERE value=?)",
              label,
              j.entry,
              label,
            ).run();
        }
      }
    } catch {
      state = j.attempts >= 3 ? "failed" : "pending";
    }
    await sql(
      db,
      "UPDATE automation_log SET state=?,due=? WHERE id=? AND attempts=?",
      state,
      Date.now() + 60000 * j.attempts,
      j.id,
      j.attempts,
    ).run();
  }
}
