# Leaflow

**简体中文** · [English](README.en.md)

个人 RSS 阅读器。单个 Cloudflare Worker 提供 React 阅读页、Better Auth 登录和 API，D1 保存订阅、文章、设置、历史和阅读进度。Cron 定时刷新，Workers AI 提供摘要与翻译。仅供单账号部署，未开放注册。

![Leaflow](docs/reader.png)

## 在线体验

[打开 Leaflow 演示站](https://leaflow-demo.404174262.workers.dev/)

| 账号 | 密码 |
| --- | --- |
| `test` | `test` |

演示站使用独立 Worker 和 12 篇示例文章。可试用列表切换、搜索、收藏、历史和 Aa 排版。状态仅保存在当前浏览器，退出登录不会清空。演示站没有生产数据库、AI 或 MCP 绑定，不开放订阅管理、数据导入和密码修改。公开体验账号不能用于个人版。

## 语言和安装

- 界面支持简体中文和英文。首次打开跟随浏览器语言，在登录页底部或侧栏底部切换，当前浏览器会记住选择。文章原文不变，AI 翻译语言可在阅读偏好里单独设置。
- PWA 需要 HTTPS 或 localhost。用支持安装的浏览器打开网站，在地址栏或菜单中选择安装。iPhone 和 iPad 可在 Safari 分享菜单选择「添加到主屏幕」。
- 离线时可以读手动保存的文章。点击文章的「离线」并确认，纯文本会保存在当前浏览器，图片和音视频不会下载。断网后重新打开应用即可阅读。离线副本无需登录即可查看，避免在共享设备保存。可在「设置 → 数据与密码」删除，主动退出登录也会清除。

## 从源码构建

项目使用严格模式 TypeScript。个人版入口为 `worker.ts`，演示版入口为 `demo.ts`。共享数据模型和 API 类型位于 `models.ts`，Worker 绑定位于 `types.ts`。Node 脚本使用 `.mts`，由 Node 直接运行。`npm run typecheck` 分别检查 Worker、React 页面、Node 脚本和 Service Worker。

使用 Node 22.23+ 和 npm。执行以下命令。

```sh
npm ci
npm run build:web
npm run db:local
```

在项目目录创建仅本人可读的 .dev.vars，设置 ADMIN_EMAIL、ADMIN_PASSWORD 和独立的 BETTER_AUTH_SECRET。密码长度为 9 至 128 个字符，密钥至少 32 个随机字符。不要提交该文件。执行 node seed.mts 一次，再运行 npm run dev 打开 http://127.0.0.1:8788 。调用 Workers AI 需要可用的绑定和账户额度。

Vite 编译 web 目录。构建同时生成 .web 静态资源和 wrangler.web.json，同源模式移除 WEB_ORIGIN。请修改 wrangler.jsonc 后重新构建。勿在源码或配置中硬编码凭据。

## 部署

1. 在 Cloudflare 创建 D1 数据库，把 `wrangler.jsonc` 里的全零 UUID 替换为数据库 ID，并填写对应的数据库名和 Worker 名。默认使用 workers.dev，可选绑定自己的域名。
2. 在 Cloudflare 设置独立的 `BETTER_AUTH_SECRET`。首次部署并完成迁移后，在本地创建仅本人可读的 `.wrangler/private/initial.json`，填写 `LOGIN_EMAIL` 和 `ADMIN_PASSWORD` 两个 JSON 字段。确认目标数据库后运行 `node seed.mts --remote`，成功后删除该文件。已有实例无需再次初始化。
3. 个人版和演示站各自关联同一个 GitHub 仓库的 main 分支，使用独立的 Workers Builds 触发器。两者都在 Cloudflare 使用 `npm run build:web` 构建，推送到 main 后自动发布。仅部署个人版时无需创建演示站。

| 构建任务 | Cloudflare 部署命令 |
| --- | --- |
| 个人版 | `npx wrangler d1 migrations apply DB --remote -c wrangler.web.json && npx wrangler deploy -c wrangler.web.json` |
| 演示站 | `npx wrangler deploy -c wrangler.demo.json` |

演示站使用独立的 `leaflow-demo` Worker 和 workers.dev 地址，仅绑定静态资源。不要将它的入口或公开账号配置给个人版。可通过 `DEMO_URL=https://你的演示域名 node demo-test.mts` 验证演示站。

## 使用

- 点击分组名查看组内文章，点击箭头展开订阅。按 / 搜索，J 和 K 切换文章。标为已读与浏览历史独立。
- 默认收起分类。单击分类名、空白或数字查看该分类，点击箭头或桌面双击分类名切换展开状态。右键或手机长按分类可刷新该组、重命名、添加订阅或取消分组。双击文章、中键或按住 Ctrl / ⌘ 点击打开原文。界面字号在「设置 → 阅读偏好」中独立调整。当前标签页按列表记忆滚动位置和最近打开的文章。
- 右键单击文章或订阅，手机上长按。右滑文章切换已读，左滑切换收藏。点击侧栏底部「设置」旁的键盘图标，或按 `?` 查看快捷键。按 `N` / `P` 跳到下一篇或上一篇未读文章，按 `]` 切换到下一个有未读文章的订阅。
- 列表的勾选菜单可按时间或当前可见范围标记已读。文章菜单可标记上方或下方。批量操作后 8 秒内可撤销最近一批。
- 搜索筛选支持分组、订阅、日期、已读状态、收藏、字段和标签。文章菜单可以添加多个标签。侧栏选项可隐藏已读源、排序，或在全部文章中合并不同订阅的相同链接。此选项只改变显示，各源仍分别统计未读。
- 拖动分组、订阅或侧栏右边缘可调整布局。在订阅管理中设置单源视图、阅读方式、自动已读、自动摘要或翻译、屏蔽词和暂停刷新。暂停后仍可手动刷新。音视频和图片附件可在正文中打开。
- 设置中可同步偏好、调整刷新间隔、批量移动或退订、导入导出 OPML、下载 JSON 备份和合并恢复。备份可能包含带密钥的网址。退订会删除该源未收藏的文章，自动清理默认关闭。
- 支持 RSS、Atom、JSON Feed。可选配置 RSSHUB_BASE，将 rsshub:// 路径转到自有实例。外部站点可能拒绝抓取。仅导入可信订阅。
- AI 功能会将所选文章内容交给绑定的模型，按账户用量计费。自动摘要默认关闭。
- 在设置中生成 MCP 令牌，客户端使用站点的 /mcp 地址、Streamable HTTP 和 Bearer 验证。默认只读。重发令牌会使旧令牌失效。通过设置修改密码会退出所有设备并撤销 MCP 令牌。

## 验证与许可

运行 npm run typecheck、npm run lint、npm test、npm run build:web、npm run test:ui 和 npm run dry-run。UI 测试默认使用 /usr/bin/chromium，可通过 CHROMIUM 指定路径。测试使用本地虚构数据。

本版本自有代码采用 [MIT 许可证](LICENSE)。第三方依赖及素材的来源见 [NOTICE.md](NOTICE.md) 和设置中的第三方许可。

## 订阅修复与同步

- Leaflow 可独立运行。设置 → 订阅管理 → 仅看异常可查看失败次数和最近成功时间。可单独重试，或输入新地址验证。验证失败会保留原配置。
- RSSHub 为可选外部服务。实例设置优先于 `RSSHUB_BASE`，仅用于新增的 `rsshub://` 链接。已有地址默认不变。批量检查会向所选实例发送路径和查询参数，请仅使用可信实例。确认切换后，验证成功的订阅改用新地址抓取，保留原 ID 和历史记录。OPML 导出当前抓取地址，JSON 备份保留两种地址。
- 返回窗口时同步阅读状态。文章预加载只使用内存。断网时待同步的进度暂存在浏览器中，重连后重试。分组和上次选择保存在本机，滚动位置保存在当前标签页。
- 升级使用迁移 `0008_refresh.sql`。空闲轮次不再写入刷新记录，清理任务每小时运行。每日简报已停用，旧表保留。

GitHub Actions 在 PR 和 main 推送时运行测试。部署需要在自己的 Cloudflare 账户中单独配置 Workers Builds。

## 自带 API 密钥（BYOK）

个人版默认使用 Workers AI。升级应用迁移 `0009_byok.sql` 后，打开「设置 → AI 模型」，选择「OpenAI 兼容接口」。输入 HTTPS 基础地址（如 `https://api.openai.com/v1`）、服务商提供的模型名称和 API Key，然后点击「测试并保存」。支持使用 Bearer 认证的 Chat Completions 接口。测试会发送一条简短消息，失败时原配置不变。

- 摘要和翻译共用一个模型，自动摘要也会发送文章内容。只向可信服务商授权，调用可能计费。请求失败时不会自动转发给其他服务商。
- Worker 使用从 `BETTER_AUTH_SECRET` 派生的密钥加密 API Key 后存入 D1。接口地址和模型名以明文保存，不要把密钥写入地址。配置查询和应用备份不包含密钥。更换接口地址、轮换认证密钥或从应用备份恢复后，需重新输入 API Key。
- 切回 Workers AI 可保留配置。选择「删除密钥」会清除本应用中的配置并恢复 Workers AI。撤销密钥需在服务商处操作。公开演示版不支持 BYOK。
