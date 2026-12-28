import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type {
  App,
  Bindings,
  ChatInput,
  ChatOutput,
  AISettings,
} from "./types.ts";
import { invalid, source } from "./feeds.ts";

import { catalog, probe, checkModel } from "./workerCatalog.ts";
import { workersModels } from "./workersModels.ts";

const workersConfig = z
  .object({
    enabled: z.literal(false),
    workersModel: z.string().max(200).optional(),
    fallback: z.boolean().optional(),
  })
  .strict();

const config = z
  .object({
    enabled: z.literal(true),
    endpoint: z.string().trim().max(1024),
    model: z.string().trim().min(1).max(200),
    key: z
      .string()
      .trim()
      .regex(/^[!-~]{1,4096}$/)
      .optional(),
  })
  .strict();
type Stored = {
  enabled: number;
  endpoint: string;
  model: string;
  iv: string;
  ciphertext: string;
};
const read = (db: D1Database) =>
  db.prepare("SELECT * FROM ai_provider WHERE id=1").first<Stored>();
async function settings(db: D1Database) {
  const row = await db
    .prepare(
      "SELECT w.model AS workersModel,w.fallback, p.* FROM workers_ai w LEFT JOIN ai_provider p ON p.id=w.id WHERE w.id=1",
    )
    .first<
      Stored & { workersModel: string; fallback: number; id: number | null }
    >();
  if (!row) throw new HTTPException(500);
  return {
    custom: row.id ? row : null,
    workersModel: row.workersModel,
    fallback: !!row.fallback,
  };
}
const encoder = new TextEncoder();
function normalize(raw: string) {
  if (!raw.startsWith("https://")) invalid();
  const url = new URL(source(raw, {}));
  if (
    url.protocol !== "https:" ||
    url.search ||
    raw.includes("#") ||
    raw.includes("?")
  )
    invalid();
  return url.href.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
}
async function params(env: Bindings, endpoint: string, iv: string) {
  const secret = env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new HTTPException(503);
  const master = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    "HKDF",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode("leaflow/byok/v1"),
      info: encoder.encode(endpoint),
    },
    master,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return {
    key,
    algorithm: {
      name: "AES-GCM",
      iv: Uint8Array.from(atob(iv), (c) => c.charCodeAt(0)),
    },
  };
}
async function unseal(env: Bindings, row: Stored) {
  const { key, algorithm } = await params(env, row.endpoint, row.iv);
  const data = Uint8Array.from(atob(row.ciphertext), (c) => c.charCodeAt(0));
  try {
    return new TextDecoder().decode(
      await crypto.subtle.decrypt(algorithm, key, data),
    );
  } catch {
    throw new HTTPException(409, { message: "Re-enter API key" });
  }
}
const completion = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().trim().min(1) }),
        finish_reason: z.string().nullish(),
      }),
    )
    .min(1),
});
async function chat(
  endpoint: string,
  model: string,
  token: string,
  messages: ChatInput["messages"],
): Promise<ChatOutput> {
  const fail = () =>
    new HTTPException(502, { message: "Provider request failed" });
  const r = await fetch(normalize(endpoint) + "/chat/completions", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, messages, stream: false }),
    redirect: "manual",
    signal: AbortSignal.timeout(60000),
  }).catch(() => {
    throw fail();
  });
  if (!r.ok || !r.body) {
    await r.body?.cancel();
    throw fail();
  }
  let raw = "",
    size = 0;
  const decoder = new TextDecoder();
  for await (const part of r.body) {
    size += part.byteLength;
    if (size > 1048576) throw fail();
    raw += decoder.decode(part, { stream: true });
  }
  try {
    const result = completion.parse(JSON.parse(raw + decoder.decode()))
      .choices[0];
    if (result.finish_reason === "length") throw fail();
    return { response: result.message.content };
  } catch {
    throw fail();
  }
}
export async function provider(env: Bindings): Promise<Bindings> {
  const { custom: row, workersModel, fallback } = await settings(env.DB);
  if (!row?.enabled)
    return workersModel
      ? {
          ...env,
          AI_MODEL: workersModel,
          AI_FALLBACK:
            fallback && workersModel !== env.AI_MODEL
              ? env.AI_MODEL
              : undefined,
        }
      : env;
  const token = await unseal(env, row);
  return {
    ...env,
    AI_MODEL: JSON.stringify(["byok", row.endpoint, row.model, row.iv]),
    AI: {
      run: (_, input) => chat(row.endpoint, row.model, token, input.messages),
    },
  };
}
export function providerRoutes(app: App) {
  const path = "/library/provider";
  app.get(path, async (c) => {
    const { custom: row, workersModel, fallback } = await settings(c.env.DB);
    return c.json({
      workersModel,
      fallback,
      defaultModel: c.env.AI_MODEL ?? "",
      enabled: !!row?.enabled,
      endpoint: row?.endpoint ?? "https://api.openai.com/v1",
      model: row?.model ?? "",
      configured: !!row,
    } satisfies AISettings);
  });
  app.get(path + "/models", async (c) => c.json(await catalog(c.env)));
  app.post(path + "/test", async (c) => {
    if (c.req.header("X-Leaflow-BYOK") !== "1") invalid();
    const { workersModel } = z
      .object({ workersModel: z.string().max(200) })
      .strict()
      .parse(await c.req.json());
    await checkModel(c.env, workersModel);
    return c.json(await probe(c.env, workersModel));
  });
  app.post(path, async (c) => {
    if (c.req.header("X-Leaflow-BYOK") !== "1") invalid();
    const body = await c.req.json<unknown>();
    const db = c.env.DB;
    const workers = workersConfig.safeParse(body);
    if (workers.success) {
      const disable = db.prepare("UPDATE ai_provider SET enabled=0 WHERE id=1");
      const model = workers.data.workersModel;
      if (model && !Object.hasOwn(workersModels, model)) {
        await checkModel(c.env, model);
        await probe(c.env, model);
      }
      if (model === undefined) await disable.run();
      else
        await db.batch([
          disable,
          db
            .prepare(
              "UPDATE workers_ai SET model=?,fallback=coalesce(?,fallback) WHERE id=1",
            )
            .bind(
              model,
              workers.data.fallback === undefined
                ? null
                : Number(workers.data.fallback),
            ),
        ]);
      return c.json({ ok: true });
    }
    const b = config.parse(body);
    const endpoint = normalize(b.endpoint);
    const row = await read(db);
    // A saved credential must never be forwarded to a newly supplied endpoint.
    if (!b.key && (!row || row.endpoint !== endpoint))
      invalid("Re-enter API key");
    const token = b.key || (row && (await unseal(c.env, row)));
    if (!token) invalid();
    await chat(endpoint, b.model, token, [
      { role: "user", content: "Reply with OK." },
    ]);
    if (!b.key && row) {
      const result = await db
        .prepare("UPDATE ai_provider SET enabled=1,model=? WHERE id=1 AND iv=?")
        .bind(b.model, row.iv)
        .run();
      if (!result.meta.changes) throw new HTTPException(409);
    } else {
      const iv = btoa(
        String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12))),
      );
      const { key, algorithm } = await params(c.env, endpoint, iv);
      const cipher = await crypto.subtle.encrypt(
        algorithm,
        key,
        encoder.encode(token),
      );
      await db
        .prepare(
          "INSERT OR REPLACE INTO ai_provider(id,enabled,endpoint,model,iv,ciphertext) VALUES(1,1,?,?,?,?)",
        )
        .bind(
          endpoint,
          b.model,
          iv,
          btoa(String.fromCharCode(...new Uint8Array(cipher))),
        )
        .run();
    }
    return c.json({ ok: true });
  });
  app.delete(path, async (c) => {
    if (c.req.header("X-Leaflow-BYOK") !== "1") invalid();
    await c.env.DB.prepare("DELETE FROM ai_provider").run();
    return c.json({ ok: true });
  });
}
