import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BaaApiError } from "@baa/api-client";
import { api } from "../api/client";
import { formatExecCounts, visualReport } from "../exec-display";

type Workbench = Awaited<ReturnType<typeof api.getWorkbench>>;
type WorkbenchCase = Workbench["cases"][number];
type LatestCase = NonNullable<Workbench["latestRun"]>["cases"][number];

function statusDotClass(status?: string | null): string {
  if (status === "passed") return "dot ok";
  if (status === "failed" || status === "aborted" || status === "error") {
    return "dot bad";
  }
  if (status === "running") return "dot run";
  if (status === "skipped") return "dot muted";
  return "dot idle";
}

function statusWord(status?: string | null): string {
  if (status === "passed") return "通过";
  if (status === "failed") return "失败";
  if (status === "aborted") return "中止";
  if (status === "running") return "执行中";
  if (status === "paused") return "已暂停";
  if (status === "skipped") return "跳过";
  return status || "—";
}

function formatMs(ms?: number | null): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function priorityClass(p?: string | null): string {
  if (p === "p0") return "prio p0";
  if (p === "p2") return "prio p2";
  return "prio p1";
}

function Sparkline({ history }: { history?: string[] }) {
  const cells = useMemo(() => {
    const h = history ?? [];
    const ordered = [...h].reverse();
    const pad = Math.max(0, 7 - ordered.length);
    return [
      ...Array.from({ length: pad }, () => null as string | null),
      ...ordered,
    ];
  }, [history]);

  return (
    <span className="spark" title={(history ?? []).join(" → ") || "无历史"}>
      {cells.map((s, i) => (
        <i
          key={i}
          className={
            s === "passed"
              ? "spark-cell ok"
              : s === "failed"
                ? "spark-cell bad"
                : s === "skipped"
                  ? "spark-cell muted"
                  : "spark-cell empty"
          }
        />
      ))}
    </span>
  );
}

function FailureCard({
  rc,
  runReportUrl,
  vlCalls,
}: {
  rc: LatestCase;
  runReportUrl?: string | null;
  vlCalls?: number;
}) {
  const report = visualReport(
    Boolean(rc.reportUrl ?? runReportUrl),
    rc.reportUrl ?? runReportUrl ?? null,
    vlCalls,
    { missingLabel: "暂无报告" },
  );
  const failed = rc.status === "failed";
  return (
    <article
      className={`fail-card ${failed ? "is-fail" : ""} ${rc.status === "running" ? "is-run" : ""} ${rc.status === "passed" ? "is-pass" : ""}`}
    >
      <header className="fail-card-head">
        <span className={statusDotClass(rc.status)} />
        <div className="fail-card-title">
          <h3>{rc.name}</h3>
          <span className="fail-card-slug">{rc.slug}</span>
        </div>
        <div className="fail-card-meta">
          <time>{formatMs(rc.durationMs)}</time>
          <span className={`status-chip ${rc.status}`}>{statusWord(rc.status)}</span>
        </div>
      </header>

      {failed ? (
        <div className="fail-card-body">
          <div className="fail-field">
            <span className="fail-label">Error</span>
            <pre className="fail-error">
              {rc.error?.trim() || "（无 error_message）"}
            </pre>
          </div>
          <div className="fail-field">
            <span className="fail-label">Reason</span>
            <p className="fail-reason">
              {rc.reason?.trim() || "步骤失败，详见报告或截图。"}
            </p>
          </div>
          <footer className="fail-actions">
            {report.kind === "link" ? (
              <a
                className="link-btn"
                href={report.href}
                target="_blank"
                rel="noreferrer"
              >
                打开报告
              </a>
            ) : (
              <span className="link-btn disabled">{report.text}</span>
            )}
            {rc.evidenceUrl ? (
              <a
                className="link-btn ghost"
                href={rc.evidenceUrl}
                target="_blank"
                rel="noreferrer"
              >
                失败截图
              </a>
            ) : null}
          </footer>
        </div>
      ) : null}
    </article>
  );
}

function CaseRow({
  c,
  runningCaseId,
  selected,
  onSelect,
}: {
  c: WorkbenchCase;
  runningCaseId?: string | null;
  selected: boolean;
  onSelect: () => void;
}) {
  const isRunning = runningCaseId === c.id;
  return (
    <button
      type="button"
      className={`case-item-row ${isRunning ? "is-running" : ""} ${selected ? "is-selected" : ""}`}
      onClick={onSelect}
    >
      <span
        className={statusDotClass(isRunning ? "running" : c.lastStatus)}
        title={isRunning ? "running" : (c.lastStatus ?? "无历史")}
      />
      <div className="case-item-body">
        <div className="case-item-top">
          <span className="case-item-name">{c.name}</span>
          {c.compileStatus === "uncompiled" ||
          c.compileStatus === "source_updated" ? (
            <span className="compile-status is-source_updated">
              {c.compileStatus === "uncompiled" ? "未编译" : "来源已更新"}
            </span>
          ) : null}
          <span className={priorityClass(c.priority)}>
            {(c.priority ?? "p1").toUpperCase()}
          </span>
        </div>
        <div className="case-item-sub">
          {c.summary?.trim() || c.slug}
        </div>
        <Sparkline history={c.history} />
      </div>
    </button>
  );
}

export function WorkbenchPage() {
  const [data, setData] = useState<Workbench | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const wb = await api.getWorkbench();
      setData(wb);
      setError(null);
      setRunning(wb.busy);
    } catch (err) {
      setData(null);
      if (err instanceof BaaApiError) {
        setError(
          err.code === "DAEMON_UNAVAILABLE"
            ? "无法连接 daemon。请先运行 pnpm dev:daemon"
            : err.message,
        );
      } else {
        setError(err instanceof Error ? err.message : "加载失败");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 2500);
    return () => clearInterval(t);
  }, [refresh]);

  async function connectSession() {
    setConnecting(true);
    setActionMsg(null);
    setError(null);
    try {
      const res = await api.connectSession({ launchChrome: true });
      // refresh workbench for full DTO
      await refresh();
      const parts: string[] = [];
      if (res.launch?.message) parts.push(res.launch.message);
      if (res.session.ready) {
        parts.push("会话已 ready，可以跑冒烟/全量。");
      } else if (res.session.connected) {
        parts.push(
          res.session.reason ||
            "CDP 已连接，但业务页未 ready（请配置业务页规则并打开目标标签）。",
        );
      } else {
        parts.push(
          res.session.reason ||
            "仍未连上 CDP。请确认 Chrome 远程调试端口与设置中的 CDP URL。",
        );
      }
      setActionMsg(parts.join(" "));
    } catch (err) {
      setError(err instanceof Error ? err.message : "连接失败");
    } finally {
      setConnecting(false);
    }
  }

  async function runSuite(suiteId: string | null, label: string) {
    if (!suiteId) {
      setActionMsg(`未绑定${label}，请到设置配置 smoke/full suite。`);
      return;
    }
    setActionMsg(null);
    setRunning(true);
    try {
      const res = await api.createRun({
        targetType: "suite",
        targetId: suiteId,
        trigger: "web",
      });
      setActionMsg(`${label} 已入队 · job ${res.jobId.slice(0, 10)}…`);
      void refresh();
    } catch (err) {
      setRunning(false);
      if (err instanceof BaaApiError && err.status === 409) {
        setActionMsg(err.message);
      } else {
        setActionMsg(err instanceof Error ? err.message : "启动失败");
      }
    }
  }

  async function runCase(caseId: string, caseName?: string) {
    setActionMsg(null);
    setRunning(true);
    try {
      const res = await api.createRun({
        targetType: "case",
        targetId: caseId,
        trigger: "web",
      });
      setActionMsg(
        `单用例「${caseName ?? caseId.slice(0, 8)}」已入队 · job ${res.jobId.slice(0, 10)}…`,
      );
      void refresh();
    } catch (err) {
      setRunning(false);
      if (err instanceof BaaApiError && err.status === 409) {
        setActionMsg(err.message);
      } else {
        setActionMsg(err instanceof Error ? err.message : "启动失败");
      }
    }
  }

  const session = data?.session;
  const ready = Boolean(session?.ready);
  const canRun = ready && !running && !data?.busy;
  const disableReason = !session
    ? "加载中…"
    : !session.connected
      ? session.reason || "CDP 未连接"
      : !session.ready
        ? session.reason || "会话未 ready"
        : data?.aborting
          ? `正在中止（当前步骤结束后停下）`
          : data?.paused
          ? `已暂停（当前步骤跑完后停下）。点「继续」接着跑，或点「中止」结束本次运行。`
          : data?.busy
            ? `执行中（job ${data.busyJobId}）`
            : null;

  async function pauseRun() {
    try {
      await api.pauseExecute();
      setActionMsg("已请求暂停：当前步骤结束后停下");
      void refresh();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : "暂停失败");
    }
  }

  async function resumeRun() {
    try {
      await api.resumeExecute();
      setActionMsg("已继续执行");
      void refresh();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : "继续失败");
    }
  }

  async function abortRun() {
    try {
      await api.abortExecute();
      setActionMsg("已请求中止：当前步骤结束后结束本次运行");
      void refresh();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : "中止失败");
    }
  }

  const groups = data?.groups?.length
    ? data.groups
    : data?.cases?.length
      ? [{ key: "all", label: "全部", cases: data.cases }]
      : [];

  const selectedCase =
    selectedCaseId != null
      ? data?.cases.find((c) => c.id === selectedCaseId) ?? null
      : null;

  const latestCases = data?.latestRun?.cases ?? [];
  const selectedResult =
    selectedCaseId != null
      ? latestCases.find((c) => c.caseId === selectedCaseId)
      : null;

  return (
    <div className="wb">
      {/* ── Top bar: project context + dual run ── */}
      <header className="wb-chrome">
        <div className="wb-chrome-left">
          <div className="wb-project">
            <h1>{data?.appDisplayName ?? "业务验收"}</h1>
            <span className="wb-project-hint">验收工作台</span>
          </div>
          <div className="wb-session-pills">
            {session ? (
              <>
                <span
                  className={`pill ${session.connected ? "ok" : "bad"}`}
                  title={session.cdpUrl}
                >
                  <i className="pill-dot" />
                  {session.connected ? "CDP" : "未连接"}
                </span>
                <span
                  className={`pill ${session.ready ? "ok" : "bad"}`}
                  title={session.reason}
                >
                  <i className="pill-dot" />
                  {session.ready ? "Ready" : "Not ready"}
                </span>
              </>
            ) : (
              <span className="pill muted">检测中…</span>
            )}
            {data ? (
              <span
                className={`pill ${
                  data.driverMode === "midscene"
                    ? "ok"
                    : data.driverMode === "noop"
                      ? "warn"
                      : "muted"
                }`}
                title={
                  data.driverMode === "noop"
                    ? "调试干跑，不可用于验收"
                    : undefined
                }
              >
                {data.driverMode}
              </span>
            ) : null}
            {data &&
            !data.midsceneConfigured &&
            data.driverMode === "midscene" ? (
              <span className="pill bad">Midscene 未配置</span>
            ) : null}
            {data?.aborting ? (
              <span className="pill bad">正在中止</span>
            ) : data?.paused ? (
              <span className="pill warn">已暂停</span>
            ) : data?.busy ? (
              <span className="pill warn pulse">执行中</span>
            ) : null}
          </div>
        </div>

        <div className="wb-chrome-actions">
          <button
            type="button"
            className="btn-connect"
            disabled={connecting}
            title="若 CDP 未开，会尝试启动独立用户目录的 Chrome（带远程调试端口）"
            onClick={() => void connectSession()}
          >
            {connecting
              ? "连接中…"
              : session?.ready
                ? "重新连接"
                : session?.connected
                  ? "刷新会话"
                  : "一键连接"}
          </button>
          <button
            type="button"
            className="btn-run"
            disabled={!canRun || !data?.actions.smokeSuiteId}
            title={disableReason ?? data?.actions.smokeSuiteName ?? "冒烟集"}
            onClick={() =>
              void runSuite(data?.actions.smokeSuiteId ?? null, "冒烟集")
            }
          >
            <span className="btn-run-kicker">Smoke</span>
            跑冒烟集
          </button>
          <button
            type="button"
            className="btn-run solid"
            disabled={!canRun || !data?.actions.fullSuiteId}
            title={disableReason ?? data?.actions.fullSuiteName ?? "全量集"}
            onClick={() =>
              void runSuite(data?.actions.fullSuiteId ?? null, "全量集")
            }
          >
            <span className="btn-run-kicker">Full</span>
            跑全量
          </button>
          {data?.busy && !data.paused && !data.aborting ? (
            <button
              type="button"
              className="btn-run"
              title="当前步骤跑完后暂停，不中断正在调用的视觉模型"
              onClick={() => void pauseRun()}
            >
              <span className="btn-run-kicker">Pause</span>
              暂停
            </button>
          ) : null}
          {data?.paused && !data.aborting ? (
            <button
              type="button"
              className="btn-run solid"
              title="从下一步继续"
              onClick={() => void resumeRun()}
            >
              <span className="btn-run-kicker">Resume</span>
              继续
            </button>
          ) : null}
          {data?.busy && !data.aborting ? (
            <button
              type="button"
              className="btn-run danger"
              title="当前步骤跑完后中止本次运行，不再继续后续步骤"
              onClick={() => void abortRun()}
            >
              <span className="btn-run-kicker">Stop</span>
              中止
            </button>
          ) : null}
          <button
            type="button"
            className="btn-icon"
            onClick={() => void refresh()}
            title="刷新"
          >
            ↻
          </button>
        </div>
      </header>

      {(error || actionMsg || (!canRun && disableReason)) && (
        <div className="wb-banner">
          {error ? <p className="error">{error}</p> : null}
          {actionMsg ? <p className="banner-msg">{actionMsg}</p> : null}
          {!canRun && disableReason ? (
            <p className="banner-msg">
              运行已禁用：{disableReason}
              {!ready ? (
                <>
                  {" "}
                  · <Link to="/settings">配置会话</Link>
                </>
              ) : null}
            </p>
          ) : null}
        </div>
      )}

      {/* ── Split: case list | latest round ── */}
      <div className="wb-body">
        <aside className="wb-panel wb-cases">
          <div className="wb-panel-bar">
            <h2>用例清单</h2>
            <span className="count">{data?.cases.length ?? 0}</span>
          </div>

          <div className="wb-panel-scroll">
            {loading && !data ? (
              <p className="empty-hint">加载中…</p>
            ) : !data?.cases.length ? (
              <div className="empty-block">
                <p>暂无 active 用例</p>
                <Link to="/assets">去创建用例 →</Link>
              </div>
            ) : (
              groups.map((g) => (
                <section key={g.key} className="case-group">
                  <header className="case-group-head">
                    <span>{g.label}</span>
                    <span className="count">{g.cases.length}</span>
                  </header>
                  <div className="case-group-list">
                    {g.cases.map((c) => (
                      <CaseRow
                        key={c.id}
                        c={c}
                        runningCaseId={data?.runningCaseId}
                        selected={selectedCaseId === c.id}
                        onSelect={() => setSelectedCaseId(c.id)}
                      />
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>

          {selectedCase ? (
            <div className="wb-case-footer">
              <div className="wb-case-footer-meta">
                <strong>{selectedCase.name}</strong>
                <span className="muted">{selectedCase.slug}</span>
              </div>
              <div className="wb-case-footer-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={!canRun}
                  title={disableReason ?? "单独执行此用例"}
                  onClick={() =>
                    void runCase(selectedCase.id, selectedCase.name)
                  }
                >
                  跑此用例
                </button>
                <Link to={`/assets?edit=${selectedCase.id}`}>编辑</Link>
              </div>
            </div>
          ) : data?.cases.length ? (
            <div className="wb-case-footer muted">
              选中左侧用例后可单独执行
            </div>
          ) : null}
        </aside>

        <section className="wb-panel wb-round">
          <div className="wb-panel-bar">
            <div>
              <h2>最新一轮</h2>
              {data?.latestRun ? (
                <p className="wb-round-sub">
                  {data.latestRun.targetLabel}
                  <span className="sep">·</span>
                  <span
                    className={`status-word ${data.paused ? "paused" : data.latestRun.status}`}
                  >
                    {statusWord(data.paused ? "paused" : data.latestRun.status)}
                  </span>
                  <span className="sep">·</span>
                  {formatMs(data.latestRun.durationMs)}
                  {formatExecCounts(
                    data.latestRun.vlCalls,
                    data.latestRun.stepBackendCounts,
                  ) ? (
                    <>
                      <span className="sep">·</span>
                      <span className="wb-exec-counts">
                        {formatExecCounts(
                          data.latestRun.vlCalls,
                          data.latestRun.stepBackendCounts,
                        )}
                      </span>
                    </>
                  ) : null}
                </p>
              ) : (
                <p className="wb-round-sub">尚无运行记录</p>
              )}
            </div>
            {data?.latestRun
              ? (() => {
                  const report = visualReport(
                    Boolean(data.latestRun.reportUrl),
                    data.latestRun.reportUrl ?? null,
                    data.latestRun.vlCalls,
                    { missingLabel: "暂无报告" },
                  );
                  if (report.kind === "link") {
                    return (
                      <a
                        className="link-btn"
                        href={report.href}
                        target="_blank"
                        rel="noreferrer"
                      >
                        本轮报告
                      </a>
                    );
                  }
                  return (
                    <span className="muted report-none">{report.text}</span>
                  );
                })()
              : null}
          </div>

          {data?.latestRun ? (
            <div className="round-stats">
              <div className="stat">
                <b>{data.latestRun.stats.total}</b>
                <span>全部</span>
              </div>
              <div className="stat ok">
                <b>{data.latestRun.stats.passed}</b>
                <span>通过</span>
              </div>
              <div className="stat bad">
                <b>{data.latestRun.stats.failed}</b>
                <span>失败</span>
              </div>
              <div className="stat muted">
                <b>{data.latestRun.stats.skipped}</b>
                <span>跳过</span>
              </div>
              {data.latestRun.driverMode ? (
                <div className="stat muted">
                  <b className="mono">{data.latestRun.driverMode}</b>
                  <span>driver</span>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="wb-panel-scroll results">
            {!data?.latestRun ? (
              <div className="empty-block large">
                <p className="empty-title">等待首轮执行</p>
                <p>
                  会话 Ready 后，点顶栏「跑冒烟集」或「跑全量」。失败会以 Error /
                  Reason / 耗时 / 报告呈现，而不是整份 JSON。
                </p>
              </div>
            ) : latestCases.length === 0 ? (
              <p className="empty-hint">本轮无 case 结果</p>
            ) : (
              <div className="fail-list">
                {(selectedResult
                  ? [
                      selectedResult,
                      ...latestCases.filter(
                        (c) =>
                          c.caseId !== selectedResult.caseId ||
                          c.slug !== selectedResult.slug,
                      ),
                    ]
                  : latestCases
                ).map((rc, idx) => (
                  <FailureCard
                    key={`${rc.caseId ?? rc.slug}-${idx}`}
                    rc={rc}
                    runReportUrl={data.latestRun?.reportUrl}
                    vlCalls={data.latestRun?.vlCalls}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
