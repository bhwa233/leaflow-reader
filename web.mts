import { deploymentOverrides } from "./deployment.mts";
import { scripts } from "./browser-assets.mts";
import { build } from "vite";
import {
  readFileSync,
  writeFileSync,
  copyFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import tailwind from "tailwindcss";
import autoprefixer from "autoprefixer";
await build({
  root: "web",
  define: {
    "import.meta.env.VITE_REVISION": JSON.stringify(
      (process.env.GITHUB_SHA ?? "").slice(0, 7),
    ),
  },
  esbuild: { jsx: "automatic" },
  build: {
    rollupOptions: {
      onwarn(warn, forward) {
        if (warn.code !== "MODULE_LEVEL_DIRECTIVE") forward(warn);
      },
    },
    outDir: "../.web",
    emptyOutDir: true,
  },
  css: {
    postcss: {
      plugins: [
        tailwind({
          content: ["./web/*.tsx"],
          corePlugins: { preflight: false },
        }),
        autoprefixer(),
      ],
    },
  },
});
await scripts(".web");
copyFileSync("login.html", ".web/login.html");
type WebConfig = {
  main: string;
  vars: { WEB_ORIGIN?: string };
  assets?: {
    binding: "ASSETS";
    directory: string;
    not_found_handling: "single-page-application";
    run_worker_first: true;
  };
};
const config: WebConfig = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
delete config.vars.WEB_ORIGIN;
const overrides = deploymentOverrides(process.env.LEAFLOW_DEPLOY_TARGET);
if (overrides) {
  const { redirect, ...bindings } = overrides;
  Object.assign(config, bindings);
  Object.assign(config.vars, redirect);
}
config.assets = {
  binding: "ASSETS",
  directory: ".web",
  not_found_handling: "single-page-application",
  run_worker_first: true,
};
writeFileSync("wrangler.web.json", JSON.stringify(config, null, 2));
const dest = ".web/assets/";
for (const f of ["LICENSE", "NOTICE.md"])
  copyFileSync(f, dest + f.split(".")[0] + ".txt");
// @nodable/entities 3.1.0 omits LICENSE from its npm tarball.
// https://github.com/nodable/val-parsers/blob/ac48e7ea591da372be023a481875c747535812b3/LICENSE
let licenses =
  "@nodable/entities 3.1.0\n" +
  readFileSync("licenses/nodable-entities.txt", "utf8");
for (const [path, pkg] of Object.entries(
  JSON.parse(readFileSync("package-lock.json", "utf8")).packages as Record<
    string,
    { dev?: boolean; optional?: boolean; version: string }
  >,
)) {
  if (!path || pkg.dev || pkg.optional) continue;
  for (const name of readdirSync(path).filter((n) =>
    /^(licen[sc]e|notice|copying)(\.|$)/i.test(n),
  )) {
    licenses +=
      "\n" +
      path +
      " " +
      pkg.version +
      "\n" +
      readFileSync(join(path, name), "utf8") +
      "\n";
  }
}
writeFileSync(dest + "THIRD_PARTY_NOTICES.txt", licenses);
