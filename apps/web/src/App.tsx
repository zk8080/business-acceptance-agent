import { NavLink, Route, Routes, useLocation } from "react-router-dom";
import { WorkbenchPage } from "./pages/WorkbenchPage";
import { OverviewPage } from "./pages/OverviewPage";
import { AssetsPage } from "./pages/AssetsPage";
import { RunsPage } from "./pages/RunsPage";
import { SettingsPage } from "./pages/SettingsPage";

function ShellNav() {
  return (
    <nav className="shell-nav" aria-label="主导航">
      <NavLink to="/" end className="shell-nav-brand">
        <span className="shell-mark" aria-hidden>
          B
        </span>
        <span>业务验收</span>
      </NavLink>
      <div className="shell-nav-links">
        <NavLink to="/" end>
          工作台
        </NavLink>
        <NavLink to="/assets">用例</NavLink>
        <NavLink to="/runs">记录</NavLink>
        <NavLink to="/session">会话</NavLink>
        <NavLink to="/settings">设置</NavLink>
      </div>
    </nav>
  );
}

export function App() {
  const { pathname } = useLocation();
  const isWorkbench = pathname === "/";

  return (
    <div className={`app-shell ${isWorkbench ? "mode-workbench" : "mode-pages"}`}>
      <ShellNav />
      <main className={isWorkbench ? "shell-main workbench-main" : "shell-main page-main"}>
        <Routes>
          <Route path="/" element={<WorkbenchPage />} />
          <Route path="/assets" element={<AssetsPage />} />
          <Route path="/runs" element={<RunsPage />} />
          <Route path="/session" element={<OverviewPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}
