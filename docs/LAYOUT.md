# 业务验收 Agent — 开仓目录与模块边界（Monorepo）

> **配套：** `docs/SPEC.md` · `docs/DATA.md`  
> **决策：** **开仓即严格 monorepo**，不采用「先单包、以后再拆」。后期扩展式偷懒视为 **基座成本债**，本文件不予采纳。  
> **状态：** **已落地** monorepo v2（含 `@baa/llm`、工作台、Midscene）  

---

## 1. 为什么必须 monorepo（基座级）

| 诉求 | 单包「以后再拆」 | 严格 monorepo |
|------|------------------|---------------|
| Web 绝不碰 Playwright/SQLite | 靠自觉与目录约定，易破 | **package 依赖图强制** |
| CLI / Web / Daemon 共契约 | 易变成三份类型 | `@baa/schema` / `@baa/api-client` 单一来源 |
| 可测内核 | 与 HTTP 缠在一起 | `@baa/core` / `@baa/skills` 无传输依赖 |
| Driver 可替换 | 边界模糊 | `@baa/drivers` 仅被 tools 依赖 |
| 新人/后续 session | 「先这样以后再说」 | 边界开仓即可见 |

本产品同时存在：**浏览器操作台、本机 daemon、CLI、自动化 driver、SQLite**。  
这不是「一个 demo 文件夹」，**workspace 分包是产品基座，不是优化项。**

---

## 2. 仓库与工具链（开仓即定）

| 项 | 约定 |
|----|------|
| 路径 | `Documents/learn/business-acceptance-agent` |
| Workspace | **pnpm workspaces**（`pnpm-workspace.yaml`） |
| 构建编排 | **Turborepo**（`turbo.json`：build/test/lint/typecheck 任务图） |
| 语言 | TypeScript 全仓；`composite` / project references 按需 |
| Node | LTS；daemon/cli/drivers 仅在 Node 包中 |
| 前端 | Vite + React，独立 `apps/web` |
| 包名 scope | `@baa/*`（实现期可改 scope，原则不变） |
| 发布 | M1 **不发布 npm**；仅 workspace 内部 `workspace:*` |
| 测试 | Vitest；按包装脚本，turbo 并行 |

```yaml
# pnpm-workspace.yaml
packages:
  - "apps/*"
  - "packages/*"
```

---

## 3. 目标目录树（开仓即创建，禁止空壳偷懒到「先塞一个 src」）

```text
business-acceptance-agent/
├── package.json                 # private root：scripts 调 turbo
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
├── PRODUCT.md                   # 产品人格 / UX 基调
├── README.md
├── docs/
│   ├── SPEC.md
│   ├── DATA.md
│   ├── LAYOUT.md
│   ├── WORKBENCH-MIDSCENE-CHANGEPLAN.md
│   ├── PLAYWRIGHT-FIRST-UIDRIVER.design.md
│   └── CASE-STEP-COMPILE.design.md
├── db/
│   └── migrations/
│       ├── 001_initial.sql
│       ├── 002_case_meta.sql    # priority / summary / group_key
│       ├── 003_cases_source_ref_unique.sql  # Jira source_ref 活跃唯一
│       ├── 004_cases_compile_source.sql     # 来源 YAML / 编译指纹
│       └── 005_cases_source_plain_text.sql  # 粘贴原文，供再点 AI 转换
│
├── apps/
│   ├── daemon/                  # HTTP + JobWorker + composition root
│   ├── cli/                     # 薄客户端（HTTP）
│   └── web/                     # Vite + React：工作台 / 用例 / 记录 / 会话 / 设置
│
└── packages/
    ├── schema/                  # @baa/schema   契约与校验（无 IO）
    ├── config/                  # @baa/config   环境/路径加载
    ├── ports/                   # @baa/ports    Repository / Session / UiDriver 接口
    ├── data/                    # @baa/data     SQLite + artifacts 实现
    ├── drivers/                 # @baa/drivers  CDP attach、Chrome launch、Midscene/Noop/Stub
    ├── tools/                   # @baa/tools    browser/ui 门面
    ├── skills/                  # @baa/skills   session_ready / verify_* / generate
    ├── sources/                 # @baa/sources  外部源（Jira REST + normalize）
    ├── core/                    # @baa/core     JobWorker / execute / workbench / services
    ├── llm/                     # @baa/llm      OpenAI-compatible 生成客户端
    └── api-client/              # @baa/api-client  供 web + cli
```

**说明：**

- `apps/*` = 可运行边界（进程 / 浏览器）。  
- `packages/*` = 库；**不得**各自再起一套 HTTP 服务。  
- `db/migrations` 放仓根，避免「迁移 SQL 埋在 node_modules 风格路径」；由 `@baa/data` 读取。  

---

## 4. 包职责与依赖图（强制）

### 4.1 依赖方向（只允许实线方向）

```text
                    @baa/schema
                        ▲
          ┌─────────────┼─────────────┐
          │             │             │
    @baa/ports    @baa/config   @baa/api-client
          ▲             ▲             ▲
          │             │             │
    @baa/data           │        apps/web
          ▲             │        apps/cli
          │             │             │
    @baa/drivers        │             │  (HTTP)
          ▲             │             ▼
    @baa/tools ─────────┴──────► apps/daemon
          ▲                         │
    @baa/skills                     │ 依赖 core/skills/tools/data/llm/…
          ▲                         │
    @baa/core ──────────────────────┘
    @baa/llm  ──► schema/config（生成轨；由 daemon/core 注入）
```

更直白的分层：

```text
apps/web  ──►  api-client ──► schema
apps/cli  ──►  api-client ──► schema
apps/daemon ──► core ──► skills ──► tools ──► drivers
                 │          │         │
                 ├─► data ──┘         │
                 ├─► llm（generate）
                 ├─► ports ◄── data 实现
                 ├─► config
                 └─► schema
```

### 4.2 每个包允许依赖（白名单）

| 包 | 可依赖 | **禁止** |
|----|--------|----------|
| `@baa/schema` | （无 workspace 依赖，或仅 external zod） | data/drivers/apps |
| `@baa/config` | schema（可选） | data/drivers/skills |
| `@baa/ports` | schema | data 实现、drivers、apps |
| `@baa/data` | ports, schema, config | skills, tools, drivers, apps |
| `@baa/drivers` | config, schema（少量类型） | data, skills, apps, tools |
| `@baa/tools` | drivers, ports, schema, config | skills, apps, server 框架 |
| `@baa/skills` | tools, ports, schema | apps, data 实现类（只依赖 ports 接口） |
| `@baa/core` | skills, tools, ports, data*(见下), schema, config | apps 的 HTTP 框架细节 |
| `@baa/llm` | schema, config（可选） | data, drivers, apps, skills |
| `@baa/api-client` | schema | data, drivers, skills, core |
| `apps/daemon` | core, skills, data, config, schema, llm, tools/drivers 仅 bootstrap | **禁止**依赖 `apps/web` |
| `apps/cli` | api-client, schema, config（读 base URL） | drivers, data, skills |
| `apps/web` | api-client, schema（类型） | **任何** Node-only 包：data/drivers/tools/skills/core/llm |

\* **`@baa/core` 与 `@baa/data`：**  
推荐 core **只依赖 `@baa/ports`**，在 `apps/daemon` 组装注入 `Sqlite*Repo`。  
若求简，允许 core 依赖 data 的工厂 `createSqliteRepos(dataDir)`，但 **skills 仍禁止依赖 data 实现**。  
**基座推荐：daemon 组合根（composition root）注入，core 不直接 import sqlite。**

### 4.3 依赖护栏（开仓就要有，防腐化）

| 手段 | 作用 |
|------|------|
| pnpm `package.json` `dependencies` 显式声明 | 跨包引用必须写 workspace |
| `eslint-plugin-import` / dependency-cruiser / 自建 check | CI 禁止逆向依赖 |
| `apps/web` 的 `ssr.external` / 勿打包 node 原生 | 防止误引 better-sqlite3 |
| turbo `dependsOn: ["^build"]` | 先 build 下游 package |

**不允许：** 根目录一个大 `src/` 再「逻辑上分包」——那是假 monorepo。

---

## 5. 各 app / package 边界说明

### 5.1 `apps/daemon`（`@baa/daemon`）

- **进程职责：** HTTP API；**同进程 JobWorker**；打开 SQLite；注入 ports。  
- **组合根：** 唯一允许「SqliteRepo + MidsceneUiDriver + LLM + Chrome launch」绑到 core 的地方。  
- **不包含：** React；不实现 case 校验细节（走 schema/skills）。  

```text
apps/daemon/src/
  main.ts                 # serve 入口
  app.ts                  # http 装配（含 /api/workbench、session/connect）
  artifact-routes.ts      # /api/runs/:id/report 与 files/*
  composition.ts          # createDaemonContext() / resolveUi
```

### 5.2 `apps/cli`（`@baa/cli`）

- 解析 argv → `@baa/api-client` 调 daemon。  
- **不**内嵌 Playwright/SQLite。  
- 若 daemon 未启动：清晰报错（人话），不暗中再起第二套执行引擎。  

### 5.3 `apps/web`（`@baa/web`）

- Vite + React。  
- 页面：**WorkbenchPage**（默认 `/`）、AssetsPage、RunsPage、OverviewPage（会话）、SettingsPage。  
- **仅** `@baa/api-client` + `@baa/schema`。schema 可 import **纯函数**（`previewFormStep`、`compileGate`、`canonicalizeFormBody`、`caseYamlToForm`），不是「仅类型」。禁止 data/drivers/tools/skills/core/llm。  

### 5.4 `packages/schema`（`@baa/schema`）

- Case/Suite YAML 的 Zod 模型。  
- API DTO（settings、upsert case、generate、run、session、compile）。  
- 规范句目录 `canonical-catalog.ts`、句式 `parse*`（含 `list-assert.ts`）、`previewFormStep` / `compileGate`。  
- **零 IO、零 Node 原生。** Web 可安全依赖。

### 5.5 `packages/ports`（`@baa/ports`）

- `CaseRepo` / `SuiteRepo` / `JobRepo` / `RunRepo` / `SettingsRepo`。  
- `SessionProvider` / `UiDriver` 接口；**drivers 只实现。**  

### 5.6 `packages/data`（`@baa/data`）

- better-sqlite3；迁移执行；`Sqlite*Repo`。  
- artifacts 路径；加载仓根 `db/migrations/*.sql`（含 `002`–`005`：用例元数据、Jira 唯一、编译来源、粘贴原文）。  

### 5.7 `packages/drivers`（`@baa/drivers`）

- `CdpAttachProvider`、`launchChromeWithCdp`、`MidsceneUiDriver`、Noop/Stub。  
- Midscene 配置 resolve / 脱敏辅助。  
- 接口在 ports。  

### 5.8 `packages/tools`（`@baa/tools`）

- `browser.*` / `ui.*` 稳定函数。  
- 依赖 drivers 实现（经注入）与 ports。  

### 5.9 `packages/skills`（`@baa/skills`）

- `session_ready` / `verify_case` / `verify_suite` / `generate_case` / `compile-rewrite`。  
- 固定 playbook；只依赖 tools + ports 类型。  

### 5.10 `packages/core`（`@baa/core`）

- `JobWorker`、`ExecutePipeline`、应用服务、**`workbench` 聚合**、`compile-case`。  
- 领域错误。  
- **不知道** HTTP 框架细节；由 daemon 调用。  

### 5.11 `packages/config`（`@baa/config`）

- `BAA_DATA_DIR`、`BAA_HOST`/`PORT` 等。  
- 纯加载与默认值。  

### 5.12 `packages/llm`（`@baa/llm`）

- OpenAI-compatible 客户端；生成模型 resolve（settings > env）。  
- **仅**供 daemon/core 注入生成轨；**不**被 web 依赖。  

### 5.13 `packages/api-client`（`@baa/api-client`）

- `createClient({ baseUrl })`：session/connect、workbench、cases、suites、runs、settings、generate。  
- 供 **web 与 cli 共用**。  

---

## 6. 进程与数据（不变，落在 monorepo 上）

```text
apps/daemon  (唯一执行权威 + SQLite 写)
     ▲
     │ HTTP 127.0.0.1
     ├── apps/web
     └── apps/cli
```

```text
$BAA_DATA_DIR/
  baa.sqlite
  artifacts/runs/<runId>/...
  exports/                 # 可选导出，非运行时真相
```

---

## 7. 每个 package 的最小「非空」开仓标准

禁止只建文件夹名。每个 package 开仓即包含：

| 文件 | 要求 |
|------|------|
| `package.json` | `name: @baa/...`，`exports` 明确 |
| `tsconfig.json` | `extends` 根 `tsconfig.base.json` |
| `src/index.ts` | 导出公共 API 面（可先类型/空实现） |
| README 段落或包内简短注释 | 一句话职责 + 禁止依赖 |

`apps/daemon` / `web` / `cli` 额外要有可执行的 dev script（即便先 hello）。

Root scripts 示例：

```json
{
  "scripts": {
    "dev": "turbo run dev --parallel",
    "build": "turbo run build",
    "test": "turbo run test",
    "typecheck": "turbo run typecheck",
    "lint": "turbo run lint"
  }
}
```

---

## 8. 实现填充顺序（历史；主路径已填满）

```text
1. schema + ports + config                         ✅
2. data（migrate + repos）+ db/migrations          ✅ 001 + 002
3. drivers（session）+ tools/browser               ✅ + chrome-cdp-launch
4. drivers（ui Midscene）+ tools/ui                ✅
5. skills（session_ready, verify_*, generate）     ✅
6. core（JobWorker + services + workbench）        ✅
7. apps/daemon（composition + routes + artifacts） ✅
8. api-client                                      ✅
9. apps/cli + apps/web 工作台主路径                ✅
10. llm 包 + 设置分 tab                            ✅
11. Jira source（REST + 多 key 导入）              ✅ Phase 1
12. （后）Reason v2 / JQL bulk                     未做
```

---

## 9. 与旧版 LAYOUT 的差异（刻意删除的偷懒项）

| 已废弃 | 原因 |
|--------|------|
| 「M1 单包 src/ + web/，以后再 monorepo」 | 基座债；边界靠自觉 |
| 「逻辑 monorepo、物理单包」 | 假分包，CI 无法强制 |
| CLI 与 daemon 同包「顺便」内嵌 runner | 破坏单一执行权威与客户端形态 |
| web 从相对路径 import `../../src` | 禁止；只走 `@baa/*` |

---

## 10. 开仓检查清单

1. [x] `git init` + pnpm workspace + turbo  
2. [x] `tsconfig.base.json` + 各包 `tsconfig`  
3. [x] 全部 `apps/*`、`packages/*`（含 `llm`）  
4. [x] `db/migrations/001_initial.sql` + `002_case_meta.sql`  
5. [x] `docs/` 基线 + CHANGEPLAN  
6. [ ] dependency 护栏自动化（文档已约定；cruise/eslint 可补）  
7. [x] `.gitignore`：`node_modules`、`.turbo`、`dist`、`data/`、`.env`  
8. [x] README：结构、dev、CDP、Midscene、工作台  
9. [ ] 远程 GitHub 后置  

---

## 11. 模块边界速查

| 改动 | 落点包 |
|------|--------|
| 新 API 字段 / 错误码 | `@baa/schema` → daemon routes → `@baa/api-client` → web |
| 工作台聚合 DTO | `@baa/core` `workbench.ts` → daemon `GET /api/workbench` → web |
| Playbook 顺序 | `@baa/skills` / `@baa/core` |
| 换视觉 SDK | `@baa/drivers` only |
| 表结构 | `db/migrations` + `@baa/data` |
| 新 step 类型 | schema → skills → tools |
| 操作台页面 | `apps/web` only |
| CDP / 一键 Chrome | `@baa/drivers` session |
| 生成模型客户端 | `@baa/llm`；组装在 daemon |
| 组装实现 | **仅** `apps/daemon` composition |

---

## 12. 摘要

1. **严格 pnpm monorepo + turbo。**  
2. **3 apps**（daemon / cli / web）+ **10 packages**（schema/config/ports/data/drivers/tools/skills/core/**llm**/api-client）。  
3. **依赖白名单 + 组合根在 daemon**；web/cli 只做 HTTP 客户端。  
4. **工作台 + Midscene + SQLite** 已落在上述边界内。  
5. 数据原则见 DATA；产品原则见 SPEC；实施回看见 CHANGEPLAN。

---

*LAYOUT v3 · 与 2026-07-17 仓内实现对齐。*
