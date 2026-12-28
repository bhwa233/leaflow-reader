import { HTTPException } from "hono/http-exception";
import type { Bindings, ChatOutput } from "./types.ts";
import { workersModels } from "./workersModels.ts";
import { invalid } from "./feeds.ts";

export function answer(output: ChatOutput) {
  const value = output?.response ?? output?.choices?.[0]?.message?.content;
  if (
    typeof value !== "string" ||
    !value.trim() ||
    output?.choices?.[0]?.finish_reason === "length"
  )
    throw new HTTPException(502, { message: "Incomplete AI response" });
  return value.trim();
}

export async function catalog(env: Bindings) {
  const models = new Map(
    Object.entries(workersModels).map(([id, name]) => [
      id,
      { id, name: String(name), description: "", featured: true },
    ]),
  );
  let live = false;
  try {
    if (env.AI?.models) {
      for (let page = 1; page <= 6; page++) {
        const rows = await env.AI.models({ page, per_page: 100 });
        if (!Array.isArray(rows) || !rows.length) break;
        for (const row of rows) {
          const id = row.name;
          if (
            !id?.startsWith("@cf/") ||
            row.task?.name?.toLowerCase() !== "text generation" ||
            row.tags?.some((t) => /deprecated|embedding/i.test(t))
          )
            continue;
          live = true;
          const known = models.get(id);
          models.set(id, {
            id,
            name: known?.name || id.split("/").slice(1).join(" / "),
            description: (row.description || "").slice(0, 450),
            featured: !!known,
          });
        }
        if (rows.length < 100) break;
      }
    }
  } catch {
    live = false;
  }
  return { live, models: [...models.values()] };
}
export async function checkModel(env: Bindings, id: string) {
  if (
    id &&
    !Object.hasOwn(workersModels, id) &&
    !(await catalog(env)).models.some((m) => m.id === id)
  )
    invalid("Unknown model");
}
export async function probe(env: Bindings, id: string) {
  const model = id || env.AI_MODEL;
  if (!env.AI || !model) throw new HTTPException(503);
  const start = Date.now();
  try {
    answer(
      await env.AI.run(model, {
        messages: [{ role: "user", content: "Reply with OK." }],
        temperature: 0.15,
        max_tokens: 128,
        chat_template_kwargs: { enable_thinking: false },
      }),
    );
  } catch {
    throw new HTTPException(502, { message: "Model test failed" });
  }
  return { model, elapsedMs: Math.max(0, Date.now() - start) };
}
