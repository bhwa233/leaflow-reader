import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

export async function scripts(outdir: string) {
  const options = {
    outdir,
    entryNames: "[name]",
    bundle: true,
    format: "iife",
    target: "es2022",
  } as const;
  await build({
    ...options,
    entryPoints: ["web/login.ts", "web/offline.ts", "web/register.ts"],
  });
  const hash = createHash("sha256");
  for (const path of [
    "offline.html",
    "offline.js",
    "icon-192.png",
    "icon-512.png",
    "manifest.webmanifest",
  ])
    hash.update(readFileSync(outdir + "/" + path));
  const revision =
    process.env.WORKERS_CI_COMMIT_SHA ||
    spawnSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).stdout?.trim() ||
    "dev";
  await build({
    ...options,
    entryPoints: ["browser/sw.ts"],
    define: { CACHE_VERSION: JSON.stringify(hash.digest("hex").slice(0, 16)) },
    banner: {
      js: "// Leaflow " + (/^[a-f0-9]{40}$/.test(revision) ? revision : "dev"),
    },
  });
}
