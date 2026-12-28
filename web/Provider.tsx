import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { tr } from "./ReaderTools";
import { api, client, request } from "./api";
import { workersModels } from "../workersModels";
import { t } from "./i18n";

export function Provider({
  run,
}: {
  run: (job: () => Promise<unknown>) => Promise<void>;
}) {
  const query = useQuery({
    queryKey: ["provider"],
    queryFn: () => api("/library/provider"),
    staleTime: 0,
  });
  const [custom, choose] = useState<boolean>();
  const [address, edit] = useState<string>();
  const [workersModel, selectModel] = useState<string>();
  const [search, filter] = useState("");
  const [fallback, setFallback] = useState<boolean>();
  const [result, report] = useState("");
  const saved = query.data;
  const catalog = useQuery({
    queryKey: ["worker-models"],
    enabled: !!saved && !(custom ?? saved.enabled),
    staleTime: 300000,
    queryFn: async () =>
      (await (await request("/library/provider/models")).json()) as {
        live: boolean;
        models: {
          id: string;
          name: string;
          description: string;
          featured: boolean;
        }[];
      },
  });

  if (!saved)
    return query.isError ? (
      <button onClick={() => query.refetch()}>{t("加载失败，点击重试")}</button>
    ) : (
      <p>{t("加载中…")}</p>
    );
  const enabled = custom ?? saved.enabled,
    endpoint = address ?? saved.endpoint;
  const selected = workersModel ?? saved.workersModel;
  const active = selected || saved.defaultModel;
  const list =
    catalog.data?.models ??
    Object.entries(workersModels).map(([id, name]) => ({
      id: String(id),
      name,
      description: "",
      featured: true,
    }));
  const current = list.find((m) => m.id === active);
  const matches = list.filter((m) =>
    (m.id + " " + m.name + " " + m.description)
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const canFallback = !!saved.defaultModel && active !== saved.defaultModel;
  const needsKey = !saved.configured || endpoint.trim() !== saved.endpoint;
  async function refresh() {
    await client.invalidateQueries({ queryKey: ["provider"] });
    choose(undefined);
    edit(undefined);
    selectModel(undefined);
    setFallback(undefined);
    filter("");
  }
  return (
    <form
      key={saved.endpoint + saved.model + saved.enabled + saved.workersModel}
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const key = String(data.get("token") || "").trim();
        void run(async () => {
          await api(
            "/library/provider",
            enabled
              ? {
                  enabled: true,
                  endpoint,
                  model: String(data.get("model")),
                  key: key || undefined,
                }
              : {
                  enabled: false,
                  workersModel: selected,
                  fallback: canFallback && (fallback ?? saved.fallback),
                },
          );
          if (enabled) form.reset();
          await refresh();
          return enabled
            ? t("连接成功，已启用自定义模型")
            : t("已保存 Workers AI 模型");
        });
      }}
    >
      <label>
        {t("服务商")}
        <select
          value={enabled ? "custom" : "cf"}
          onChange={(e) => choose(e.target.value === "custom")}
        >
          <option value="cf">Cloudflare Workers AI</option>
          <option value="custom">{t("OpenAI 兼容接口")}</option>
        </select>
      </label>
      {!enabled ? (
        <>
          <p>
            {tr(
              "摘要、翻译和自动分类共用一个模型。",
              "One model for summaries, translation and automatic tagging.",
            )}
          </p>
          <div className="model-tools">
            <input
              type="search"
              placeholder={tr(
                "搜索名称、厂商或模型 ID",
                "Search model or publisher",
              )}
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
            <button
              type="button"
              disabled={catalog.isFetching}
              onClick={() => catalog.refetch()}
            >
              {tr("刷新列表", "Refresh list")}
            </button>
          </div>
          <small>
            {catalog.isFetching
              ? tr("正在获取模型…", "Loading models…")
              : catalog.data?.live
                ? tr("文本生成模型", "Text generation") + " · " + matches.length
                : tr(
                    "在线目录不可用，显示内置模型",
                    "Catalog unavailable, showing built-in models",
                  )}
          </small>
          <label>
            {t("模型名称")}
            <select
              name="workersModel"
              value={selected}
              onChange={(e) => {
                selectModel(e.target.value);
                report("");
                filter("");
              }}
              style={{ maxWidth: "70%" }}
            >
              <option value="">
                {t("跟随部署默认值")} ·{" "}
                {list.find((m) => m.id === saved.defaultModel)?.name ||
                  saved.defaultModel}
              </option>
              {selected && !matches.some((m) => m.id === selected) && (
                <option value={selected}>{current?.name || selected}</option>
              )}
              {matches.map((m) => (
                <option key={m.id} value={m.id} title={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <div className="model-info">
            <strong>{active}</strong>
            {current?.description && <p>{current.description}</p>}
            <small>
              {tr(
                "测试只发送简短消息，可能消耗额度。目录中的非内置模型保存前会自动测试。",
                "Tests send a short prompt and may incur charges. Additional models are tested before saving.",
              )}
            </small>
            <div className="model-tools">
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    report("");
                    try {
                      const r = await (
                        await request("/library/provider/test", {
                          workersModel: selected,
                        })
                      ).json();
                      report(
                        tr("连接成功", "Connected") +
                          " · " +
                          r.elapsedMs +
                          " ms",
                      );
                      return tr(
                        "测试完成，未修改配置",
                        "Tested without saving",
                      );
                    } catch {
                      report(tr("连接失败", "Connection failed"));
                      throw Error(
                        tr(
                          "模型未响应或不支持对话，请换一个模型重试。",
                          "No chat response. Try another model.",
                        ),
                      );
                    }
                  })
                }
              >
                {tr("测试连接", "Test connection")}
              </button>
              <span aria-live="polite">{result}</span>
            </div>
          </div>
          {canFallback && (
            <label>
              {tr("失败时使用部署默认模型", "Retry with deployment default")}
              <input
                type="checkbox"
                checked={fallback ?? saved.fallback}
                onChange={(e) => setFallback(e.target.checked)}
              />
            </label>
          )}
        </>
      ) : (
        <>
          <p>
            {t(
              "摘要和翻译会把文章发送给所选服务商。测试仅发送简短消息，可能产生费用。",
            )}
          </p>
          <label>
            {t("接口地址")}
            <input
              type="url"
              required
              pattern="https://.*"
              value={endpoint}
              onChange={(e) => edit(e.target.value)}
              placeholder="https://api.openai.com/v1"
            />
          </label>
          <label>
            {t("模型名称")}
            <input
              name="model"
              required
              maxLength={200}
              defaultValue={saved.model}
              placeholder="gpt-4o-mini"
            />
          </label>
          <label>
            API Key
            <input
              key={endpoint}
              name="token"
              type="password"
              autoComplete="new-password"
              required={needsKey}
              maxLength={4096}
              placeholder={
                needsKey ? t("请输入密钥") : t("已保存，留空继续使用")
              }
            />
          </label>
        </>
      )}
      <button className="primary">
        {enabled ? t("测试并保存") : t("保存修改")}
      </button>
      {saved.configured && (
        <button
          type="button"
          onClick={() => {
            if (confirm(t("删除已保存密钥并恢复 Workers AI？")))
              void run(async () => {
                await api("/library/provider", undefined, "DELETE");
                await refresh();
              });
          }}
        >
          {t("删除密钥")}
        </button>
      )}
    </form>
  );
}
