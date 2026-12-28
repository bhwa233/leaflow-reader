import { SettingChoice } from "./SettingChoice";
import {
  Search,
  Check,
  ChevronsUpDown,
  RefreshCw,
  PlugZap,
} from "lucide-react";
import { useRef, useEffect, useState } from "react";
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

  const [open, setOpen] = useState(false);
  const [cursor, highlight] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open)
      document
        .getElementById("model-" + cursor)
        ?.scrollIntoView({ block: "nearest" });
  }, [open, cursor, search]);
  function dismiss() {
    setOpen(false);
    filter("");
    highlight(0);
  }
  function pick(id: string) {
    selectModel(id);
    report("");
    dismiss();
    trigger.current?.focus();
  }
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
  const choices = search.trim()
    ? matches
    : [{ id: "", name: t("跟随部署默认值") }, ...list];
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
      <SettingChoice
        label={t("服务商")}
        value={enabled ? "custom" : "cf"}
        options={[
          ["cf", "Cloudflare Workers AI"],
          ["custom", t("OpenAI 兼容接口")],
        ]}
        onChange={(id) => {
          choose(id === "custom");
          report("");
        }}
      />
      {!enabled ? (
        <>
          <div
            className="model-field"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) dismiss();
            }}
            onKeyDown={(e) => {
              if (open && e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                dismiss();
                trigger.current?.focus();
              }
            }}
          >
            <div className="setting-actions">
              <label htmlFor="model-trigger">{t("模型名称")}</label>
              <button
                type="button"
                className="refresh-models"
                disabled={catalog.isFetching}
                onClick={() => catalog.refetch()}
              >
                <RefreshCw size={14} />
                {catalog.isFetching
                  ? tr("正在获取模型…", "Loading models…")
                  : tr("刷新列表", "Refresh list")}
              </button>
            </div>
            <button
              type="button"
              id="model-trigger"
              ref={trigger}
              value={selected}
              aria-expanded={open}
              onClick={() => (open ? dismiss() : setOpen(true))}
            >
              <span>
                {!selected && t("跟随部署默认值") + (active ? " · " : "")}
                {current?.name || active}
              </span>
              <ChevronsUpDown size={16} />
            </button>
            {open && (
              <div className="model-menu">
                <div className="model-search">
                  <Search size={16} />
                  <input
                    autoFocus
                    type="search"
                    role="combobox"
                    aria-label={t("模型名称")}
                    aria-controls="model-list"
                    aria-expanded="true"
                    aria-activedescendant={
                      choices[cursor] ? "model-" + cursor : undefined
                    }
                    placeholder={tr(
                      "搜索名称、厂商或模型 ID",
                      "Search model or publisher",
                    )}
                    value={search}
                    onChange={(e) => {
                      filter(e.target.value);
                      highlight(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (choices[cursor]) pick(choices[cursor].id);
                      }
                      if (
                        choices.length &&
                        (e.key === "ArrowDown" || e.key === "ArrowUp")
                      ) {
                        e.preventDefault();
                        highlight(
                          (cursor +
                            (e.key === "ArrowDown" ? 1 : -1) +
                            choices.length) %
                            choices.length,
                        );
                      }
                    }}
                  />
                </div>
                <div role="listbox" id="model-list" aria-label={t("模型名称")}>
                  {choices.map(({ id, name }, i) => (
                    <button
                      key={id}
                      id={"model-" + i}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={selected === id}
                      className={i === cursor ? "highlight" : ""}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick(id)}
                    >
                      <span>
                        {name}
                        <small>{id || saved.defaultModel}</small>
                      </span>
                      {selected === id && <Check size={16} />}
                    </button>
                  ))}
                  {!choices.length && (
                    <p role="status">
                      {tr("没有匹配的模型", "No matching models")}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
          {!catalog.isFetching && (!catalog.data?.live || catalog.isError) && (
            <small>
              {tr(
                "在线目录不可用，显示缓存或内置模型",
                "Catalog unavailable, showing cached or built-in models",
              )}
            </small>
          )}
          <details className="model-description">
            <summary>{tr("模型详情", "Model details")}</summary>
            {active && <p>{active}</p>}
            {current?.description && <p>{current.description}</p>}
          </details>
          <small className="model-notice">
            {tr(
              "测试会发送简短消息，可能消耗额度。非内置模型保存前会自动测试。",
              "Tests send a short prompt and may incur charges. Additional models are tested before saving.",
            )}
          </small>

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
      <div className="provider-actions">
        {!enabled && (
          <>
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
                      tr("连接成功", "Connected") + " · " + r.elapsedMs + " ms",
                    );
                    return tr("测试完成，未修改配置", "Tested without saving");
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
              <PlugZap size={16} />
              {tr("测试连接", "Test connection")}
            </button>
            <span aria-live="polite">{result}</span>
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
      </div>
    </form>
  );
}
