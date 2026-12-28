import { build } from "esbuild";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";

export function releaseNotes() {
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  return JSON.stringify(readFileSync(`releases/v${version}.md`, "utf8"));
}

export async function scripts(outdir: string) {
  // Keep the segmented fonts out of the initial bundle and offline shell.
  for (const kind of ["sans", "serif"]) {
    const src = "node_modules/cn-fontsource-source-han-" + kind + "-sc-vf";
    const dest = outdir + "/assets/han-" + kind;
    mkdirSync(dest, { recursive: true });
    for (const file of readdirSync(src)) {
      if (file.endsWith(".woff2"))
        copyFileSync(src + "/" + file, dest + "/" + file);
    }
    copyFileSync("licenses/source-han-" + kind + ".txt", dest + "/LICENSE.txt");
    const css = readFileSync(src + "/font.css", "utf8")
      .replaceAll(
        /font-family: '[^']+';/g,
        "font-family: 'Leaflow-" + kind + "';",
      )
      .replaceAll("font-display: block", "font-display: swap");
    writeFileSync(dest + "/font.css", css);
  }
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
