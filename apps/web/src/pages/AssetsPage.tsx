import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  CANONICAL_CATALOG_HINT,
  COMPILE_GREEN_HINT,
  caseYamlToForm,
  compileGate,
  emptyCaseForm,
  formToYamlString,
  importPlainTestCase,
  parseCaseYaml,
  previewFormStep,
  suggestSlug,
  type CaseFormModel,
  type CaseFormStep,
  type CompileCaseResult,
  type CompileCandidateStep,
} from "@baa/schema";
import { api } from "../api/client";
import {
  canonicalFromYaml,
  compileStatusLabel,
  formCanonical,
} from "../compile-ui";

type CaseItem = {
  id: string;
  slug: string;
  name: string;
  status: string;
  priority?: string;
  summary?: string | null;
  groupKey?: string | null;
  updatedAt: string;
  compileStatus?: string;
  previewCounts?: { playwright: number; midscene: number };
};

type EditorView = "form" | "import" | "yaml";
type ImportMode = "paste" | "jira";
type Priority = "p0" | "p1" | "p2";

type JiraImportRow = {
  key: string;
  ok: boolean;
  action?: "created" | "updated" | "skipped";
  caseId?: string;
  slug?: string;
  name?: string;
  warnings?: string[];
  error?: { code: string; message: string };
};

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
    kind: "step",
    action: "",
    expected: "",
  };
}

function newScrollStep(): CaseFormStep {
  return {
    key: `s-${Math.random().toString(36).slice(2, 9)}`,
    kind: "scroll",
    action: "",
    expected: "",
    scrollUntil: "",
    scrollTarget: "弹窗表单区域",
    scrollDirection: "down",
    scrollType: "singleAction",
    scrollDistance: "",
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

function SourceStepsPreview({ yaml }: { yaml: string }) {
  const parsed = parseCaseYaml(yaml);
  if (!parsed.ok) {
    return <pre className="mono compile-source-pre">{yaml}</pre>;
  }
  const steps = caseYamlToForm(parsed.data).steps;
  if (steps.length === 0) {
    return <p className="muted">来源没有步骤</p>;
  }
  return (
    <ol className="compile-source-steps">
      {steps.map((s, i) => (
        <li key={s.key || i}>
          <div>
            {s.action ||
              (s.kind === "scroll" ? `滚动直到 ${s.scrollUntil || "—"}` : "—")}
          </div>
          {s.expected ? <div className="muted">{s.expected}</div> : null}
        </li>
      ))}
    </ol>
  );
}

export function AssetsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [cases, setCases] = useState<CaseItem[]>([]);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<CaseFormModel>(() => emptyCaseForm());
  const [yamlBody, setYamlBody] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [importMode, setImportMode] = useState<ImportMode>("paste");
  const [jiraText, setJiraText] = useState("");
  const [jiraResults, setJiraResults] = useState<JiraImportRow[] | null>(null);
  const [jiraSummary, setJiraSummary] = useState<string | null>(null);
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
  const [execPolicy, setExecPolicy] = useState<
    "playwright_first" | "midscene_only"
  >("playwright_first");
  const [selectedStepKey, setSelectedStepKey] = useState<string | null>(null);
  const [insertMenuFor, setInsertMenuFor] = useState<string | null>(null);
  const insertMenuRef = useRef<HTMLDivElement>(null);
  const [compileStatus, setCompileStatus] = useState<string>("uncompiled");
  const [sourceYamlBody, setSourceYamlBody] = useState<string | null>(null);
  const [sourcePlainText, setSourcePlainText] = useState<string | null>(null);
  const [sourceCanonical, setSourceCanonical] = useState<string | null>(null);
  const [lastSavedCanonical, setLastSavedCanonical] = useState<string>("");
  const [compileResult, setCompileResult] = useState<CompileCaseResult | null>(
    null,
  );
  const [candidateSteps, setCandidateSteps] = useState<
    CompileCandidateStep[] | null
  >(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [execStepsCollapsed, setExecStepsCollapsed] = useState(false);

  const refresh = useCallback(async () => {
    const res = await api.listCases();
    setCases(res.items as CaseItem[]);
  }, []);

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof Error ? err.message : "加载失败"),
    );
    void api
      .getSettings()
      .then((s) => {
        if (s.ui_exec_policy === "midscene_only") {
          setExecPolicy("midscene_only");
        } else {
          setExecPolicy("playwright_first");
        }
      })
      .catch(() => {
        /* preview falls back to STAGE_DEFAULT = playwright_first */
      });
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

  useEffect(() => {
    if (!insertMenuFor) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setInsertMenuFor(null);
    };
    const onPointer = (e: PointerEvent) => {
      const t = e.target;
      if (!(t instanceof Node)) return;
      if (insertMenuRef.current?.contains(t)) return;
      setInsertMenuFor(null);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [insertMenuFor]);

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

  function clearCompileUi() {
    setCompileResult(null);
    setCandidateSteps(null);
    setExecStepsCollapsed(false);
  }

  function applyCaseDetail(c: Record<string, unknown>, nextForm: CaseFormModel) {
    setCompileStatus(String(c.compileStatus ?? "uncompiled"));
    const src =
      typeof c.sourceYamlBody === "string" ? c.sourceYamlBody : null;
    setSourceYamlBody(src);
    const plain =
      typeof c.sourcePlainText === "string" ? c.sourcePlainText : "";
    setSourcePlainText(plain.trim() ? plain : null);
    setPasteText(plain);
    setSourceCanonical(canonicalFromYaml(src) ?? formCanonical(nextForm));
    setLastSavedCanonical(formCanonical(nextForm));
    setSourceOpen(c.compileStatus === "source_updated");
  }

  function closeEditor() {
    if (candidateSteps) {
      if (!window.confirm("有未接受的编译结果，关闭将丢弃")) return;
    }
    setEditorOpen(false);
    setError(null);
    setMessage(null);
    setWarnings([]);
    setView("form");
    setSelectedStepKey(null);
    setInsertMenuFor(null);
    clearCompileUi();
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
    setSelectedStepKey(null);
    setInsertMenuFor(null);
    setCompileStatus("uncompiled");
    setSourceYamlBody(null);
    setSourcePlainText(null);
    setSourceCanonical(null);
    setLastSavedCanonical("");
    clearCompileUi();
    setSourceOpen(false);
    setEditorOpen(true);
    setSearchParams({}, { replace: true });
  }

  async function openEdit(id: string) {
    setError(null);
    setMessage(null);
    setWarnings([]);
    setView("form");
    setShowAdvancedMeta(false);
    setSelectedStepKey(null);
    setInsertMenuFor(null);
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
      let nextForm: CaseFormModel;
      if (parsed.ok) {
        nextForm = caseYamlToForm(parsed.data);
        setForm(nextForm);
        setSlugTouched(true);
      } else {
        nextForm = emptyCaseForm({
          name: String(c.name ?? ""),
          slug: String(c.slug ?? ""),
        });
        setForm(nextForm);
        setView("yaml");
        setError(`YAML 无法解析为表单：${parsed.error}`);
      }
      applyCaseDetail(c, nextForm);
      clearCompileUi();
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

  async function save(): Promise<boolean> {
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
      const plain = pasteText.trim();
      const sourcePatch =
        compileStatus === "uncompiled" && plain
          ? { sourcePlainText: plain }
          : {};
      if (selectedId) {
        const updated = await api.updateCase(selectedId, {
          yamlBody: body,
          ...meta,
          ...sourcePatch,
        });
        applyCaseDetail(updated, form);
        setMessage("已保存");
      } else {
        const created = await api.createCase({
          yamlBody: body,
          status: "active",
          sourceType: plain || view === "import" ? "paste" : "manual",
          ...meta,
          ...sourcePatch,
        });
        const id = String(created.id);
        setSelectedId(id);
        setSearchParams({ edit: id }, { replace: true });
        applyCaseDetail(created, form);
        setMessage("已创建用例");
      }
      setView("form");
      await refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
      return false;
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

  async function runCompile() {
    if (!selectedId) {
      setError("请先保存用例再编译");
      return;
    }
    const dirty = formCanonical(form) !== lastSavedCanonical;
    const sourceC = sourceCanonical ?? lastSavedCanonical;
    if (compileStatus === "uncompiled" && dirty) {
      if (
        !window.confirm(
          "请先保存，编译输入是来源=上次保存的执行。确定将先保存再编译？",
        )
      ) {
        return;
      }
      const ok = await save();
      if (!ok) return;
    } else if (formCanonical(form) !== sourceC) {
      if (
        !window.confirm(
          "将以来源重新编译，表单里改过的执行步骤在接受后会被覆盖。",
        )
      ) {
        return;
      }
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await api.compileCase(selectedId);
      setCompileResult(result);
      setCandidateSteps(result.candidateSteps.map((s) => ({ ...s })));
      setExecStepsCollapsed(true);
      applyCaseDetail(result.case, form);
      setMessage("已出编译候选，确认后写入执行正文");
    } catch (err) {
      setError(err instanceof Error ? err.message : "编译失败");
    } finally {
      setBusy(false);
    }
  }

  async function acceptCompile() {
    if (!selectedId || !candidateSteps) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await api.acceptCompile(selectedId, {
        steps: candidateSteps,
      });
      const body = String(saved.yamlBody ?? "");
      setYamlBody(body);
      const parsed = parseCaseYaml(body);
      if (parsed.ok) {
        const nextForm = caseYamlToForm(parsed.data);
        setForm(nextForm);
        applyCaseDetail(saved, nextForm);
      }
      clearCompileUi();
      setMessage("已接受编译并保存");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "接受编译失败");
    } finally {
      setBusy(false);
    }
  }

  function cancelCompile() {
    clearCompileUi();
    setMessage("已取消编译");
  }

  async function resetExecution() {
    if (!selectedId) return;
    if (
      !window.confirm(
        "将用当前来源覆盖执行步骤。已编译的句式和你在表单里改过的步骤都会丢失，且立即保存。是否继续？",
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await api.resetCaseExecution(selectedId);
      const body = String(saved.yamlBody ?? "");
      setYamlBody(body);
      const parsed = parseCaseYaml(body);
      if (parsed.ok) {
        const nextForm = caseYamlToForm(parsed.data);
        setForm(nextForm);
        applyCaseDetail(saved, nextForm);
      }
      clearCompileUi();
      setMessage("已用来源重置执行");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "重置失败");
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
      setMessage("已用规则解析拆步填入（未转规范句），请核对后保存");
    } catch (err) {
      setError(err instanceof Error ? err.message : "识别失败");
    }
  }

  async function applyPasteLlm(saveAfter = false, raw?: string) {
    const text = (raw ?? pasteText).trim();
    if (!text) {
      setError("粘贴内容为空");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    setWarnings([]);
    try {
      setPasteText(text);
      const result = await api.generateCase({
        plainText: text,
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
        applyCaseDetail(result.case, result.form);
        await refresh();
      }
      const via =
        result.source === "llm"
          ? `AI${result.model ? `（${result.model}）` : ""}`
          : "规则回退";
      setMessage(
        saveAfter
          ? `已用${via}转为规范句并保存`
          : `已用${via}转为规范句，请核对绿/灰后保存`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI 生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function applyJiraImport() {
    setBusy(true);
    setError(null);
    setMessage(null);
    setWarnings([]);
    setJiraResults(null);
    setJiraSummary(null);
    try {
      const result = await api.importJiraCases({
        text: jiraText,
        onExists: "update",
      });
      setJiraResults(result.results as JiraImportRow[]);
      const s = result.summary;
      setJiraSummary(
        `共 ${s.total}：新建 ${s.created} · 更新 ${s.updated} · 跳过 ${s.skipped} · 失败 ${s.failed}${
          s.cancelled ? ` · 取消 ${s.cancelled}` : ""
        }`,
      );
      await refresh();
      const firstOk = result.results.find((r) => r.ok && r.caseId);
      if (firstOk?.caseId) {
        setSelectedId(firstOk.caseId);
      }
      setMessage(
        s.failed === 0
          ? `Jira 导入完成（已直接落库）。${s.created + s.updated > 0 ? "可在列表中打开编辑。" : ""}`
          : `Jira 导入部分失败（成功项已保存）。详见下方结果。`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Jira 导入失败");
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

  function insertStepAfter(afterKey: string | null, kind: "step" | "scroll") {
    const created = kind === "scroll" ? newScrollStep() : newStep();
    setForm((f) => {
      const next = [...f.steps];
      const idx = afterKey
        ? next.findIndex((s) => s.key === afterKey)
        : -1;
      if (idx < 0) next.push(created);
      else next.splice(idx + 1, 0, created);
      return { ...f, steps: next };
    });
    setSelectedStepKey(created.key);
    setInsertMenuFor(null);
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.requestAnimationFrame(() => {
      const wrap = document
        .querySelector(`[data-step-key="${created.key}"]`)
        ?.closest(".assets-step-wrap");
      wrap?.scrollIntoView({
        block: "nearest",
        behavior: reduceMotion ? "auto" : "smooth",
      });
      document
        .getElementById(`step-focus-${created.key}`)
        ?.focus({ preventScroll: true });
    });
  }

  function addStep() {
    insertStepAfter(selectedStepKey, "step");
  }

  function addScrollStep() {
    insertStepAfter(selectedStepKey, "scroll");
  }

  function removeStep(key: string) {
    setForm((f) => ({
      ...f,
      steps:
        f.steps.length <= 1 ? f.steps : f.steps.filter((s) => s.key !== key),
    }));
    if (selectedStepKey === key) setSelectedStepKey(null);
    if (insertMenuFor === key) setInsertMenuFor(null);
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
                  <th>编译</th>
                  <th>预览</th>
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
                    <td>
                      <span
                        className={`compile-status is-${c.compileStatus ?? "uncompiled"}`}
                      >
                        {compileStatusLabel(c.compileStatus)}
                      </span>
                    </td>
                    <td className="muted mono">
                      绿 {c.previewCounts?.playwright ?? 0} · 灰{" "}
                      {c.previewCounts?.midscene ?? 0}
                    </td>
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
        className={`assets-dialog${candidateSteps ? " is-wide" : ""}`}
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
                  用大白话写步骤；也可从文档粘贴后 AI 转为规范句。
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
                <div className="assets-import-modes" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    className={importMode === "paste" ? "is-active" : ""}
                    onClick={() => setImportMode("paste")}
                  >
                    粘贴文本
                  </button>
                  <button
                    type="button"
                    role="tab"
                    className={importMode === "jira" ? "is-active" : ""}
                    onClick={() => setImportMode("jira")}
                  >
                    Jira 导入
                  </button>
                </div>

                {importMode === "paste" ? (
                  <>
                    <p className="assets-import-lead">
                      粘贴大白话或步骤表。主路径是 AI 按规范句目录改写，再由句式识别标绿/灰。保存后原文会留在「来源正文」，可再次转换。
                    </p>
                    <p className="assets-import-hint">{CANONICAL_CATALOG_HINT}</p>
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
                        {busy ? "生成中…" : "AI 转为规范句"}
                      </button>
                      <button
                        type="button"
                        disabled={busy || !pasteText.trim()}
                        onClick={() => void applyPasteLlm(true)}
                      >
                        AI 转规范句并保存
                      </button>
                      <button
                        type="button"
                        disabled={busy || !pasteText.trim()}
                        onClick={applyPasteRules}
                        title="只拆步骤编号和期望结果，不转规范句"
                      >
                        规则解析（只拆步）
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="assets-import-lead">
                      粘贴多个 Jira key 或 browse URL（每行一个，最多 20）。将
                      <strong>直接落库</strong>
                      ；同 key 再次导入会更新已有用例。请先在「设置 → Jira」配置连接。
                    </p>
                    <textarea
                      value={jiraText}
                      onChange={(e) => setJiraText(e.target.value)}
                      rows={8}
                      placeholder={`EIMAGE-40842\nhttps://jira.example.com/browse/EIMAGE-40841`}
                      className="field-textarea mono assets-import-ta"
                    />
                    <div className="assets-import-actions">
                      <button
                        type="button"
                        className="primary"
                        disabled={busy || !jiraText.trim()}
                        onClick={() => void applyJiraImport()}
                      >
                        {busy ? "导入中…" : "从 Jira 导入并保存"}
                      </button>
                    </div>
                    {jiraSummary ? (
                      <p className="muted assets-import-lead">{jiraSummary}</p>
                    ) : null}
                    {jiraResults && jiraResults.length > 0 ? (
                      <div className="assets-jira-results">
                        <table>
                          <thead>
                            <tr>
                              <th>Key</th>
                              <th>结果</th>
                              <th>说明</th>
                            </tr>
                          </thead>
                          <tbody>
                            {jiraResults.map((r) => (
                              <tr key={r.key}>
                                <td className="mono">{r.key}</td>
                                <td>
                                  {r.ok
                                    ? r.action === "created"
                                      ? "新建"
                                      : r.action === "updated"
                                        ? "更新"
                                        : "跳过"
                                    : "失败"}
                                </td>
                                <td className="muted">
                                  {r.ok
                                    ? r.name ?? r.slug ?? ""
                                    : r.error
                                      ? `${r.error.code}: ${r.error.message}`
                                      : ""}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </>
                )}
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
                {!isNew && compileStatus === "source_updated" && !candidateSteps ? (
                  <div className="compile-banner">
                    <p>
                      来源已更新，工作台仍跑旧的执行正文。可按新来源重新编译，或用来源重置执行。
                    </p>
                    <div className="compile-banner-actions">
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() => void runCompile()}
                      >
                        按新来源编译
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void resetExecution()}
                      >
                        用来源重置执行
                      </button>
                    </div>
                  </div>
                ) : null}
                {!isNew && compileStatus !== "source_updated" && !candidateSteps ? (
                  <div className="compile-toolbar">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runCompile()}
                    >
                      {busy ? "编译中…" : "编译步骤"}
                    </button>
                    <span className="muted">
                      {compileStatusLabel(compileStatus)}
                      {execPolicy === "midscene_only"
                        ? " · 当前执行策略为全部走视觉"
                        : ""}
                    </span>
                  </div>
                ) : null}
                {candidateSteps && compileResult ? (
                  <div className="compile-candidates">
                    <div className="compile-toolbar">
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() => void acceptCompile()}
                      >
                        接受编译
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={cancelCompile}
                      >
                        取消编译
                      </button>
                      <span className="muted">{COMPILE_GREEN_HINT}</span>
                    </div>
                    <div className="compile-grid">
                      <div className="compile-col">
                        <strong>来源</strong>
                        {candidateSteps.map((s, i) => {
                          const src = compileResult.sourceSteps[s.sourceIndex];
                          return (
                            <div key={`src-${i}`} className="compile-cell">
                              {s.splitOffset > 0 ? (
                                <span className="muted">由上一步拆出</span>
                              ) : (
                                <>
                                  <div>{src?.action || "—"}</div>
                                  <div className="muted">{src?.expected}</div>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      <div className="compile-col">
                        <strong>候选</strong>
                        {candidateSteps.map((s, i) => {
                          const gate = compileGate({
                            key: s.key,
                            kind: s.kind === "scroll" ? "scroll" : "step",
                            action: s.action ?? "",
                            expected: s.expected ?? "",
                            scrollTarget: s.scrollTarget,
                            scrollDirection: s.scrollDirection,
                            scrollType: s.scrollType as CaseFormStep["scrollType"],
                            scrollDistance: s.scrollDistance,
                            scrollUntil: s.scrollUntil,
                          });
                          return (
                            <div key={s.key} className="compile-cell">
                              <textarea
                                rows={2}
                                value={s.action ?? ""}
                                onChange={(e) => {
                                  const next = [...candidateSteps];
                                  next[i] = { ...s, action: e.target.value };
                                  setCandidateSteps(next);
                                }}
                              />
                              <textarea
                                rows={2}
                                value={s.expected ?? ""}
                                onChange={(e) => {
                                  const next = [...candidateSteps];
                                  next[i] = { ...s, expected: e.target.value };
                                  setCandidateSteps(next);
                                }}
                              />
                              <span
                                className={`assets-step-exec is-${gate.preview.backend}${
                                  gate.preview.mixed ? " is-mixed" : ""
                                }`}
                                title={gate.preview.hint}
                              >
                                {gate.preview.label}
                              </span>
                              {s.reason ? (
                                <span className="muted">{s.reason}</span>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                      <div className="compile-col">
                        <strong>当前执行</strong>
                        {compileResult.executionStepCountMismatch ? (
                          <p className="muted">
                            步数不同，接受后整份替换
                          </p>
                        ) : null}
                        {compileResult.executionSteps.map((s, i) => (
                          <div key={`ex-${i}`} className="compile-cell">
                            <div>{s.action || "—"}</div>
                            <div className="muted">{s.expected}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}
                {!isNew ? (
                  <details
                    className="compile-source"
                    open={sourceOpen}
                    onToggle={(e) =>
                      setSourceOpen((e.target as HTMLDetailsElement).open)
                    }
                  >
                    <summary>
                      来源正文（只读）
                      {compileStatus === "source_updated" ? " · 来源已更新" : ""}
                    </summary>
                    {sourcePlainText ? (
                      <>
                        <pre className="compile-source-pre">
                          {sourcePlainText}
                        </pre>
                        <button
                          type="button"
                          className="primary"
                          disabled={busy}
                          onClick={() =>
                            void applyPasteLlm(false, sourcePlainText)
                          }
                        >
                          {busy ? "生成中…" : "用此原文 AI 转为规范句"}
                        </button>
                      </>
                    ) : sourceYamlBody ? (
                      <SourceStepsPreview yaml={sourceYamlBody} />
                    ) : (
                      <p className="muted">尚无来源正文</p>
                    )}
                  </details>
                ) : null}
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

                {candidateSteps ? (
                  <button
                    type="button"
                    className="compile-toggle-exec"
                    onClick={() => setExecStepsCollapsed((v) => !v)}
                  >
                    {execStepsCollapsed ? "展开执行步骤" : "收起执行步骤"}
                  </button>
                ) : null}
                {candidateSteps && execStepsCollapsed ? null : (
                <>
                <div className="assets-steps-head">
                  <div>
                    <strong>步骤</strong>
                    <span className="muted">
                      {" "}
                      {selectedStepKey
                        ? "已选中一步：用卡片下方「在下方新增」，或点右上角插到它后面"
                        : "点选一张步骤卡片，可在它下方插入。绿标读页面，灰标看截图"}
                    </span>
                  </div>
                  <div className="assets-step-ops">
                    <button
                      type="button"
                      title={
                        selectedStepKey
                          ? "在选中步骤下方插入普通步骤"
                          : "追加普通步骤到末尾"
                      }
                      onClick={addStep}
                    >
                      + 步骤
                    </button>
                    <button
                      type="button"
                      title={
                        selectedStepKey
                          ? "在选中步骤下方插入滚动步骤"
                          : "追加滚动步骤到末尾"
                      }
                      onClick={addScrollStep}
                    >
                      + 滚动
                    </button>
                  </div>
                </div>

                <div className="assets-steps">
                  {form.steps.map((s, idx) => (
                    <div
                      key={s.key}
                      className={`assets-step-wrap${
                        selectedStepKey === s.key ? " is-active" : ""
                      }`}
                    >
                    <div
                      className={`assets-step${s.kind === "scroll" ? " is-scroll" : ""}${
                        selectedStepKey === s.key ? " is-selected" : ""
                      }`}
                      data-step-key={s.key}
                      onClick={() => setSelectedStepKey(s.key)}
                      onFocusCapture={() => setSelectedStepKey(s.key)}
                    >
                      <div className="assets-step-bar">
                        <span className="assets-step-n">{idx + 1}</span>
                        {s.kind === "scroll" ? (
                          <span className="assets-step-tag">滚动</span>
                        ) : null}
                        {(() => {
                          const preview = previewFormStep(s, {
                            policy: execPolicy,
                          });
                          return (
                            <span
                              className={`assets-step-exec is-${preview.backend}${
                                preview.mixed ? " is-mixed" : ""
                              }`}
                              title={preview.hint}
                            >
                              {preview.label}
                            </span>
                          );
                        })()}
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
                      {s.kind === "scroll" ? (
                        <>
                          <label className="field">
                            <span>滚到可见（推荐）</span>
                            <input
                              id={`step-focus-${s.key}`}
                              value={s.scrollUntil ?? ""}
                              onChange={(e) =>
                                updateStep(s.key, {
                                  scrollUntil: e.target.value,
                                })
                              }
                              placeholder="合同编号"
                            />
                            <span className="muted field-hint">
                              填字段名或「可见文案」，不必写「可见/字段」后缀，无需像素。
                            </span>
                          </label>
                          <label className="field">
                            <span>滚动区域（建议写弹窗/表单）</span>
                            <input
                              value={s.scrollTarget ?? ""}
                              onChange={(e) =>
                                updateStep(s.key, {
                                  scrollTarget: e.target.value,
                                })
                              }
                              placeholder="弹窗表单区域"
                            />
                          </label>
                          <label className="field">
                            <span>方向</span>
                            <select
                              value={s.scrollDirection ?? "down"}
                              onChange={(e) =>
                                updateStep(s.key, {
                                  scrollDirection: e.target
                                    .value as CaseFormStep["scrollDirection"],
                                })
                              }
                            >
                              <option value="down">向下</option>
                              <option value="up">向上</option>
                              <option value="left">向左</option>
                              <option value="right">向右</option>
                            </select>
                          </label>
                          <details className="assets-scroll-advanced">
                            <summary>高级（无目标时才需要）</summary>
                            <div className="assets-form-grid">
                              <label className="field">
                                <span>方式</span>
                                <select
                                  value={s.scrollType ?? "singleAction"}
                                  onChange={(e) =>
                                    updateStep(s.key, {
                                      scrollType: e.target
                                        .value as CaseFormStep["scrollType"],
                                    })
                                  }
                                >
                                  <option value="singleAction">滚一段</option>
                                  <option value="scrollToBottom">滚到底</option>
                                  <option value="scrollToTop">滚到顶</option>
                                </select>
                              </label>
                              <label className="field">
                                <span>距离 px（可选）</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={s.scrollDistance ?? ""}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    updateStep(s.key, {
                                      scrollDistance: v ? Number(v) : "",
                                    });
                                  }}
                                  placeholder="如 400"
                                />
                              </label>
                            </div>
                          </details>
                        </>
                      ) : (
                        <>
                          <label className="field">
                            <span>操作</span>
                            <textarea
                              id={`step-focus-${s.key}`}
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
                                updateStep(s.key, {
                                  expected: e.target.value,
                                })
                              }
                              placeholder="进入热线详情页"
                            />
                          </label>
                        </>
                      )}
                    </div>
                    {selectedStepKey === s.key ? (
                      <div
                        className="assets-step-insert"
                        ref={insertMenuRef}
                      >
                        <button
                          type="button"
                          className="assets-step-insert-toggle"
                          aria-expanded={insertMenuFor === s.key}
                          aria-haspopup="menu"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInsertMenuFor((cur) =>
                              cur === s.key ? null : s.key,
                            );
                          }}
                        >
                          在下方新增
                        </button>
                        {insertMenuFor === s.key ? (
                          <div
                            className="assets-step-insert-menu"
                            role="menu"
                            aria-label="在此步下方插入"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => insertStepAfter(s.key, "step")}
                            >
                              普通步骤
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => insertStepAfter(s.key, "scroll")}
                            >
                              滚动步骤
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    </div>
                  ))}
                </div>
                </>
                )}
              </div>
            ) : null}
          </div>

          <footer className="assets-editor-foot assets-dialog-foot">
            <button
              className="primary"
              type="button"
              disabled={busy || Boolean(candidateSteps)}
              onClick={() => void save()}
            >
              {busy ? "保存中…" : isNew ? "创建用例" : "保存"}
            </button>
            <button
              type="button"
              disabled={busy || !selectedId || Boolean(candidateSteps)}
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
