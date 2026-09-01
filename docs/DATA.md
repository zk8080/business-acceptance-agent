# 业务验收 Agent — 数据模型与 SQLite

> **地位：** 架构专项（存储）。与 `docs/SPEC.md` 配套。  
> **决策：** Local-first 完整产品；**SQLite 为结构化系统真相**；大对象走 artifacts；禁止双写。  
> **状态：** **已落地**（`001`–`005`，含编译来源 YAML 与粘贴原文）；原则冻结，字段可继续迁移演进。

---

## 1. 原则（实现红线）

| # | 原则 |
|---|------|
| 1 | **系统真相在 SQLite**：case/suite 正文、run/job 状态、设置元数据均以库为准。 |
| 2 | **大对象在文件系统**：截图、Midscene HTML、大日志等只存路径指针。 |
| 3 | **YAML 是编辑/交换格式**：库内以 TEXT 存 YAML 源码；导入导出产生文件，**运行时不靠第二套目录真相**。 |
| 4 | **业务只经 Repository**：Skill/HTTP 不写裸 SQL、不散落拼路径。 |
| 5 | **密钥不进 case/run 业务正文**；API Key 可存本机 `settings`（仅本机 daemon），**GET 必须脱敏**（只回 `*_api_key_set` / hint，不回明文）。也可用 env 兜底。 |
| 6 | **Schema 可迁移**：`schema_migrations` 从第一天存在。 |
| 7 | **同时仅 1 个 execute**：用 jobs/runs 状态约束，不只靠内存。手动暂停不改 job 状态（仍是 `running`），只在进程内门闩，步骤之间停车。**用户中止**同样等当前步结束，然后 job/run 改为 `aborted`，后续步骤不再跑。daemon 重启仍 abort 未完成 run。 |

### 1.1 目录布局（与库配合）

```text
$DATA_DIR/                          # 可配置，如 ~/.baa 或项目 data/
  baa.sqlite                        # 主库
  baa.sqlite-wal                    # 若启用 WAL
  artifacts/
    runs/<run_id>/
      summary.md                    # 可选生成物
      evidence/step-xxx.png
      midscene/...                  # 视觉报告目录
  exports/                          # 可选：用户主动导出的 YAML 包（非运行时真相）
  cases/*.yaml                      # 交换副本（可进 git）；运行真相仍是 SQLite
```

`run_id`、路径组件使用稳定 id（见下），避免标题中文/空格进路径。

---

## 2. ID 与时间约定

| 项 | 约定 |
|----|------|
| 主键 | 文本 **ULID** 或 **UUID v7**（可排序）；表内字段名 `id` |
| 业务稳定键 | `cases.slug` / `suites.slug`（如 `order-create-smoke`），**suite 引用 slug 或 id 二选一，建议引用 id，slug 仅展示与导出** |
| 时间 | ISO-8601 UTC 字符串，或 INTEGER Unix ms；**草案统一 `*_at` TEXT ISO-8601 UTC** |
| 软删除 | M1 可用 `deleted_at`；物理删后置 |
| JSON | SQLite `TEXT`，内容为 JSON 数组/对象；应用层校验 |

---

## 3. ER 关系（逻辑）

```text
settings (singleton 行或 key-value)

suites 1──* suite_cases *──1 cases

jobs 1──0..1 runs          # execute job 成功创建后关联 run
runs 1──* run_cases
run_cases 1──* run_steps

cases 可选 source 元数据（jira key 等，生成增强用）
```

生成轨（后置表可先建空或 M1.5 再启用）：

```text
jobs (type=generate) → 产出 draft 可直接写入 cases（status=draft）
```

---

## 4. M1 必建表

### 4.1 `schema_migrations`

| 列 | 类型 | 说明 |
|----|------|------|
| version | TEXT PK | 如 `001_initial` |
| applied_at | TEXT NOT NULL | |

---

### 4.2 `settings`

产品非密钥配置。两种形状二选一，**推荐 key-value 更易演进**：

**推荐：键值表**

| 列 | 类型 | 说明 |
|----|------|------|
| key | TEXT PK | 如 `cdp_url`、`business_url_includes` |
| value | TEXT NOT NULL | JSON 或纯字符串 |
| updated_at | TEXT NOT NULL | |

**预置 / 已用 key（落地）：**

| key | value 示例 | 说明 |
|-----|------------|------|
| `cdp_url` | `http://127.0.0.1:9222` | 一键连接 remap 后可能写回新端口 |
| `business_page` | `{"urlIncludes":["..."],"titleIncludes":[]}` | 选 tab / ready |
| `on_case_fail_default` | `continue` \| `stop` | suite 未写时的默认 |
| `ui_driver_mode` | `midscene` \| `noop` \| `stub` | 默认 midscene；noop 仅调试 |
| `ui_exec_policy` | `playwright_first` \| `midscene_only` \| `""` | 未写入时跟随阶段默认（当前 `playwright_first`）；**不 seed**；与 `ui_driver_mode` 正交 |
| `app_display_name` | `业务验收` | 工作台顶栏 |
| `smoke_suite_id` | suite ULID | 工作台「跑冒烟集」 |
| `full_suite_id` | suite ULID | 工作台「跑全量」 |
| `generator_base_url` / `generator_model` / `generator_api_key` | OpenAI-compatible | 用例生成；GET 脱敏 |
| `midscene_base_url` / `midscene_model` / `midscene_model_family` / `midscene_api_key` | 视觉模型 | 与生成分离；GET 脱敏 |
| `jira_base_url` / `jira_username` / `jira_api_token` | Jira 连接 | Token GET 脱敏；`jira_configured` 为派生字段 |
| `jira_field_*` / `jira_test_issue_type_name` | 字段映射可选覆盖 | 默认 taimei SynapseRT 字段 id |

**公开 GET 派生字段（不落库或计算）：**  
`generator_configured`、`midscene_configured`、`*_api_key_set`、`*_api_key_hint` — 由 resolve(settings + env) 计算，**永不回传明文 key**。

---

### 4.3 `cases`（用例资产 · 运行时真相）

| 列 | 类型 | 约束 | 说明 |
|----|------|------|------|
| id | TEXT | PK | |
| slug | TEXT | UNIQUE NOT NULL | 稳定短名，导出文件名可用 |
| name | TEXT | NOT NULL | 展示名 |
| yaml_body | TEXT | NOT NULL | **完整 YAML 源码**（编辑对象；Web 以表单为主） |
| status | TEXT | NOT NULL | `draft` \| `active` \| `archived` |
| source_type | TEXT | NOT NULL | `manual` \| `paste` \| `jira_test_case` \| … |
| source_ref | TEXT | NULL | 如 Jira key `PROJ-123` |
| source_url | TEXT | NULL | 可选 |
| schema_version | INTEGER | NOT NULL DEFAULT 1 | case 模型版本，便于迁移 steps 语义 |
| checksum | TEXT | NULL | yaml_body 哈希，检测脏写 |
| **priority** | TEXT | NOT NULL DEFAULT `p1` | **`002`：** `p0` \| `p1` \| `p2` |
| **summary** | TEXT | NULL | **`002`：** 卡片副标题 / 一句话意图 |
| **group_key** | TEXT | NULL | **`002`：** 工作台分组（smoke / layout / …） |
| **source_yaml_body** | TEXT | NULL | **`004`：** 来源步骤 YAML（编译指纹用，不是运行真相） |
| **source_plain_text** | TEXT | NULL | **`005`：** 粘贴/大白话原文，供再次「AI 转为规范句」 |
| **source_fingerprint** | TEXT | NULL | **`004`：** 来源 form-JSON 的 sha256 |
| **compiled_from_fingerprint** | TEXT | NULL | **`004`：** 最近一次接受编译时的来源指纹；空=未编译 |
| created_at | TEXT | NOT NULL | |
| updated_at | TEXT | NOT NULL | |
| deleted_at | TEXT | NULL | 软删 |

**索引：** `slug`；`status`；`source_ref`；`updated_at`。  
**`003` 部分唯一索引：** `(source_type, source_ref) WHERE source_ref IS NOT NULL AND deleted_at IS NULL` — 活跃用例按 Jira key 唯一；软删行可多份，复活取最新 `deleted_at`。

**说明：**

- HTTP：读写 `yaml_body` + 元数据列；保存时 **schema 校验通过才 commit**。  
- `yaml_body` 内可仍含 `id`/`name` 字段：约定 **以表列为准**，保存时规范化写回 YAML 头。  
- **两层正文：** `yaml_body` 是执行真相；`source_yaml_body` 是编译用来源步骤。未编译保存时来源=执行；已编译保存不碰来源。  
- `source_plain_text` 是粘贴/大白话原文（不是 YAML）。缺这一列时无法再点「AI 转为规范句」，须重新粘贴保存。  
- 工作台左栏用 `priority` / `summary` / `group_key` + 历史 run 状态火花条。  
- 不强制 version 历史表；需要「修订历史」后置 `case_revisions`。

---

### 4.4 `suites`

| 列 | 类型 | 约束 | 说明 |
|----|------|------|------|
| id | TEXT | PK | |
| slug | TEXT | UNIQUE NOT NULL | |
| name | TEXT | NOT NULL | |
| yaml_body | TEXT | NULL | 可选：整包 YAML；若用关联表则可空 |
| on_case_fail | TEXT | NOT NULL | `continue` \| `stop` |
| status | TEXT | NOT NULL | `active` \| `archived` |
| created_at | TEXT | NOT NULL | |
| updated_at | TEXT | NOT NULL | |
| deleted_at | TEXT | NULL | |

**两种 suite 组成表达（选一种作为实现标准）：**

| 方案 | 做法 | 建议 |
|------|------|------|
| **A. 关联表** | `suite_cases` 存有序列表 | **推荐**：查询、校验引用完整性清晰 |
| B. 仅 YAML | `yaml_body` 内 `cases: [slug…]` | 简单但引用完整性弱 |

草案采用 **A + 可选 yaml_body 导出镜像**（导出时生成，非第二真相）。若嫌冗余：M1 **只保留关联表 + 元数据列**，不存 suite 的 yaml_body。

---

### 4.5 `suite_cases`

| 列 | 类型 | 约束 | 说明 |
|----|------|------|------|
| suite_id | TEXT | NOT NULL FK → suites | |
| case_id | TEXT | NOT NULL FK → cases | |
| position | INTEGER | NOT NULL | 从 0 或 1 起，有序 |
| PRIMARY KEY | (suite_id, case_id) | | 同一 case 不重复进同一 suite（若允许重复则改 surrogate id） |

**索引：** `(suite_id, position)`。

---

### 4.6 `jobs`（异步任务 · 产品队列）

统一承载 execute / generate，便于操作台「任务中心」与互斥。

| 列 | 类型 | 约束 | 说明 |
|----|------|------|------|
| id | TEXT | PK | 对外可称 jobId；execute 常与 run 1:1 |
| type | TEXT | NOT NULL | `execute` \| `generate` |
| status | TEXT | NOT NULL | 见状态机 |
| payload_json | TEXT | NOT NULL | 入参快照 |
| result_json | TEXT | NULL | 短结果/错误摘要 |
| error_code | TEXT | NULL | 如 `SESSION_NOT_READY`、`EXECUTE_BUSY` |
| error_message | TEXT | NULL | 人话 |
| run_id | TEXT | NULL FK → runs | type=execute 且已创建 run 时 |
| created_at | TEXT | NOT NULL | |
| started_at | TEXT | NULL | |
| finished_at | TEXT | NULL | |

**`status` 枚举：**

```text
queued → running → succeeded
                 → failed
                 → aborted   # 进程崩溃恢复、用户取消
                 → rejected  # 如已有 execute 在跑（也可直接 API 不建 job）
```

**`payload_json` 示例：**

```json
// execute
{ "suiteId": "...", "caseId": null, "onCaseFail": "continue" }

// generate（M1.5）
{ "sourceType": "paste", "rawText": "..." }
```

**Execute 互斥（产品规则）：**

- 存在 `type=execute AND status IN ('queued','running')` → 拒绝新的 execute（或 API 层先查再插，事务内保证）。  
- generate 不占浏览器，允许与 execute 并行（payload 勿碰 browser）。

**索引：** `(type, status)`；`created_at`。

---

### 4.7 `runs`（一次执行的权威头）

| 列 | 类型 | 约束 | 说明 |
|----|------|------|------|
| id | TEXT | PK | = runId，artifacts 目录名 |
| job_id | TEXT | UNIQUE FK → jobs | 可逆关联 |
| trigger | TEXT | NOT NULL | `web` \| `cli` \| `api` |
| target_type | TEXT | NOT NULL | `suite` \| `case` |
| target_id | TEXT | NOT NULL | suite 或 case id |
| target_snapshot_json | TEXT | NOT NULL | **运行时冻结**：名称、onCaseFail、case id 列表等，防事后改资产导致历史不可复现 |
| status | TEXT | NOT NULL | `running` \| `passed` \| `failed` \| `aborted` \| `error` |
| on_case_fail | TEXT | NOT NULL | 实际生效策略 |
| session_meta_json | TEXT | NULL | url/title/cdp 脱敏信息 |
| summary_json | TEXT | NULL | 计数：passed/failed/skipped、耗时等 |
| artifacts_path | TEXT | NULL | 相对 DATA_DIR 的根，如 `artifacts/runs/<id>` |
| report_summary_path | TEXT | NULL | 相对路径 |
| report_midscene_path | TEXT | NULL | 相对路径，可空 |
| started_at | TEXT | NOT NULL | |
| finished_at | TEXT | NULL | |
| created_at | TEXT | NOT NULL | |

**索引：** `status`；`started_at`；`target_id`。

**`status` 语义：**

| 值 | 含义 |
|----|------|
| running | 执行中 |
| passed | 全部应跑 case 通过 |
| failed | 至少一 case 失败（含 stop 中断） |
| aborted | 用户取消/进程中断 |
| error | 基础设施错误（会话未就绪、driver 崩溃），区别于业务断言失败 |

---

### 4.8 `run_cases`

| 列 | 类型 | 约束 | 说明 |
|----|------|------|------|
| id | TEXT | PK | |
| run_id | TEXT | NOT NULL FK → runs | |
| case_id | TEXT | NULL | 原资产 id，资产删除后可空 |
| case_slug | TEXT | NOT NULL | 快照 |
| case_name | TEXT | NOT NULL | 快照 |
| case_yaml_snapshot | TEXT | NOT NULL | **整份 YAML 快照**（审计/复现；体积可接受） |
| position | INTEGER | NOT NULL | |
| status | TEXT | NOT NULL | `pending` \| `running` \| `passed` \| `failed` \| `skipped` |
| error_message | TEXT | NULL | |
| started_at | TEXT | NULL | |
| finished_at | TEXT | NULL | |

**索引：** `(run_id, position)`。

**`skipped`：** 因 `onCaseFail=stop` 未跑到的后续 case。

---

### 4.9 `run_steps`

| 列 | 类型 | 约束 | 说明 |
|----|------|------|------|
| id | TEXT | PK | |
| run_case_id | TEXT | NOT NULL FK → run_cases | |
| position | INTEGER | NOT NULL | step 序号 |
| step_type | TEXT | NOT NULL | `act` \| `input` \| `assert` \| `query` \| `wait` \| … |
| step_payload_json | TEXT | NOT NULL | 该步规范化内容（指令、target、text 等） |
| status | TEXT | NOT NULL | `pending` \| `running` \| `passed` \| `failed` \| `skipped` |
| error_message | TEXT | NULL | |
| evidence_path | TEXT | NULL | 相对路径，如截图 |
| duration_ms | INTEGER | NULL | |
| started_at | TEXT | NULL | |
| finished_at | TEXT | NULL | |

**索引：** `(run_case_id, position)`。

操作台「失败落在第几步」直接查此表；`run.json` 可由这些表 **导出/物化** 到 artifacts（便于外传），但 **API 列表与详情以 DB 为准**。

---

## 5. M1.5 / 后置表（可列规划，不阻塞 M1）

### 5.1 `import_records`（可选）

| 列 | 说明 |
|----|------|
| id | |
| source_type | paste / jira_test_case |
| source_ref | |
| raw_payload | 拉取的原始摘要（注意脱敏与体积） |
| produced_case_id | |
| created_at | |

### 5.2 `case_revisions`（可选）

保存每次 Monaco 提交的 yaml_body 历史，用于 diff/回滚。

### 5.3 不建的表（明确不做）

| 不建 | 原因 |
|------|------|
| users / roles | M1 本机单用户 |
| 截图 BLOB 表 | 走 artifacts |
| 任意 KV 塞业务 run | 避免无模式垃圾堆 |

---

## 6. 与 YAML Case 模型的同步规则

Case 文件形态（逻辑）与表：

```yaml
id: order-create-smoke      # ↔ cases.slug（或独立业务 id；推荐 YAML id == slug）
name: 创建订单主路径          # ↔ cases.name
source: ...
preconditions: ...
steps: ...
```

**保存 API 算法（草案）：**

1. 解析 YAML → 校验 JSON Schema（steps 类型等）；  
2. 事务：更新 `name/slug/yaml_body/source_*/updated_at/checksum`；  
3. 若 YAML 内 id 与 slug 策略冲突 → 规范化后写回 `yaml_body`；  
4. commit。

**运行时：**

1. 读 case 行 → 解析 yaml_body → 执行；  
2. 写入 `run_cases.case_yaml_snapshot` = 当时全文。

---

## 7. Repository 接口（产品边界，非 SQL）

```text
SettingsRepo
  get(key) / set(key, value) / getMany(keys)

CaseRepo
  list({ status, q }) / get(id) / getBySlug(slug)
  create(input) / update(id, yaml_body|fields|priority|summary|group_key) / softDelete(id)
  validateYaml(yaml) → { ok, errors }

SuiteRepo
  list / get / create / update
  setCases(suiteId, caseIdsOrdered)
  resolveCases(suiteId) → Case[]

JobRepo
  create / get / list
  findActiveExecute() → Job | null
  transition(id, from, to, fields)  # 乐观条件更新

RunRepo
  createFromJob(...)
  get(id) / list({ limit, status, targetId })
  appendCase / updateCase / appendStep / updateStep
  finalize(runId, status, summary)
```

Skill 与 HTTP handler **只依赖上述接口**。  
SQLite 实现类：`SqliteCaseRepo` 等；测试可 `Memory*Repo`。

---

## 8. 状态机（实现时按此测）

### 8.1 Execute 主路径

```text
API POST /runs
  → 若 findActiveExecute() ≠ null → 409 EXECUTE_BUSY
  → Job(queued, type=execute)
  → worker: Job(running)
  → session_ready? 否 → Job(failed), 可无 Run 或 Run(error)
  → Run(running) + run_cases(pending…)
  → 逐步 run_steps
  → Run(passed|failed|…) + Job(succeeded|failed)
  → artifacts 写盘 + 更新 path 列
```

### 8.2 Daemon 重启

- `jobs.status=running` 或 `runs.status=running` → 标记 `aborted`，error_message 说明进程中断；  
- **不**自动重跑（M1）；避免半截操作业务系统。

---

## 9. `run.json` 物化（可选但建议）

为满足「双报告 / 外传 / 打开目录即懂」：

- DB 为 API 与产品查询真相；  
- finalize 时写 `artifacts/runs/<id>/run.json`（从 run_* 表生成）；  
- 两者冲突时 **以 DB 为准**，物化文件可重建。

---

## 10. Schema 切片与迁移（已落地）

**核心表（`001_initial.sql`）：**

1. `schema_migrations`  
2. `settings`  
3. `cases`  
4. `suites`  
5. `suite_cases`  
6. `jobs`  
7. `runs`  
8. `run_cases`  
9. `run_steps`  

**后续迁移：**

| 文件 | 内容 |
|------|------|
| `db/migrations/002_case_meta.sql` | `cases.priority` / `summary` / `group_key` |
| `db/migrations/003_cases_source_ref_unique.sql` | 活跃 `(source_type, source_ref)` 部分唯一 |
| `db/migrations/004_cases_compile_source.sql` | `source_yaml_body` / `source_fingerprint` / `compiled_from_fingerprint` |
| `db/migrations/005_cases_source_plain_text.sql` | `source_plain_text`（粘贴/大白话原文，供再次「AI 转为规范句」） |

**仍不做：**

- 用户权限表  
- case_revisions / import_records（可再加 migration）  

加载：`@baa/data` 从仓根 `db/migrations/*.sql` 执行。

---

## 11. 已拍板项（实现默认）

| # | 项 | 落地默认 |
|---|-----|----------|
| 1 | PK | **ULID** |
| 2 | suite yaml_body | **不存**主真相，用 `suite_cases` |
| 3 | YAML `id` 与 `cases.slug` | **相同**策略 |
| 4 | `case_yaml_snapshot` | **全文**快照 |
| 5 | WAL 模式 | **开** |
| 6 | 软删 vs 硬删 | **软删** `deleted_at` |
| 7 | API Key 存储 | 本机 settings 可存 + GET 脱敏；env 兜底 |

---

## 12. 与主基线文档的关系

- 主文档（`SPEC.md`）存储原则：**SQLite 底座 + artifacts**；本专项细化表结构。  
- Run/Case **走 Repo+SQLite**；artifacts 只存大对象与路径指针。

---

## 13. 摘要

1. **完整产品：SQLite 是系统真相。**  
2. **9 张核心表** + **`002` case 运营字段**。  
3. **证据文件分离**；**运行快照**保证历史可复现。  
4. **Job 层**表达互斥与异步；**Repo 层**防止垃圾 IO。  
5. Settings 承载 CDP / Midscene / 生成模型 / suite 绑定；密钥 GET 脱敏。  
6. 生成/Jira 增强加字段或小表即可，不必推翻模型。

---

*文档版本：v2 · 与 001/002 迁移及当前 daemon 实现对齐。*
