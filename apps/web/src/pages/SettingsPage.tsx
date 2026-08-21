import { useEffect, useState, type ReactNode } from "react";
import { BaaApiError } from "@baa/api-client";
import { api } from "../api/client";

type UiDriverMode = "midscene" | "noop" | "stub";
type UiExecPolicySelect = "follow_default" | "playwright_first" | "midscene_only";
type SettingsTab = "session" | "midscene" | "generator" | "jira";

const TABS: { id: SettingsTab; label: string; desc: string }[] = [
  { id: "session", label: "会话与执行", desc: "CDP、业务页、Driver、Suite" },
  { id: "midscene", label: "Midscene", desc: "真 UI 执行模型" },
  { id: "generator", label: "生成模型", desc: "规范句转换与步骤编译" },
  { id: "jira", label: "Jira", desc: "测试用例导入" },
];

function Field({
  label,
  hint,
  children,
  className = "",
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`settings-field ${className}`}>
      <span className="settings-label">
        {label}
        {hint ? <span className="settings-hint">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

export function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>("session");

  const [cdpUrl, setCdpUrl] = useState("http://127.0.0.1:9222");
  const [urlIncludes, setUrlIncludes] = useState("");
  const [titleIncludes, setTitleIncludes] = useState("");
  const [onCaseFail, setOnCaseFail] = useState<"continue" | "stop">("continue");
  const [uiDriverMode, setUiDriverMode] = useState<UiDriverMode>("midscene");
  const [uiExecPolicy, setUiExecPolicy] =
    useState<UiExecPolicySelect>("follow_default");
  const [effectiveExecPolicy, setEffectiveExecPolicy] = useState<
    "playwright_first" | "midscene_only"
  >("playwright_first");
  const [appDisplayName, setAppDisplayName] = useState("业务验收");

  const [generatorBaseUrl, setGeneratorBaseUrl] = useState(
    "https://api.openai.com/v1",
  );
  const [generatorModel, setGeneratorModel] = useState("");
  const [generatorApiKey, setGeneratorApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [keyHint, setKeyHint] = useState<string | null>(null);

  const [midsceneBaseUrl, setMidsceneBaseUrl] = useState(
    "https://api.openai.com/v1",
  );
  const [midsceneModel, setMidsceneModel] = useState("");
  const [midsceneFamily, setMidsceneFamily] = useState("");
  const [midsceneApiKey, setMidsceneApiKey] = useState("");
  const [clearMidsceneKey, setClearMidsceneKey] = useState(false);
  const [midKeyHint, setMidKeyHint] = useState<string | null>(null);

  const [smokeSuiteId, setSmokeSuiteId] = useState("");
  const [fullSuiteId, setFullSuiteId] = useState("");
  const [suites, setSuites] = useState<
    { id: string; slug: string; name: string }[]
  >([]);

  const [jiraBaseUrl, setJiraBaseUrl] = useState("");
  const [jiraUsername, setJiraUsername] = useState("");
  const [jiraApiToken, setJiraApiToken] = useState("");
  const [clearJiraToken, setClearJiraToken] = useState(false);
  const [jiraTokenHint, setJiraTokenHint] = useState<string | null>(null);

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingGenerator, setTestingGenerator] = useState(false);
  const [testingMidscene, setTestingMidscene] = useState(false);
  const [settings, setSettings] = useState<Record<string, unknown> | null>(
    null,
  );

  useEffect(() => {
    void (async () => {
      try {
        const [s, suiteRes] = await Promise.all([
          api.getSettings(),
          api.listSuites(),
        ]);
        setSettings(s);
        const items = (suiteRes.items ?? []) as {
          id: string;
          slug: string;
          name: string;
        }[];
        setSuites(items);

        if (typeof s.cdp_url === "string") setCdpUrl(s.cdp_url);
        if (
          s.on_case_fail_default === "stop" ||
          s.on_case_fail_default === "continue"
        ) {
          setOnCaseFail(s.on_case_fail_default);
        }
        if (
          s.ui_driver_mode === "midscene" ||
          s.ui_driver_mode === "noop" ||
          s.ui_driver_mode === "stub"
        ) {
          setUiDriverMode(s.ui_driver_mode);
        }
        if (
          s.ui_exec_policy_set === false ||
          s.ui_exec_policy_stored === ""
        ) {
          setUiExecPolicy("follow_default");
        } else if (
          s.ui_exec_policy_stored === "playwright_first" ||
          s.ui_exec_policy_stored === "midscene_only"
        ) {
          setUiExecPolicy(s.ui_exec_policy_stored);
        }
        if (
          s.ui_exec_policy === "playwright_first" ||
          s.ui_exec_policy === "midscene_only"
        ) {
          setEffectiveExecPolicy(s.ui_exec_policy);
        }
        if (typeof s.app_display_name === "string" && s.app_display_name) {
          setAppDisplayName(s.app_display_name);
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
        if (typeof s.midscene_base_url === "string" && s.midscene_base_url) {
          setMidsceneBaseUrl(s.midscene_base_url);
        }
        if (typeof s.midscene_model === "string" && s.midscene_model) {
          setMidsceneModel(s.midscene_model);
        }
        if (
          typeof s.midscene_model_family === "string" &&
          s.midscene_model_family
        ) {
          setMidsceneFamily(s.midscene_model_family);
        }
        if (typeof s.midscene_api_key_hint === "string") {
          setMidKeyHint(s.midscene_api_key_hint);
        }
        if (typeof s.smoke_suite_id === "string") {
          setSmokeSuiteId(s.smoke_suite_id);
        }
        if (typeof s.full_suite_id === "string") {
          setFullSuiteId(s.full_suite_id);
        }
        if (typeof s.jira_base_url === "string" && s.jira_base_url) {
          setJiraBaseUrl(s.jira_base_url);
        }
        if (typeof s.jira_username === "string" && s.jira_username) {
          setJiraUsername(s.jira_username);
        }
        if (typeof s.jira_api_token_hint === "string") {
          setJiraTokenHint(s.jira_api_token_hint);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "加载失败");
      }
    })();
  }, []);

  function applySettingsHints(next: Record<string, unknown>) {
    setSettings(next);
    if (
      next.ui_exec_policy === "playwright_first" ||
      next.ui_exec_policy === "midscene_only"
    ) {
      setEffectiveExecPolicy(next.ui_exec_policy);
    }
    if (typeof next.generator_api_key_hint === "string") {
      setKeyHint(next.generator_api_key_hint);
    } else {
      setKeyHint(null);
    }
    if (typeof next.midscene_api_key_hint === "string") {
      setMidKeyHint(next.midscene_api_key_hint);
    } else {
      setMidKeyHint(null);
    }
    if (typeof next.jira_api_token_hint === "string") {
      setJiraTokenHint(next.jira_api_token_hint);
    } else {
      setJiraTokenHint(null);
    }
  }

  /** Save only the fields belonging to one tab (partial PUT). */
  async function saveTab(which: SettingsTab) {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const split = (text: string) =>
        text
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean);

      let payload: Parameters<typeof api.updateSettings>[0] = {};

      if (which === "session") {
        payload = {
          cdp_url: cdpUrl.trim(),
          business_page: {
            urlIncludes: split(urlIncludes),
            titleIncludes: split(titleIncludes),
          },
          on_case_fail_default: onCaseFail,
          ui_driver_mode: uiDriverMode,
          ui_exec_policy:
            uiExecPolicy === "follow_default" ? "" : uiExecPolicy,
          app_display_name: appDisplayName.trim() || "业务验收",
          smoke_suite_id: smokeSuiteId || "",
          full_suite_id: fullSuiteId || "",
        };
      } else if (which === "midscene") {
        payload = {
          midscene_base_url: midsceneBaseUrl.trim(),
          midscene_model: midsceneModel.trim(),
          midscene_model_family: midsceneFamily.trim(),
        };
        if (clearMidsceneKey) {
          payload.clear_midscene_api_key = true;
        } else if (midsceneApiKey.trim()) {
          payload.midscene_api_key = midsceneApiKey.trim();
        }
      } else if (which === "generator") {
        payload = {
          generator_base_url: generatorBaseUrl.trim(),
          generator_model: generatorModel.trim(),
        };
        if (clearApiKey) {
          payload.clear_generator_api_key = true;
        } else if (generatorApiKey.trim()) {
          payload.generator_api_key = generatorApiKey.trim();
        }
      } else {
        payload = {
          jira_base_url: jiraBaseUrl.trim(),
          jira_username: jiraUsername.trim(),
        };
        if (clearJiraToken) {
          payload.clear_jira_api_token = true;
        } else if (jiraApiToken.trim()) {
          payload.jira_api_token = jiraApiToken.trim();
        }
      }

      const next = await api.updateSettings(payload);
      applySettingsHints(next);

      if (which === "midscene") {
        setMidsceneApiKey("");
        setClearMidsceneKey(false);
      }
      if (which === "generator") {
        setGeneratorApiKey("");
        setClearApiKey(false);
      }
      if (which === "jira") {
        setJiraApiToken("");
        setClearJiraToken(false);
      }

      const tabLabel =
        TABS.find((t) => t.id === which)?.label ?? which;
      const parts: string[] = [`已保存「${tabLabel}」。`];
      if (which === "midscene") {
        parts.push(
          next.midscene_configured
            ? "Midscene 就绪。"
            : "Midscene 未就绪（需 API Key + Model）。",
        );
      } else if (which === "generator") {
        parts.push(
          next.generator_configured
            ? "生成模型就绪。"
            : "生成模型未就绪（需 API Key + Model）。",
        );
      } else if (which === "jira") {
        parts.push(
          next.jira_configured
            ? "Jira 就绪，可在用例资产页批量导入。"
            : "Jira 未就绪（需 Base URL + 用户名 + Token）。",
        );
      } else if (uiDriverMode === "noop") {
        parts.push("当前 Driver 为 noop 调试模式。");
      }
      setMessage(parts.join(" "));
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function testGenerator() {
    setTestingGenerator(true);
    setError(null);
    setMessage(null);
    try {
      const result = await api.testGenerator({
        base_url: generatorBaseUrl.trim() || undefined,
        model: generatorModel.trim() || undefined,
        api_key: generatorApiKey.trim() || undefined,
      });
      const ms = result.latency_ms;
      const model = result.model ? `模型 ${result.model}` : "生成模型";
      setMessage(
        `连通正常（${model}，${ms}ms）。回复：${result.reply_preview}`,
      );
    } catch (err) {
      const text =
        err instanceof BaaApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "测试失败";
      setError(text);
    } finally {
      setTestingGenerator(false);
    }
  }

  async function testMidscene() {
    setTestingMidscene(true);
    setError(null);
    setMessage(null);
    try {
      const result = await api.testMidscene({
        base_url: midsceneBaseUrl.trim() || undefined,
        model: midsceneModel.trim() || undefined,
        family: midsceneFamily.trim() || undefined,
        api_key: midsceneApiKey.trim() || undefined,
      });
      const model = result.model ? `模型 ${result.model}` : "Midscene";
      const family = result.family ? `，family ${result.family}` : "";
      setMessage(
        `连通正常（${model}${family}，${result.latency_ms}ms）。回复：${result.reply_preview}`,
      );
    } catch (err) {
      const text =
        err instanceof BaaApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "测试失败";
      setError(text);
    } finally {
      setTestingMidscene(false);
    }
  }

  const midReady = Boolean(settings?.midscene_configured);
  const genReady = Boolean(settings?.generator_configured);
  const jiraReady = Boolean(settings?.jira_configured);

  function tabBadge(id: SettingsTab): { text: string; cls: string } | null {
    if (id === "session") {
      return {
        text: uiDriverMode,
        cls:
          uiDriverMode === "midscene"
            ? "ok"
            : uiDriverMode === "noop"
              ? "warn"
              : "muted",
      };
    }
    if (id === "midscene") {
      return midReady
        ? { text: "就绪", cls: "ok" }
        : { text: "未就绪", cls: "bad" };
    }
    if (id === "generator") {
      return genReady
        ? { text: "就绪", cls: "ok" }
        : { text: "未就绪", cls: "bad" };
    }
    if (id === "jira") {
      return jiraReady
        ? { text: "就绪", cls: "ok" }
        : { text: "未就绪", cls: "bad" };
    }
    return null;
  }

  return (
    <div className="settings-page">
      <header className="settings-head">
        <div>
          <h1>设置</h1>
          <p className="settings-sub">
            各 Tab 独立保存，只写入当前页字段。密钥仅存本机 SQLite，不进用例与报告。
          </p>
        </div>
      </header>

      {(error || message) && (
        <div className={`settings-toast ${error ? "is-error" : "is-ok"}`}>
          {error ?? message}
        </div>
      )}

      <div className="settings-tabs" role="tablist" aria-label="设置分组">
        {TABS.map((t) => {
          const badge = tabBadge(t.id);
          const selected = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`settings-tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`settings-panel-${t.id}`}
              className={`settings-tab ${selected ? "is-active" : ""}`}
              onClick={() => setTab(t.id)}
            >
              <span className="settings-tab-label">{t.label}</span>
              <span className="settings-tab-desc">{t.desc}</span>
              {badge ? (
                <span className={`badge ${badge.cls}`}>{badge.text}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="settings-tab-panels">
        {tab === "session" ? (
          <section
            className="settings-panel settings-panel-tab"
            role="tabpanel"
            id="settings-panel-session"
            aria-labelledby="settings-tab-session"
          >
            <div className="settings-fields">
              <div className="settings-row-2">
                <Field label="应用显示名">
                  <input
                    value={appDisplayName}
                    onChange={(e) => setAppDisplayName(e.target.value)}
                    placeholder="业务验收"
                  />
                </Field>
                <Field label="CDP URL">
                  <input
                    value={cdpUrl}
                    onChange={(e) => setCdpUrl(e.target.value)}
                    placeholder="http://127.0.0.1:9222"
                    className="mono"
                  />
                </Field>
              </div>

              <div className="settings-row-2">
                <Field label="业务页 URL 包含" hint="每行一条">
                  <textarea
                    value={urlIncludes}
                    onChange={(e) => setUrlIncludes(e.target.value)}
                    rows={3}
                    placeholder={"/hotline\nexample.com/app"}
                    className="mono"
                  />
                </Field>
                <Field label="业务页标题包含" hint="可选">
                  <textarea
                    value={titleIncludes}
                    onChange={(e) => setTitleIncludes(e.target.value)}
                    rows={3}
                    placeholder="热线管理"
                  />
                </Field>
              </div>

              <div className="settings-row-2">
                <Field label="默认 onCaseFail">
                  <select
                    value={onCaseFail}
                    onChange={(e) =>
                      setOnCaseFail(e.target.value as "continue" | "stop")
                    }
                  >
                    <option value="continue">continue</option>
                    <option value="stop">stop</option>
                  </select>
                </Field>
                <Field label="UI Driver" hint="验收默认 midscene">
                  <select
                    value={uiDriverMode}
                    onChange={(e) =>
                      setUiDriverMode(e.target.value as UiDriverMode)
                    }
                  >
                    <option value="midscene">midscene（验收）</option>
                    <option value="noop">noop（调试干跑）</option>
                    <option value="stub">stub</option>
                  </select>
                </Field>
              </div>

              <Field label="执行策略">
                <select
                  value={uiExecPolicy}
                  onChange={(e) =>
                    setUiExecPolicy(e.target.value as UiExecPolicySelect)
                  }
                >
                  <option value="follow_default">
                    {effectiveExecPolicy === "playwright_first"
                      ? "跟随产品默认（当前：滚动步骤优先 Playwright）"
                      : "跟随产品默认（当前：全部 Midscene）"}
                  </option>
                  <option value="playwright_first">
                    滚动步骤优先 Playwright
                  </option>
                  <option value="midscene_only">
                    全部走 Midscene（锁定旧路径）
                  </option>
                </select>
              </Field>

              {uiDriverMode === "noop" ? (
                <p className="settings-warn">
                  调试模式：结果不可用于业务验收。
                </p>
              ) : null}

              <div className="settings-row-2">
                <Field label="冒烟 suite">
                  <select
                    value={smokeSuiteId}
                    onChange={(e) => setSmokeSuiteId(e.target.value)}
                  >
                    <option value="">未绑定</option>
                    {suites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.slug})
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="全量 suite">
                  <select
                    value={fullSuiteId}
                    onChange={(e) => setFullSuiteId(e.target.value)}
                  >
                    <option value="">未绑定</option>
                    {suites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.slug})
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>
            <div className="settings-panel-actions">
              <button
                className="primary"
                type="button"
                disabled={saving}
                onClick={() => void saveTab("session")}
              >
                {saving && tab === "session" ? "保存中…" : "保存本页"}
              </button>
            </div>
          </section>
        ) : null}

        {tab === "midscene" ? (
          <section
            className="settings-panel settings-panel-tab"
            role="tabpanel"
            id="settings-panel-midscene"
            aria-labelledby="settings-tab-midscene"
          >
            <p className="settings-panel-desc">
              用于 act / assert / query 真操作，与生成模型分离。未填项回退
              MIDSCENE_* / BAA_MIDSCENE_*。
              {midKeyHint ? ` 已存 Key ${midKeyHint}。` : ""}
            </p>
            <div className="settings-fields">
              <Field label="Base URL">
                <input
                  value={midsceneBaseUrl}
                  onChange={(e) => setMidsceneBaseUrl(e.target.value)}
                  placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"
                  className="mono"
                />
              </Field>
              <div className="settings-row-2">
                <Field label="Model">
                  <input
                    value={midsceneModel}
                    onChange={(e) => setMidsceneModel(e.target.value)}
                    placeholder="qwen-vl-max"
                    className="mono"
                  />
                </Field>
                <Field label="Family" hint="如 qwen2.5-vl">
                  <input
                    value={midsceneFamily}
                    onChange={(e) => setMidsceneFamily(e.target.value)}
                    placeholder="qwen2.5-vl"
                    className="mono"
                  />
                </Field>
              </div>
              <Field
                label="API Key"
                hint={midKeyHint ? `已存 ${midKeyHint}，留空不改` : "仅本机"}
              >
                <input
                  type="password"
                  autoComplete="off"
                  value={midsceneApiKey}
                  onChange={(e) => {
                    setMidsceneApiKey(e.target.value);
                    setClearMidsceneKey(false);
                  }}
                  placeholder={midKeyHint ? "输入新 Key 覆盖" : "sk-..."}
                  className="mono"
                />
              </Field>
              {midKeyHint ? (
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={clearMidsceneKey}
                    onChange={(e) => {
                      setClearMidsceneKey(e.target.checked);
                      if (e.target.checked) setMidsceneApiKey("");
                    }}
                  />
                  <span>清除已存 Key，回退环境变量</span>
                </label>
              ) : null}
            </div>
            <div className="settings-panel-actions">
              <button
                type="button"
                disabled={saving || testingMidscene}
                title="用当前表单发一句带图的最短补全，不写入设置"
                onClick={() => void testMidscene()}
              >
                {testingMidscene ? "测试中…" : "测试连接"}
              </button>
              <button
                className="primary"
                type="button"
                disabled={saving || testingMidscene}
                onClick={() => void saveTab("midscene")}
              >
                {saving && tab === "midscene" ? "保存中…" : "保存本页"}
              </button>
            </div>
          </section>
        ) : null}

        {tab === "generator" ? (
          <section
            className="settings-panel settings-panel-tab"
            role="tabpanel"
            id="settings-panel-generator"
            aria-labelledby="settings-tab-generator"
          >
            <p className="settings-panel-desc">
              用于「AI 转为规范句」和「编译步骤」，不覆盖 Midscene。
              {keyHint ? ` 已存 Key ${keyHint}。` : ""}
              {settings?.generator_source
                ? ` 来源：${String(settings.generator_source)}。`
                : ""}
            </p>
            <div className="settings-fields">
              <Field label="Base URL">
                <input
                  value={generatorBaseUrl}
                  onChange={(e) => setGeneratorBaseUrl(e.target.value)}
                  placeholder="https://api.openai.com/v1"
                  className="mono"
                />
              </Field>
              <div className="settings-row-2">
                <Field label="Model">
                  <input
                    value={generatorModel}
                    onChange={(e) => setGeneratorModel(e.target.value)}
                    placeholder="gpt-4o-mini"
                    className="mono"
                  />
                </Field>
                <Field
                  label="API Key"
                  hint={keyHint ? `已存 ${keyHint}，留空不改` : "仅本机"}
                >
                  <input
                    type="password"
                    autoComplete="off"
                    value={generatorApiKey}
                    onChange={(e) => {
                      setGeneratorApiKey(e.target.value);
                      setClearApiKey(false);
                    }}
                    placeholder={keyHint ? "输入新 Key 覆盖" : "sk-..."}
                    className="mono"
                  />
                </Field>
              </div>
              {keyHint ? (
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={clearApiKey}
                    onChange={(e) => {
                      setClearApiKey(e.target.checked);
                      if (e.target.checked) setGeneratorApiKey("");
                    }}
                  />
                  <span>清除已存 Key，回退环境变量</span>
                </label>
              ) : null}
            </div>
            <div className="settings-panel-actions">
              <button
                type="button"
                disabled={saving || testingGenerator}
                title="用当前表单发一句最短补全，不写入设置"
                onClick={() => void testGenerator()}
              >
                {testingGenerator ? "测试中…" : "测试连接"}
              </button>
              <button
                className="primary"
                type="button"
                disabled={saving || testingGenerator}
                onClick={() => void saveTab("generator")}
              >
                {saving && tab === "generator" ? "保存中…" : "保存本页"}
              </button>
            </div>
          </section>
        ) : null}

        {tab === "jira" ? (
          <section
            className="settings-panel settings-panel-tab"
            role="tabpanel"
            id="settings-panel-jira"
            aria-labelledby="settings-tab-jira"
          >
            <p className="settings-panel-desc">
              直连 Jira REST 导入「测试用例」（SynapseRT 步骤）。Token 仅存本机，不进用例 YAML。
              {jiraTokenHint ? ` 已存 Token ${jiraTokenHint}。` : ""}
              {settings?.jira_source
                ? ` 来源：${String(settings.jira_source)}。`
                : ""}
            </p>
            <div className="settings-fields">
              <Field label="Base URL" hint="如 https://jira.example.com">
                <input
                  value={jiraBaseUrl}
                  onChange={(e) => setJiraBaseUrl(e.target.value)}
                  placeholder="https://jira.example.com"
                  className="mono"
                />
              </Field>
              <Field label="用户名 / 邮箱">
                <input
                  value={jiraUsername}
                  onChange={(e) => setJiraUsername(e.target.value)}
                  placeholder="you@example.com"
                  className="mono"
                  autoComplete="username"
                />
              </Field>
              <Field
                label="API Token / 密码"
                hint={
                  jiraTokenHint
                    ? `已存 ${jiraTokenHint}，留空不改`
                    : "仅本机"
                }
              >
                <input
                  type="password"
                  autoComplete="off"
                  value={jiraApiToken}
                  onChange={(e) => {
                    setJiraApiToken(e.target.value);
                    setClearJiraToken(false);
                  }}
                  placeholder={jiraTokenHint ? "输入新 Token 覆盖" : "token"}
                  className="mono"
                />
              </Field>
              {jiraTokenHint ? (
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={clearJiraToken}
                    onChange={(e) => {
                      setClearJiraToken(e.target.checked);
                      if (e.target.checked) setJiraApiToken("");
                    }}
                  />
                  <span>清除已存 Token，回退环境变量</span>
                </label>
              ) : null}
            </div>
            <div className="settings-panel-actions">
              <button
                className="primary"
                type="button"
                disabled={saving}
                onClick={() => void saveTab("jira")}
              >
                {saving && tab === "jira" ? "保存中…" : "保存本页"}
              </button>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
