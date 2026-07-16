import { useEffect, useState } from "react";
import { api } from "../api/client";

export function AssetsPage() {
  const [cases, setCases] = useState<unknown[]>([]);
  const [suites, setSuites] = useState<unknown[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [c, s] = await Promise.all([api.listCases(), api.listSuites()]);
        setCases(c.items);
        setSuites(s.items);
      } catch (err) {
        setError(err instanceof Error ? err.message : "加载失败");
      }
    })();
  }, []);

  return (
    <div className="stack">
      <div>
        <h1>用例资产</h1>
        <p className="lead">
          Case / Suite 以 SQLite 为真相；Monaco 编辑器与创建流在下一切片接入。
        </p>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="grid">
        <section className="card">
          <h2>Cases（{cases.length}）</h2>
          {cases.length === 0 ? (
            <p className="muted">暂无用例。后续支持粘贴 / 手写 YAML / Jira 导入。</p>
          ) : (
            <pre>{JSON.stringify(cases, null, 2)}</pre>
          )}
        </section>
        <section className="card">
          <h2>Suites（{suites.length}）</h2>
          {suites.length === 0 ? (
            <p className="muted">暂无套件。</p>
          ) : (
            <pre>{JSON.stringify(suites, null, 2)}</pre>
          )}
        </section>
      </div>
    </div>
  );
}
