import { useEffect, useState } from "react";
import { api } from "../api/client";

export function SettingsPage() {
  const [settings, setSettings] = useState<Record<string, unknown> | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        setSettings(await api.getSettings());
      } catch (err) {
        setError(err instanceof Error ? err.message : "加载失败");
      }
    })();
  }, []);

  return (
    <div className="stack">
      <div>
        <h1>设置</h1>
        <p className="lead">
          密钥只走环境变量；此处展示非密钥配置与「是否已配置」标记。
        </p>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <section className="card">
        {settings ? (
          <pre>{JSON.stringify(settings, null, 2)}</pre>
        ) : (
          <p className="muted">加载中…</p>
        )}
      </section>
    </div>
  );
}
