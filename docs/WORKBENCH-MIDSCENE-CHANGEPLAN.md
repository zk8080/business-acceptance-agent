# 改动方案：UI 回归工作台 + Midscene 真执行

> **用途：** 实施说明、验收标准与落地回看（原 handoff 文档）。  
> **日期：** 2026-07-17  
> **状态：** **Phase 1–5 已落地**（commit `b87e88f` 一带）；Reason v2 完整 LLM 二次总结仍为可选增强  

> **关联：** `docs/SPEC.md` · `docs/DATA.md` · `docs/LAYOUT.md`  
> **对标：** 外部验证系统截图（左用例清单 + 右最新一轮 Error/Reason + 跑冒烟/跑全量）

---

## 0. 给接续 Agent 的一句话

**已完成：** 操作台默认首页为验收工作台；默认执行路径为 Midscene；CDP 一键连接（可拉起 Chrome）；用例元数据 + 火花条；失败 Error/Reason v1 + 报告托管。  
**仍可选：** Reason v2（截图/模型二次总结）、suite 成员在线编辑 UX、更多空态打磨。

---

## 1. 背景与现状（回看）

### 1.1 产品目标（不变）

- 独立业务验收 Agent：人登录 → CDP 附着 → 按用例操作 Web → 断言 → 可追溯报告。  
- 用例资产可编辑（大白话表单 / 粘贴 / LLM 生成）；执行确定性 playbook。  
- 本机 daemon 单权威；Web + CLI 共 API。

### 1.2 已实现（当前仓）

| 能力 | 位置 |
|------|------|
| pnpm monorepo apps/packages | 仓根 |
| CDP attach / select_page / session ready | `@baa/drivers` `CdpAttachProvider` |
| **一键连接**（可选 `launchChromeWithCdp`，9222 被占用可 remap） | `POST /api/session/connect`、`chrome-cdp-launch.ts` |
| Case CRUD、表单/粘贴、LLM 生成 | schema + core + web AssetsPage（模态编辑） |
| LLM 生成模型配置（settings > env） | `@baa/llm`、Settings 分 tab 保存 |
| JobWorker、单 execute、verify_case/suite | `@baa/core`、`@baa/skills` |
| SQLite runs/run_cases/run_steps + case meta | `@baa/data`、`002_case_meta.sql` |
| **MidsceneUiDriver**（默认路径） | `@baa/drivers` `midscene-ui-driver.ts` |
| Noop / Stub | 仅显式 `ui_driver_mode` 调试 |
| 工作台 UI | `WorkbenchPage`：左清单 / 右本轮 / 双跑 / 单 case 跑 |
| 聚合 API | `GET /api/workbench` → `packages/core/workbench.ts` |
| 报告托管 | `GET /api/runs/:id/report`、`/api/runs/:id/files/*` |
| 运行记录人话 | `RunsPage` 摘要 + 步骤文案，非 JSON 墙 |

### 1.3 原缺口 → 状态

| 原缺口 | 状态 |
|--------|------|
| 未接入 Midscene | **已接入**；`ui_driver_mode` 默认 midscene，未配置时执行失败并提示 |
| 操作台不像验收工作台 | **已**（`/` = Workbench） |
| 无优先级 / 分组 / 火花条 / Error·Reason | **已**（Phase 4–5 v1）；Reason v2 可选 |

### 1.4 对标截图的产品特征

- 顶栏：项目上下文 + **跑冒烟集** / **跑全量**  
- 左：用例按组 + 状态点 + 副标题 + **P0/P1** + **历史火花条** + 单条运行  
- 右：**最新一轮**失败优先；Error + Reason + 耗时 + 报告链接  
- 会话：一键连接 / 检测 + ready badge  

---

## 2. 目标与非目标

### 2.1 必须达成（对照 DoD）

| ID | 目标 | 状态 |
|----|------|------|
| G1 | 默认首页 = 工作台 | ✅ |
| G2 | 一键跑冒烟 / 全量 suite | ✅（settings 绑定 suite） |
| G3 | 用例卡片：标题、副标题、状态、优先级、历史条 | ✅ |
| G4 | 分组展示 | ✅ `group_key` |
| G5 | 失败卡：Error + Reason + 耗时 + 报告 | ✅ Reason v1 模板 |
| G6 | 默认执行路径 = Midscene | ✅ |
| G7 | Midscene 报告或截图可打开 | ✅ daemon 托管 |
| K1–K4 | CDP 人登录、生成用例、SQLite、单 execute | ✅ |

### 2.2 非目标（仍不做）

- 云调度、自动打穿公司 SSO/MFA  
- 像素级抄袭对标 UI 皮肤  
- 探索模式（执行期自由规划）  
- 默认可静默 noop 冒充验收通过  

---

## 3. 实施顺序（历史）

```text
Phase 1  MidsceneUiDriver MVP     ✅
Phase 2  Workbench + 双跑         ✅
Phase 3  报告托管 + FailureCard   ✅
Phase 4  priority/group/summary + 火花条  ✅
Phase 5  打磨（Reason v1、运行中态、设置 tab、一键 CDP）✅
         Reason v2 完整 LLM 总结 — 可选后续
```

---

## 4. Phase 1 — Midscene 接入（已落地）

### 4.1 要点

- `MidsceneUiDriver implements UiDriver`：act / input / assert / query / wait / screenshot  
- Page 来自 `CdpAttachProvider.getActivePage()`（须 session_ready）  
- `composition.resolveUi()`：  
  - `ui_driver_mode=midscene`（默认）→ 需模型配置齐，否则执行失败提示  
  - `noop` / `stub` 仅显式调试  
- 模型配置与生成 LLM **分离**：settings `midscene_*` 优先，env `MIDSCENE_MODEL_*` / `BAA_MIDSCENE_*` 兜底  
- 报告：`data/artifacts/runs/<runId>/midscene/`，`runs.report_midscene_path`  

### 4.2 涉及路径

```text
packages/drivers/src/ui/midscene-ui-driver.ts
packages/drivers/src/ui/midscene-config.ts
packages/drivers/src/session/chrome-cdp-launch.ts
apps/daemon/src/composition.ts
packages/core/src/execute-pipeline.ts
.env.example · README.md
```

### 4.3 验收

- [x] 真 Chrome CDP 上 case 非 noop 跑通或真实失败  
- [x] 失败 step 有 error_message；截图 / midscene 报告路径  
- [x] 日志可见 `ui driver=midscene`  

### 4.4 风险备忘

- playwright / Midscene 版本与 Page 绑定：以官方为准  
- `aiInput('')` 清空不稳：input 路径 DOM 兜底  
- **仅 `midscene_configured` 不够**：须 `ui_driver_mode=midscene` 才走真 driver 并产出 HTML 报告  
- CDP 9222 被非 DevTools 进程占用：一键连接会 probe 并 remap 端口，写回 `cdp_url`  

---

## 5. Phase 2 — 工作台主界面 + 双跑（已落地）

### 5.1 信息架构（当前）

```text
/              → Workbench（默认）
/assets        → 用例资产（列表 + 模态编辑 / AI 生成）
/runs          → 运行记录（人话摘要）
/session       → 会话检测（原总览）
/settings      → 分 tab：CDP / Midscene / 生成模型 / suite 绑定；各 tab 内保存
```

顶栏工作台：

- `app_display_name`（默认「业务验收」）  
- 会话 badge（connected / ready + reason）  
- **一键连接** / **跑冒烟集** / **跑全量**  
- 左栏：按 `group_key` 分组 + 单 case 运行  
- 右栏：最新一轮（失败优先）  

### 5.2 API

**`GET /api/workbench`** — 聚合会话、driver、suite 绑定、cases/groups、latestRun、busy  

**`POST /api/session/connect`** — body `{ launchChrome?: boolean }`（默认 true）  

Settings：`smoke_suite_id` / `full_suite_id` / `app_display_name`  

### 5.3 验收

- [x] `/` 即工作台  
- [x] 冒烟/全量触发对应 suite；单 execute 互斥  
- [x] 未 ready：按钮禁用 + 人话原因  
- [x] 右栏 case 状态 + error/reason  

---

## 6. Phase 3 — 报告 + FailureCard（已落地）

- `GET /api/runs/:id/report`：优先 Midscene HTML，否则 run.json  
- `GET /api/runs/:id/files/*`：artifacts 安全托管（防 path traversal）  
- FailureCard：Error = 失败 step `error_message`；Reason v1 = 模板步骤摘要  
- `execute-pipeline` finalize 写 `summary_json`（含 per-case error/reason）  
- 主界面与 Runs 页不以整份 JSON 为默认阅读体验  

验收：

- [x] 失败卡 Error / Reason / 耗时 / 报告链接  
- [x] Midscene 报告或 evidence 可打开  

---

## 7. Phase 4 — 列表运营字段 + 火花条（已落地）

迁移 `db/migrations/002_case_meta.sql`：

```sql
ALTER TABLE cases ADD COLUMN priority TEXT NOT NULL DEFAULT 'p1';
ALTER TABLE cases ADD COLUMN summary TEXT;
ALTER TABLE cases ADD COLUMN group_key TEXT;
```

- `priority`: `p0` | `p1` | `p2`  
- `group_key`: smoke / layout / theme / responsive / business / other …  
- `history`: 最近若干次 run_cases status → 火花条  

验收：

- [x] 左栏分组 + P 级徽标  
- [x] 历史色块  

---

## 8. Phase 5 — 打磨与可选 Reason v2

**已做：** 运行中 case 高亮、driver 角标、设置分 tab 保存、按钮尺度统一、用例模态编辑、一键 CDP（含端口 remap）、避免 poll 抢焦点（`bringToFront` 策略）、Runs 人话摘要。  

**可选后续：**

1. Midscene 失败截图 → 生成模型二次总结 Reason（失败降级 v1）  
2. suite 成员在线编排 UX 增强  
3. SSE 推送代替轮询  

---

## 9. 数据流（当前）

```text
POST /api/session/connect { launchChrome }
  → 可选 launchChromeWithCdp → attach → select_page

POST /api/runs { targetType, targetId }
  → JobWorker
  → session_ready (CDP)
  → MidsceneUiDriver 执行 steps
  → run_cases / run_steps + artifacts + midscene report
  → GET /api/workbench.latestRun 投影为 FailureCard[]
```

---

## 10. 默认配置策略

| 项 | 策略 |
|----|------|
| `ui_driver_mode` 默认 | `midscene`；未配模型则执行失败提示，不静默 noop |
| noop | 仅 settings 显式选择 + UI 警告「调试模式，不可用于验收」 |
| 生成模型 vs Midscene 模型 | 两套配置，互不覆盖 |
| 密钥 | SQLite 可存；GET 脱敏（`*_api_key_set` / hint）；永不进 case YAML / 公开报告正文 |

---

## 11. 测试计划

| 类型 | 内容 |
|------|------|
| 单测 | page 匹配、form/yaml、generate-case、workbench DTO、artifact 路径、midscene-config |
| 集成 | 临时 SQLite + mock UiDriver |
| 手工 | 真 Chrome + 业务页 1 case；冒烟 suite；一键连接 remap |
| 回归 | 单 execute 409；session 未 ready；disconnect 不关浏览器 |

---

## 12. 验收清单（DoD）

### 产品对标

- [x] 默认进入工作台（左清单 / 右本轮）  
- [x] 跑冒烟 / 跑全量  
- [x] 分组 + 优先级 + 历史条  
- [x] 失败 Error + Reason + 报告  
- [x] 会话未 ready 不可误跑  

### 技术

- [x] Midscene 为默认真执行路径  
- [x] CDP 人登录模型保持（+ 一键拉起）  
- [x] 用例 LLM/表单生成仍可用  
- [x] 单 execute、SQLite、monorepo 边界不破坏  

---

## 13. 工作量粗估（历史参考）

| Phase | 估时 | 实际 |
|-------|------|------|
| 1–5 | 约 2～3.5 周 | 已在同一演进周期内完成主路径 |

---

## 14. 新 session 启动提示词（维护用）

```text
请阅读 docs/WORKBENCH-MIDSCENE-CHANGEPLAN.md（状态：Phase 1–5 已落地）。
当前主路径：工作台 + Midscene + GET /api/workbench + 一键 CDP。
可选增强：Reason v2 LLM 总结、suite 编排 UX。
约束：保留 monorepo、CDP 人登录、SQLite、单 execute；禁止用 noop 当验收默认。
```

---

## 15. 关键文件索引（落地后）

| 路径 | 说明 |
|------|------|
| `apps/daemon/src/composition.ts` | 组合根、resolveUi、launch 注入 |
| `apps/daemon/src/app.ts` | HTTP 路由含 workbench / connect |
| `apps/daemon/src/artifact-routes.ts` | 报告与 files 托管 |
| `apps/web/src/pages/WorkbenchPage.tsx` | 验收工作台 |
| `apps/web/src/pages/SettingsPage.tsx` | 分 tab 设置 |
| `apps/web/src/pages/AssetsPage.tsx` | 用例列表 + 模态编辑 |
| `apps/web/src/pages/RunsPage.tsx` | 人话运行记录 |
| `packages/drivers/src/ui/midscene-ui-driver.ts` | 真 UI 执行 |
| `packages/drivers/src/session/chrome-cdp-launch.ts` | 一键 Chrome CDP |
| `packages/core/src/workbench.ts` | 工作台聚合 |
| `packages/core/src/execute-pipeline.ts` | 执行与报告落盘 |
| `packages/llm` | 生成模型 OpenAI-compatible |
| `db/migrations/002_case_meta.sql` | priority / summary / group_key |
| `docs/SPEC.md` · `DATA.md` · `LAYOUT.md` | 基线文档 |

---

## 16. 决策记录（已拍板，勿反转）

1. 对齐截图类 **工作台体验**，不是工程设置台瀑布。  
2. **必须 Midscene** 作为验收默认路径。  
3. 登录保持 **人 + CDP**（可一键起浏览器，不代填密码）。  
4. 用例生成保留，为二级入口。  
5. 改动以 Web + Driver + 聚合 API + case 元数据为主，不重写 Agent 内核。  

---

*文档版本：v2 · 与 2026-07-17 实现同步；后续增量改状态表与文件索引即可。*
