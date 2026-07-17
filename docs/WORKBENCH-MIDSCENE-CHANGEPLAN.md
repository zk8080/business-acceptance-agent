# 改动方案：UI 回归工作台 + Midscene 真执行

> **用途：** 新开 session 的实施说明与验收标准（handoff）。  
> **日期：** 2026-07-17  
> **状态：** Phase 1–5 已实施（2026-07-17）；Reason v2 完整 LLM 总结仍为可选增强  

> **关联：** `docs/SPEC.md` · `docs/DATA.md` · `docs/LAYOUT.md`  
> **对标：** 外部验证系统截图（左用例清单 + 右最新一轮 Error/Reason + 跑冒烟/跑全量）

---

## 0. 给接续 Agent 的一句话

把当前「工程控制台」（总览/资产/JSON 运行记录）升级为截图那种 **验收工作台**；**必须接入 Midscene 真跑 UI**，不能以 noop 冒充验收完成。保留 monorepo、CDP 人登录、SQLite、用例生成能力。

---

## 1. 背景与现状（必读）

### 1.1 产品目标（不变）

- 独立业务验收 Agent：人登录 → CDP 附着 → 按用例操作 Web → 断言 → 可追溯报告。  
- 用例资产可编辑（大白话表单 / 粘贴 / LLM 生成）；执行确定性 playbook。  
- 本机 daemon 单权威；Web + CLI 共 API。

### 1.2 已实现（不要推倒）

| 能力 | 位置 |
|------|------|
| pnpm monorepo apps/packages | 仓根 |
| CDP attach / select_page / session ready | `@baa/drivers` `CdpAttachProvider` |
| Case CRUD、YAML、表单/粘贴、规则导入 | schema + core + web AssetsPage |
| LLM 生成用例 + Web 配置生成模型 | `@baa/llm`、settings、`POST /api/cases/generate` |
| JobWorker、单 execute、verify_case/suite | `@baa/core`、`@baa/skills` |
| SQLite runs/run_cases/run_steps | `@baa/data` |
| UI driver **占位** | `NoopUiDriver` / `StubUiDriver` **不是 Midscene** |

### 1.3 明确缺口

1. **未接入 Midscene**（drivers 仅 `playwright-core`；默认 noop 干跑）。  
2. **操作台不像验收工作台**（缺左清单/右本轮/双跑/失败叙事/火花条）。  
3. **无**优先级、分组、历史结果条、可读 Error/Reason 卡片、报告一键打开。

### 1.4 对标截图的产品特征

- 顶栏：项目上下文 + **跑冒烟集** / **跑全量**  
- 左：用例按组（冒烟/布局/…）+ 状态点 + 副标题 + **P0/P1** + **历史火花条**  
- 右：**最新一轮**失败优先；每条 Error + Reason（截图推理文案）+ 耗时 + 报告链接  

---

## 2. 目标与非目标

### 2.1 必须达成

| ID | 目标 |
|----|------|
| G1 | 默认首页 = 工作台（左用例 / 右最新一轮） |
| G2 | 一键跑冒烟 suite / 跑全量 suite |
| G3 | 用例卡片：标题、副标题、状态、优先级、历史条 |
| G4 | 分组展示（group 或 suite 策略，见下） |
| G5 | 失败卡：Error + Reason + 耗时 + 报告入口 |
| G6 | **默认执行路径 = Midscene**（真操作/真断言） |
| G7 | Midscene 报告或截图可打开 |
| K1–K4 | 保留 CDP 人登录、生成用例、SQLite、单 execute |

### 2.2 非目标（本方案不做）

- 云调度、自动打穿公司 SSO/MFA  
- 像素级抄袭对标 UI 皮肤  
- 探索模式（执行期自由规划）  
- 默认可静默 noop 冒充验收通过  

---

## 3. 推荐实施顺序（新 session 按此推进）

```text
Phase 1  MidsceneUiDriver MVP（真跑 1 条 case）
    ↓
Phase 2  Workbench 主界面 + 双跑 + 最新一轮列表
    ↓
Phase 3  报告托管 + FailureCard（Error/Reason v1）
    ↓
Phase 4  priority/group/summary + 火花条
    ↓
Phase 5  Reason v2（截图/模型解释）+ 打磨
```

**单人务必先 Phase 1 再 Phase 2**，避免只有空壳工作台。  
**两人可：** A=Midscene，B=Workbench API/UI，在 Phase 3 汇合。

---

## 4. Phase 1 — Midscene 接入

### 4.1 任务

1. 调研并接入当前可用的 Midscene + Playwright 集成方式（以官方文档为准；包名可能是 `@midscene/web` 等）。  
2. 新增 `MidsceneUiDriver implements UiDriver`：  
   - `act` / `input` / `assert` / `query` / `wait` / `screenshot`  
   - Page 来自 `CdpAttachProvider.getActivePage()`（必须先 session_ready）  
3. `composition.resolveUi()`：  
   - `ui_driver_mode=midscene`（配置齐）→ MidsceneUiDriver  
   - `noop` / `stub` 仅显式调试  
   - **未配置 Midscene 且非显式 noop 时：执行应失败并提示配置，禁止默默成功**  
4. 模型配置（与用例生成 LLM **分离**）：  
   - env：`MIDSCENE_MODEL_*` 或产品约定的 `BAA_MIDSCENE_*`  
   - Web 设置可写 SQLite（同 generator 模式：可配、可脱敏、resolve 时 settings > env）  
5. 跑后报告：写入 `data/artifacts/runs/<runId>/midscene/`，更新 `runs.report_midscene_path`。  
6. 文档：README 写清如何配置与如何验证 1 条真实 case。

### 4.2 涉及路径（预期）

```text
packages/drivers/package.json
packages/drivers/src/ui/midscene-ui-driver.ts
packages/drivers/src/index.ts
packages/drivers/src/session/cdp-attach-provider.ts  # 确保 active page 可用
apps/daemon/src/composition.ts
packages/core/src/execute-pipeline.ts               # 收集报告路径
packages/schema + settings UI                       # midscene 配置项
.env.example
README.md
```

### 4.3 验收

- [ ] 真 Chrome CDP + 业务/测试页上，1 条含 `act`+`assert` 的 case **非 noop** 跑通或真实失败。  
- [ ] 失败时 step 有 error_message；有截图或 midscene 报告路径。  
- [ ] 设置/日志能看出当前 driver=midscene。  

### 4.4 风险

- playwright vs playwright-core、Midscene 版本与 Page 绑定：允许 0.5～1 天 spike。  
- `aiInput('')` 清空不稳：input 路径继续 DOM 兜底（SPEC 已有结论）。  

---

## 5. Phase 2 — 工作台主界面 + 双跑

### 5.1 信息架构

```text
/                    → Workbench（默认）
/cases/:id/edit      → 现有编辑能力（表单/粘贴/LLM）
/settings            → CDP + 生成模型 + Midscene 模型 + suite 绑定
/runs/:id            → 可选深链；主路径不靠 JSON 墙
```

顶栏：

- 应用/项目显示名（settings 可配 `app_display_name`，默认「业务验收」）  
- 会话状态 badge（ready / not ready + 短 reason）  
- **[跑冒烟集] [跑全量]** → `POST /api/runs` 对应 suiteId  

左栏：用例列表（本 phase 可先扁平或按 suite 成员列出）。  
右栏：最新一轮 run 的 case 结果列表（失败优先）。

### 5.2 API

新增（推荐一次聚合）：

**`GET /api/workbench`**

返回至少：

```ts
{
  session: SessionStatus;
  driverMode: string;
  actions: { smokeSuiteId: string | null; fullSuiteId: string | null };
  cases: Array<{
    id, name, summary?, priority?, groupKey?, lastStatus?, history?: string[]
  }>;
  // history 可 Phase 4 再填
  latestRun: null | {
    id, status, startedAt, finishedAt, durationMs?,
    targetLabel?: string, // 冒烟/全量
    stats: { total, passed, failed, skipped };
    cases: Array<{
      caseId, name, status, durationMs?,
      error?: string | null,
      reason?: string | null,
      reportUrl?: string | null
    }>
  }
}
```

**`GET /api/runs/latest?suiteId=`**（可选，workbench 内也可内嵌）

Settings 增加：

- `smoke_suite_id` / `full_suite_id`  
- 或固定 slug：`smoke` / `full`，启动时 seed 两个 suite  

### 5.3 种子数据

- 若不存在，创建 suite `slug=smoke`、`slug=full`。  
- 可将现有 active cases 先挂到 full；smoke 由用户勾选或后续编辑。  

### 5.4 涉及路径

```text
apps/web/src/App.tsx
apps/web/src/pages/WorkbenchPage.tsx          # 新建
apps/web/src/components/...                   # TopBar, CaseList, LatestRun, FailureCard
apps/daemon/src/app.ts                        # workbench 路由
packages/core/src/workbench.ts 或 services    # 聚合查询
packages/data                                 # 如需 seed helpers
```

### 5.5 验收

- [ ] 打开 `/` 即工作台，不是旧总览。  
- [ ] 冒烟/全量按钮触发对应 suite；单 execute 互斥提示保留。  
- [ ] 未 session ready：按钮禁用 + 人话原因。  
- [ ] 右栏展示最新一轮各 case 状态（至少 status + name + error）。  

---

## 6. Phase 3 — 报告 + FailureCard（Reason v1）

### 6.1 任务

1. Daemon 托管 artifacts：例如 `GET /api/runs/:id/files/*` 或 `/artifacts/*`（仅本机）。  
2. FailureCard 字段：  
   - **Error** = 失败 step 的 `error_message` 或 assert 原文  
   - **Reason v1** = 模板生成，例如：  
     `步骤 {n}（{type}）失败：{action/assert 摘要}。详见报告/截图。`  
   - 耗时、报告链接  
3. `execute-pipeline` 在 finalize 时写入可读 `summary_json`（含每 case error/reason）。  
4. 主界面 **禁止** 以整份 JSON 作为默认阅读体验。  

### 6.2 验收

- [ ] 失败 case 卡片同时有 Error、Reason、耗时、可点报告。  
- [ ] Midscene 报告或 evidence 截图能打开。  

---

## 7. Phase 4 — 列表运营字段 + 火花条

### 7.1 迁移 `002_case_meta.sql`（名称可调）

```sql
ALTER TABLE cases ADD COLUMN priority TEXT NOT NULL DEFAULT 'p1';
ALTER TABLE cases ADD COLUMN summary TEXT;
ALTER TABLE cases ADD COLUMN group_key TEXT;
```

约定：

- `priority`: `p0` | `p1` | `p2`  
- `group_key`: 如 `smoke` | `layout` | `theme` | `responsive` | `business` | `other`  
- `summary`: 卡片副标题（一句话意图）  

### 7.2 API / UI

- Case 创建/更新 API 与编辑页支持上述字段。  
- Workbench 左栏按 `group_key` 分组渲染。  
- `history`: 最近 N 次该 case 在 run_cases 中的 status 数组（N=5～8）。  
- 火花条组件：绿=passed，红=failed，灰=skipped/无数据。  

### 7.3 验收

- [ ] 左栏有分组标题与 P 级徽标。  
- [ ] 每条可见最近若干次结果色块。  

---

## 8. Phase 5 — Reason v2 + 打磨

1. 从 Midscene 失败日志/截图生成更接近对标的「根据当前截图…」Reason。  
2. 可选：二次调用生成模型（`resolveLlm`）总结 Reason（控制 token、失败降级 v1）。  
3. 运行中态：当前 running case 高亮。  
4. 空态文案、加载态、driver 模式角标。  

---

## 9. 数据流（执行不变，展示升级）

```text
POST /api/runs { suite }
  → JobWorker
  → session_ready (CDP)
  → MidsceneUiDriver 执行 steps
  → run_cases / run_steps + artifacts + midscene report
  → GET /api/workbench.latestRun 投影为 FailureCard[]
```

生成轨（LLM 大白话）**不阻塞**本方案；编辑入口放到二级即可。

---

## 10. 默认配置策略（重要）

| 项 | 策略 |
|----|------|
| `ui_driver_mode` 默认 | 有 Midscene 配置 → `midscene`；否则 **不要**默认 noop 当验收 |
| noop | 仅 settings 显式选择 + UI 警告「调试模式，结果不可用于验收」 |
| 生成模型 vs Midscene 模型 | 两套配置，互不覆盖 |
| 密钥 | SQLite/settings 可存；GET 脱敏；永不进 case YAML / 公开报告正文 |

---

## 11. 测试计划

| 类型 | 内容 |
|------|------|
| 单测 | page 匹配、form/yaml、generate-case、workbench DTO 纯函数 |
| 集成 | 临时 SQLite + mock UiDriver 跑 suite 聚合 |
| 手工 | 真 Chrome + 真业务预发 1 主路径 case；冒烟 suite 2～3 条 |
| 回归 | 单 execute 409；session 未 ready 失败可解释；disconnect 不关浏览器 |

---

## 12. 验收清单（整体 DoD）

### 产品对标

- [ ] 默认进入工作台（左清单 / 右本轮）  
- [ ] 跑冒烟 / 跑全量  
- [ ] 分组 + 优先级 + 历史条（Phase 4）  
- [ ] 失败 Error + Reason + 报告  
- [ ] 会话未 ready 不可误跑  

### 技术

- [ ] Midscene 为默认真执行路径  
- [ ] CDP 人登录模型保持  
- [ ] 用例 LLM/表单生成仍可用  
- [ ] 单 execute、SQLite、monorepo 边界不破坏  

---

## 13. 工作量粗估（1 名熟悉本仓）

| Phase | 估时 |
|-------|------|
| 1 Midscene MVP | 2～4 天 |
| 2 Workbench + 双跑 | 3～5 天 |
| 3 报告 + FailureCard | 1～2 天 |
| 4 元数据 + 火花条 | 2～3 天 |
| 5 Reason v2 + 打磨 | 2～4 天 |
| **合计** | **约 2～3.5 周** |

---

## 14. 新 session 启动提示词（可复制）

```text
请阅读并实施仓库 docs/WORKBENCH-MIDSCENE-CHANGEPLAN.md。

仓库路径：Documents/learn/business-acceptance-agent
约束：
- 保留 monorepo、CDP 人登录、SQLite、JobWorker 单 execute、用例生成
- 必须接入 Midscene 真执行，禁止用 noop 作为验收默认路径
- 产品主界面做成对标「左用例清单 + 右最新一轮 + 跑冒烟/跑全量」

请从 Phase 1（MidsceneUiDriver MVP）开始，完成后对照该文档验收清单自检，再进入 Phase 2。
```

---

## 15. 关键文件索引（现状）

| 路径 | 说明 |
|------|------|
| `apps/daemon/src/composition.ts` | 组合根、resolveUi |
| `apps/daemon/src/app.ts` | HTTP 路由 |
| `apps/web/src/pages/*` | 当前简陋操作台 |
| `packages/drivers` | CDP + Stub/Noop；**在此加 Midscene** |
| `packages/core/src/execute-pipeline.ts` | 执行与报告落盘 |
| `packages/skills/src/verify-case.ts` | 步骤 playbook |
| `packages/data` | SQLite repos |
| `db/migrations` | 新迁移放这里 |
| `docs/SPEC.md` | 产品基线 |

---

## 16. 决策记录（已拍板，接续勿反转）

1. 要对齐截图类 **工作台体验**，不是继续做工程设置台。  
2. **必须 Midscene**，当前未接入是缺口不是可选优化。  
3. 登录保持 **人 + CDP**，不为仿 UI 改回全自动登录优先。  
4. 用例生成（LLM/大白话）保留，降为二级入口。  
5. 改动以 **Web + Driver + 聚合 API + 少量 case 元数据** 为主，不重写 Agent 内核。  

---

*文档版本：v1 · 供新 session 直接实施。实施过程中若 Midscene 包名/API 与本文假设不一致，以官方文档为准并更新本文件「Phase 1」小节。*
