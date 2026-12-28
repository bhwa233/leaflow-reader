import { notify, pushRoutes } from "./push.ts";
import { z } from "zod";
import { minutes, rule, settings } from "./actionSchema.ts";
import {
  compileRules,
  hooks,
  rewrite,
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
  pushRoutes(app);
  app.get(path, async (c) => {
    const db = c.env.DB;
    const logs = await all(
      db,
      "SELECT l.id,l.created,l.rule,l.kind,l.state,l.attempts,l.error,i.title FROM automation_log l JOIN items i ON i.id=l.entry ORDER BY l.id DESC LIMIT 30",
    );
    return c.json({ ...(await config(db)), logs });
  });
  app.put(path, async (c) => {
    const cfg = settings.parse(await c.req.json());
    compileRules(cfg.rules, c.env);
    const db = c.env.DB;
    const result = await sql(
      db,
      "UPDATE automation SET minutes=?,capacity=?,rules=?,revision=revision+1 WHERE revision=? RETURNING revision",
      cfg.minutes,
      cfg.capacity,
      JSON.stringify(cfg.rules),
      cfg.revision,
    ).first();
    if (!result) return c.json({ error: "conflict" }, 409);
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
      `SELECT i.id,i.seen,i.star,f.url feedUrl,f.siteUrl,i.title,i.url,i.author,i.description,i.content,i.attachments,i.published,i.feed,i.actions,coalesce(f.alias,f.title) sourceName,f.category,f.view FROM items i JOIN feeds f ON f.id=i.feed WHERE f.active=1 ${ids ? "AND i.id IN (SELECT value FROM json_each(?))" : ""} ORDER BY i.published DESC,i.id DESC LIMIT 20 OFFSET ?`,
      ...(ids ? [JSON.stringify(ids)] : []),
      offset || 0,
    );
    const hits = [],
      cmds = [];
    for (const row of rows) {
      const e = match(row);
      if (!e.jobs) continue;
      hits.push({
        id: row.id,
        title: rewrite(row.title, e.rewrites),
        source: row.sourceName,
      });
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
              original: old.original || e.original,
              rewrites: e.rewrites ?? old.rewrites,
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
  await stateChanges(db, env);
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
    let error: string | null = null;
    try {
      const r = cfg.rules.find((r) => r.id === j.rule && r.enabled);
      const hook =
        r && j.kind.startsWith("webhook")
          ? hooks(r)[Number(j.kind.split(":")[1] || 0)]
          : undefined;
      if (
        !r ||
        !(j.kind.startsWith("webhook")
          ? hook
          : r.actions.some((a) => a === j.kind))
      )
        state = "cancelled";
      else if (j.attempts > 3) state = "failed";
      else {
        const row = await sql(
          db,
          "SELECT i.id,i.url,i.title,i.author,i.description,i.published,i.actions,i.content,i.guid,i.attachments,i.inserted,i.feed,f.title source,f.siteUrl,f.description feedDescription,f.view FROM items i JOIN feeds f ON i.feed=f.id WHERE i.id=? AND f.active=1",
          j.entry,
        ).first<{
          actions: string;
          id: string;
          title: string;
          source: string;
          content: string;
          attachments: string;
          feed: string;
          inserted: string;
          published: string;
          guid: string;
          siteUrl: string;
          feedDescription: string;
          view: number;
        }>();
        if (!row) state = "cancelled";
        else if (j.kind === "notify")
          await notify(env, j.entry, row.title || "Leaflow", row.source);
        else if (hook) {
          const url = source(hook, env);
          if (!url.startsWith("https://")) invalid();
          const {
            actions,
            content,
            guid,
            attachments,
            inserted,
            feed,
            siteUrl,
            feedDescription,
            view,
            ...entry
          } = row;
          const media = JSON.parse(attachments);
          const extra = r.extended
            ? {
                feed: {
                  id: feed,
                  title: row.source,
                  siteUrl,
                  description: feedDescription,
                },
                view,
              }
            : {};
          const response = await fetch(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": j.rule + "-" + j.entry,
            },
            redirect: "manual",
            signal: AbortSignal.timeout(8000),
            body: JSON.stringify({
              ...extra,
              entry: r.extended
                ? {
                    ...entry,
                    feedId: feed,
                    content,
                    guid,
                    attachments: media,
                    media,
                    publishedAt: row.published,
                    insertedAt: inserted,
                  }
                : entry,
              rule: r.name,
              tags: JSON.parse(actions).tags,
            }),
          });
          await response.body?.cancel();
          if (!response.ok) {
            error = "HTTP " + response.status;
            throw Error("Webhook failed");
          }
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
    } catch (e) {
      error ??= e instanceof Error ? e.name : "Error";
      state = j.attempts >= 3 ? "failed" : "pending";
    }
    await sql(
      db,
      "UPDATE automation_log SET state=?,error=?,due=? WHERE id=? AND attempts=? AND state='pending'",
      state,
      error,
      Date.now() + 60000 * j.attempts,
      j.id,
      j.attempts,
    ).run();
  }
}

// Read/star writes also arrive through offline replay and bulk operations.
async function stateChanges(db: D1Database, env: Bindings) {
  const changes = await all<
    Candidate & {
      id: string;
      seq: number;
      event: string;
      actions: string;
      revision: number;
    }
  >(
    db,
    "SELECT a.id seq,a.event,a.revision,i.*,f.url feedUrl,f.siteUrl,coalesce(f.alias,f.title) sourceName,f.category,f.view FROM action_events a JOIN items i ON i.id=a.entry JOIN feeds f ON f.id=i.feed ORDER BY a.id LIMIT 12",
  );
  if (!changes.length) return;
  const cfg = await config(db);
  for (const item of changes) {
    const old = JSON.parse(item.actions) as Effects;
    const already = new Set(old.jobs?.map((j) => j.id));
    const eligible = cfg.rules.filter(
      (r) =>
        r.enabled &&
        !already.has(r.id) &&
        r.conditions.some((c) => c.field === "status"),
    );
    const effect =
      cfg.revision === item.revision
        ? compileRules(eligible, env)(item, item.event)
        : {};
    const done = sql(
      db,
      "DELETE FROM action_events WHERE id=? AND entry=?",
      item.seq,
      item.id,
    );
    if (!effect.jobs) {
      await done.run();
      continue;
    }
    const merged = {
      ...old,
      ...effect,
      tags: [...new Set([...(old.tags || []), ...(effect.tags || [])])],
      jobs: [...(old.jobs || []), ...effect.jobs],
      rewrites: [...(old.rewrites || []), ...(effect.rewrites || [])],
    };
    await db.batch([
      sql(
        db,
        "UPDATE items SET actions=?,seen=max(seen,?),star=CASE WHEN ? THEN coalesce(star,?) ELSE star END WHERE id=? AND actions=? AND EXISTS(SELECT 1 FROM action_events WHERE id=? AND revision=(SELECT revision FROM automation))",
        JSON.stringify(merged),
        Number(!!effect.read),
        Number(!!effect.star),
        new Date().toISOString(),
        item.id,
        item.actions,
        item.seq,
      ),
      sql(
        db,
        "INSERT INTO automation_log(entry,rule,kind,state) SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.kind'),CASE WHEN json_extract(value,'$.kind')='local' THEN 'done' ELSE 'pending' END FROM json_each(?) WHERE changes()>0",
        item.id,
        JSON.stringify(effect.jobs),
      ),
      sql(
        db,
        "DELETE FROM action_events WHERE id=? AND EXISTS(SELECT 1 FROM items WHERE id=? AND actions=?)",
        item.seq,
        item.id,
        JSON.stringify(merged),
      ),
    ]);
  }
}
