import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { mf } from "./local.mts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
const base = "http://127.0.0.1:8787";
const fixture = http.createServer((_r, res) =>
  res.end(readFileSync("sample.xml")),
);
await new Promise<void>((r) => fixture.listen(8792, "127.0.0.1", r));
const headers: Record<string, string> = {
  "Content-Type": "application/json",
  origin: base,
  "X-Folo-MCP": "1",
};
const post = (p: string, b: unknown) =>
  fetch(base + p, { method: "POST", headers, body: JSON.stringify(b) });
async function client(writable: boolean) {
  const { token } = (await (
    await post("/library/mcp", { writable })
  ).json()) as { token: string };
  const cli = new Client({ name: "reader-test", version: "1" });
  await cli.connect(
    new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + token } },
    }),
  );
  return cli;
}
try {
  assert.equal((await post("/library/mcp", { writable: true })).status, 401);
  const r = await post("/better-auth/sign-in/email", {
    email: "reader@example.org",
    password: "local-test-only-123",
  });
  headers.cookie = r.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await post("/mcp", {})).status, 401);
  const ro = await client(false);
  assert.equal((await ro.listTools()).tools.length, 5);
  assert.ok(
    (
      await ro.callTool({
        name: "add_feed",
        arguments: { url: "https://example.org/" },
      })
    ).isError,
  );
  const rw = await client(true);
  await assert.rejects(ro.listTools());
  assert.equal((await rw.listTools()).tools.length, 8);
  const call = async (name: string, args = {}) => {
    const result = CallToolResultSchema.parse(
      await rw.callTool({ name, arguments: args }),
    );
    assert.ok(result.content[0].type === "text");
    assert.ok(!result.isError, name);
    return JSON.parse(result.content[0].text);
  };
  await call("add_feed", { url: "https://example.org/demo.xml" });
  assert.equal((await call("list_feeds")).length, 1);
  const entryId = (await call("get_unread"))[0].id;
  assert.equal(
    (await call("search_entries", { query: "Reading" }))[0].id,
    entryId,
  );
  assert.ok((await call("get_entry", { entryId })).content.includes("D1"));
  await call("mark_read", { entryId });
  assert.equal((await call("get_unread")).length, 0);
  await call("star_entry", { entryId });
  assert.ok((await call("list_entries"))[0].star);
  await fetch(base + "/library/mcp", { method: "DELETE", headers });
  await assert.rejects(rw.listTools());
  await rw.close();
  await ro.close();
  console.log(
    "PASS MCP SDK transport, eight tools, read-only scope, rotation, revocation",
  );
} finally {
  fixture.close();
  await mf.dispose();
}
