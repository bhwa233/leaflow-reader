import { build } from "esbuild";
import { readFileSync, writeFileSync, cpSync, copyFileSync } from "node:fs";
import postcss from "postcss";
import tailwind from "tailwindcss";
import { scripts, releaseNotes } from "./browser-assets.mts";
const dir = ".ui-test";
cpSync("web/public", dir, { recursive: true });
copyFileSync("login.html", dir + "/login.html");
await scripts(dir);
await build({
  entryPoints: ["web/main.tsx"],
  bundle: true,
  jsx: "automatic",
  define: {
    "import.meta.env.VITE_RELEASE_NOTES": releaseNotes(),
    "process.env.NODE_ENV": '"development"',
  },
  outfile: dir + "/dev.js",
});
const css = await postcss([
  tailwind({ content: ["./web/*.tsx"], corePlugins: { preflight: false } }),
]).process(
  readFileSync("web/style.css", "utf8") +
    readFileSync("web/settings.css", "utf8") +
    readFileSync("web/automation.css", "utf8"),
  { from: "web/style.css" },
);
writeFileSync(dir + "/dev.css", css.css);
writeFileSync(
  dir + "/index.html",
  readFileSync("web/index.html", "utf8")
    .replace("/main.tsx", "/dev.js")
    .replace("</head>", '<link rel="stylesheet" href="/dev.css"></head>'),
);
