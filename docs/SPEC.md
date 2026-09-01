# 业务验收 Agent — 架构与方案基线

> **用途：** 产品方向与架构共识；实现对照与后续 session 接续。  
> **状态：** **已在独立仓落地**（M1 执行闭环 + 工作台 + Midscene；见 `docs/WORKBENCH-MIDSCENE-CHANGEPLAN.md`）。  
> **范围：** 本文描述「业务验收 Agent」本身；实现细节以代码与 DATA/LAYOUT 为准。  
> **仓位：** `Documents/learn/business-acceptance-agent`（GitHub 远程后挂）。

---

## 1. 产品目标

### 1.1 一句话

构建**独立的业务验收 Agent**：在已进入目标业务系统的前提下，按验收用例操作 Web UI、做断言、产出可追溯报告；并逐步支持从外部测试用例（如 Jira）沉淀为**可编辑的验收资产**，用于**辅助业务需求的测试验证**。

### 1.2 最终目标 vs 阶段性手段

| 最终目标 | 阶段性手段（可后置） |
|----------|----------------------|
| **测试用例自动化验证**（主轴） | 全自动打穿统一登录 / SSO / MFA |
| 可重复跑的 suite/case + 结论与证据 | 公有云多租户调度、混合边云拆分 |
| 从测试管理/Jira 导入并生成用例资产 | 从**需求**自动生成用例 |
| 可公用的 Agent 产品形态 | 一上来就做完备运维平台 |

原则：**主流程优先**（会话就绪 → 执行用例 → 报告）。  
登录自动化是过程难点，**不得阻塞**用例执行与 Agent 主体设计。  
**生成轨可后于执行闭环**（见里程碑）。

### 1.3 产品身份

- **是：** 以 skill + tools + runner + memory（或等价结构）组织的 **Agent 产品**  
- **不是：** 散装 E2E 脚本集、也不是「某个 UI SDK 的演示仓库」  
- **UI 自动化能力（如 Midscene）** 是 **tools/drivers 的实现**，可替换；Agent 对外契约应稳定在「验收任务 / 用例 / 结论」层  
- **叙事约定：** 智能主要在**生成与辅助**；**执行 steps 保持确定性**（不在跑的时候自由规划页面操作）

### 1.4 独立交付

- **独立应用 / 独立仓库实现**，与其它系统解耦部署与演进。  
- 本说明作为新仓的 SPEC / TECH 草稿来源，不假设与其它代码库共用进程或路由。

---

## 2. 背景与已验证结论

### 2.1 技术选型试验（Midscene）

- 使用 **Midscene.js**（视觉驱动 + 自然语言 UI 操作/断言）+ **Playwright** 做过可行性试验。  
- 结论：**方向值得继续**——适合描述「用户在页面上做什么、应看到什么」类验收；  
  不适合单独承担纯逻辑/算法类断言（那类仍用确定性单测或 API 测）。  
- 试验中覆盖过：页面浏览主路径、列表搜索输入、设置类表单输入（不落盘保存）等；  
  发现 `aiInput('')` 清空不可靠，清空步骤宜用确定性 DOM 操作兜底。  
- 模型需支持**视觉定位**的多模态能力；配置与业务系统自身的 LLM 配置相互独立（如 `MIDSCENE_MODEL_*`）。

### 2.2 目标业务系统形态（入口风险）

典型链路：

```
统一登录 → 平台工作台 → 应用列表（多团队多应用）→ 点击进入本团队业务系统
```

| 子步骤 | 对视觉 UI Agent 的挑战 |
|--------|------------------------|
| 打开登录页 | 低 |
| 完成登录（账密 / SSO / MFA / 验证码 / 扫码） | **高～很高** |
| 工作台与权限 | 中 |
| 应用列表定位目标应用 | 中（需固定测试账号 + 按应用名精确点击，忌「第 N 个」） |
| 进入业务后的同域/新 tab/子域/iframe | **中～高**（影响 page 绑定策略） |

**结论：** 入口（尤其鉴权）往往是整条链路最难的一段；  
**不应**把「全自动登录」作为 M1 前提。

### 2.3 人登录 + Agent 从业务系统开始

**可行且推荐作为默认模式：**

1. 人（或后续自动化）完成登录并进入业务系统；  
2. Agent **附着**已有浏览器会话，从当前业务页开始执行用例。  

特殊处理要点：

- 选对业务 tab（URL / 标题规则）；  
- 会话过期时失败可解释（提示重新登录），而非死循环点登录；  
- 不在 M1 默认 skill 中自动填密码、攻破 MFA。

### 2.4 部署形态讨论结论

| 形态 | 含义 | 对本阶段 |
|------|------|----------|
| 纯云（云 Agent + 云浏览器） | CDP 连的是**云端浏览器** | **非 M1 必做** |
| 混合（云控制面 + 边端 Runner） | 云下令，边端 CDP | 本阶段不采用 |
| **本地 CDP 优先** | 本机（或同机构）Chrome 开调试端口，Agent attach | **当前默认路线** |

**决策：**  
先按 **CDP 模式在本地跑通完整验收 Agent**；自动登录、多机调度后置。  
架构上预留 `SessionProvider` 抽象，便于以后换成容器内浏览器池，而不改用例主模型。

---

## 3. 已拍板共识（多轮讨论摘要）

| 项 | 结论 |
|----|------|
| 产品形态 | 本机 **daemon 单权威**；Web 操作台 + CLI **共用同一 HTTP API**（更像产品，而非纯 CLI 工具） |
| 前端 | **Vite + React** |
| 编辑器 | Case/Suite 以 **YAML** 为源码资产，操作台 **Monaco** 编辑 |
| 智能程度 | 需要 LLM；优先服务 **用例生成**；**执行不自由规划** |
| M1 范围切法 | **先执行闭环**，再生成为增强；过渡期可用 MCP 产出内容，**粘贴进系统**再生成/落成 case |
| 执行并发 | **同时只跑 1 个 execute run** |
| 生成编排 | **固定流水线**（非开放 Agent 环） |
| 执行编排 | **固定 playbook**（session_ready → verify_* → report） |
| 探索模式 | **不做**（step 必须写在 YAML 中） |
| Case / Suite | 见 §5 |
| Jira | **先只处理测试用例**；需求导入后置；产品运行时倾向 **直连 REST（方案 B）**，与 IDE 侧 mcp-atlassian **能力同源、进程隔离** |
| 报告 | **自研摘要（run.json 等）+ Midscene 视觉报告**，两者都要 |
| 存储 | **SQLite 为结构化系统真相**（完整产品底座）；大对象走 artifacts；表结构见 `docs/DATA.md` |
| 操作台主界面 | **验收工作台**（左用例清单 / 右最新一轮 / 跑冒烟·全量）；非工程 JSON 控制台 |
| 实现仓 | `Documents/learn/business-acceptance-agent`，远程后挂 |
| 工程形态 | **开仓即严格 pnpm monorepo**（apps + packages）；禁止「先单包以后再拆」 |

---

## 4. 默认工作模式：CDP 附着

### 4.1 人侧约定

1. 使用**独立用户目录**启动带远程调试端口的 Chromium/Chrome（避免与日常浏览器抢锁）；  
2. 在该窗口完成登录，并进入**目标业务系统**页面；  
3. 再启动 Agent daemon / 在 Web 操作台点击「检测会话」或「运行」；  
4. Agent 只负责附着、选页、执行用例与报告；**M1 不负责打穿登录**。

### 4.2 Agent 侧约定

- `browser.attach(cdpUrl)`  
- `browser.select_page`（urlIncludes / titleIncludes 等规则）  
- `browser.status` → 是否 `ready`（已在业务系统）  
- 未 ready：**快速失败 + 明确文案**（请先登录并进入业务系统）  
- 任务结束：默认 **disconnect**，不强制关闭用户浏览器（可配置）

### 4.3 与自动登录的关系

```
SessionProvider =
  cdp_attach          ← M1 唯一实现
  | storage_state     ← 后置
  | auto_login        ← 后置
```

**用例执行层只依赖 `session.ready`，不依赖登录如何获得。**

### 4.4 并发与会话占用

- **Execute：** 全局同时仅 **1** 个 run；新请求在已有 run 进行中时拒绝或排队（M1 建议直接拒绝并提示）。  
- **Generate（含粘贴生成）：** 不占用浏览器，可与空闲期并行；若与 execute 并行，不得争用同一 Midscene/page 绑定（实现上生成轨不触碰 browser tools）。  
- 运行中禁止切换导致会话错乱的操作（实现期细化）。

---

## 5. 用例体系（主资产）

### 5.1 Case 与 Suite

| | **Case（用例）** | **Suite（套件）** |
|--|------------------|-------------------|
| 含义 | **一条**可独立验证的验收场景 | **一组** case 的编排集合 |
| 内容 | 前置条件 + 有序 steps | case 引用列表 + 元数据 + 失败策略 |
| 类比 | 一道题 | 一张试卷 |
| 运行 | 可单 case 调试跑 | 操作台「一键运行」默认跑 suite |

- **Case** 是编辑与生成的主对象（YAML + Monaco）。  
- **Suite** 管批次、顺序、`onCaseFail: continue | stop`。  
- 与 Jira：**1 条 Jira 测试用例 → 1 个 Case**；多条 case 再组成 Suite。

### 5.2 最小 case 模型（示例）

```yaml
id: sample-smoke-001
name: 示例主路径
source:
  type: manual   # 后续: jira_test_case | paste 等
preconditions:
  - session.ready == true
  # 业务数据/权限类前置：M1 仅记录与展示，不自动造数
steps:
  - act: "点击某一主操作入口"
  - input:
      target: "某表单字段的可见标签或描述"
      text: "验收用测试数据"
  - act: "点击提交或保存"
  - assert: "出现成功提示或关键结果区域可见"
  - query:
      name: businessKey
      prompt: "提取页面上的业务单号或关键标识"
      optional: true
```

说明：

- Jira 步骤表中「仅环境/权限/数据、无期望」的行 → 宜进入 `preconditions`，不要硬编成 UI `act`。  
- 有操作 + 期望 → 宜拆成 `act` + `assert`，便于失败定位。  
- 期望为空时 **禁止**模型凭空编造业务期望；应警告并由人在 Monaco 中补全。

### 5.3 Suite 示例

```yaml
id: sprint-smoke
name: 冒烟套件
onCaseFail: continue   # 或 stop；默认值实现期定，建议 continue 便于一次看全
cases:
  - sample-smoke-001
  - another-case-id
```

### 5.4 与需求 / Jira 的关系（分阶段）

| 阶段 | 能力 |
|------|------|
| **执行闭环优先** | 人手写 YAML，或从 **MCP 拉到的测试步骤文本粘贴**进系统 → 生成/整理为 case |
| **生成增强** | 产品内 Jira 链接导入（**仅测试用例**）→ 同结构 case 草稿 → Monaco 修订 → 保存 → 执行 |
| **后置** | 需求/Story 导入生成；写回 Jira 测试结果；与插件（Xray/Zephyr 等）深度对接 |

### 5.5 双轨模型（生成 vs 执行）

| 轨 | 输入 | 输出 | 编排 |
|----|------|------|------|
| **Generate** | 粘贴文本 /（后）Jira 测试用例 | 符合 schema 的 Case YAML 草稿 | **固定流水线** |
| **Execute** | 已保存的 case/suite | pass/fail + evidence | **固定 playbook** |

```
Generate 流水线（示意）:
  ingest（paste | jira）→ normalize → LLM 映射 steps → schema 校验
  → 落草稿 → 人用 Monaco 修改 → 保存为资产

Execute playbook（示意）:
  verify_suite:
    1. session_ready
    2. for case in suite: verify_case
    3. report
```

红线：执行期不根据页面内容临时「发明」未写入 YAML 的步骤（不做探索模式）。

---

## 6. Agent 总体架构

### 6.1 逻辑结构

```
触发面：本机 Web 操作台（Vite+React）· CLI（HTTP 客户端）
                    │
                    ▼
         Daemon（唯一执行权威）
         HTTP API · 任务状态 · 队列
                    │
         Agent Runtime
         skills + tools + runner + memory/data
                    │
    ┌───────────────┼───────────────┐
    ▼               ▼               ▼
 browser tools   ui tools      case / report / source tools
    │               │
    ▼               ▼
 SessionProvider  Midscene 等 driver
 (cdp_attach)
    │
    ▼
本机 Chrome ──CDP── 业务系统页面
```

### 6.2 分层职责

| 层 | 职责 |
|----|------|
| 触发面 | 发起验收/导入、展示状态与结果；入口保持薄；**禁止**前端直连 CDP 或直调大模型完成验收逻辑 |
| Daemon / API | 本机监听（如 `127.0.0.1`）；鉴权后置；长任务返回 id 再查询 |
| Runtime | 任务状态机、超时、单 execute 互斥、失败策略 |
| Skill | 编排：session_ready、verify_case、verify_suite、report；后置 generate_cases、source_ingest |
| Tools | 原子能力；可单测、可注册 |
| Drivers | CDP+Playwright、Midscene（或其它 computer-use）等具体实现 |
| Data | 用例资产、运行记录、会话元数据（**不含密码/Token**） |

### 6.3 Skills（分阶段）

| Skill | 阶段 | 行为 |
|-------|------|------|
| `session_ready` | M1 | attach → select_page → status；失败清晰退出 |
| `verify_case` | M1 | 顺序执行单条 case 的 steps |
| `verify_suite` | M1 | 执行一组 case，汇总 pass/fail |
| `report` | M1 | 写运行摘要，关联视觉回放/HTML 报告路径 |
| `generate_cases` | 生成增强 | 粘贴或 Jira 归一结果 → YAML 草稿 |
| `source_ingest` | 生成增强 | 解析来源（paste / jira_test_case） |

### 6.4 Tools（建议集合）

**Browser**

- `browser.attach` / `list_pages` / `select_page` / `status` / `detach`

**UI（封装视觉自动化 SDK）**

- `ui.act` / `ui.input` / `ui.assert` / `ui.query` / `ui.wait` / `ui.screenshot`  
- 清空输入等：driver 内 DOM 兜底，不把不可靠行为暴露给用例作者

**Case / Report / Source**

- `cases.load_suite` / `cases.load_case` / `cases.save` / `cases.validate`  
- `report.write_run` / `report.summarize`  
- `sources.ingest_paste`；（后）`sources.jira.get_test_case`

### 6.5 架构红线

1. 触发面不堆长业务步骤逻辑；  
2. 用例数据与执行引擎分离；  
3. CDP / Midscene 细节关在 tools/drivers 内；  
4. M1 skill **禁止**默认自动登录、填密码、点「发送验证码」类流程；  
5. 密钥、Cookie、storageState、Jira Token **永不**写入 case 或 run 业务正文；  
6. Case YAML 主字段稳定：更换 UI driver **不要求**业务改写用例主模型；  
7. IDE 中的 **mcp-atlassian 不自动等于** 产品运行时能力；产品内 Source 显式接入（REST 优先）。

### 6.6 进程与 API 形态

```
baa serve     → 启动 daemon + 托管/代理 Web
baa run ...   → HTTP 调用 daemon（不直连 CDP）
```

**已落地 API（路径以 daemon 为准）：**

| 方法 | 路径 | 作用 |
|------|------|------|
| GET | `/api/health` | 健康检查 |
| GET | `/api/session` | 检测 CDP + ready |
| POST | `/api/session/connect` | 一键连接；body `{ launchChrome?: boolean }`（默认可拉起 Chrome） |
| GET | `/api/workbench` | 工作台聚合：session、suite 绑定、cases/groups、latestRun、busy |
| GET/PUT | `/api/settings` | 配置；API Key GET 脱敏（set/hint） |
| GET/POST/PUT/DELETE | `/api/cases` · `/api/cases/:id` | 用例资产；支持 priority/summary/groupKey |
| POST | `/api/cases/generate` | 大白话 → case（LLM，可 fallback 规则） |
| GET | `/api/suites` | 套件列表 |
| POST | `/api/runs` | 启动 suite 或单 case → job/run |
| GET | `/api/runs` · `/api/runs/:id` | 历史与详情（人话摘要字段） |
| GET | `/api/runs/:id/report` | 优先 Midscene HTML，否则 run.json |
| GET | `/api/runs/:id/files/*` | artifacts 安全托管 |
| GET | `/api/jobs/:id` | 任务状态 |

长任务：异步 JobWorker + 轮询（SSE 可后置）。

---

## 7. 配置、数据与安全

### 7.1 配置项（落地）

| 来源 | 项 |
|------|-----|
| settings | `cdp_url`、`business_page`、`on_case_fail_default`、`ui_driver_mode`、`ui_exec_policy` |
| settings | `app_display_name`、`smoke_suite_id`、`full_suite_id` |
| settings | `midscene_base_url` / `midscene_model` / `midscene_model_family` / `midscene_api_key` |
| settings | `generator_base_url` / `generator_model` / `generator_api_key` |
| env 兜底 | `MIDSCENE_MODEL_*` / `BAA_MIDSCENE_*`；`BAA_GENERATOR_*`；`BAA_DATA_DIR` 等 |

- 生成模型与 Midscene 视觉模型 **分离**。  
- `ui_driver_mode` 默认 `midscene`；`noop` 仅调试，不可用于验收。  
- `ui_exec_policy` 未设置时跟随阶段默认（当前 `playwright_first`）；禁止 seed；与 `ui_driver_mode` 正交。 env 兜底 `BAA_UI_EXEC_POLICY`。锁回旧路径：设置里选「全部走 Midscene」。  
- Jira：后置；`baseUrl` + 凭证 env（与 mcp-atlassian 约定可对齐）。  

### 7.2 安全

- 本机操作台默认仅 `127.0.0.1`，不暴露公网；  
- API Key 可存本机 SQLite，**GET 脱敏**；永不写入 case YAML / run 业务正文；  
- 报告截图可能含业务数据：注意本地权限与是否外传模型；  
- 审计在多用户阶段再加强。

### 7.3 存储（产品底座）

**决策：** Local-first **完整产品**使用 **SQLite 作为结构化系统真相**。

| 载体 | 职责 |
|------|------|
| **SQLite** | cases/suites 正文（YAML 源码存 TEXT）、jobs、runs、run_steps、settings 等 |
| **artifacts/** | 截图、Midscene 报告等大对象；库内只存路径 |
| **exports/** | 可选：用户主动导出的 YAML（给 Git）；**不是**运行时第二真相 |

- 业务只经 **Repository**，禁止 skill 裸 SQL / 散落 IO。  
- 禁止 case 正文「文件 + DB」双写。  
- **表结构、状态机、Repo 清单**见 `docs/DATA.md`。

---

## 8. 本机 Web 操作台

### 8.1 为何需要

本地 CDP 模式下，与 Agent 同机的 **Web 操作台**用于：

- 查看会话是否就绪；  
- 管理 case/suite（列表 + Monaco）；  
- 运行与观察状态；  
- 查看历史与报告入口；  
- （增强）粘贴/Jira 生成草稿。  

CLI 与 Web **双触发、单执行栈**。

### 8.2 信息架构（落地）

侧栏：**工作台** · 用例 · 记录 · 会话 · 设置  

| 路由 | 页面 |
|------|------|
| `/` | **工作台**（默认）：左用例分组清单 + 右最新一轮 + 跑冒烟/全量/单 case |
| `/assets` | 用例资产（列表 + 模态编辑 / 粘贴 / AI 生成） |
| `/runs` | 运行记录（人话摘要 + 步骤，非 JSON 墙） |
| `/session` | 会话检测 / 一键连接 |
| `/settings` | 分 tab：CDP · Midscene · 生成模型 · suite 绑定；**各 tab 内保存** |

主路径：

```
打开操作台 → 一键连接 CDP → 进入业务页至 ready → 工作台跑冒烟/全量 → 看右栏结论与报告
```

增强路径：

```
用例页粘贴/大白话 → AI 生成 → 表单修订 → 保存 → 再走主路径
```

### 8.3 UI 原则

- 克制、清楚、任务导向；对标验收工作台，非工程控制台瀑布表单；  
- 空态与失败态说人话（未检测到 CDP、已连接但未进入业务系统、已有 run 进行中等）；  
- 工作台一屏：清单 + 本轮 + 主行动；设置按域分 tab。  

### 8.4 M1 可不做

- 全自动登录向导、云端多租户、在线复杂录制 IDE；  
- 操作台多用户登录鉴权（本机默认可无）；  
- Reason v2 完整 LLM 二次总结（可选增强）。

---

## 9. 报告（两者都要）

### 9.1 产物结构（落地）

```
$DATA_DIR/artifacts/runs/<runId>/
  run.json           # 物化：状态、每 case/step、耗时、错误
  evidence/          # 截图等
  midscene/          # Midscene HTML / 日志 / 截图
```

| 报告 | 职责 |
|------|------|
| 自研摘要 | 业务向结论、失败步骤、Error/Reason v1、证据入口；API 与 DB 为准 |
| Midscene 视觉报告 | 调试「为何点错/看错」的轨迹与截图序列 |

操作台：**先 FailureCard / 记录页摘要，再链到视觉报告**（`/api/runs/:id/report`）。  
**pass/fail 以 runner / DB / run.json 为准**；Midscene 为附件证据。

### 9.2 风险与缓解

| 风险 | 缓解 |
|------|------|
| 双源不一致 | 以 runner 工具返回值为准 |
| 报告路径漂移 | driver 适配层统一收集；`report_midscene_path` |
| 体积膨胀 | 保留策略；套件分级 |
| 敏感信息 | 本机默认；控制是否把截图送云模型 |
| file:// 打开限制 | **daemon 同源托管** `/api/runs/:id/report` 与 `files/*` |

---

## 10. Jira 与 MCP（原则级，细节实现期再深入）

| 问题 | 结论 |
|------|------|
| 开发期能否用 mcp-atlassian？ | **能**，与 vibe coding 一致，用于探字段、取样本 |
| 产品运行时能否「自动复用 IDE 里的 MCP」？ | **不能**；daemon 需显式 Source 接入 |
| 产品内推荐接入 | **方案 B：直连 Jira REST**（thin client）；成本通常低于嵌 MCP 进程 |
| 业务范围 | **先仅测试用例**；需求后置 |
| 过渡期 | MCP 拉步骤文本 → **复制粘贴**进系统生成/整理 case，不阻塞执行闭环 |
| 映射经验（样本级） | 步骤表「步骤 / 期望结果」；前置型步骤进 preconditions；1 Jira 用例 ≈ 1 Case |

字段级映射、插件形态（普通字段 vs Xray/Zephyr 等）——**实现导入能力时再深入**。

---

## 11. 里程碑

| 阶段 | 交付 | 状态 |
|------|------|------|
| **M1 执行闭环** | monorepo；daemon + API；CDP session（含一键连接）；case/suite；verify_case/suite；JobWorker 单 execute；SQLite + artifacts；**Midscene 默认路径**；**工作台 UI**；双报告；表单/粘贴/LLM 生成 | **已落地** |
| **M1.5 / M2 生成增强** | Jira 测试用例导入（REST）；生成流水线稳定；suite 编排 UX；Reason v2 等 | 未做 / 部分可选 |
| **M3** | storageState / 测试账号自动登录；浏览器池；需求导入 | 后置 |

**M1 验收：** 真实/半真实业务页上 **1 条主路径 case**（`ui_driver_mode=midscene`）经工作台或 CLI 跑通并出报告。

---

## 12. 风险清单（实现时记住）

| 风险 | 缓解 |
|------|------|
| 连错浏览器 tab | select_page 规则 + ready 门禁 |
| 人未进入业务系统就开跑 | 快速失败文案 |
| 会话中途过期 | 失败归类、提示重登 |
| 视觉模型非确定性 | 步骤拆细、报告回放、关键清空/稳定步用 DOM 兜底 |
| 多 run 抢浏览器 | **单 execute** 互斥 |
| 应用列表误点 | 用例内写死应用名；固定有权限的测试账号 |
| 新 tab / iframe | page 跟随策略可配置 |
| 模型成本与耗时 | 套件分级；本机手动触发为主 |
| 把产品做成脚本玩具 | 坚持 skill/tools/runner/用例资产分离 |
| 生成胡编期望 | schema 校验 + 空期望不自动编造 + 人工 Monaco |
| 前置条件当 UI 步骤 | 导入/生成规则拆到 preconditions |
| 存储过早耦合 SQL | 已：Data 层 Repo + SQLite；表见 DATA |

---

## 13. 新开 session 建议动作

1. 阅读本文 + `docs/DATA.md` + `docs/LAYOUT.md` + `docs/WORKBENCH-MIDSCENE-CHANGEPLAN.md`（**已落地状态**）。  
2. 从仓根 `pnpm install` → `pnpm build` → `pnpm dev:daemon` + `pnpm dev:web`。  
3. 配置 CDP（工作台/设置一键连接）+ Midscene 模型 + `ui_driver_mode=midscene`。  
4. 用真实业务页 **1 条主路径 case** 验证执行与报告。  
5. 增量能力优先：Reason v2、Jira 导入、suite 编排 UX — **不要**推倒 monorepo / CDP / SQLite 基座。

---

## 14. 共识摘要（给接续同学）

1. **独立业务验收 Agent**；主轴是 **用例自动化验证**。  
2. **默认：人登录 + CDP 附着（可一键起 Chrome）+ Midscene 真执行 + 双报告**。  
3. **自动登录后置**；`SessionProvider` 预留。  
4. **Daemon 产品形态**；Vite+React **工作台** + CLI 共 API。  
5. **执行闭环已落地**；生成（大白话 LLM）已可用；Jira 导入后置。  
6. **生成 = 固定流水线；执行 = 固定 playbook**；不做探索模式。  
7. **Case / Suite**；YAML 为存储源码，Web 以表单为主；**同时仅 1 个 execute**。  
8. **Jira 先仅测试用例**；产品内 REST 接入；与 mcp-atlassian 能力同源、运行时分离。  
9. **Midscene 为 driver 细节**；产品身份是 Agent + 资产，不是脚本集。  
10. **SQLite 为产品数据底座** + artifacts；见 `docs/DATA.md`。  
11. **严格 monorepo**；组合根在 `apps/daemon`；web/cli 仅 HTTP 客户端。见 `docs/LAYOUT.md`。  

---

## 15. 开放题 / 后续

| 主题 | 说明 |
|------|------|
| Reason v2 | 失败截图 + 生成模型二次总结（降级 v1） |
| Jira 测试用例字段映射 | 结合真实 issue/MCP JSON |
| `onCaseFail` 与 step 重试默认 | 产品默认策略打磨 |
| suite 成员在线编排 UX | 工作台/资产侧 |
| SSE 推送 | 替代轮询 |

---

*文档版本：v3 · 与 2026-07-17 仓内实现对齐。*
