// Public examples only. Each browser owns a separate set of reading preferences.
import { language } from "./i18n";
import type { Row } from "../models";
const en = language === "en";
const sources = en
  ? ["City Walks", "Developer Notes", "Weekend Books", "Field Notes"]
  : ["城市散步", "独立开发手记", "周末书房", "自然观察"];
const stories = en
  ? [
      [
        "A morning walk along the canal",
        "The first ferry arrived before sunrise. The towpath wakes up half an hour before the high street.",
        "At the lock, a man in a yellow coat was pulling a rope hand over hand. For a minute the water looked still. Then the blue stripe on the side of his boat disappeared behind the stone wall.",
        "My walk took me past a bakery, a bicycle workshop and an iron bridge. On the way back, I switched banks to catch the light on the house numbers.",
        "I had walked this stretch a hundred times on my way to the station. Until today I had never noticed the little enamel signs under each bridge. They give the distance to the next lock in miles and quarters.",
        "By the time I reached the bakery again, the shutters were up. I bought two rolls and took the long way home.",
      ],
      [
        "Putting feeds back in chronological order",
        "Small publications have a place in a timeline sorted by time.",
        "Try switching layouts above the list. When you open an article, use Aa to tune the typography.",
      ],
      [
        "Turn your reading notes into questions",
        "Close the book and write down one question that still feels unresolved.",
        "On the back of the card, write your best answer. Revisit the passage when you can no longer explain it.",
      ],
      [
        "When the tide goes out",
        "A small pool between two rocks has a rhythm of its own.",
        "Stand still and wait for the crabs to emerge. Write down the tide and the wind so you can compare notes next time.",
      ],
      [
        "A sound map of one street",
        "Listen to a familiar walk through headphones.",
        "Coins at the market, bicycle wheels on brick and the announcements at the bus stop mark invisible boundaries.",
      ],
      [
        "Designing a calmer reading routine",
        "Start with a handful of independent sources and a quiet hour.",
        "Save one piece for later, mark the rest as read and return tomorrow.",
      ],
      [
        "Short stories for a subway ride",
        "One trip is just long enough for a story.",
        "Try several works by one author. A familiar character may turn up again on the way home.",
      ],
      [
        "Four seasons on the balcony",
        "Photograph a new leaf at the same hour every week.",
        "All you need is mint, a pencil and paper. Count the leaves and note the angle of sunlight.",
      ],
      [
        "A new park beside the old station",
        "An abandoned track has become a walking route.",
        "The old station signs are still there. The benches lead you from one patch of shade to the next.",
      ],
      [
        "Start with a keyboard shortcut",
        "Press J and K to move between articles or / to search.",
        "Bookmark a story in the header and check your reading history in the sidebar.",
      ],
      [
        "Sunday at the library",
        "Choose an unfamiliar book from the returns cart.",
        "The shelves follow a classification system. The cart reveals what the city was curious about yesterday.",
      ],
      [
        "A forest path after rain",
        "Each leaf makes a slightly different sound when water strikes.",
        "Wait ten minutes after the shower. Birds start singing while the canopy keeps dripping.",
      ],
    ]
  : [
      [
        "沿着运河走过城市的清晨",
        "天还没亮，第一班渡船已经靠岸。沿河的小路比主街早醒半小时。",
        "我从旧码头出发，路过面包房、开门的修车铺和一座铁桥。走到第三个路口，才第一次听到汽车的声音。",
        "如果只留一个小时，不妨在桥下折返。回程换到河对岸，阳光刚好照见沿街门牌。",
      ],
      [
        "让阅读列表回到时间顺序",
        "一份按时间排列的订阅列表，可以给小众作者留出稳定的位置。",
        "今天的实验很简单，把十几个常看的站点按主题分组，留下原始发布时间。读完一篇，看看相邻的两篇写了什么。",
        "试试右上角的 Aa 调整排版，也可以在列表顶部切换紧凑、文章和卡片视图。",
      ],
      [
        "把读书笔记写成问题",
        "合上书后，先记下一个还没有答案的问题。",
        "过去我会抄下许多段落，几个月以后却想不起为什么画线。现在每张卡片正面只写一个问题，背面写自己的回答。",
        "回看时，先遮住答案。说不清楚的地方，往往正是最值得重读的部分。",
      ],
      [
        "在潮水退去之后",
        "退潮后的岩石间留下无数小水洼，每一个都有自己的节奏。",
        "先站在岸边观察几分钟，等影子里的小蟹重新出现。石缝里有细长的藻，贴在石面上的螺慢慢转向。",
        "记下时间、风向和潮位，下次再来，你会发现同一片海岸也有自己的日历。",
      ],
      [
        "一条街道的声音地图",
        "戴上耳机听一遍自己走过的街道，会发现被忽略的细节。",
        "市场入口的硬币声、自行车经过砖路的震动、公交车的报站声，给每个街角画出了不同的边界。",
      ],
      [
        "Designing a calmer reading routine",
        "Start with a handful of independent sources and a quiet hour.",
        "A small reading queue is easier to revisit. Save one piece for later, mark the rest as read, and return tomorrow.",
      ],
      [
        "短篇小说与一次地铁通勤",
        "路程的长度刚好够读完一个故事。",
        "每周选一位作者，把同一时期的短篇放在一起读。人物偶尔在另一篇故事里重新出现，像在车站遇见熟人。",
      ],
      [
        "阳台上的四季记录",
        "从第一片新叶开始，每周在同一时间拍一张照片。",
        "只需一盆薄荷、一支铅笔和一张纸。记录叶片数量和光照方向，月底再比较这一组照片。",
      ],
      [
        "旧站台旁的新公园",
        "一段废弃轨道如何变成步行路线？",
        "沿线的指示牌保留了旧站名。长椅之间的距离，刚好够人从一段树荫走到下一段。",
      ],
      [
        "从一个快捷键开始",
        "试试按 J 和 K 在文章间切换，按斜杠搜索。",
        "你可以在右上角收藏文章，或在左侧查看阅读历史。演示数据仅保存在当前浏览器。",
      ],
      [
        "周日的图书馆",
        "从归还的书里挑一本没见过的。",
        "书架按分类排列，还书台却汇集了整座城市昨天的兴趣。",
      ],
      [
        "雨后的林间小径",
        "水滴落在不同的叶片上，发出轻重不同的声音。",
        "雨停以后再等十分钟，最先响起的是鸟鸣，接着是树冠间断续的水声。",
      ],
    ];
const key = "leaflow.demo.v1";
type State = {
  start: number;
  reads: Record<string, boolean>;
  stars: Record<string, boolean>;
  history: Record<string, number>;
  progress: Record<string, number>;
  settings: Record<string, object>;
  oldest: number;
};
type DemoRequest = import("../models").ReaderRequest &
  Partial<import("../models").Prefs> & { oldest?: number; value?: number };
// Use one snapshot per visit so lists, search and read counts agree.
const news = fetch("/demo/news", { signal: AbortSignal.timeout(5000) })
  .then(async (response) => (response.ok ? await response.json() : []))
  .then((items): Row["entries"][] => (Array.isArray(items) ? items : []))
  .catch(() => []);
export async function demoApi(
  path: string,
  body: unknown,
  method = "GET",
): Promise<unknown> {
  const live = await news;
  const b: DemoRequest = body && typeof body === "object" ? body : {};
  const state: State = JSON.parse(localStorage.getItem(key) || "null") ?? {
    start: Date.now(),
    reads: {},
    stars: { "3": true },
    history: {},
    progress: {},
    settings: {},
    oldest: 0,
  };
  const { pathname, searchParams } = new URL(path, location.origin);
  const feeds = sources.map((title, i) => ({
    feedId: String(i + 1),
    title,
    category: en ? (i % 2 ? "Discover" : "Reading") : i % 2 ? "发现" : "阅读",
    view: 0,
    refreshIntervalMinutes: null,
    feeds: { id: String(i + 1), title, url: "", siteUrl: "" },
  }));
  const rows: Row[] = stories.map(([title, description, ...paragraphs], i) => {
    const id = String(i + 1),
      source = feeds[i % feeds.length];
    const thumbnail = i % 3 === 0 ? "/assets/ocean.png" : undefined;
    return {
      feeds: source.feeds,
      read: !!state.reads[id],
      collections: state.stars[id] ? {} : undefined,
      entries: {
        id,
        url: null,
        title,
        description,
        author: en ? "Leaflow Demo" : "Leaflow 示例",
        publishedAt: new Date(
          Math.min(
            state.start,
            live.length
              ? Date.parse(live[0].publishedAt) - 3600000
              : state.start,
          ) -
            i * 3600000,
        ).toISOString(),
        thumbnail,
        content: [description, ...paragraphs]
          .map((t) => "<p>" + t + "</p>")
          .join(""),
      },
    };
  });
  if (live.length) {
    const source = {
      id: "cloudflare",
      title: "Cloudflare Blog",
      url: "https://blog.cloudflare.com/rss/",
      siteUrl: "https://blog.cloudflare.com/",
    };
    feeds.unshift({
      feedId: source.id,
      title: source.title,
      category: en ? "Live RSS" : "实时 RSS",
      view: 0,
      refreshIntervalMinutes: null,
      feeds: source,
    });
    rows.push(
      ...live.map((entries) => ({
        entries,
        feeds: source,
        read: !!state.reads[entries.id],
        collections: state.stars[entries.id] ? {} : undefined,
      })),
    );
    rows.sort((a, b) =>
      b.entries.publishedAt.localeCompare(a.entries.publishedAt),
    );
  }
  if (state.oldest) rows.reverse();
  const selected = rows.filter(
    (r) =>
      (!b.feedId || r.feeds.id === b.feedId) &&
      (!b.feedIdList || b.feedIdList.includes(r.feeds.id)) &&
      (!b.isCollection || r.collections) &&
      (b.read !== false || !r.read),
  );
  const simple = rows.map(({ entries, feeds }) => ({
    ...entries,
    feed: feeds.id,
    source: feeds.title,
    published: entries.publishedAt,
    opened: state.history[entries.id],
  }));
  let data: unknown = null;
  switch (pathname) {
    case "/subscriptions":
      data = feeds;
      break;
    case "/settings":
      return { settings: state.settings };
    case "/settings/general":
    case "/settings/appearance":
    case "/settings/ai": {
      const section = pathname.split("/")[2];
      state.settings[section] = { ...state.settings[section], ...b };
      break;
    }
    case "/entries":
      data = searchParams.has("id")
        ? rows.find((r) => r.entries.id === searchParams.get("id"))
        : selected;
      break;
    case "/reads":
      if (method === "GET")
        data = Object.fromEntries(
          feeds.map((f) => [
            f.feedId,
            rows.filter((r) => r.feeds.id === f.feedId && !r.read).length,
          ]),
        );
      else
        for (const id of b.entryIds ?? []) state.reads[id] = method === "POST";
      break;
    case "/reads/all":
      for (const r of selected) state.reads[r.entries.id] = true;
      break;
    case "/collections":
      if (b.entryId) state.stars[b.entryId] = method === "POST";
      break;
    case "/reading-history":
      if (method === "DELETE") {
        state.history = {};
        state.progress = {};
      } else if (method === "POST" && b.entryId)
        state.history[b.entryId] = Date.now();
      else
        data = simple
          .filter((x) => x.opened)
          .sort((a, b) => b.opened - a.opened);
      break;
    case "/library/search":
      data = simple.filter((x) =>
        [x.title, x.content, x.source]
          .join(" ")
          .toLowerCase()
          .includes((searchParams.get("q") || "").toLowerCase()),
      );
      break;
    case "/library/options":
      if (method === "GET")
        return { days: 0, keep_unread: 1, oldest: state.oldest };
      state.oldest = b.oldest ?? 0;
      break;
    default:
      if (!pathname.startsWith("/library/progress/"))
        throw Error(en ? "Personal edition only" : "此功能仅在个人版开放");
      const id = pathname.split("/").pop()!;
      if (method === "GET") return { value: state.progress[id] || 0 };
      state.progress[id] = b.value ?? 0;
  }
  localStorage.setItem(key, JSON.stringify(state));
  if (method !== "GET" && pathname !== "/entries") {
    if (
      pathname === "/library/options" ||
      pathname.startsWith("/library/progress/")
    )
      return { ok: true };
    return { code: 0, data };
  }
  if (pathname === "/reading-history") return { data, next: null };
  if (pathname === "/library/search") return { data, more: false };
  return { data, ascending: !!state.oldest };
}
