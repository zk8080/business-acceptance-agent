import { useEffect, useState } from "react";
import { api } from "../api/client";

export function SettingsPage() {
  const [cdpUrl, setCdpUrl] = useState("http://127.0.0.1:9222");
  const [urlIncludes, setUrlIncludes] = useState("");
  const [titleIncludes, setTitleIncludes] = useState("");
  const [onCaseFail, setOnCaseFail] = useState<"continue" | "stop">("continue");
  const [uiDriverMode, setUiDriverMode] = useState<"stub" | "noop">("noop");

  const [generatorBaseUrl, setGeneratorBaseUrl] = useState(
    "https://api.openai.com/v1",
  );
  const [generatorModel, setGeneratorModel] = useState("");
  const [generatorApiKey, setGeneratorApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [keyHint, setKeyHint] = useState<string | null>(null);

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<Record<string, unknown> | null>(
    null,
  );

  useEffect(() => {
    void (async () => {
      try {
        const s = await api.getSettings();
        setSettings(s);
        if (typeof s.cdp_url === "string") setCdpUrl(s.cdp_url);
        if (
          s.on_case_fail_default === "stop" ||
          s.on_case_fail_default === "continue"
        ) {
          setOnCaseFail(s.on_case_fail_default);
        }
        if (s.ui_driver_mode === "stub" || s.ui_driver_mode === "noop") {
          setUiDriverMode(s.ui_driver_mode);
        }
        const bp = s.business_page as
          | { urlIncludes?: string[]; titleIncludes?: string[] }
          | null
          | undefined;
        if (bp) {
          setUrlIncludes((bp.urlIncludes ?? []).join("\n"));
          setTitleIncludes((bp.titleIncludes ?? []).join("\n"));
        }
        if (typeof s.generator_base_url === "string" && s.generator_base_url) {
          setGeneratorBaseUrl(s.generator_base_url);
        }
        if (typeof s.generator_model === "string" && s.generator_model) {
          setGeneratorModel(s.generator_model);
        }
        if (typeof s.generator_api_key_hint === "string") {
          setKeyHint(s.generator_api_key_hint);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "加载失败");
      }
    })();
  }, []);

  async function save() {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const split = (text: string) =>
        text
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean);

      const payload: Parameters<typeof api.updateSettings>[0] = {
        cdp_url: cdpUrl.trim(),
        business_page: {
          urlIncludes: split(urlIncludes),
          titleIncludes: split(titleIncludes),
        },
        on_case_fail_default: onCaseFail,
        ui_driver_mode: uiDriverMode,
        generator_base_url: generatorBaseUrl.trim(),
        generator_model: generatorModel.trim(),
      };

      if (clearApiKey) {
        payload.clear_generator_api_key = true;
      } else if (generatorApiKey.trim()) {
        payload.generator_api_key = generatorApiKey.trim();
      }

      const next = await api.updateSettings(payload);
      setSettings(next);
      setGeneratorApiKey("");
      setClearApiKey(false);
      if (typeof next.generator_api_key_hint === "string") {
        setKeyHint(next.generator_api_key_hint);
      } else {
        setKeyHint(null);
      }
      setMessage(
        next.generator_configured
          ? "已保存。生成模型已就绪，可在「粘贴大白话」使用 AI 生成。"
          : "已保存。生成模型仍未就绪：请填写 API Key 与模型名。",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="stack">
      <div>
        <h1>设置</h1>
        <p className="lead">
          CDP、业务页与 <strong>LLM 生成模型</strong> 均可在此配置（保存在本机
          SQLite）。密钥不会出现在用例/报告中。
        </p>
      </div>

      {error ? <p className="error">{error}</p> : null}
      {message ? <p className="muted">{message}</p> : null}

      <section className="card stack">
        <h2>会话 / 执行</h2>
        <label>
          <div>
            <strong>CDP URL</strong>
          </div>
          <input
            value={cdpUrl}
            onChange={(e) => setCdpUrl(e.target.value)}
            style={{ width: "100%", marginTop: "0.35rem", padding: "0.45rem" }}
            placeholder="http://127.0.0.1:9222"
          />
        </label>

        <label>
          <div>
            <strong>业务页 URL 包含</strong>
            <span className="muted">（每行一条，命中任一即可）</span>
          </div>
          <textarea
            value={urlIncludes}
            onChange={(e) => setUrlIncludes(e.target.value)}
            rows={3}
            style={{ width: "100%", marginTop: "0.35rem", padding: "0.45rem" }}
            placeholder={"/hotline\nexample.com/app"}
          />
        </label>

        <label>
          <div>
            <strong>业务页标题包含</strong>
            <span className="muted">
              （可选；与 URL 规则同时存在时需同时满足）
            </span>
          </div>
          <textarea
            value={titleIncludes}
            onChange={(e) => setTitleIncludes(e.target.value)}
            rows={2}
            style={{ width: "100%", marginTop: "0.35rem", padding: "0.45rem" }}
            placeholder="热线管理"
          />
        </label>

        <label>
          <div>
            <strong>默认 onCaseFail</strong>
          </div>
          <select
            value={onCaseFail}
            onChange={(e) =>
              setOnCaseFail(e.target.value as "continue" | "stop")
            }
            style={{ marginTop: "0.35rem", padding: "0.45rem" }}
          >
            <option value="continue">continue</option>
            <option value="stop">stop</option>
          </select>
        </label>

        <label>
          <div>
            <strong>UI Driver 模式</strong>
            <span className="muted">
              （noop=流水线干跑；stub=未接 Midscene 时 act/assert 会失败）
            </span>
          </div>
          <select
            value={uiDriverMode}
            onChange={(e) =>
              setUiDriverMode(e.target.value as "stub" | "noop")
            }
            style={{ marginTop: "0.35rem", padding: "0.45rem" }}
          >
            <option value="noop">noop（推荐当前阶段）</option>
            <option value="stub">stub</option>
          </select>
        </label>
      </section>

      <section className="card stack">
        <h2>生成模型（LLM）</h2>
        <p className="muted">
          OpenAI 兼容 Chat Completions。优先使用本页配置；未填的项可回退环境变量。
          保存后<strong>立即生效</strong>，无需重启 daemon。
        </p>

        {settings ? (
          <p>
            状态：{" "}
            <span
              className={`badge ${settings.generator_configured ? "ok" : "bad"}`}
            >
              {settings.generator_configured
                ? `已就绪${
                    settings.generator_source
                      ? ` · ${String(settings.generator_source)}`
                      : ""
                  }`
                : "未就绪"}
            </span>
            {keyHint ? (
              <span className="muted"> · 已存 Key {keyHint}</span>
            ) : null}
          </p>
        ) : null}

        <label>
          <div>
            <strong>API Base URL</strong>
          </div>
          <input
            value={generatorBaseUrl}
            onChange={(e) => setGeneratorBaseUrl(e.target.value)}
            style={{ width: "100%", marginTop: "0.35rem", padding: "0.45rem" }}
            placeholder="https://api.openai.com/v1"
          />
        </label>

        <label>
          <div>
            <strong>Model</strong>
          </div>
          <input
            value={generatorModel}
            onChange={(e) => setGeneratorModel(e.target.value)}
            style={{ width: "100%", marginTop: "0.35rem", padding: "0.45rem" }}
            placeholder="gpt-4o-mini"
          />
        </label>

        <label>
          <div>
            <strong>API Key</strong>
            <span className="muted">
              {keyHint
                ? `（已保存 ${keyHint}，留空表示不修改）`
                : "（仅保存在本机 SQLite）"}
            </span>
          </div>
          <input
            type="password"
            autoComplete="off"
            value={generatorApiKey}
            onChange={(e) => {
              setGeneratorApiKey(e.target.value);
              setClearApiKey(false);
            }}
            style={{ width: "100%", marginTop: "0.35rem", padding: "0.45rem" }}
            placeholder={keyHint ? "输入新 Key 以覆盖" : "sk-..."}
          />
        </label>

        {keyHint ? (
          <label style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            <input
              type="checkbox"
              checked={clearApiKey}
              onChange={(e) => {
                setClearApiKey(e.target.checked);
                if (e.target.checked) setGeneratorApiKey("");
              }}
            />
            <span>清除已保存的 API Key（回退环境变量）</span>
          </label>
        ) : null}
      </section>

      <div>
        <button
          className="primary"
          type="button"
          disabled={saving}
          onClick={() => void save()}
        >
          {saving ? "保存中…" : "保存全部设置"}
        </button>
      </div>
    </div>
  );
}
