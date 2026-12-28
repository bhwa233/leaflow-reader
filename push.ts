import { buildPushPayload } from "@block65/webcrypto-web-push";
import { z } from "zod";
import type { App, Bindings } from "./types.ts";
import { invalid, source } from "./feeds.ts";

const device = z.object({
  endpoint: z.string().max(2048),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
});
async function keys(db: D1Database) {
  const read = () =>
    db
      .prepare("SELECT public,private FROM push_config WHERE id=1")
      .first<{ public: string; private: string }>();
  const saved = await read();
  if (saved) return saved;
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const raw = (await crypto.subtle.exportKey(
    "raw",
    pair.publicKey,
  )) as ArrayBuffer;
  const secret = (await crypto.subtle.exportKey(
    "jwk",
    pair.privateKey,
  )) as JsonWebKey;
  const pub = btoa(String.fromCharCode(...new Uint8Array(raw)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  await db
    .prepare("INSERT OR IGNORE INTO push_config VALUES(1,?,?)")
    .bind(pub, secret.d!)
    .run();
  return (await read())!;
}
export function pushRoutes(app: App) {
  const path = "/library/automation/push";
  app.get(path, async (c) => c.json({ key: (await keys(c.env.DB)).public }));
  app.post(path, async (c) => {
    const subscription = device.parse(await c.req.json());
    const url = new URL(source(subscription.endpoint, {}));
    if (
      url.protocol !== "https:" ||
      !/(^|[.])(push[.]apple[.]com|fcm[.]googleapis[.]com|notify[.]windows[.]com|push[.]services[.]mozilla[.]com)$/.test(
        url.hostname,
      )
    )
      invalid();
    await c.env.DB.prepare("INSERT OR REPLACE INTO push_devices VALUES(?,?)")
      .bind(subscription.endpoint, JSON.stringify(subscription))
      .run();
    return c.json({ ok: true });
  });
  app.delete(path, async (c) => {
    const { endpoint } = z
      .object({ endpoint: z.string() })
      .parse(await c.req.json());
    await c.env.DB.prepare("DELETE FROM push_devices WHERE endpoint=?")
      .bind(endpoint)
      .run();
    return c.json({ ok: true });
  });
}
export async function notify(
  env: Bindings,
  id: string,
  title: string,
  feed: string,
) {
  const devices = await env.DB.prepare(
    "SELECT subscription FROM push_devices",
  ).all<{ subscription: string }>();
  if (!devices.results.length) throw Error("No subscribed device");
  const key = await keys(env.DB);
  let failed = false;
  for (const row of devices.results) {
    const sub = device.parse(JSON.parse(row.subscription));
    try {
      const payload = await buildPushPayload(
        {
          data: JSON.stringify({
            id,
            title: title.slice(0, 240),
            feed: feed.slice(0, 100),
          }),
          options: { ttl: 3600 },
        },
        { ...sub, expirationTime: null },
        {
          subject: "mailto:" + env.ADMIN_EMAIL,
          privateKey: key.private,
          publicKey: key.public,
        },
      );
      const res = await fetch(sub.endpoint, {
        ...payload,
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      });
      await res.body?.cancel();
      if ([404, 410].includes(res.status))
        await env.DB.prepare("DELETE FROM push_devices WHERE endpoint=?")
          .bind(sub.endpoint)
          .run();
      else if (!res.ok) failed = true;
    } catch {
      failed = true;
    }
  }
  if (failed) throw Error("Push failed");
}
