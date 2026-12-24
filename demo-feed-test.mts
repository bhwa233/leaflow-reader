import assert from "node:assert/strict";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const result = await build({
  entryPoints: ["demo.ts"],
  bundle: true,
  format: "esm",
  conditions: ["workerd", "worker", "browser"],
  write: false,
});
const upstream = "https://blog.cloudflare.com/rss/";
const requests: string[] = [];
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: "leaflow-demo",
        modules: true,
        script: result.outputFiles[0].text,
        compatibilityDate: "2026-05-01",
        outboundService: async (request) => {
          requests.push(request.url);
          if (requests.length === 1)
            return Response.redirect("https://example.org/");
          return new Response(`<rss><channel><title>Cloudflare Blog</title>
        <item><title>Example</title><link>https://blog.cloudflare.com/example/</link>
        <description>Short summary</description><content:encoded><![CDATA[<p>Full article</p>]]></content:encoded></item>
        <item><title>Other host</title><link>https://example.org/</link><description>Other</description></item>
      </channel></rss>`);
        },
      },
    ],
  }),
);
try {
  const read = async () => {
    const r = await mf.dispatchFetch(
      "https://demo.example.org/demo/news?url=https://example.org/",
    );
    assert.equal(r.status, 200);
    return r.json() as Promise<{ url: string; content: string; id: string }[]>;
  };
  assert.deepEqual(await read(), []);
  const items = await read();
  assert.equal(items.length, 1);
  assert.equal(items[0].url, "https://blog.cloudflare.com/example/");
  assert.equal(items[0].content, "<p>Short summary</p>");
  assert.match(items[0].id, /^[\w-]+$/);
  assert.deepEqual(requests, [upstream, upstream]);
  console.log(
    "PASS demo fixed RSS source, redirect fallback and summary isolation",
  );
} finally {
  await mf.dispose();
}
