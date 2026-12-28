import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, client } from "./api";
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
  const saved = query.data;
  if (!saved)
    return query.isError ? (
      <button onClick={() => query.refetch()}>{t("加载失败，点击重试")}</button>
    ) : (
      <p>{t("加载中…")}</p>
    );
  const enabled = custom ?? saved.enabled,
    endpoint = address ?? saved.endpoint;
  const needsKey = !saved.configured || endpoint.trim() !== saved.endpoint;
  async function refresh() {
    await client.invalidateQueries({ queryKey: ["provider"] });
    choose(undefined);
    edit(undefined);
    selectModel(undefined);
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
                  workersModel: String(data.get("workersModel")),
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
        <label>
          {t("模型名称")}
          <select
            name="workersModel"
            value={workersModel ?? saved.workersModel}
            onChange={(e) => selectModel(e.target.value)}
            style={{ maxWidth: "70%" }}
          >
            <option value="">
              {t("跟随部署默认值")}
              {saved.defaultModel &&
                " · " +
                  (workersModels[
                    saved.defaultModel as keyof typeof workersModels
                  ] ?? saved.defaultModel)}
            </option>
            {Object.entries(workersModels).map(([id, name]) => (
              <option key={id} value={id} title={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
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
