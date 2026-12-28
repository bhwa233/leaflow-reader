import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { build } from "esbuild";
const result = await build({
  entryPoints: ["worker.ts"],
  tsconfigRaw: {},
  bundle: true,
  conditions: ["workerd", "worker", "browser"],
  external: ["node:*", "cloudflare:*"],
  format: "esm",
  write: false,
});
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: "folo",
        modules: true,
        script: result.outputFiles[0].text,
        compatibilityFlags: ["nodejs_compat"],
        compatibilityDate: "2026-05-01",
        d1Databases: ["DB"],
        bindings: {
          ADMIN_EMAIL: "reader@example.org",
          INITIAL_EMAIL: "reader@example.org",
          INITIAL_PASSWORD: "local-test-only-123",
          BETTER_AUTH_SECRET: crypto.randomUUID(),
          WEB_ORIGIN: "http://localhost:2234",
          RSSHUB_BASE: "https://example.org",
        },
        outboundService: async (request) => {
          const u = new URL(request.url);
          if (u.hostname === "fcm.googleapis.com" && u.pathname === "/mock") {
            return new Response(null, {
              status:
                request.headers.get("authorization")?.startsWith("vapid ") &&
                request.headers.get("content-encoding") === "aes128gcm" &&
                (await request.arrayBuffer()).byteLength > 100
                  ? 201
                  : 400,
            });
          }
          if (
            u.hostname === "example.org" &&
            u.pathname.startsWith("/extended")
          ) {
            const b = (await request.json()) as {
              entry: { content: string; media: unknown[] };
              feed: { title: string };
            };
            return new Response(null, {
              status:
                b.entry.content.includes("Article") &&
                b.entry.media.length === 1 &&
                b.feed.title === "Jobs"
                  ? 204
                  : 400,
            });
          }
          if (u.hostname === "example.org" && u.pathname === "/hook") {
            const body = (await request.json()) as {
              entry: { title: string };
              tags: string[];
            };
            if (
              request.method !== "POST" ||
              !request.headers.get("Idempotency-Key") ||
              body.entry.title !== "Two" ||
              !body.tags.includes("audio")
            )
              return new Response("bad", { status: 400 });
            return new Response(null, { status: 204 });
          }
          if (u.hostname === "example.org" && u.pathname === "/fail-hook")
            return new Response("retry", { status: 503 });
          if (
            u.hostname === "example.org" &&
            u.pathname === "/redirect/chat/completions"
          )
            return Response.redirect(
              "https://example.org/v1/chat/completions",
              307,
            );
          if (
            u.hostname === "example.org" &&
            u.pathname === "/v1/chat/completions"
          ) {
            const body = (await request.json()) as {
              model: string;
              messages: { content: string }[];
            };
            if (
              request.method !== "POST" ||
              request.headers.get("Authorization") !==
                "Bearer mock-provider-token" ||
              body.model === "bad"
            )
              return new Response("unauthorized", { status: 401 });
            return Response.json({
              choices: [
                {
                  message: { content: body.model + " response" },
                  finish_reason: "stop",
                },
              ],
            });
          }
          if (u.hostname !== "example.org") throw Error("Unexpected host");
          return fetch("http://127.0.0.1:8792" + u.pathname, {
            headers: Object.fromEntries(request.headers),
            redirect: "manual",
          });
        },
      },
    ],
    host: "127.0.0.1",
    port: 8787,
  }),
);
const db = await mf.getD1Database("DB");
await db.exec(readFileSync("migrations/0001_reader.sql", "utf8"));
await db.exec(readFileSync("migrations/0002_content.sql", "utf8"));
await db.exec(readFileSync("migrations/0003_better_auth.sql", "utf8"));
await db.exec(readFileSync("migrations/0004_briefings.sql", "utf8"));
await db.exec(readFileSync("migrations/0005_reading.sql", "utf8"));
await db.exec(readFileSync("migrations/0006_library.sql", "utf8"));
await db.exec(readFileSync("migrations/0007_mcp.sql", "utf8"));
await db.exec(readFileSync("migrations/0008_refresh.sql", "utf8"));
await db.exec(readFileSync("migrations/0009_byok.sql", "utf8"));
await db.exec(readFileSync("migrations/0010_reader.sql", "utf8"));
await db.exec(readFileSync("migrations/0011_offline.sql", "utf8"));
await db.exec(readFileSync("migrations/0012_actions.sql", "utf8"));
await db.exec(readFileSync("migrations/0013_workers_ai.sql", "utf8"));
await db.exec(readFileSync("migrations/0014_ai_fallback.sql", "utf8"));
await db.exec(readFileSync("migrations/0015_action_events.sql", "utf8"));
await mf.ready;
export { mf, db };
