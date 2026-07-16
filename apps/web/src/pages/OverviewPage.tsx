import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { HealthResponse, SessionStatus } from "@baa/schema";
import { BaaApiError } from "@baa/api-client";

export function OverviewPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [session, setSession] = useState<SessionStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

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

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <div className="stack">
      <div>
        <h1>总览</h1>
        <p className="lead">确认会话与 daemon 状态，再去跑套件。</p>
      </div>

      <div>
        <button className="primary" type="button" onClick={() => void refresh()}>
          {loading ? "刷新中…" : "刷新状态"}
        </button>
      </div>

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
              <span className={`badge ${session.ready ? "ok" : "bad"}`}>
                {session.ready ? "ready" : "not ready"}
              </span>
              <p className="muted" style={{ marginTop: "0.75rem" }}>
                CDP: {session.cdpUrl ?? "—"}
              </p>
              {session.reason ? (
                <p className="muted">{session.reason}</p>
              ) : null}
            </>
          ) : (
            <span className="badge neutral">未知</span>
          )}
        </section>

        <section className="card">
          <h2>主路径</h2>
          <ol style={{ margin: 0, paddingLeft: "1.1rem" }}>
            <li>启动带调试端口的 Chrome 并登录业务系统</li>
            <li>确认会话 ready</li>
            <li>在「用例资产」维护 case/suite</li>
            <li>运行并在「运行记录」查看报告</li>
          </ol>
        </section>
      </div>
    </div>
  );
}
