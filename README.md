# Leaflow

**English** · [简体中文](README.zh-CN.md) · [Live demo](https://leaflow-demo.404174262.workers.dev/) · [Move from Folo](docs/from-folo.md) · [Releases](https://github.com/bhwa233/leaflow-reader/releases)

Leaflow is a single-user RSS reader that runs in your Cloudflare account. Follow RSS, Atom and JSON feeds, read offline, and sync bookmarks and reading progress across devices. One Worker serves the app and refreshes feeds on a schedule. D1 stores your library. No VPS required.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/bhwa233/leaflow-reader)

![Leaflow in English with folders, a chronological article list and the reading pane](docs/reader-en.png)

## Try it

[Open the demo](https://leaflow-demo.404174262.workers.dev/) directly. Browse **Live RSS → Cloudflare Blog** for recent summaries and click a headline to read the original. The demo checks the [public feed](https://blog.cloudflare.com/rss/) on page load with a 15-minute cache. If the feed is unavailable, 12 sample articles still work.

Try **J** and **K** to move between stories, **/** to search, or **Aa** to change the reading font. Bookmarks and preferences stay in this browser. Live stories leave the demo as newer ones arrive. The demo has no private database, imports, automatic offline downloads, AI or MCP access.

<details>
<summary>Mobile reading in dark mode</summary>

<img src="docs/mobile-en.png" width="320" alt="English article in Leaflow on a phone in dark mode">

</details>

## Deploy your own reader

1. [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/bhwa233/leaflow-reader) and connect your Git provider. Choose a Worker name and a **new** D1 database for the `DB` binding. Keep the Workers AI binding. Cloudflare usage limits and charges may apply.
2. Set these **Worker secrets**. Never commit their values. If a prompt is missing, add the secret under **Settings → Variables and Secrets** before signing in.

   | Secret | Value |
   | --- | --- |
   | `BETTER_AUTH_SECRET` | A unique random secret of at least 32 characters. Generate one with `openssl rand -hex 32` and keep it for future deployments. |
   | `INITIAL_EMAIL` | The email address you will use to sign in. |
   | `INITIAL_PASSWORD` | A unique password of 12–128 characters. |

3. Check that Workers Builds uses `npm run build` and `npm run deploy`. Cloudflare builds the UI, applies D1 migrations and publishes the private Worker. These commands are for Cloudflare's build settings.
4. Open the new Worker URL and sign in with the credentials above. On an empty database Leaflow initializes the owner from the two initial secrets. Public registration stays closed. After signing in, remove **only** `INITIAL_EMAIL` and `INITIAL_PASSWORD` from the Worker. Changing these secrets cannot reset an existing account.
5. Add a feed or [import subscriptions from Folo](docs/from-folo.md). For a private installation, you only need the personal Worker.

See the [Cloudflare deployment button documentation](https://developers.cloudflare.com/workers/platform/deploy-buttons/) for account setup and [manual deployment](#manual-deployment) for existing installations.

## Language and installation

- The interface supports English and Simplified Chinese. It follows the browser language on first use. Switch languages at the bottom of the login screen or sidebar. Your browser remembers the choice. Feed content is unchanged. Set the AI translation language separately under Preferences.
- Open the site over HTTPS or localhost. Use the install action in a supported browser. On iPhone or iPad, use Share → Add to Home Screen in Safari.

## Offline reading

Include `0011_offline.sql` when upgrading the personal edition. Automatic caching starts by default after sign-in. Offline copies are readable without signing in again. On shared devices, turn it off under **Settings → Offline & cache**. Your browser remembers this choice. Once the first sync finishes, reopen the same browser or installed PWA offline to browse folders, search cached articles, read, adjust typography and bookmark items. Automatic caching is unavailable in the public demo.

- Defaults cover 30 days of listings and up to 1,000 recent bodies from the past 7 days, with priority for bookmarks. The 200 MB budget is enforced during sync. Usage estimates include articles, AI results and images, excluding app files, indexes and manual text copies.
- Inline image downloads are opt-in. Your browser contacts image hosts directly, downloading eligible HTTPS images in batches where cross-origin access is allowed, up to 5 MB each. Audio and video are excluded. Cached summaries, translations and extracted text work offline. New results require a connection.
- Pending edits retry on startup, foregrounding and reconnect. While open, Leaflow checks a manifest about every 15 minutes and downloads changes. Read flags and bookmarks merge independently by timestamp. Keep device clocks accurate. Remote changes take priority for conflicting preference fields. Use **Sync now** before a trip.
- Storage is specific to this browser and domain. Anyone using the browser can read offline copies without signing in. Feed URLs may include secrets. Enable only on private devices. Clearing automatic downloads disables caching and preserves manual text copies. Signing out clears local copies and pending edits. Browsers may evict storage. Keep separate backups.

## Local development

Leaflow uses strict TypeScript. The private and demo entry points are `worker.ts` and `demo.ts`. Shared data models and API types live in `models.ts`, and Worker bindings live in `types.ts`. Node runs the `.mts` scripts directly. `npm run typecheck` checks the Worker, React app, Node scripts and service worker separately.

Use Node 22.23+ and npm.

```sh
npm ci
npm run build:web
npm run db:local
```

Create a private, untracked `.dev.vars` file containing ADMIN_EMAIL, ADMIN_PASSWORD (9–128 characters) and a unique random BETTER_AUTH_SECRET (at least 32 characters). Run `node seed.mts` once, then `npm run dev` and open http://127.0.0.1:8788. Workers AI requires a binding and available quota.

Vite builds the React app from `web`. The build generates `.web` and `wrangler.web.json`, removing WEB_ORIGIN for same-origin use. Edit `wrangler.jsonc` before building.

## Manual deployment

1. Create a D1 database in Cloudflare. Replace the all-zero UUID in `wrangler.jsonc` with its ID and set the database and Worker names. The default uses workers.dev. A custom domain is optional.
2. Set a unique `BETTER_AUTH_SECRET` in Cloudflare. After the first deployment and migrations, create a local, owner-only `.wrangler/private/initial.json` with JSON fields `LOGIN_EMAIL` and `ADMIN_PASSWORD`. Verify the target database, run `node seed.mts --remote`, then delete the file. Skip this for existing installations.
3. Give each Worker its own Workers Builds trigger linked to the same GitHub main branch. Both run `npm run build:web` in Cloudflare and deploy automatically on push. Skip the demo trigger for a private-only installation.

Optionally set the encrypted Workers Builds variable `LEAFLOW_DEPLOY_TARGET` on the personal Worker to keep deployment targets outside Git. Supply a JSON object with `worker`, `database`, `databaseId` and an array of hostnames named `domains`. The first domain is primary. Optional `legacy` must be a secondary domain. When unset, the build uses `wrangler.jsonc`. Leave it unset for the demo.

| Build target | Cloudflare deploy command |
| --- | --- |
| Personal | `npx wrangler d1 migrations apply DB --remote -c wrangler.web.json && npx wrangler deploy -c wrangler.web.json` |
| Public demo | `npx wrangler deploy -c wrangler.demo.json` |

The separate `leaflow-demo` Worker uses workers.dev and only a static assets binding. Never use its entry point for a private instance.

## Using Leaflow

- Select **Translate** to see each translation below the original paragraph. Choose **Translation only** to hide the original or select **Translate** again to return to the source. Switching views reuses the translation and remembers your choice in this browser.
- Select a folder to see its articles. Use the arrow to expand it. Press / to search and J or K to navigate. Read flags and reading history are separate.
- Folders start collapsed. Select the name or count to browse a folder. Use the arrow or double-click the name to toggle expansion. Right-click or long-press for folder actions. Double-click, middle-click or Ctrl / Cmd-click an article to open the original. Adjust interface size independently in reading preferences. The current browser tab remembers list positions and last opened articles.
- Right-click or long-press an article or feed for actions. Swipe right to toggle read status or left to toggle a bookmark. Click the keyboard icon next to Settings at the bottom of the sidebar or press `?` to see all shortcuts. Press `N` / `P` for the next or previous unread article and `]` for the next feed with unread items.
- Use the check menu to mark visible or older articles as read. The article menu can mark items above or below it. Undo the latest batch within eight seconds.
- Filter by folder, feed, date, status, field or tag. Assign tags in the article menu. Sidebar options include sorting, hiding read feeds and collapsing identical links from different feeds in All. Per-feed unread counts stay separate.
- Drag feeds, folders or the sidebar edge to adjust the layout. Configure layout, reading mode, automatic read flags, AI, excluded keywords and refresh per feed. Paused feeds still allow manual refresh. Audio, video and image attachments appear in the reader.
- Manage subscriptions, OPML imports and exports, JSON backups and retention in Settings. Protect backups because feed URLs may contain secrets. Unsubscribing removes unbookmarked articles. Automatic cleanup is off by default.
- RSS, Atom and JSON Feed are supported. Set RSSHUB_BASE to resolve rsshub:// links through your own instance. Import only trusted sources.
- AI features send selected article content to the configured model and may incur usage charges. Automatic summaries are off by default.
- Generate an MCP token in Settings and connect to `/mcp` using Streamable HTTP and Bearer authentication. Tokens are read-only by default. Rotation invalidates the previous token. Password changes sign out every device and revoke the MCP token.

## Automation and scheduling

Apply migration `0012_actions.sql` before upgrading. In **Settings → Automation**, scope a rule to feeds and match all or any conditions. For example, star articles with “OpenAI” in the title and tag them AI. Search for `#AI`. Regex conditions use case-insensitive RE2. Each newly inserted item runs matching rules once, including the first fetch. Preview scans 20 recent articles per page. Applying a preview only runs local actions.

AI actions use your configured provider and may incur charges. HTTPS webhooks receive article metadata, an excerpt and tags. Deduplicate deliveries by Idempotency-Key. Cron processes up to three background jobs per run and tries each at most three times.

**Manage feeds** lets you adjust the default interval, select a folder or multiple feeds, and configure foreground sync per device. The default is 60 minutes and six feeds per minute. A one-minute target depends on capacity, platform limits and retry delays.

Export reading data as CSV or Markdown, exchange subscriptions via OPML, or merge a Leaflow/2 JSON backup including tags and rules. Older backups remain supported. Imported rules start disabled. Re-enter webhook URLs and verify the RSSHub address. Keep backups private as feed URLs may contain credentials.

## Tests and license

Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run test:ui`. Browser tests use Chromium and local sample data. Use `DEMO_URL=https://your-demo.example node demo-test.mts` to check a demo deployment.

Original code is [MIT licensed](LICENSE). See [NOTICE.md](NOTICE.md) and the third-party notices in Settings.

## Feed repair and sync

- Leaflow runs independently. In Settings → Manage feeds, filter by errors to inspect failures and the last successful refresh. Retry a feed or validate a replacement URL. Failed validation leaves the old configuration intact.
- RSSHub is optional. The saved instance takes precedence over `RSSHUB_BASE` for new `rsshub://` URLs. Existing URLs stay unchanged by default. Bulk tests send paths and query parameters to the chosen instance. Use only trusted instances. Confirming the switch changes the fetch URL only for verified feeds, preserving IDs and history. OPML exports the active fetch URL. JSON backups include both URLs.
- Returning to the window syncs reading state. Prefetched articles stay in memory. Pending progress is stored locally and retried on reconnect. The browser remembers folders and selection, and each tab retains scroll positions.
- Migration `0008_refresh.sql` supports this upgrade. Idle runs no longer write refresh logs. Cleanup runs hourly. Daily briefs are disabled and the old table is retained.

GitHub Actions runs tests on pull requests and pushes to main. Configure Workers Builds separately in your own Cloudflare account to deploy.

## Bring your own key (BYOK)

Workers AI remains the default. After migration `0009_byok.sql`, open Settings → AI model in the private edition and select OpenAI-compatible API. Enter an HTTPS base URL (such as `https://api.openai.com/v1`), model ID and API key. Select Test and save. The provider must support Chat Completions with Bearer authentication. A short probe message verifies the connection before replacing the previous settings.

- Summaries and translations share the model. Automatic summaries also send article text to this provider. Use a trusted provider. Calls may incur charges. Failed requests are never retried with another provider.
- The Worker encrypts the API key in D1 using a key derived from `BETTER_AUTH_SECRET`. The endpoint and model are stored in plain text. Keep credentials out of the URL. Settings responses and app backups exclude the key. Re-enter it after changing endpoints, rotating the auth secret or restoring an app backup.
- Switching to Workers AI retains the configuration. Delete key removes the app's copy and restores Workers AI. To revoke the key, use the provider's dashboard. BYOK is unavailable in the public demo.
