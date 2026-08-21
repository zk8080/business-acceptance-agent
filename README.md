# Business Acceptance Agent

Local-first **业务验收 Agent** monorepo：人登录 + CDP 附着 + Midscene 真跑用例 + 报告；**验收工作台**与 CLI 共用 daemon API。

## 文档

- [AGENTS.md](./AGENTS.md) — 编码 Agent 常驻红线（身份、policy、Playwright 路径）
- [docs/SPEC.md](./docs/SPEC.md) — 产品与架构基线（已落地）  
- [docs/DATA.md](./docs/DATA.md) — SQLite 与数据模型  
- [docs/LAYOUT.md](./docs/LAYOUT.md) — Monorepo 与模块边界  
- [docs/WORKBENCH-MIDSCENE-CHANGEPLAN.md](./docs/WORKBENCH-MIDSCENE-CHANGEPLAN.md) — 工作台 + Midscene 方案与 **DoD（Phase 1–5 已完成）**  
- [docs/PLAYWRIGHT-FIRST-UIDRIVER.design.md](./docs/PLAYWRIGHT-FIRST-UIDRIVER.design.md) — Playwright-first：PR1–PR5 已落地，**先读文首「落地状态与下一轮交接」**  
- [docs/CASE-STEP-COMPILE.design.md](./docs/CASE-STEP-COMPILE.design.md) — 编写期编译（目录句 / 规则 / 门禁 / 来源正文）  
- [PRODUCT.md](./PRODUCT.md) — 产品人格与 UX 基调  

## 结构

```text
apps/
  daemon/     # HTTP + JobWorker（唯一执行权威）
  cli/        # HTTP 客户端
  web/        # Vite + React：工作台 / 用例 / 记录 / 会话 / 设置
packages/
  schema/ ports/ config/ data/ drivers/ tools/ skills/ core/ llm/ api-client/
db/migrations/
  001_initial.sql
  002_case_meta.sql
  003_cases_source_ref_unique.sql
  004_cases_compile_source.sql
  005_cases_source_plain_text.sql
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
默认首页：**工作台** `/`（左用例清单 / 右本轮结果 / 跑冒烟·全量）。

### CDP 会话（session ready）

**推荐：工作台或「会话」页 →「一键连接」**  
daemon 可拉起带远程调试的 Chrome；若默认 `9222` 被非 DevTools 占用，会自动 remap 端口并写回 `cdp_url`。

也可手动启动：

```bash
# macOS 示例（独立用户目录，避免与日常 Chrome 抢锁）
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --remote-debugging-port=9222 \
  --user-data-dir=/tmp/baa-chrome-profile
```

1. 在该窗口登录并打开**目标业务系统**页面。  
2. 「设置 → 会话 / CDP」配置：
   - `CDP URL`（默认 `http://127.0.0.1:9222`）
   - `business_page.urlIncludes` / `titleIncludes`（选 tab 与 ready 判定）  
3. 工作台看到 **CDP 已连接** + **就绪**，或点「检测会话」。

未配置业务页规则时：可连接 CDP 并列出标签，但 `ready` 仍为 false（避免误判已在业务系统）。

### 设置页（分 tab 保存）

| Tab | 内容 |
|-----|------|
| 会话 / CDP | cdp_url、business_page、一键连接相关 |
| Midscene | 视觉模型 Base URL / Model / Family / API Key；`ui_driver_mode` |
| 生成模型 | 大白话 → 用例的 LLM（与 Midscene **分离**） |
| 工作台 | `app_display_name`、冒烟/全量 suite 绑定 |

各 tab **各自保存**，无顶栏统一保存。密钥存本机 SQLite，GET 脱敏；也可用 env 兜底。

### LLM 生成用例（大白话 → 结构）

**推荐：设置 → 生成模型** 填 Base URL / Model / API Key。

或 `.env` 兜底：

```bash
BAA_GENERATOR_BASE_URL=https://api.openai.com/v1
BAA_GENERATOR_API_KEY=sk-...
BAA_GENERATOR_MODEL=gpt-4o-mini
```

操作台「用例 → 导入 → AI 转为规范句 → 核对绿/灰后保存」。  
未配置时 API **回退规则解析（只拆步，不转规范句）**（warnings 中说明）。

```bash
curl -s -X POST http://127.0.0.1:7777/api/cases/generate \
  -H 'Content-Type: application/json' \
  -d '{"plainText":"步骤1：点击提交\n期望：成功","fallbackRules":true}'
```

### Midscene 真执行（默认路径）

默认 `ui_driver_mode=midscene`。未配置模型时**不会**默默 noop 通过，执行会失败并提示配置。  
`ui_exec_policy` 未写入时默认 **Playwright-first**（设置里可锁回全部 Midscene）。**不 seed** 该 key。

**推荐：设置 → Midscene** 填写 Base URL / Model / Family / API Key。

或环境变量：

```bash
MIDSCENE_MODEL_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
MIDSCENE_MODEL_API_KEY=sk-...
MIDSCENE_MODEL_NAME=qwen-vl-max
MIDSCENE_MODEL_FAMILY=qwen2.5-vl
# 也可用 BAA_MIDSCENE_* 别名
```

验证 1 条真实 case（含 `act` + `assert`）：

1. 一键连接或手动 CDP Chrome；登录并打开业务页；配置 `business_page` 至 ready。  
2. 配置 Midscene 模型；确认设置页 `midscene_configured` 就绪，**`ui_driver_mode=midscene`**（仅配模型仍可能停在 noop）。  
3. 「用例」创建/导入一条含 act/assert 的 case（可设 priority / summary / group）。  
4. 设置中绑定冒烟/全量 suite（可选）；工作台点「跑冒烟集」/「跑全量」/ 单 case 运行，或：

```bash
pnpm baa -- run case <caseId>
```

5. 右栏看 Error / Reason / 报告链接；daemon 日志含 `ui driver=midscene`。产物示例：
   - `data/artifacts/runs/<runId>/midscene/`（HTML 报告等）  
   - `data/artifacts/runs/<runId>/evidence/`  
   - SQLite `runs.report_midscene_path`  
   - 浏览器打开：`http://127.0.0.1:7777/api/runs/<runId>/report`

调试干跑（**不可用于验收**）才显式设 `ui_driver_mode=noop`。

### Case 与执行

```bash
# 创建/更新：操作台「用例」模态编辑，或 API POST/PUT /api/cases
pnpm baa -- run case <caseId>

# UI Driver（设置 ui_driver_mode）
# - midscene：真执行（默认验收路径）
# - noop：流水线干跑（仅调试）
# - stub：act/assert 明确失败（占位）
```

执行门禁：`session.ready` 通过后才跑 steps；同时仅 1 个 execute job。  
工作台聚合：`GET /api/workbench`。

## 数据目录

默认 `./data`（可用 `BAA_DATA_DIR` 覆盖）：

- `baa.sqlite`  
- `artifacts/runs/...`  

## 开发约定

- **组合根**仅在 `apps/daemon`  
- Web / CLI 只通过 `@baa/api-client` 访问能力  
- 业务不直连 SQL / CDP；经 ports / tools / drivers  
- Midscene 与生成 LLM 配置分离  

远程 Git 仓库创建后：

```bash
git remote add origin <your-github-url>
```
