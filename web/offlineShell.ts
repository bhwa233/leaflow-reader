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
  const response = await fetch("/", {
    headers: { Accept: "text/html" },
    cache: "no-store",
    redirect: "error",
  });
  const html = await response.text();
  const doc = new DOMParser().parseFromString(html, "text/html");
  const scripts = [
    ...doc.querySelectorAll<HTMLScriptElement>("script[src]"),
  ].map((el) => el.src);
  const styles = [
    ...doc.querySelectorAll<HTMLLinkElement>(
      'link[rel="stylesheet"],link[rel="modulepreload"]',
    ),
  ].map((el) => el.href);
  if (
    !response.ok ||
    !scripts.length ||
    doc.querySelector("#app")?.innerHTML !== ""
  )
    throw Error("Invalid reader shell");
  const urls = [...scripts, ...styles, "/assets/tide.png"].map(
    (u) => new URL(u, location.origin),
  );
  if (
    urls.some(
      (u) =>
        u.origin !== location.origin ||
        !/^\/(assets\/[^/]+|dev\.(css|js))$/.test(u.pathname),
    )
  )
    throw Error("Unexpected asset");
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
