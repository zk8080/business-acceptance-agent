import { useEffect, useState } from "react";
import { api } from "../api/client";

export function SettingsPage() {
  const [cdpUrl, setCdpUrl] = useState("http://127.0.0.1:9222");
  const [urlIncludes, setUrlIncludes] = useState("");
  const [titleIncludes, setTitleIncludes] = useState("");
  const [onCaseFail, setOnCaseFail] = useState<"continue" | "stop">("continue");
  const [uiDriverMode, setUiDriverMode] = useState<"stub" | "noop">("noop");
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
        if (s.on_case_fail_default === "stop" || s.on_case_fail_default === "continue") {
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

      const next = await api.updateSettings({
        cdp_url: cdpUrl.trim(),
        business_page: {
          urlIncludes: split(urlIncludes),
          titleIncludes: split(titleIncludes),
        },
        on_case_fail_default: onCaseFail,
        ui_driver_mode: uiDriverMode,
      });
      setSettings(next);
      setMessage("已保存。请回到总览「检测会话」。");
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
          配置 CDP 与业务页匹配规则。模型密钥等仍走环境变量，不会写入库。
        </p>
      </div>

      {error ? <p className="error">{error}</p> : null}
      {message ? <p className="muted">{message}</p> : null}

      <section className="card stack">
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
            <span className="muted">（可选；与 URL 规则同时存在时需同时满足）</span>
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

        <div>
          <button
            className="primary"
            type="button"
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? "保存中…" : "保存设置"}
          </button>
        </div>
      </section>

      <section className="card stack">
        <h2>生成模型（LLM）</h2>
        <p className="muted">
          密钥只走环境变量 <code>BAA_GENERATOR_API_KEY</code>、
          <code>BAA_GENERATOR_MODEL</code>（可选{" "}
          <code>BAA_GENERATOR_BASE_URL</code>）。修改后需重启 daemon。
        </p>
        {settings ? (
          <p>
            状态：{" "}
            <span
              className={`badge ${settings.generator_configured ? "ok" : "bad"}`}
            >
              {settings.generator_configured
                ? `已配置${
                    settings.generator_model
                      ? ` · ${String(settings.generator_model)}`
                      : ""
                  }`
                : "未配置（生成 API 将规则回退）"}
            </span>
          </p>
        ) : (
          <p className="muted">加载中…</p>
        )}
        {settings ? (
          <pre style={{ margin: 0 }}>{JSON.stringify(settings, null, 2)}</pre>
        ) : null}
      </section>
    </div>
  );
}
