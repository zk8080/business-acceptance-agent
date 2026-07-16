import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";

const SAMPLE_YAML = `id: sample-smoke-001
name: 示例主路径
preconditions:
  - session.ready
steps:
  - act: "点击主操作入口"
  - assert: "页面出现关键结果区域"
  - wait:
      ms: 100
`;

type CaseItem = {
  id: string;
  slug: string;
  name: string;
  status: string;
  updatedAt: string;
};

export function AssetsPage() {
  const [cases, setCases] = useState<CaseItem[]>([]);
  const [yamlBody, setYamlBody] = useState(SAMPLE_YAML);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const res = await api.listCases();
    setCases(res.items as CaseItem[]);
  }, []);

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof Error ? err.message : "加载失败"),
    );
  }, [refresh]);

  async function loadCase(id: string) {
    setError(null);
    setMessage(null);
    const c = await api.getCase(id);
    setSelectedId(id);
    setYamlBody(String(c.yamlBody ?? ""));
  }

  async function save() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (selectedId) {
        await api.updateCase(selectedId, { yamlBody });
        setMessage("已更新用例");
      } else {
        const created = await api.createCase({ yamlBody, status: "active" });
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
      setSelectedId(null);
      setYamlBody(SAMPLE_YAML);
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
      setError("请先保存并选择一个用例");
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

  return (
    <div className="stack">
      <div>
        <h1>用例资产</h1>
        <p className="lead">
          YAML 为编辑格式，SQLite 为系统真相。运行前请保证会话 ready（或使用
          noop UI 做流水线验证）。
        </p>
      </div>

      {error ? <p className="error">{error}</p> : null}
      {message ? <p className="muted">{message}</p> : null}

      <div className="grid" style={{ gridTemplateColumns: "240px 1fr" }}>
        <section className="card">
          <h2>Cases（{cases.length}）</h2>
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setYamlBody(SAMPLE_YAML);
              setMessage(null);
            }}
          >
            新建
          </button>
          <ul className="list">
            {cases.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  style={{
                    border: "none",
                    background: selectedId === c.id ? "#e7e5e4" : "transparent",
                    textAlign: "left",
                    width: "100%",
                    padding: "0.35rem 0.2rem",
                    cursor: "pointer",
                  }}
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
          <h2>{selectedId ? `编辑 ${selectedId}` : "新建 Case"}</h2>
          <textarea
            value={yamlBody}
            onChange={(e) => setYamlBody(e.target.value)}
            rows={18}
            style={{
              width: "100%",
              fontFamily: "ui-monospace, monospace",
              fontSize: "0.85rem",
              padding: "0.6rem",
            }}
          />
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button
              className="primary"
              type="button"
              disabled={busy}
              onClick={() => void save()}
            >
              保存
            </button>
            <button type="button" disabled={busy || !selectedId} onClick={() => void runSelected()}>
              运行
            </button>
            <button type="button" disabled={busy || !selectedId} onClick={() => void remove()}>
              删除
            </button>
            <Link to="/runs">查看运行记录 →</Link>
          </div>
        </section>
      </div>
    </div>
  );
}
