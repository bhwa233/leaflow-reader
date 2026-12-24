import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import type { App, Ctx } from "./types.ts";
import { publicAssets } from "./pwa.ts";
import { betterAuth } from "better-auth";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
export const uid = "200000000000010001";
// The deploy button supplies both values as Worker secrets. Requests never
// supply the seed values. D1 batches commit both records or neither.
async function initializeOwner(env: Ctx["env"]) {
  const { DB, INITIAL_EMAIL, INITIAL_PASSWORD: password } = env;
  const email = INITIAL_EMAIL?.trim().toLowerCase();
  if (
    !email ||
    !password ||
    password.length < 12 ||
    password.length > 128 ||
    !z.email().safeParse(email).success
  )
    return;
  if (await DB.prepare("SELECT 1 FROM user LIMIT 1").first()) return;
  const hash = await hashPassword(password);
  const now = new Date().toISOString();
  await DB.batch([
    DB.prepare(
      "INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt) SELECT ?, 'Reader', ?, 1, ?, ? WHERE NOT EXISTS (SELECT 1 FROM user)",
    ).bind(uid, email, now, now),
    DB.prepare(
      "INSERT INTO account (id,accountId,providerId,userId,password,createdAt,updatedAt) SELECT ?, ?, 'credential', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM user WHERE id=? AND email=?) AND NOT EXISTS (SELECT 1 FROM account)",
    ).bind(uid, uid, uid, hash, now, now, uid, email),
  ]);
}
function instance(c: Ctx) {
  return betterAuth({
    appName: "Leaflow",
    baseURL: c.env.BETTER_AUTH_URL || new URL(c.req.url).origin,
    basePath: "/better-auth",
    secret: c.env.BETTER_AUTH_SECRET,
    database: c.env.DB,
    trustedOrigins: c.env.WEB_ORIGIN ? [c.env.WEB_ORIGIN] : [],
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 9,
    },
    session: { expiresIn: 604800, disableSessionRefresh: true },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
  });
}
export function configure(app: App, mcp: typeof import("./mcp.ts").mcp) {
  app.use("*", async (c, next) => {
    const origin = c.req.header("Origin");
    if (
      origin &&
      origin !== new URL(c.req.url).origin &&
      origin !== c.env.WEB_ORIGIN
    )
      return c.json({ code: 403 }, 403);
    return cors({
      origin: c.env.WEB_ORIGIN || new URL(c.req.url).origin,
      credentials: true,
    })(c, next);
  });
  app.use("*", bodyLimit({ maxSize: 1024 * 1024 }));
  app.all("/mcp", mcp);
  app.get("/better-auth/get-providers", (c) => c.json([]));
  app.get("/status/configs", (c) =>
    c.json({
      code: 0,
      data: {
        AI_CHAT_ENABLED: false,
        MAX_SUBSCRIPTIONS: 500,
        AI_SHORTCUTS: [],
        PAYMENT_PLAN_LIST: [],
        PAYMENT_ENABLED: false,
      },
    }),
  );
  app.use("*", async (c, next) => {
    const { DB, BETTER_AUTH_SECRET } = c.env;
    const path = c.req.path;
    if (c.env.ASSETS && publicAssets.has(path) && c.req.method === "GET")
      return c.env.ASSETS.fetch(c.req.raw);
    c.header("Cache-Control", "no-store");
    if (!BETTER_AUTH_SECRET || BETTER_AUTH_SECRET.length < 32)
      return c.json({ code: 503 }, 503);
    const auth = instance(c);
    const signIn =
      path === "/better-auth/sign-in/email" && c.req.method === "POST";
    if (signIn) {
      const now = Date.now(),
        ip = c.req.header("CF-Connecting-IP") || "local";
      const slot = await DB.prepare(
        "INSERT INTO attempts VALUES (?,1,?) ON CONFLICT(ip) DO UPDATE SET failures=CASE WHEN reset<=? THEN 1 ELSE failures+1 END,reset=CASE WHEN reset<=? THEN excluded.reset ELSE reset END RETURNING failures",
      )
        .bind(ip, now + 600000, now, now)
        .first<{ failures: number }>();
      if (!slot || slot.failures > 10)
        return c.json({ message: "Try later" }, 429);

      await initializeOwner(c.env);
      const response = await auth.handler(c.req.raw);
      if (response.ok)
        await DB.prepare("DELETE FROM attempts WHERE ip=?").bind(ip).run();
      return response;
    }
    if (
      (path === "/better-auth/sign-out" && c.req.method === "POST") ||
      (path === "/better-auth/get-session" && c.req.method === "GET")
    )
      return auth.handler(c.req.raw);
    if (path.startsWith("/better-auth/")) return c.notFound();
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session || session.user.id !== uid) {
      if (c.env.ASSETS && c.req.header("Accept")?.includes("text/html"))
        return c.redirect("/login");
      return c.json({ code: 401 }, 401);
    }
    // The personal edition has one fixed user ID. Distinguish re-created accounts too.
    const owner =
      session.user.id + "-" + new Date(session.user.createdAt).getTime();
    if (path === "/library/offline-owner" && c.req.method === "GET")
      return c.json({ owner });
    const scope = c.req.header("X-Leaflow-Owner");
    if ((path === "/library/offline-changes" || scope) && scope !== owner)
      return c.json({ code: 409 }, 409, { "X-Leaflow-Reset": "1" });
    if (path === "/library/password" && c.req.method === "POST") {
      const { currentPassword, newPassword } = await c.req.json<{
        currentPassword: unknown;
        newPassword: unknown;
      }>();
      if (
        typeof currentPassword !== "string" ||
        typeof newPassword !== "string" ||
        newPassword.length < 9 ||
        newPassword.length > 128 ||
        currentPassword === newPassword
      )
        return c.json({ code: 400 }, 400);
      try {
        await auth.api.changePassword({
          headers: c.req.raw.headers,
          body: { currentPassword, newPassword, revokeOtherSessions: true },
        });
      } catch {
        return c.json({ code: 400 }, 400);
      }
      await DB.prepare("DELETE FROM mcp_access").run();
      await DB.prepare("DELETE FROM session WHERE userId=?").bind(uid).run();
      return c.json({ ok: true });
    }
    return next();
  });
}
