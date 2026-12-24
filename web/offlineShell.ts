// Keep private responses out of Cache Storage. Only the empty SPA document,
// its own static files and explicitly downloaded public pictures live here.
export const shellName = "leaflow-reader-shell";
export const imageName = "leaflow-reader-images";
export async function saveShell() {
  if (!navigator.serviceWorker || !window.caches)
    throw Error("Offline storage unavailable");
  const ready = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 12000)),
  ]);
  if (!ready) throw Error("Offline service unavailable");
  // Rebuild an empty shell from the loaded release. Cloudflare may append
  // additional scripts to the live document that are not reader assets.
  const asset = (href: string, ext: string) => {
    const url = new URL(href, location.origin);
    return url.origin === location.origin &&
      /^\/(assets\/[\w.-]+|dev)\.(js|css)$/.test(url.pathname) &&
      url.pathname.endsWith(ext)
      ? url.pathname
      : "";
  };
  const scripts = [
    ...document.querySelectorAll<HTMLScriptElement>(
      'script[type="module"][src]',
    ),
  ]
    .map((el) => asset(el.src, ".js"))
    .filter(Boolean);
  const styles = [
    ...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
  ]
    .map((el) => asset(el.href, ".css"))
    .filter(Boolean);
  if (!scripts.length || !styles.length) throw Error("Missing reader assets");
  const urls = [...new Set([...scripts, ...styles, "/assets/tide.png"])].map(
    (path) => new URL(path, location.origin),
  );
  const html =
    '<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Leaflow</title><link rel="manifest" href="/manifest.webmanifest">' +
    styles
      .map((path) => '<link rel="stylesheet" href="' + path + '">')
      .join("") +
    '</head><body><div id="app"></div>' +
    scripts
      .map((path) => '<script type="module" src="' + path + '"></script>')
      .join("") +
    "</body></html>";
  const cache = await caches.open(shellName);
  await cache.addAll(urls.map((u) => new Request(u, { redirect: "error" })));
  await cache.put(
    "/",
    new Response(html, {
      headers: { "Content-Type": "text/html;charset=utf-8" },
    }),
  );
  for (const key of await cache.keys())
    if (
      new URL(key.url).pathname !== "/" &&
      !urls.some((u) => u.href === key.url)
    )
      await cache.delete(key);
}
