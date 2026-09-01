import { useEffect, useState } from "react";
import { api } from "../api/client";
import {
  formatExecCounts,
  visualReport,
  type StepBackendCounts,
} from "../exec-display";

type UiExecBackend = "playwright" | "midscene" | "playwright_then_midscene";

type RunItem = {
  id: string;
  status: string;
  statusLabel: string;
  targetType: string;
  targetId: string;
  targetLabel: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  hasMidsceneReport: boolean;
  reportUrl: string | null;
  vlCalls?: number;
  stepBackendCounts?: StepBackendCounts;
  stats: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
  } | null;
};

type RunDetail = {
  id: string;
  jobId: string;
  status: string;
  statusLabel: string;
  targetType: string;
  targetId: string;
  targetLabel: string;
  onCaseFail: string;
  reportUrl: string | null;
  hasMidsceneReport: boolean;
  reportMidscenePath: string | null;
  sessionSummary: string | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  stats: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
  };
  driverMode: string | null;
  vlCalls?: number;
  stepBackendCounts?: StepBackendCounts;
  cases: {
    id: string;
    caseSlug: string;
    caseName: string;
    status: string;
    statusLabel: string;
    errorMessage: string | null;
    reason: string | null;
    position: number;
    durationMs: number | null;
    evidenceUrl: string | null;
    steps: {
      id: string;
      position: number;
      stepType: string;
      stepTypeLabel: string;
      status: string;
      statusLabel: string;
      summary: string;
      errorMessage: string | null;
      durationMs: number | null;
      evidenceUrl: string | null;
      backend?: UiExecBackend;
      modelCalls?: number;
      strategy?: string;
    }[];
  }[];
};

function backendBadgeLabel(backend: UiExecBackend): string {
  if (backend === "playwright") return "PW";
  if (backend === "midscene") return "Midscene";
  return "混合";
}

function formatMs(ms?: number | null): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

function statusBadgeClass(status: string): string {
  if (status === "passed") return "ok";
  if (status === "running" || status === "pending") return "warn";
  if (status === "failed" || status === "error" || status === "aborted") {
    return "bad";
  }
  return "muted";
}

export function RunsPage() {
  const [items, setItems] = useState<RunItem[]>([]);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRaw, setShowRaw] = useState(false);

  async function refresh() {
    const res = await api.listRuns();
    setItems(res.items as RunItem[]);
  }

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof Error ? err.message : "加载失败"),
    );
    const t = setInterval(() => {
      void refresh().catch(() => undefined);
    }, 2500);
    return () => clearInterval(t);
  }, []);

  async function openRun(id: string) {
    setError(null);
    setSelectedId(id);
    setShowRaw(false);
    try {
      setDetail((await api.getRun(id)) as unknown as RunDetail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载详情失败");
    }
  }

  return (
    <div className="runs-page">
      <header className="runs-head">
        <div>
          <h1>运行记录</h1>
          <p className="settings-sub">
            用白话查看每轮结果；可打开 Midscene 报告与失败截图。
          </p>
        </div>
        <button type="button" onClick={() => void refresh()}>
          刷新
        </button>
      </header>

      {error ? <p className="error">{error}</p> : null}

      <div className="runs-layout">
        <section className="runs-list card">
          <h2>历史</h2>
          {items.length === 0 ? (
            <p className="muted">尚无运行记录。去工作台跑冒烟或单用例。</p>
          ) : (
            <ul className="runs-item-list">
              {items.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className={`runs-item ${selectedId === r.id ? "is-selected" : ""}`}
                    onClick={() => void openRun(r.id)}
                  >
                    <div className="runs-item-top">
                      <span className={`badge ${statusBadgeClass(r.status)}`}>
                        {r.statusLabel}
                      </span>
                      <span className="runs-item-title">{r.targetLabel}</span>
                    </div>
                    <div className="runs-item-sub muted">
                      {formatTime(r.startedAt)}
                      <span className="sep">·</span>
                      {formatMs(r.durationMs)}
                      {r.stats ? (
                        <>
                          <span className="sep">·</span>
                          {r.stats.passed}/{r.stats.total} 通过
                          {r.stats.failed > 0
                            ? ` · ${r.stats.failed} 失败`
                            : ""}
                        </>
                      ) : null}
                      {formatExecCounts(r.vlCalls, r.stepBackendCounts) ? (
                        <>
                          <span className="sep">·</span>
                          <span className="runs-item-exec">
                            {formatExecCounts(r.vlCalls, r.stepBackendCounts)}
                          </span>
                        </>
                      ) : null}
                    </div>
                    {(() => {
                      const report = visualReport(
                        r.hasMidsceneReport,
                        r.reportUrl,
                        r.vlCalls,
                        { hideWhenUnknown: true },
                      );
                      if (report.kind === "link") {
                        return (
                          <a
                            className="runs-item-report"
                            href={report.href}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                          >
                            Midscene 报告
                          </a>
                        );
                      }
                      if (report.kind === "none") {
                        return (
                          <span className="runs-item-report report-none">
                            {report.text}
                          </span>
                        );
                      }
                      return null;
                    })()}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="runs-detail card">
          {!detail ? (
            <p className="muted empty-hint">选择左侧一条记录查看白话详情。</p>
          ) : (
            <>
              <div className="runs-detail-head">
                <div>
                  <h2>{detail.targetLabel}</h2>
                  <p className="muted">
                    <span className={`badge ${statusBadgeClass(detail.status)}`}>
                      {detail.statusLabel}
                    </span>{" "}
                    {formatTime(detail.startedAt)}
                    {detail.finishedAt
                      ? ` → ${formatTime(detail.finishedAt)}`
                      : ""}
                    <span className="sep">·</span>
                    耗时 {formatMs(detail.durationMs)}
                    {detail.driverMode ? (
                      <>
                        <span className="sep">·</span>
                        driver={detail.driverMode}
                      </>
                    ) : null}
                    {formatExecCounts(detail.vlCalls, detail.stepBackendCounts) ? (
                      <>
                        <span className="sep">·</span>
                        <span className="runs-exec-counts">
                          {formatExecCounts(
                            detail.vlCalls,
                            detail.stepBackendCounts,
                          )}
                        </span>
                      </>
                    ) : null}
                  </p>
                  {detail.sessionSummary ? (
                    <p className="muted runs-session">
                      会话：{detail.sessionSummary}
                    </p>
                  ) : null}
                </div>
                <div className="runs-detail-actions">
                  {(() => {
                    const report = visualReport(
                      detail.hasMidsceneReport,
                      detail.reportUrl,
                      detail.vlCalls,
                    );
                    if (report.kind === "link") {
                      return (
                        <a
                          className="link-btn"
                          href={report.href}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {report.label}
                        </a>
                      );
                    }
                    return <span className="muted">{report.text}</span>;
                  })()}
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setShowRaw((v) => !v)}
                  >
                    {showRaw ? "收起原始数据" : "原始 JSON"}
                  </button>
                </div>
              </div>

              <div className="runs-stats">
                <div className="stat">
                  <b>{detail.stats.total}</b>
                  <span>全部</span>
                </div>
                <div className="stat ok">
                  <b>{detail.stats.passed}</b>
                  <span>通过</span>
                </div>
                <div className="stat bad">
                  <b>{detail.stats.failed}</b>
                  <span>失败</span>
                </div>
                <div className="stat muted">
                  <b>{detail.stats.skipped}</b>
                  <span>跳过</span>
                </div>
              </div>

              <div className="runs-cases">
                {detail.cases.map((c) => (
                  <article
                    key={c.id}
                    className={`runs-case ${c.status === "failed" ? "is-fail" : ""}`}
                  >
                    <header className="runs-case-head">
                      <span className={`badge ${statusBadgeClass(c.status)}`}>
                        {c.statusLabel}
                      </span>
                      <strong>{c.caseName}</strong>
                      <span className="muted mono">{c.caseSlug}</span>
                      <span className="muted">{formatMs(c.durationMs)}</span>
                    </header>

                    {c.status === "failed" ? (
                      <div className="runs-case-fail">
                        {c.errorMessage ? (
                          <div>
                            <div className="fail-label">错误</div>
                            <pre className="fail-error">{c.errorMessage}</pre>
                          </div>
                        ) : null}
                        {c.reason ? (
                          <div>
                            <div className="fail-label">原因</div>
                            <p className="fail-reason">{c.reason}</p>
                          </div>
                        ) : null}
                        <div className="runs-case-links">
                          {(() => {
                            const report = visualReport(
                              detail.hasMidsceneReport,
                              detail.reportUrl,
                              detail.vlCalls,
                              { hideWhenUnknown: true },
                            );
                            if (report.kind === "link") {
                              return (
                                <a
                                  href={report.href}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Midscene 报告
                                </a>
                              );
                            }
                            if (report.kind === "none") {
                              return (
                                <span className="muted">{report.text}</span>
                              );
                            }
                            return null;
                          })()}
                          {c.evidenceUrl ? (
                            <a
                              href={c.evidenceUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              失败截图
                            </a>
                          ) : null}
                        </div>
                      </div>
                    ) : null}

                    <ol className="runs-steps">
                      {c.steps.map((s) => (
                        <li
                          key={s.id}
                          className={`runs-step ${s.status === "failed" ? "is-fail" : ""}`}
                        >
                          <span className="runs-step-n">{s.position + 1}</span>
                          <span
                            className={`badge ${statusBadgeClass(s.status)}`}
                          >
                            {s.statusLabel}
                          </span>
                          <span className="runs-step-type">
                            {s.stepTypeLabel}
                            {s.backend ? (
                              <span className="badge muted backend">
                                {backendBadgeLabel(s.backend)}
                              </span>
                            ) : null}
                          </span>
                          <span className="runs-step-summary">{s.summary}</span>
                          <span className="muted">{formatMs(s.durationMs)}</span>
                          {s.errorMessage ? (
                            <div className="runs-step-err">{s.errorMessage}</div>
                          ) : null}
                          {s.evidenceUrl ? (
                            <a
                              className="runs-step-shot"
                              href={s.evidenceUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              截图
                            </a>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </article>
                ))}
              </div>

              {showRaw ? (
                <pre className="runs-raw">
                  {JSON.stringify(detail, null, 2)}
                </pre>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
