import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.equal(lock.version, version);
assert.equal(lock.packages[""].version, version);
const file = `releases/v${version}.md`;
const notes = readFileSync(file, "utf8");
const sections = notes.split(/^## /m);
for (const [heading, language] of [
  ["简体中文", /\p{Script=Han}/u],
  ["English", /[A-Za-z]/],
] as const) {
  const section = sections.find((part) => part.startsWith(heading + "\n"));
  assert(
    section && language.test(section.slice(heading.length)),
    `${file} needs release notes in ${heading}`,
  );
}
