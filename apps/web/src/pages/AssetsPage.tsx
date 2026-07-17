import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  caseYamlToForm,
  emptyCaseForm,
  formToYamlString,
  importPlainTestCase,
  parseCaseYaml,
  suggestSlug,
  type CaseFormModel,
  type CaseFormStep,
} from "@baa/schema";
import { api } from "../api/client";

type CaseItem = {
  id: string;
  slug: string;
  name: string;
  status: string;
  updatedAt: string;
};

type EditorMode = "simple" | "yaml" | "paste";

function newStep(): CaseFormStep {
  return {
    key: `s-${Math.random().toString(36).slice(2, 9)}`,
    action: "",
    expected: "",
  };
}

export function AssetsPage() {
  const [cases, setCases] = useState<CaseItem[]>([]);
  const [form, setForm] = useState<CaseFormModel>(() => emptyCaseForm());
  const [yamlBody, setYamlBody] = useState(() => {
    try {
      return formToYamlString(emptyCaseForm({ name: "示例主路径", slug: "sample-smoke-001" }));
    } catch {
      return "";
    }
  });
  const [pasteText, setPasteText] = useState("");
  const [mode, setMode] = useState<EditorMode>("simple");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);

  const refresh = useCallback(async () => {
    const res = await api.listCases();
    setCases(res.items as CaseItem[]);
  }, []);

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof Error ? err.message : "加载失败"),
    );
  }, [refresh]);

  function resetNew() {
    setSelectedId(null);
    setForm(emptyCaseForm());
    setYamlBody("");
    setPasteText("");
    setMode("simple");
    setSlugTouched(false);
    setMessage(null);
    setWarnings([]);
    setError(null);
  }

  async function loadCase(id: string) {
    setError(null);
    setMessage(null);
    setWarnings([]);
    const c = await api.getCase(id);
    setSelectedId(id);
    const body = String(c.yamlBody ?? "");
    setYamlBody(body);
    const parsed = parseCaseYaml(body);
    if (parsed.ok) {
      setForm(caseYamlToForm(parsed.data));
      setSlugTouched(true);
    } else {
      setForm(
        emptyCaseForm({
          name: String(c.name ?? ""),
          slug: String(c.slug ?? ""),
        }),
      );
      setMode("yaml");
      setError(`已有 YAML 无法解析为表单，已切到高级模式：${parsed.error}`);
    }
  }

  function syncYamlFromForm(): string {
    const yaml = formToYamlString(form);
    setYamlBody(yaml);
    return yaml;
  }

  function syncFormFromYaml(text: string) {
    const parsed = parseCaseYaml(text);
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    setForm(caseYamlToForm(parsed.data));
    setSlugTouched(true);
  }

  async function save() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      let body = yamlBody;
      if (mode === "simple" || mode === "paste") {
        body = syncYamlFromForm();
      } else {
        syncFormFromYaml(yamlBody);
        body = yamlBody;
      }

      if (selectedId) {
        await api.updateCase(selectedId, { yamlBody: body });
        setMessage("已更新用例（底层仍存 YAML，你不用手写）");
      } else {
        const created = await api.createCase({
          yamlBody: body,
          status: "active",
          sourceType: mode === "paste" ? "paste" : "manual",
        });
        setSelectedId(String(created.id));
        setMessage("已创建用例");
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteCase(selectedId);
      resetNew();
      setMessage("已删除");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusy(false);
    }
  }

  async function runSelected() {
    if (!selectedId) {
      setError("请先保存用例再运行");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const { jobId } = await api.createRun({
        targetType: "case",
        targetId: selectedId,
        trigger: "web",
      });
      setMessage(`已提交执行 job=${jobId}，请到运行记录查看。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "运行失败");
    } finally {
      setBusy(false);
    }
  }

  function applyPasteRules() {
    setError(null);
    setMessage(null);
    try {
      const { form: next, warnings: w } = importPlainTestCase(pasteText, {
        name: form.name || undefined,
        slug: form.slug || undefined,
      });
      if (form.name.trim()) next.name = form.name.trim();
      if (slugTouched && form.slug.trim()) next.slug = form.slug.trim();
      setForm(next);
      setWarnings(w);
      setMode("simple");
      setMessage("已用规则解析填入表单，请核对后点保存");
      setYamlBody(formToYamlString(next));
    } catch (err) {
      setError(err instanceof Error ? err.message : "识别失败");
    }
  }

  async function applyPasteLlm(saveAfter = false) {
    setBusy(true);
    setError(null);
    setMessage(null);
    setWarnings([]);
    try {
      const result = await api.generateCase({
        plainText: pasteText,
        name: form.name.trim() || undefined,
        slug: slugTouched ? form.slug.trim() || undefined : undefined,
        fallbackRules: true,
        save: saveAfter,
      });
      setForm(result.form);
      setYamlBody(result.yamlBody);
      setWarnings(result.warnings);
      setSlugTouched(true);
      setMode("simple");
      if (result.case?.id) {
        setSelectedId(String(result.case.id));
        await refresh();
      }
      const via =
        result.source === "llm"
          ? `LLM${result.model ? `（${result.model}）` : ""}`
          : "规则回退";
      setMessage(
        saveAfter
          ? `已用${via}生成并保存用例，可继续编辑或运行`
          : `已用${via}生成，请核对表单后点保存`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "LLM 生成失败");
    } finally {
      setBusy(false);
    }
  }

  function updateStep(key: string, patch: Partial<CaseFormStep>) {
    setForm((f) => ({
      ...f,
      steps: f.steps.map((s) => (s.key === key ? { ...s, ...patch } : s)),
    }));
  }

  function addStep() {
    setForm((f) => ({ ...f, steps: [...f.steps, newStep()] }));
  }

  function removeStep(key: string) {
    setForm((f) => ({
      ...f,
      steps: f.steps.length <= 1 ? f.steps : f.steps.filter((s) => s.key !== key),
    }));
  }

  function moveStep(key: string, dir: -1 | 1) {
    setForm((f) => {
      const idx = f.steps.findIndex((s) => s.key === key);
      if (idx < 0) return f;
      const j = idx + dir;
      if (j < 0 || j >= f.steps.length) return f;
      const next = [...f.steps];
      const tmp = next[idx]!;
      next[idx] = next[j]!;
      next[j] = tmp;
      return { ...f, steps: next };
    });
  }

  return (
    <div className="stack">
      <div>
        <h1>用例资产</h1>
        <p className="lead">
          默认用<strong>大白话步骤表</strong>编写；系统自动生成可执行结构。YAML
          只是底层格式，一般不用手改。
        </p>
      </div>

      {error ? <p className="error">{error}</p> : null}
      {message ? <p className="muted">{message}</p> : null}
      {warnings.length > 0 ? (
        <div className="card">
          <h2>导入提示</h2>
          <ul className="list">
            {warnings.map((w) => (
              <li key={w} className="muted">
                {w}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid assets-layout">
        <section className="card">
          <h2>Cases（{cases.length}）</h2>
          <button type="button" className="primary" onClick={resetNew}>
            新建用例
          </button>
          <ul className="list">
            {cases.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className={
                    selectedId === c.id ? "case-item active" : "case-item"
                  }
                  onClick={() => void loadCase(c.id)}
                >
                  <strong>{c.name}</strong>
                  <div className="muted">
                    {c.slug} · {c.status}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="card stack">
          <div className="mode-tabs">
            <button
              type="button"
              className={mode === "simple" ? "tab active" : "tab"}
              onClick={() => {
                try {
                  if (mode === "yaml" && yamlBody.trim()) {
                    syncFormFromYaml(yamlBody);
                  }
                } catch (err) {
                  setError(err instanceof Error ? err.message : "YAML 无法切回表单");
                  return;
                }
                setMode("simple");
              }}
            >
              简易编辑
            </button>
            <button
              type="button"
              className={mode === "paste" ? "tab active" : "tab"}
              onClick={() => setMode("paste")}
            >
              粘贴大白话
            </button>
            <button
              type="button"
              className={mode === "yaml" ? "tab active" : "tab"}
              onClick={() => {
                try {
                  if (mode !== "yaml") {
                    setYamlBody(formToYamlString(form));
                  }
                } catch (err) {
                  setError(err instanceof Error ? err.message : "无法生成 YAML");
                  return;
                }
                setMode("yaml");
              }}
            >
              高级 YAML
            </button>
          </div>

          <h2>{selectedId ? "编辑用例" : "新建用例"}</h2>

          {mode === "paste" ? (
            <div className="stack">
              <p className="muted">
                粘贴 Jira/MCP/文档里的大白话步骤。推荐用{" "}
                <strong>AI 生成</strong>
                （需配置生成模型）；也可用规则解析做离线兜底。
              </p>
              <textarea
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                rows={14}
                placeholder={`步骤 1\n  - 步骤：用户有热线管理权限…\n  - 期望结果：（无）\n\n步骤 2\n  - 步骤：点击该条记录的流水号\n  - 期望结果：进入热线详情页`}
                className="field-textarea mono"
              />
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="primary"
                  onClick={() => void applyPasteLlm(false)}
                  disabled={busy || !pasteText.trim()}
                >
                  {busy ? "生成中…" : "AI 生成到表单"}
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => void applyPasteLlm(true)}
                  disabled={busy || !pasteText.trim()}
                >
                  AI 生成并保存
                </button>
                <button
                  type="button"
                  onClick={applyPasteRules}
                  disabled={busy || !pasteText.trim()}
                >
                  仅规则解析
                </button>
              </div>
            </div>
          ) : null}

          {mode === "simple" ? (
            <div className="stack">
              <label className="field">
                <span>用例名称</span>
                <input
                  value={form.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    setForm((f) => ({
                      ...f,
                      name,
                      slug: slugTouched ? f.slug : suggestSlug(name),
                    }));
                  }}
                  placeholder="例如：热线详情-无录音"
                />
              </label>

              <label className="field">
                <span>
                  用例 ID（slug）
                  <span className="muted"> · 一般不用改</span>
                </span>
                <input
                  value={form.slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setForm((f) => ({ ...f, slug: e.target.value }));
                  }}
                  placeholder="自动生成"
                />
              </label>

              <label className="field">
                <span>前置条件（一行一条，不是页面点击）</span>
                <textarea
                  className="field-textarea"
                  rows={3}
                  value={form.preconditions.join("\n")}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      preconditions: e.target.value.split("\n"),
                    }))
                  }
                  placeholder={"session.ready\n账号具备热线管理权限"}
                />
              </label>

              <div>
                <div className="steps-head">
                  <strong>测试步骤</strong>
                  <span className="muted">用大白话写「做什么 / 应看到什么」</span>
                </div>
                <div className="steps-list">
                  {form.steps.map((s, idx) => (
                    <div className="step-card" key={s.key}>
                      <div className="step-card-top">
                        <span className="badge neutral">步骤 {idx + 1}</span>
                        <div className="step-actions">
                          <button type="button" onClick={() => moveStep(s.key, -1)}>
                            上移
                          </button>
                          <button type="button" onClick={() => moveStep(s.key, 1)}>
                            下移
                          </button>
                          <button type="button" onClick={() => removeStep(s.key)}>
                            删除
                          </button>
                        </div>
                      </div>
                      <label className="field">
                        <span>操作（步骤）</span>
                        <textarea
                          className="field-textarea"
                          rows={2}
                          value={s.action}
                          onChange={(e) =>
                            updateStep(s.key, { action: e.target.value })
                          }
                          placeholder="点击该条记录的流水号"
                        />
                      </label>
                      <label className="field">
                        <span>期望结果（可空）</span>
                        <textarea
                          className="field-textarea"
                          rows={2}
                          value={s.expected}
                          onChange={(e) =>
                            updateStep(s.key, { expected: e.target.value })
                          }
                          placeholder="进入热线详情页；没有则留空"
                        />
                      </label>
                    </div>
                  ))}
                </div>
                <button type="button" onClick={addStep}>
                  + 添加步骤
                </button>
              </div>
            </div>
          ) : null}

          {mode === "yaml" ? (
            <div className="stack">
              <p className="muted">
                高级模式：直接改底层 YAML。日常请用「简易编辑」。
              </p>
              <textarea
                value={yamlBody}
                onChange={(e) => setYamlBody(e.target.value)}
                rows={18}
                className="field-textarea mono"
              />
            </div>
          ) : null}

          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button
              className="primary"
              type="button"
              disabled={busy}
              onClick={() => void save()}
            >
              保存
            </button>
            <button
              type="button"
              disabled={busy || !selectedId}
              onClick={() => void runSelected()}
            >
              运行
            </button>
            <button
              type="button"
              disabled={busy || !selectedId}
              onClick={() => void remove()}
            >
              删除
            </button>
            <Link to="/runs">查看运行记录 →</Link>
          </div>
        </section>
      </div>
    </div>
  );
}
