import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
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
  priority?: string;
  summary?: string | null;
  groupKey?: string | null;
  updatedAt: string;
};

type EditorView = "form" | "import" | "yaml";
type Priority = "p0" | "p1" | "p2";

const GROUP_OPTIONS = [
  { value: "", label: "未分组" },
  { value: "smoke", label: "冒烟" },
  { value: "layout", label: "布局" },
  { value: "theme", label: "主题" },
  { value: "responsive", label: "响应式" },
  { value: "business", label: "业务" },
  { value: "other", label: "其他" },
];

function newStep(): CaseFormStep {
  return {
    key: `s-${Math.random().toString(36).slice(2, 9)}`,
    action: "",
    expected: "",
  };
}

function prioClass(p?: string): string {
  if (p === "p0") return "prio p0";
  if (p === "p2") return "prio p2";
  return "prio p1";
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function AssetsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [cases, setCases] = useState<CaseItem[]>([]);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<CaseFormModel>(() => emptyCaseForm());
  const [yamlBody, setYamlBody] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [view, setView] = useState<EditorView>("form");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const [priority, setPriority] = useState<Priority>("p1");
  const [summary, setSummary] = useState("");
  const [groupKey, setGroupKey] = useState("");
  const [showAdvancedMeta, setShowAdvancedMeta] = useState(false);

  const refresh = useCallback(async () => {
    const res = await api.listCases();
    setCases(res.items as CaseItem[]);
  }, []);

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof Error ? err.message : "加载失败"),
    );
  }, [refresh]);

  useEffect(() => {
    const editId = searchParams.get("edit");
    if (editId) {
      void openEdit(editId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync native dialog with state
  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (editorOpen) {
      if (!el.open) el.showModal();
    } else if (el.open) {
      el.close();
    }
  }, [editorOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cases;
    return cases.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        (c.groupKey ?? "").toLowerCase().includes(q) ||
        (c.summary ?? "").toLowerCase().includes(q),
    );
  }, [cases, query]);

  function closeEditor() {
    setEditorOpen(false);
    setError(null);
    setMessage(null);
    setWarnings([]);
    setView("form");
    // keep selection for highlight; clear deep link
    setSearchParams({}, { replace: true });
  }

  function startNew() {
    setSelectedId(null);
    setForm(emptyCaseForm());
    setYamlBody("");
    setPasteText("");
    setView("form");
    setSlugTouched(false);
    setPriority("p1");
    setSummary("");
    setGroupKey("");
    setMessage(null);
    setWarnings([]);
    setError(null);
    setShowAdvancedMeta(false);
    setEditorOpen(true);
    setSearchParams({}, { replace: true });
  }

  async function openEdit(id: string) {
    setError(null);
    setMessage(null);
    setWarnings([]);
    setView("form");
    setShowAdvancedMeta(false);
    try {
      const c = await api.getCase(id);
      setSelectedId(id);
      const body = String(c.yamlBody ?? "");
      setYamlBody(body);
      const p = c.priority;
      setPriority(p === "p0" || p === "p2" ? p : "p1");
      setSummary(typeof c.summary === "string" ? c.summary : "");
      setGroupKey(typeof c.groupKey === "string" ? c.groupKey : "");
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
        setView("yaml");
        setError(`YAML 无法解析为表单：${parsed.error}`);
      }
      setEditorOpen(true);
      setSearchParams({ edit: id }, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    }
  }

  function syncYamlFromForm(): string {
    const yaml = formToYamlString(form);
    setYamlBody(yaml);
    return yaml;
  }

  function syncFormFromYaml(text: string) {
    const parsed = parseCaseYaml(text);
    if (!parsed.ok) throw new Error(parsed.error);
    setForm(caseYamlToForm(parsed.data));
    setSlugTouched(true);
  }

  async function save() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      let body = yamlBody;
      if (view === "form" || view === "import") {
        body = syncYamlFromForm();
      } else {
        syncFormFromYaml(yamlBody);
        body = yamlBody;
      }

      const meta = {
        priority,
        summary: summary.trim() || null,
        groupKey: groupKey.trim() || null,
      };
      if (selectedId) {
        await api.updateCase(selectedId, { yamlBody: body, ...meta });
        setMessage("已保存");
      } else {
        const created = await api.createCase({
          yamlBody: body,
          status: "active",
          sourceType: view === "import" ? "paste" : "manual",
          ...meta,
        });
        const id = String(created.id);
        setSelectedId(id);
        setSearchParams({ edit: id }, { replace: true });
        setMessage("已创建用例");
      }
      setView("form");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!selectedId) return;
    if (!window.confirm("确定删除该用例？")) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteCase(selectedId);
      setMessage("已删除");
      await refresh();
      closeEditor();
      setSelectedId(null);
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
      setMessage(`已提交执行 job=${jobId.slice(0, 10)}…`);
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
      setYamlBody(formToYamlString(next));
      setView("form");
      setMessage("已用规则解析填入表单，请核对后保存");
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
      setView("form");
      if (result.case?.id) {
        const id = String(result.case.id);
        setSelectedId(id);
        setSearchParams({ edit: id }, { replace: true });
        await refresh();
      }
      const via =
        result.source === "llm"
          ? `AI${result.model ? `（${result.model}）` : ""}`
          : "规则回退";
      setMessage(
        saveAfter
          ? `已用${via}生成并保存`
          : `已用${via}填入表单，请核对后保存`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI 生成失败");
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
      steps:
        f.steps.length <= 1 ? f.steps : f.steps.filter((s) => s.key !== key),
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

  function openImport() {
    setView("import");
    setError(null);
  }

  function openYaml() {
    try {
      if (view !== "yaml") setYamlBody(formToYamlString(form));
      setView("yaml");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "无法生成 YAML");
    }
  }

  function openForm() {
    try {
      if (view === "yaml" && yamlBody.trim()) syncFormFromYaml(yamlBody);
      setView("form");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "YAML 无法切回表单");
    }
  }

  const isNew = !selectedId;

  return (
    <div className="assets-page assets-page-list">
      <header className="assets-head">
        <div>
          <h1>用例</h1>
          <p className="settings-sub">
            列表管理用例；新建 / 编辑在弹窗中完成，跑单条也可直接点「运行」。
          </p>
        </div>
        <div className="assets-head-actions">
          <button type="button" className="primary" onClick={startNew}>
            新建用例
          </button>
        </div>
      </header>

      {(error && !editorOpen) || (message && !editorOpen) ? (
        <div className={`settings-toast ${error && !editorOpen ? "is-error" : "is-ok"}`}>
          {(error && !editorOpen ? error : message) ?? ""}
        </div>
      ) : null}

      <section className="card assets-table-card">
        <div className="assets-table-toolbar">
          <input
            className="assets-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索名称、slug、分组…"
          />
          <span className="muted assets-table-count">{filtered.length} 条</span>
        </div>

        {filtered.length === 0 ? (
          <div className="assets-empty">
            <p className="empty-title">
              {cases.length === 0 ? "还没有用例" : "无匹配结果"}
            </p>
            <p className="muted">
              {cases.length === 0
                ? "点右上角「新建用例」，或用大白话导入生成。"
                : "试试其它关键词。"}
            </p>
            {cases.length === 0 ? (
              <button type="button" className="primary" onClick={startNew}>
                新建用例
              </button>
            ) : null}
          </div>
        ) : (
          <div className="assets-table-wrap">
            <table className="assets-table">
              <thead>
                <tr>
                  <th>名称</th>
                  <th>优先级</th>
                  <th>分组</th>
                  <th>更新</th>
                  <th className="assets-th-actions">操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    className={selectedId === c.id && editorOpen ? "is-active" : ""}
                  >
                    <td>
                      <button
                        type="button"
                        className="assets-table-name"
                        onClick={() => void openEdit(c.id)}
                      >
                        <span className="assets-table-title">{c.name}</span>
                        <span className="muted assets-table-sub">
                          {c.summary?.trim() || c.slug}
                        </span>
                      </button>
                    </td>
                    <td>
                      <span className={prioClass(c.priority)}>
                        {(c.priority ?? "p1").toUpperCase()}
                      </span>
                    </td>
                    <td className="muted">{c.groupKey || "—"}</td>
                    <td className="muted mono">{formatTime(c.updatedAt)}</td>
                    <td className="assets-td-actions">
                      <button type="button" onClick={() => void openEdit(c.id)}>
                        编辑
                      </button>
                      <button
                        type="button"
                        className="primary"
                        onClick={() => {
                          void (async () => {
                            setBusy(true);
                            setError(null);
                            try {
                              const { jobId } = await api.createRun({
                                targetType: "case",
                                targetId: c.id,
                                trigger: "web",
                              });
                              setMessage(
                                `「${c.name}」已入队 · job ${jobId.slice(0, 10)}…`,
                              );
                            } catch (err) {
                              setError(
                                err instanceof Error ? err.message : "运行失败",
                              );
                            } finally {
                              setBusy(false);
                            }
                          })();
                        }}
                        disabled={busy}
                      >
                        运行
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ── Edit / create dialog ── */}
      <dialog
        ref={dialogRef}
        className="assets-dialog"
        onClose={closeEditor}
        onCancel={(e) => {
          e.preventDefault();
          closeEditor();
        }}
      >
        <div className="assets-dialog-inner">
          <header className="assets-dialog-head">
            <div>
              <h2>{isNew ? "新建用例" : "编辑用例"}</h2>
              {!isNew ? (
                <p className="muted mono assets-editor-id">
                  {form.slug || selectedId}
                </p>
              ) : (
                <p className="muted settings-sub">
                  用大白话写步骤；也可从文档粘贴后 AI 填入。
                </p>
              )}
            </div>
            <div className="assets-dialog-head-right">
              <div className="assets-view-switch" role="tablist">
                <button
                  type="button"
                  role="tab"
                  className={view === "form" ? "is-active" : ""}
                  onClick={openForm}
                >
                  编辑
                </button>
                <button
                  type="button"
                  role="tab"
                  className={view === "import" ? "is-active" : ""}
                  onClick={openImport}
                >
                  导入
                </button>
                <button
                  type="button"
                  role="tab"
                  className={view === "yaml" ? "is-active" : ""}
                  onClick={openYaml}
                >
                  YAML
                </button>
              </div>
              <button
                type="button"
                className="assets-dialog-close"
                onClick={closeEditor}
                aria-label="关闭"
              >
                ×
              </button>
            </div>
          </header>

          {(error || message) && editorOpen ? (
            <div className={`settings-toast ${error ? "is-error" : "is-ok"}`}>
              {error ?? message}
            </div>
          ) : null}
          {warnings.length > 0 ? (
            <div className="assets-warnings">
              {warnings.map((w) => (
                <span key={w} className="muted">
                  {w}
                </span>
              ))}
            </div>
          ) : null}

          <div className="assets-dialog-body">
            {view === "import" ? (
              <div className="assets-import">
                <p className="assets-import-lead">
                  粘贴 Jira / 文档步骤，生成到表单后再核对保存。
                </p>
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={10}
                  placeholder={`步骤 1\n  - 步骤：打开热线列表\n  - 期望结果：列表可见`}
                  className="field-textarea mono assets-import-ta"
                />
                <div className="assets-import-actions">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !pasteText.trim()}
                    onClick={() => void applyPasteLlm(false)}
                  >
                    {busy ? "生成中…" : "AI 填入表单"}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !pasteText.trim()}
                    onClick={() => void applyPasteLlm(true)}
                  >
                    AI 生成并保存
                  </button>
                  <button
                    type="button"
                    disabled={busy || !pasteText.trim()}
                    onClick={applyPasteRules}
                  >
                    规则解析
                  </button>
                </div>
              </div>
            ) : null}

            {view === "yaml" ? (
              <div className="assets-yaml">
                <p className="muted">底层 YAML，日常请用「编辑」。</p>
                <textarea
                  value={yamlBody}
                  onChange={(e) => setYamlBody(e.target.value)}
                  rows={14}
                  className="field-textarea mono assets-yaml-ta"
                />
              </div>
            ) : null}

            {view === "form" ? (
              <div className="assets-form">
                <div className="assets-form-grid">
                  <label className="field assets-span-2">
                    <span>名称</span>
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
                      autoFocus
                    />
                  </label>
                  <label className="field assets-span-2">
                    <span>副标题（工作台展示）</span>
                    <input
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      placeholder="一句话意图，可选"
                    />
                  </label>
                  <label className="field">
                    <span>优先级</span>
                    <select
                      value={priority}
                      onChange={(e) =>
                        setPriority(e.target.value as Priority)
                      }
                    >
                      <option value="p0">P0</option>
                      <option value="p1">P1</option>
                      <option value="p2">P2</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>分组</span>
                    <select
                      value={groupKey}
                      onChange={(e) => setGroupKey(e.target.value)}
                    >
                      {GROUP_OPTIONS.map((o) => (
                        <option key={o.value || "none"} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <button
                  type="button"
                  className="assets-meta-toggle"
                  onClick={() => setShowAdvancedMeta((v) => !v)}
                >
                  {showAdvancedMeta ? "收起" : "更多"}：slug / 前置条件
                </button>
                {showAdvancedMeta ? (
                  <div className="assets-form-grid assets-meta-block">
                    <label className="field assets-span-2">
                      <span>用例 ID（slug）</span>
                      <input
                        className="mono"
                        value={form.slug}
                        onChange={(e) => {
                          setSlugTouched(true);
                          setForm((f) => ({ ...f, slug: e.target.value }));
                        }}
                        placeholder="自动生成"
                        disabled={!isNew}
                      />
                    </label>
                    <label className="field assets-span-2">
                      <span>前置条件（一行一条）</span>
                      <textarea
                        className="field-textarea"
                        rows={2}
                        value={form.preconditions.join("\n")}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            preconditions: e.target.value.split("\n"),
                          }))
                        }
                        placeholder={"session.ready\n账号具备权限"}
                      />
                    </label>
                  </div>
                ) : null}

                <div className="assets-steps-head">
                  <div>
                    <strong>步骤</strong>
                    <span className="muted"> 做什么 / 应看到什么</span>
                  </div>
                  <button type="button" onClick={addStep}>
                    + 步骤
                  </button>
                </div>

                <div className="assets-steps">
                  {form.steps.map((s, idx) => (
                    <div className="assets-step" key={s.key}>
                      <div className="assets-step-bar">
                        <span className="assets-step-n">{idx + 1}</span>
                        <div className="assets-step-ops">
                          <button
                            type="button"
                            title="上移"
                            onClick={() => moveStep(s.key, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            title="下移"
                            onClick={() => moveStep(s.key, 1)}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            title="删除"
                            onClick={() => removeStep(s.key)}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                      <label className="field">
                        <span>操作</span>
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
                        <span>期望（可空）</span>
                        <textarea
                          className="field-textarea"
                          rows={2}
                          value={s.expected}
                          onChange={(e) =>
                            updateStep(s.key, { expected: e.target.value })
                          }
                          placeholder="进入热线详情页"
                        />
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <footer className="assets-editor-foot assets-dialog-foot">
            <button
              className="primary"
              type="button"
              disabled={busy}
              onClick={() => void save()}
            >
              {busy ? "保存中…" : isNew ? "创建用例" : "保存"}
            </button>
            <button
              type="button"
              disabled={busy || !selectedId}
              onClick={() => void runSelected()}
            >
              运行
            </button>
            {!isNew ? (
              <button
                type="button"
                className="assets-danger"
                disabled={busy}
                onClick={() => void remove()}
              >
                删除
              </button>
            ) : null}
            {view !== "form" ? (
              <button type="button" onClick={openForm}>
                回到编辑
              </button>
            ) : (
              <button type="button" onClick={openImport}>
                从大白话导入
              </button>
            )}
            <button type="button" onClick={closeEditor}>
              关闭
            </button>
          </footer>
        </div>
      </dialog>
    </div>
  );
}
