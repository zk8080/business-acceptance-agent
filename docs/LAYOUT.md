# 业务验收 Agent — 开仓目录与模块边界（Monorepo）

> **配套：** `BUSINESS-ACCEPTANCE-AGENT.md` · `BUSINESS-ACCEPTANCE-AGENT-DATA.md`  
> **决策：** **开仓即严格 monorepo**，不采用「先单包、以后再拆」。后期扩展式偷懒视为 **基座成本债**，本文件不予采纳。  
> **状态：** 讨论基线 v2  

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
├── tsconfig.base.json           # 共享 compilerOptions
├── .gitignore
├── .npmrc                       # shamefully-hoist 等按需，慎用
├── README.md
├── docs/
│   ├── SPEC.md                  # ← BUSINESS-ACCEPTANCE-AGENT.md
│   ├── DATA.md
│   └── LAYOUT.md
├── db/
│   └── migrations/
│       └── 001_initial.sql      # 权威 SQL；@baa/data 加载
│
├── apps/
│   ├── daemon/                  # HTTP + JobWorker + 进程入口 serve
│   ├── cli/                     # 薄客户端（HTTP）；可打包 bin
│   └── web/                     # Vite + React 操作台
│
└── packages/
    ├── schema/                  # @baa/schema   契约与校验（无 IO）
    ├── config/                  # @baa/config   环境/路径加载
    ├── ports/                   # @baa/ports    Repository 等接口（无实现）
    ├── data/                    # @baa/data     SQLite + artifacts 实现
    ├── drivers/                 # @baa/drivers  CDP / Midscene
    ├── tools/                   # @baa/tools    browser/ui/report 门面
    ├── skills/                  # @baa/skills   playbook
    ├── core/                    # @baa/core     runtime / 应用服务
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
    @baa/skills                     │ 依赖 core/skills/tools/data/…
          ▲                         │
    @baa/core ──────────────────────┘
```

更直白的分层：

```text
apps/web  ──►  api-client ──► schema
apps/cli  ──►  api-client ──► schema
apps/daemon ──► core ──► skills ──► tools ──► drivers
                 │          │         │
                 ├─► data ──┘         │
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
| `@baa/api-client` | schema | data, drivers, skills, core |
| `apps/daemon` | core, skills, data, config, schema, tools/drivers 仅若 bootstrap 需要 | **禁止**依赖 `apps/web` |
| `apps/cli` | api-client, schema, config（读 base URL） | drivers, data, skills |
| `apps/web` | api-client, schema（类型） | **任何** Node-only 包：data/drivers/tools/skills/core |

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

- **进程职责：** `baa serve` 等价物；HTTP API；**同进程 JobWorker**；打开 SQLite；注入 ports。  
- **组合根（composition root）：** 唯一允许「把 SqliteRepo + MidsceneDriver 绑到 core」的地方。  
- **不包含：** React；不实现 case 校验细节（走 schema/skills）。  

```text
apps/daemon/src/
  main.ts                 # serve 入口
  app.ts                  # http 装配
  routes/
  worker.ts               # 启动 JobWorker
  composition.ts          # createAppContext()
```

### 5.2 `apps/cli`（`@baa/cli`）

- 解析 argv → `@baa/api-client` 调 daemon。  
- **不**内嵌 Playwright/SQLite。  
- 若 daemon 未启动：清晰报错（人话），M1 不暗中再起第二套执行引擎。  
- `package.json` `bin`: `baa` → 本包（或 root 转发到本包）。

### 5.3 `apps/web`（`@baa/web`）

- Vite + React + Monaco。  
- 页面：总览 / 资产 / 编辑器 / 运行 / 设置。  
- **仅** `@baa/api-client` + `@baa/schema`（类型与共享常量）。  

### 5.4 `packages/schema`（`@baa/schema`）

- Case/Suite YAML 的 Zod（或等效）模型。  
- API 请求/响应 DTO、错误码枚举（如 `EXECUTE_BUSY`、`SESSION_NOT_READY`）。  
- **零 IO、零 Node 原生。** Web 可安全依赖。

### 5.5 `packages/ports`（`@baa/ports`）

- `CaseRepo` / `SuiteRepo` / `JobRepo` / `RunRepo` / `SettingsRepo` 接口。  
- `SessionProvider` / `UiDriver` **接口**也可放这里或 `drivers` 的 `ports` 子路径；**推荐端口集中在 ports，drivers 只实现。**  

### 5.6 `packages/data`（`@baa/data`）

- better-sqlite3 / 等价物；迁移执行；`Sqlite*Repo`。  
- artifacts 目录创建与路径解析。  
- 加载仓根 `db/migrations/*.sql`。  

### 5.7 `packages/drivers`（`@baa/drivers`）

- `CdpAttachProvider`、`MidsceneUiDriver`。  
- 对外只暴露实现类 + 工厂；接口在 ports。  

### 5.8 `packages/tools`（`@baa/tools`）

- `browser.*` / `ui.*` / `report.*` 稳定函数。  
- 依赖 drivers 实现（经注入更佳）与 ports。  

### 5.9 `packages/skills`（`@baa/skills`）

- `session_ready` / `verify_case` / `verify_suite` / `report`。  
- 固定 playbook；只依赖 tools + ports 类型。  

### 5.10 `packages/core`（`@baa/core`）

- `JobWorker`、`ExecutePipeline`、Case/Suite/Run 应用服务。  
- 领域错误。  
- **不知道** Express/Fastify；由 daemon 调用。  

### 5.11 `packages/config`（`@baa/config`）

- `BAA_DATA_DIR`、`BAA_HOST`/`PORT`、模型 env 是否配置等。  
- 纯加载与默认值。  

### 5.12 `packages/api-client`（`@baa/api-client`）

- `createClient({ baseUrl })`：session/cases/suites/runs/settings。  
- 供 **web 与 cli 共用**，杜绝两套 fetch 封装。  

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

## 8. 实现填充顺序（结构已在，按序填肉）

结构 **一次性建齐**；功能按切片填，**不合并 package**：

```text
1. schema + ports + config
2. data（migrate + repos）+ db/migrations
3. drivers（session）+ tools/browser
4. drivers（ui）+ tools/ui
5. skills（session_ready, verify_*, report）
6. core（JobWorker + services）
7. apps/daemon（composition + routes）
8. api-client
9. apps/cli + apps/web 主路径
10. （后）generate skill + Jira source（仍在 skills/tools，不新起杂包除非边界膨胀）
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

1. [ ] `git init` + pnpm workspace + turbo  
2. [ ] `tsconfig.base.json` + 各包 `tsconfig`  
3. [ ] 创建全部 `apps/*`、`packages/*`（上表），各有 `package.json`/`src/index.ts`  
4. [ ] `db/migrations/001_initial.sql`（对齐 DATA）  
5. [ ] `docs/` 三份基线  
6. [ ] dependency 护栏（至少文档化；建议第一周加上 cruise/eslint）  
7. [ ] `.gitignore`：`node_modules`、`.turbo`、`dist`、`data/`、`.env`  
8. [ ] README：workspace 结构图、如何 dev、CDP 约定  
9. [ ] 远程 GitHub 后置  

---

## 11. 模块边界速查

| 改动 | 落点包 |
|------|--------|
| 新 API 字段 / 错误码 | `@baa/schema` → daemon routes → `@baa/api-client` → web |
| Playbook 顺序 | `@baa/skills` / `@baa/core` |
| 换视觉 SDK | `@baa/drivers` only |
| 表结构 | `db/migrations` + `@baa/data` |
| 新 step 类型 | schema → skills → tools |
| 操作台页面 | `apps/web` only |
| CDP 策略 | `@baa/drivers` |
| 组装实现 | **仅** `apps/daemon` composition |

---

## 12. 摘要

1. **开仓即严格 pnpm monorepo + turbo，不搞后期再拆。**  
2. **3 apps**（daemon / cli / web）+ **9 packages**（schema/config/ports/data/drivers/tools/skills/core/api-client）。  
3. **依赖白名单 + 组合根在 daemon**；web/cli 只做 HTTP 客户端。  
4. **每个包开仓即有 package.json 与导出面**，禁止假目录。  
5. 数据原则仍见 DATA；产品原则见 SPEC。

---

*LAYOUT v2 · 基座按完整产品 monorepo 冻结。*
