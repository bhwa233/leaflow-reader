// Public sandbox. It has only a static assets binding, no private API or database.
import { publicAssets } from "./pwa.ts";
export default {
  async fetch(request: Request, env: { ASSETS: Fetcher }) {
    const url = new URL(request.url);
    const path = url.pathname;
    const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
    if (request.method === "POST") {
      if (request.headers.get("Origin") !== url.origin)
        return new Response(null, { status: 403 });
      const login = path === "/better-auth/sign-in/email";
      if (!login && path !== "/better-auth/sign-out")
        return new Response(null, { status: 404 });
      if (login) {
        const body = await request
          .json<{ email?: string; password?: string }>()
          .catch(() => null);
        if (body?.email !== "test" || body?.password !== "test")
          return Response.json(
            { error: "Invalid demo login" },
            { status: 401, headers },
          );
      }
      return Response.json(
        { ok: true },
        {
          headers: {
            ...headers,
            "Set-Cookie":
              "__Host-leaflow-demo=public; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=" +
              (login ? 86400 : 0),
          },
        },
      );
    }
    if (!["GET", "HEAD"].includes(request.method))
      return new Response(null, { status: 405 });
    if (publicAssets.has(path) && path !== "/login")
      return env.ASSETS.fetch(request);
    if (
      path !== "/login" &&
      !request.headers
        .get("Cookie")
        ?.split(/;\s*/)
        .includes("__Host-leaflow-demo=public")
    ) {
      return request.headers.get("Accept")?.includes("text/html")
        ? Response.redirect(url.origin + "/login", 302)
        : Response.json({ error: "Login required" }, { status: 401, headers });
    }
    if (path.startsWith("/assets/")) return env.ASSETS.fetch(request);
    if (path !== "/" && path !== "/login")
      return new Response(null, { status: 404 });
    const asset = await env.ASSETS.fetch(request);
    const html = (await asset.text()).replace(
      "<html ",
      '<html data-demo="true" ',
    );
    return new Response(html, {
      headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
    });
  },
} satisfies ExportedHandler<{ ASSETS: Fetcher }>;
