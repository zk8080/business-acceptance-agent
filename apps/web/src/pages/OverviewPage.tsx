import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { HealthResponse, SessionStatus } from "@baa/schema";
import { BaaApiError } from "@baa/api-client";

export function OverviewPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [session, setSession] = useState<SessionStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const [h, s] = await Promise.all([api.health(), api.getSession()]);
      setHealth(h);
      setSession(s);
    } catch (err) {
      setHealth(null);
      setSession(null);
      if (err instanceof BaaApiError) {
        setError(
          err.code === "DAEMON_UNAVAILABLE"
            ? "无法连接 daemon。请先运行 pnpm dev:daemon"
            : err.message,
        );
      } else {
        setError(err instanceof Error ? err.message : "未知错误");
      }
    } finally {
      setLoading(false);
    }
  }

  async function connect() {
    setConnecting(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.connectSession({ launchChrome: true });
      setSession(res.session);
      const h = await api.health();
      setHealth(h);
      const parts: string[] = [];
      if (res.launch?.message) parts.push(res.launch.message);
      if (res.session.ready) parts.push("会话 ready。");
      else if (res.session.reason) parts.push(res.session.reason);
      setMessage(parts.join(" "));
    } catch (err) {
      setError(err instanceof Error ? err.message : "连接失败");
    } finally {
      setConnecting(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <div className="stack">
      <div>
        <h1>会话诊断</h1>
        <p className="lead">
          确认 CDP 会话与业务页是否就绪。主入口请使用「工作台」跑冒烟/全量。
        </p>
      </div>

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <button
          className="primary"
          type="button"
          disabled={connecting}
          onClick={() => void connect()}
        >
          {connecting ? "连接中…" : "一键连接（可启动 Chrome）"}
        </button>
        <button type="button" onClick={() => void refresh()}>
          {loading ? "检测中…" : "仅检测会话"}
        </button>
      </div>
      {message ? <p className="muted">{message}</p> : null}

      {error ? <p className="error">{error}</p> : null}

      <div className="grid">
        <section className="card">
          <h2>Daemon</h2>
          {health ? (
            <>
              <span className="badge ok">在线 · v{health.version}</span>
              <p className="muted" style={{ marginTop: "0.75rem" }}>
                {health.time}
              </p>
            </>
          ) : (
            <span className="badge bad">离线</span>
          )}
        </section>

        <section className="card">
          <h2>业务会话</h2>
          {session ? (
            <>
              <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                <span className={`badge ${session.connected ? "ok" : "bad"}`}>
                  {session.connected ? "CDP 已连接" : "CDP 未连接"}
                </span>
                <span className={`badge ${session.ready ? "ok" : "bad"}`}>
                  {session.ready ? "ready" : "not ready"}
                </span>
              </div>
              <p className="muted" style={{ marginTop: "0.75rem" }}>
                CDP: {session.cdpUrl ?? "—"}
              </p>
              {session.url ? (
                <p className="muted">
                  当前页: {session.title || "(no title)"}
                  <br />
                  <span style={{ wordBreak: "break-all" }}>{session.url}</span>
                </p>
              ) : null}
              {session.reason ? (
                <p className="muted" style={{ whiteSpace: "pre-wrap" }}>
                  {session.reason}
                </p>
              ) : null}
            </>
          ) : (
            <span className="badge neutral">未知</span>
          )}
        </section>

        <section className="card">
          <h2>主路径</h2>
          <ol style={{ margin: 0, paddingLeft: "1.1rem" }}>
            <li>独立用户目录启动 Chrome（远程调试端口）</li>
            <li>登录并打开目标业务系统</li>
            <li>在「设置」配置 CDP 与 business_page 匹配</li>
            <li>点「检测会话」至 ready</li>
          </ol>
        </section>
      </div>

      {session?.pages && session.pages.length > 0 ? (
        <section className="card">
          <h2>浏览器标签页（{session.pages.length}）</h2>
          <ul className="list">
            {session.pages.map((p) => (
              <li key={p.index}>
                <strong>[{p.index}]</strong> {p.title || "(no title)"}
                <div className="muted" style={{ wordBreak: "break-all" }}>
                  {p.url}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
