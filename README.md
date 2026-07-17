# Business Acceptance Agent

Local-first **业务验收 Agent** monorepo：人登录 + CDP 附着 + 用例执行 + 报告；操作台与 CLI 共用 daemon API。

## 文档

- [docs/SPEC.md](./docs/SPEC.md) — 产品与架构基线  
- [docs/DATA.md](./docs/DATA.md) — SQLite 与数据模型  
- [docs/LAYOUT.md](./docs/LAYOUT.md) — Monorepo 与模块边界  
- [docs/WORKBENCH-MIDSCENE-CHANGEPLAN.md](./docs/WORKBENCH-MIDSCENE-CHANGEPLAN.md) — **下一步：工作台 UI + Midscene 接入改动方案（新 session 用）**  

## 结构

```text
apps/
  daemon/     # HTTP + JobWorker（唯一执行权威）
  cli/        # HTTP 客户端
  web/        # Vite + React 操作台
packages/
  schema/ ports/ config/ data/ drivers/ tools/ skills/ core/ api-client/
```

## 要求

- Node.js ≥ 20  
- pnpm 9+  

## 快速开始

```bash
pnpm install
cp .env.example .env
pnpm build   # packages 变更后需要

# 终端 1：daemon
pnpm dev:daemon

# 终端 2：操作台
pnpm dev:web

# CLI（需 daemon 已启动）
pnpm baa -- health
pnpm baa -- session
```

默认 daemon：`http://127.0.0.1:7777`  
操作台 dev：`http://127.0.0.1:5173`（代理到 daemon）

### CDP 会话（session ready）

1. 用**独立用户目录**启动带远程调试端口的 Chrome，例如：

```bash
# macOS 示例
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --remote-debugging-port=9222 \
  --user-data-dir=/tmp/baa-chrome-profile
```

2. 在该窗口登录并打开**目标业务系统**页面。  
3. 操作台「设置」中配置：
   - `CDP URL`（默认 `http://127.0.0.1:9222`）
   - `business_page.urlIncludes` / `titleIncludes`（用于选 tab 与 ready 判定）  
4. 总览点「检测会话」→ `connected` + `ready`。

未配置业务页规则时：可连接 CDP 并列出标签，但 `ready` 仍为 false（避免误判已在业务系统）。

### LLM 生成用例（大白话 → 结构）

**推荐：操作台「设置」页**直接填 Base URL / Model / API Key（存本机 SQLite，保存即生效）。

也可在 `.env` 兜底（Web 未填的项才用 env）：

```bash
BAA_GENERATOR_BASE_URL=https://api.openai.com/v1
BAA_GENERATOR_API_KEY=sk-...
BAA_GENERATOR_MODEL=gpt-4o-mini
```

操作台「用例资产 → 粘贴大白话 → AI 生成到表单」。  
未配置时 API 会**回退规则解析**（并在 warnings 中说明）。

```bash
curl -s -X POST http://127.0.0.1:7777/api/cases/generate \
  -H 'Content-Type: application/json' \
  -d '{"plainText":"步骤1：点击提交\n期望：成功","fallbackRules":true}'
```

### Midscene 真执行（默认路径）

默认 `ui_driver_mode=midscene`。未配置模型时**不会**默默 noop 通过，执行会失败并提示配置。

**推荐：操作台「设置 → Midscene 执行模型」** 填写 Base URL / Model / Family / API Key（本机 SQLite，与生成模型分离）。

或用环境变量兜底：

```bash
MIDSCENE_MODEL_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
MIDSCENE_MODEL_API_KEY=sk-...
MIDSCENE_MODEL_NAME=qwen-vl-max
MIDSCENE_MODEL_FAMILY=qwen2.5-vl
# 也可用 BAA_MIDSCENE_* 别名
```

验证 1 条真实 case（含 `act` + `assert`）：

1. 按上文启动带 CDP 的 Chrome，登录并打开业务页；设置好 `business_page`。  
2. 配置 Midscene 模型；确认设置页 `midscene_configured` 为就绪，`ui_driver_mode=midscene`。  
3. 在「用例资产」创建或导入一条含 act/assert 的 case。  
4. 工作台点「跑冒烟集」/单 case 运行，或：

```bash
pnpm baa -- run case <caseId>
```

5. 观察 daemon 日志含 `ui driver=midscene`；失败 step 有 `error_message`；artifacts 下可能有：
   - `data/artifacts/runs/<runId>/midscene/report/*.html`
   - `data/artifacts/runs/<runId>/midscene/screenshots/`（失败截图）
   - SQLite `runs.report_midscene_path`

调试干跑（**不可用于验收**）才显式设 `ui_driver_mode=noop`。

### Case 与执行

```bash
# 创建/更新用例见操作台「用例资产」，或 API POST /api/cases
# 运行单 case
pnpm baa -- run case <caseId>

# UI Driver：设置里 ui_driver_mode
# - midscene：真执行（默认验收路径）
# - noop：流水线干跑（仅调试）
# - stub：act/assert 明确失败（占位）
```

执行门禁：`session.ready` 通过后才跑 steps；同时仅 1 个 execute job。

## 数据目录

默认 `./data`（可用 `BAA_DATA_DIR` 覆盖）：

- `baa.sqlite`  
- `artifacts/runs/...`  

## 开发约定

- **组合根**仅在 `apps/daemon`  
- Web / CLI 只通过 `@baa/api-client` 访问能力  
- 业务不直连 SQL / CDP；经 ports / tools / drivers  

远程 Git 仓库创建后：

```bash
git remote add origin <your-github-url>
```
