import { hashPassword } from "better-auth/crypto";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { parseEnv } from "node:util";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
const id = "200000000000010001";
export async function seed(
  email: string | undefined,
  password: string | undefined,
  rotate = false,
) {
  if (!email || !password || password.length < 9 || password.length > 128)
    throw Error("Set an email and a password of 9 to 128 characters");
  const hash = await hashPassword(password);
  const quote = (s: string) => "'" + s.replaceAll("'", "''") + "'";
  const date = quote(new Date().toISOString());
  if (rotate)
    return `UPDATE account SET password=${quote(hash)},updatedAt=${date} WHERE providerId='credential' AND userId='${id}' AND EXISTS(SELECT 1 FROM user WHERE id='${id}' AND email=${quote(email.toLowerCase())});
DELETE FROM session WHERE userId='${id}' AND EXISTS(SELECT 1 FROM account WHERE userId='${id}' AND password=${quote(hash)});`;
  return `INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES ('${id}','Reader',${quote(email.toLowerCase())},1,${date},${date}) ON CONFLICT(id) DO NOTHING;
INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES ('${id}','${id}','credential','${id}',${quote(hash)},${date},${date}) ON CONFLICT(id) DO NOTHING;`;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const remote = process.argv.includes("--remote");
  const config = remote
    ? JSON.parse(readFileSync(".wrangler/private/initial.json", "utf8"))
    : parseEnv(readFileSync(".dev.vars", "utf8"));
  const vars = JSON.parse(readFileSync("wrangler.jsonc", "utf8")).vars;
  const email = remote
    ? config.LOGIN_EMAIL
    : config.ADMIN_EMAIL || vars.ADMIN_EMAIL;
  const sql = await seed(
    email,
    config.ADMIN_PASSWORD,
    process.argv.includes("--rotate-password"),
  );
  mkdirSync(".wrangler/private", { recursive: true, mode: 0o700 });
  const file = ".wrangler/private/" + crypto.randomUUID() + ".sql";
  try {
    writeFileSync(file, sql, { mode: 0o600 });
    execFileSync(
      "node_modules/.bin/wrangler",
      [
        "d1",
        "execute",
        "DB",
        remote ? "--remote" : "--local",
        "--file",
        file,
        "--yes",
      ],
      { stdio: "inherit" },
    );
  } finally {
    rmSync(file, { force: true });
  }
}
