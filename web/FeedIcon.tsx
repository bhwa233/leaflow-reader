import { useState } from "react";
import { Rss } from "lucide-react";
import type { Feed } from "./api";
export function FeedIcon({ f }: { f: Feed["feeds"] }) {
  const [bad, set] = useState(false);
  const url = URL.parse(f.siteUrl || f.url);
  return bad || !url ? (
    <Rss />
  ) : (
    <img
      loading="lazy"
      width="16"
      height="16"
      alt=""
      onError={() => set(true)}
      src={"/site-icon?domain=" + encodeURIComponent(url.hostname)}
    />
  );
}
