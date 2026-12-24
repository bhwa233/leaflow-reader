import { z } from "zod";

const host = z.hostname();
const target = z
  .object({
    worker: z.string().min(1),
    database: z.string().min(1),
    databaseId: z.uuid(),
    domains: z.array(host).min(1),
    legacy: host.optional(),
  })
  .strict();

// Cloudflare Workers Builds only. No VITE_ variables or client assets.
export function deploymentOverrides(raw: string | undefined) {
  if (raw === undefined) return;
  const parsed = target.safeParse(JSON.parse(raw));
  if (!parsed.success) throw Error("Invalid LEAFLOW_DEPLOY_TARGET");
  const t = parsed.data;
  if (t.legacy && (!t.domains.includes(t.legacy) || t.legacy === t.domains[0]))
    throw Error("Legacy host must be a secondary domain");
  return {
    name: t.worker,
    d1_databases: [
      {
        binding: "DB",
        database_name: t.database,
        database_id: t.databaseId,
        migrations_dir: "migrations",
      },
    ],
    routes: t.domains.map((pattern) => ({ pattern, custom_domain: true })),
    redirect: t.legacy
      ? { LEGACY_HOST: t.legacy, PRIMARY_HOST: t.domains[0] }
      : {},
  };
}
