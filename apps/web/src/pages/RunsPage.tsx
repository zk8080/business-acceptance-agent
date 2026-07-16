import { useEffect, useState } from "react";
import { api } from "../api/client";

export function RunsPage() {
  const [items, setItems] = useState<unknown[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await api.listRuns();
        setItems(res.items);
      } catch (err) {
        setError(err instanceof Error ? err.message : "加载失败");
      }
    })();
  }, []);

  return (
    <div className="stack">
      <div>
        <h1>运行记录</h1>
        <p className="lead">执行历史与双报告入口将挂在这里。</p>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <section className="card">
        {items.length === 0 ? (
          <p className="muted">尚无运行记录。</p>
        ) : (
          <pre>{JSON.stringify(items, null, 2)}</pre>
        )}
      </section>
    </div>
  );
}
