import { useEffect, useState } from "react";
import { api } from "../api/client";

type RunItem = {
  id: string;
  status: string;
  targetType: string;
  targetId: string;
  startedAt: string;
  finishedAt: string | null;
};

export function RunsPage() {
  const [items, setItems] = useState<RunItem[]>([]);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    }, 2000);
    return () => clearInterval(t);
  }, []);

  async function openRun(id: string) {
    setError(null);
    try {
      setDetail(await api.getRun(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载详情失败");
    }
  }

  return (
    <div className="stack">
      <div>
        <h1>运行记录</h1>
        <p className="lead">执行历史；详情含每步状态。列表每 2s 刷新。</p>
      </div>
      {error ? <p className="error">{error}</p> : null}

      <section className="card">
        {items.length === 0 ? (
          <p className="muted">尚无运行记录。</p>
        ) : (
          <ul className="list">
            {items.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => void openRun(r.id)}>
                  <span className={`badge ${r.status === "passed" ? "ok" : r.status === "running" ? "neutral" : "bad"}`}>
                    {r.status}
                  </span>{" "}
                  {r.targetType}:{r.targetId.slice(0, 8)}… · {r.startedAt}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {detail ? (
        <section className="card">
          <h2>Run 详情</h2>
          <pre>{JSON.stringify(detail, null, 2)}</pre>
        </section>
      ) : null}
    </div>
  );
}
