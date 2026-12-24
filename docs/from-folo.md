# Move from Folo to Leaflow

[English README](../README.md) · [简体中文](#从-folo-迁移)

OPML transfers **feed URLs, feed names and folders**. It does not transfer bookmarks, read status, history, archived articles or Folo-specific views and rules. Keep Folo and your export until you have checked the new library.

1. In the Folo desktop or web app, open **Settings → Data Control → Export Feeds (OPML)**. Choose **Export** and save `subscriptions.opml`. If offered a folder mode, choose **Category** to keep categories. Avoid the local database export. Labels may vary by version.
2. [Deploy your private Leaflow reader](../README.md#deploy-your-own-reader) and sign in. The public demo cannot import personal subscriptions. Keep your OPML private because URLs can include access tokens.
3. If the file contains `rsshub://` URLs, open **Settings → Manage feeds → RSSHub → Instance and bulk switch** first. Save a trusted HTTPS RSSHub instance. Ordinary HTTPS feeds keep their existing URLs.
4. In **Settings → Data & password → Import OPML**, select the .opml or .xml file. Choosing a file starts the import immediately. Use at most 500 subscriptions per file and keep each upload below 1 MiB including form overhead. For nested folders, Leaflow uses the nearest enclosing folder.
5. Check the imported, duplicate and failed counts. Already active URLs are skipped. Wait for a scheduled refresh, then check **Manage feeds** for errors and compare a few folders with Folo. Importing a URL does not guarantee it can be fetched. Correct failed URLs and retry. Only articles still offered by each source can be fetched.

## 从 Folo 迁移

OPML 可以迁移订阅地址、名称和分组。收藏、已读状态、历史文章、阅读记录以及 Folo 特有的视图和规则不会随文件迁移。核对完成前请保留原账号和导出文件。

1. 在 Folo 桌面端或网页版进入「设置 → 数据控制 → 导出订阅源（OPML）」，保存 `subscriptions.opml`。若有分组方式可选，选择按分类导出。不同版本的文字可能略有差异。请勿选择本地数据库导出。
2. 登录[个人版 Leaflow](../README.zh-CN.md#快速部署个人版)。公开演示站不支持导入。OPML 可能包含带令牌的私有链接，请妥善保管。
3. 如有 `rsshub://` 地址，先在「设置 → 订阅管理 → RSSHub → 实例与批量切换」保存可信的 HTTPS 实例。已有 HTTPS 地址保持原样。
4. 在「设置 → 数据与密码 → 导入 OPML」选择 .opml 或 .xml 文件，选中即导入。每份最多 500 条，连同表单开销需小于 1 MiB。多层分组取最靠近订阅的那一层。
5. 核对成功、重复和失败数量。已启用的重复地址会跳过。等待定时刷新后，在「订阅管理」检查异常源，修正地址并重试。导入成功仅表示地址已保存，能获取的历史文章取决于各订阅源当前提供的内容。
