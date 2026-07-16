import { NavLink, Route, Routes } from "react-router-dom";
import { OverviewPage } from "./pages/OverviewPage";
import { AssetsPage } from "./pages/AssetsPage";
import { RunsPage } from "./pages/RunsPage";
import { SettingsPage } from "./pages/SettingsPage";

export function App() {
  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <strong>业务验收 Agent</strong>
          <span className="muted">Local · BAA</span>
        </div>
        <nav>
          <NavLink to="/" end>
            总览
          </NavLink>
          <NavLink to="/assets">用例资产</NavLink>
          <NavLink to="/runs">运行记录</NavLink>
          <NavLink to="/settings">设置</NavLink>
        </nav>
      </aside>
      <main className="main">
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/assets" element={<AssetsPage />} />
          <Route path="/runs" element={<RunsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}
