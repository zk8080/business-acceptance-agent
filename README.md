# Business Acceptance Agent

Local-first **业务验收 Agent** monorepo：人登录 + CDP 附着 + 用例执行 + 报告；操作台与 CLI 共用 daemon API。

## 文档

- [docs/SPEC.md](./docs/SPEC.md) — 产品与架构基线  
- [docs/DATA.md](./docs/DATA.md) — SQLite 与数据模型  
- [docs/LAYOUT.md](./docs/LAYOUT.md) — Monorepo 与模块边界  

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

### Case 与执行

```bash
# 创建/更新用例见操作台「用例资产」，或 API POST /api/cases
# 运行单 case
pnpm baa -- run case <caseId>

# UI Driver：设置里 ui_driver_mode
# - noop：流水线干跑（Midscene 接入前验证 Job/Run）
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
