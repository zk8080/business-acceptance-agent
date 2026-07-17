# 设计文档：Jira 测试用例导入（Phase 1）

| 项 | 内容 |
|----|------|
| **文档** | Jira Test Case Import — Phase 1 |
| **作者** | （待填） |
| **日期** | 2026-07-17 |
| **状态** | Ready for implementation（write→review 共识） |
| **关联** | `docs/SPEC.md` §5.4 / §10；`docs/DATA.md`；M1.5 生成增强 |
| **仓** | `business-acceptance-agent` |

---

## Overview

业务验收 Agent 已具备执行闭环与「粘贴 / LLM 生成」用例资产能力，但产品内尚不能从 Jira 一键拉取测试用例。Phase 1 在 **daemon 内直连 Jira REST（方案 B）**，支持用户粘贴多个 issue key（或 browse URL），按 key 拉取 **SynapseRT/TestRay** 步骤与元数据，**直接结构化映射**为本地 Case（YAML + SQLite），默认按 `source_ref`（Jira key）**更新既有用例**（不重复创建）。批量导入 **直接落库保存**（不经表单预览）。

本阶段**不**做 JQL、套件树批量导入、写回 Jira 结果、Xray，也**不**走 execute 的 `JobWorker` 队列；多 key 在 HTTP 请求内处理（auth 探测串行 + 池并发 2），受 **wall-clock 预算**约束，返回 per-key 结果。

---

## Background & Motivation

### 当前状态

| 能力 | 状态 | 关键代码 |
|------|------|----------|
| Case 资产（YAML + SQLite） | 已落地 | `packages/data/src/sqlite/case-repo.ts`，`docs/DATA.md` |
| `source_type` / `source_ref` / `source_url` 列 | 已有列与类型 | `jira_test_case` 已在 schema enum |
| 粘贴规则导入 | 已落地 | `importPlainTestCase`（`packages/schema/src/plain-case.ts`） |
| LLM 生成 | 已落地 | `POST /api/cases/generate`，`generateCaseFromPlain` |
| 设置脱敏模式 | 已落地（生成/Midscene） | `getSettingsPublic` / `UpdateSettings` |
| `jira_configured` | **仅占位** | `services.ts`：`all.jira_configured === "true"`，无真实 resolve |
| CaseRepo 按 source 查询 | **缺失** | 仅有 `get` / `getBySlug` / `list`；`update` 拒绝 `deletedAt` 行 |
| 产品内 Jira REST | **未做** | `.env.example` 仅 stub `JIRA_*` |

### 痛点

1. 过渡期依赖 mcp-atlassian 拉步骤再粘贴，链路长、易丢字段、无法 re-import 刷新。
2. 公司 Jira（`jira.taimei.com`）测试步骤在 **SynapseRT 插件字段**中，**不在 description**，粘贴 description 经常为空或无结构。
3. 重复导入会造出多条同 key 用例；需要明确的 upsert 语义。
4. 软删后再导入若新建 ULID，会丢失 suite 引用与历史关联；必须 **复活** 同 `source_ref` 行。

### 现场插件事实（mcp-atlassian 探查结论）

| 项 | 值 |
|----|-----|
| Issue type 名 | **测试用例** |
| 测试管理插件 | **SynapseRT / TestRay（go2group）** |
| 步骤字段类型 | `com.go2group.jira.plugin.synapse:testcaseField` |
| 步骤 REST | `GET /rest/synapse/latest/public/testCase/{testCaseIssueKey}/steps` |
| 步骤响应元素 | `{ ID, tcId, step, expectedResult, sequenceNumber }` |
| 用例等级 | `customfield_12851` → P0/P1/P2 |
| 测试用例集 | `customfield_12746` → suite path 字符串，如 `AI生成/EIMAGE-40291` |
| 前提 | `customfield_12859` |
| Browse | `https://jira.taimei.com/browse/{KEY}`（base 来自配置） |
| 样本 key | `EIMAGE-40842` 等 |
| 校验状态 | 路径与 field id 经 mcp 探查；实现以 **fixtures 回归**为准（见 § Response shape） |

> **注意：** customfield ID 可能随 Jira 实例不同；实现上支持 settings 可选覆盖，**Phase 1 UI 不暴露字段映射**（仅 advanced keys / 默认 taimei）。

---

## Goals & Non-Goals

### Goals（Phase 1）

1. **多 key 导入入口**：粘贴 keys 或 browse URL 列表；解析出 `PROJ-123` 集合（上限 20）。
2. **直连 REST thin client**（daemon 内）：issue 元数据 + SynapseRT steps；**不**嵌入 mcp-atlassian。
3. **结构化优先映射**：`step` → action，`expectedResult` → expected；**默认不调用 LLM**。
4. **Upsert**：`(source_type=jira_test_case, source_ref=KEY)` 在活跃行唯一；`onExists` 默认 `update`；软删行 **复活**。
5. **设置与密钥**：与 generator/midscene 同模式（settings 存储 + env 兜底，GET 脱敏，`jira_configured` 派生）。
6. **HTTP API + Web UI**：Assets 页多 key 导入；**批量直接落库**；返回每 key 成功/失败明细。
7. **SQLite 唯一约束** + `getBySourceRef`（含 includeDeleted）+ `restore`。
8. 遵守 SPEC 红线：1 Jira 用例 → 1 Case；空期望不编造；密钥不进 case/run 正文。
9. 落库前 **始终 `parseCaseYaml` 校验**（与 createCase/updateCase 同路径）。

### Non-Goals（明确不做）

| 项 | 说明 |
|----|------|
| JQL 批量导入 | Phase 2+ |
| 套件树 / 用例集 UI 浏览导入 | Phase 2+（`customfield_12746` 仅作 `group_key`/summary 提示） |
| 写回 Jira 测试结果 | 后置 |
| Xray / Zephyr 专用适配 | 不做；本阶段仅 SynapseRT |
| 需求 / Story → 用例生成 | 后置 |
| 通过 JobWorker 异步 import job | Phase 1 同步（请求内）；大 JQL job 系统后置 |
| 探索模式 / 执行期发明步骤 | 禁止 |
| 前端直连 Jira | 禁止（仅 daemon） |
| 单 key「仅填入表单不保存」 | 后置；Phase 1 批量 = 直接保存 |
| Settings 字段映射可视化 UI | 后置；Phase 1 默认 field id + 可选 settings key |

---

## Proposed Design

### 架构总览

```mermaid
flowchart TB
  subgraph Trigger["触发面"]
    Web["apps/web AssetsPage\n多 key 输入 → 直接落库"]
    CLI["apps/cli 可选后置"]
  end

  subgraph Daemon["apps/daemon"]
    HTTP["POST /api/cases/import/jira"]
    Svc["@baa/core AppServices\nimportJiraCases()"]
  end

  subgraph Domain["领域包"]
    Src["@baa/sources\nJira REST + normalize → YAML"]
    Schema["@baa/schema\nparseCaseYaml / form helpers"]
    Ports["@baa/ports CaseRepo\ngetBySourceRef / restore"]
    Data["@baa/data SqliteCaseRepo"]
  end

  subgraph External["外部"]
    Jira["Jira Server/DC\n/rest/api/2/issue\n/rest/synapse/.../steps"]
  end

  Web --> HTTP
  CLI -.-> HTTP
  HTTP --> Svc
  Svc --> Src
  Src --> Jira
  Src --> Schema
  Svc --> Schema
  Svc --> Ports
  Ports --> Data
```

**分层定案（唯一路径）：**

| 层 | 职责 |
|----|------|
| `@baa/sources` | `resolveJiraConfig`、`JiraRestClient`、`parseJiraKeys`、`normalizeJiraIssue → CaseForm + meta`、`toImportYaml`（form→YAML+source） |
| `@baa/schema` | 导出共享 `isEmptyExpected` / `looksLikePrecondition`；`parseCaseYaml` / `formToCaseYaml` |
| `@baa/core` | **唯一编排**：auth 探测、批量并发、budget、`importJiraCases` upsert（校验 + CaseRepo）、settings |
| `@baa/skills` | **Phase 1 不新增** import skill（避免双轨）；粘贴 generate 仍在 skills |
| `apps/daemon` | 路由 + composition 注入 `resolveJira` |

### 包放置：新建 `@baa/sources`

| 方案 | 评价 |
|------|------|
| **A. `@baa/sources`（定案）** | IO + normalize 单测友好；对齐 SPEC `sources.jira.*` |
| B. 塞进 `@baa/tools` | tools 仅 browser/ui；否决 |
| C. 塞进 `@baa/skills` | Phase 1 不采用；避免 core/skills 双编排 |
| D. 塞进 `@baa/core` | fetch 难单测；否决 |

```text
packages/sources/                 # @baa/sources
  package.json                    # deps: @baa/schema
  src/
    index.ts
    jira/
      config.ts
      client.ts
      types.ts
      normalize.ts
      parse-keys.ts
      errors.ts
      field-unwrap.ts             # option/ADF → string
      fixtures/                   # mcp 捕获样本 JSON（回归）
        issue-eimage-sample.json
        steps-eimage-sample.json
```

**依赖：**

| 包 | 新增依赖 |
|----|----------|
| `@baa/sources` | `@baa/schema` |
| `@baa/core` | `@baa/sources` |
| `@baa/skills` | **不加** sources（Phase 1） |
| `apps/daemon` | 经 core 间接使用；composition 调 `createJiraRestClient` |

### 端到端序列

```mermaid
sequenceDiagram
  participant U as Web Assets
  participant D as daemon HTTP
  participant S as AppServices
  participant J as JiraRestClient
  participant R as CaseRepo

  U->>D: POST /api/cases/import/jira
  D->>S: importJiraCases(req)
  alt not jira_configured
    S-->>U: 400 JIRA_NOT_CONFIGURED
  end
  S->>J: authProbe (getIssue firstKey 或 /myself)
  alt 401/403
    S-->>U: 400 JIRA_AUTH_FAILED（整批不跑）
  end
  loop keys pool concurrency=2 until budget
    S->>J: getIssue + getTestCaseSteps
    S->>S: normalize + formToCaseYaml + parseCaseYaml
    alt no executable steps
      S-->>S: item failed JIRA_STEPS_EMPTY
    else
      S->>R: getBySourceRef active then deleted
      alt active exists
        S->>R: update via validated path
      else soft-deleted exists
        S->>R: restore + update
      else
        S->>R: create via validated path
      end
    end
  end
  Note over S: 每 key 独立 commit；不回滚已成功项
  S-->>U: 200 { results, summary }
```

### 运行时并发与超时（定案）

| 参数 | Phase 1 值 | 说明 |
|------|------------|------|
| `maxKeys` | **20** | 超过 → `VALIDATION_FAILED` |
| `JIRA_IMPORT_CONCURRENCY` | **2** | auth 探测成功后启用 |
| 单次 HTTP `timeoutMs` | **30s** | 写入 `JiraConfig` |
| **请求 wall-clock `maxDurationMs`** | **90s** | 超时后未开始的 key → `error.code=JIRA_IMPORT_CANCELLED`；进行中的 fetch 用 `AbortSignal` 取消 |
| 提交语义 | **每 key 独立事务** | 成功即落库；中止/超时 **不回滚** 已成功 key |
| 客户端断开 | 同 budget：尽量 abort in-flight；已 commit 保留 | |

**Auth 策略（定案）：**

1. 解析 keys 后，若列表非空：对 **第一个 key** **串行** `getIssue`（或 `GET /rest/api/2/myself`，优先 myself 更轻；若 myself 不可用则 first key）。
2. 401/403 → **整批失败**，HTTP **400**，`code=JIRA_AUTH_FAILED`，`results` 可空或全部同错。
3. 探测成功后才启动 concurrency pool。
4. 池中若再出现 401/403（极少）：**fail-remaining** 未完成 keys 为 `JIRA_AUTH_FAILED`，已成功 key **保留**。

**为何多 key 而非单 key MVP：** 产品已约定多 key 列表；同步 + 20 key 上限 + 90s 预算足以覆盖常见「粘贴一组验收用例」；单 key 无法消除 re-import 批量刷新场景，且复杂度差主要在 pool/budget（一次做完）。

---

## Settings keys + 公开 API

### 存储 keys（`settings` 表）

| key | 说明 | 明文 GET？ |
|-----|------|------------|
| `jira_base_url` | 如 `https://jira.taimei.com` | 是 |
| `jira_username` | 用户名/邮箱 | 是 |
| `jira_api_token` | API Token / 密码 | **否** |
| `jira_field_priority` | 默认 `customfield_12851` | 是 |
| `jira_field_suite` | 默认 `customfield_12746` | 是 |
| `jira_field_precondition` | 默认 `customfield_12859` | 是 |
| `jira_test_issue_type_name` | 默认 `测试用例` | 是 |

**删除**占位逻辑 `jira_configured === "true"` 字面写入；改为 **派生字段**。

> 命名：`jira_api_token`（非 `*_api_key`）— **有意**贴近 Jira 术语与 `.env.example` 的 `JIRA_API_TOKEN`；脱敏字段仍用 `jira_api_token_set` / `jira_api_token_hint`。

### Env 优先级（对齐 generator 风格）

| 用途 | 优先 → 次选 |
|------|----------------|
| Base URL | settings `jira_base_url` → `BAA_JIRA_URL` → `JIRA_URL` |
| Username | settings `jira_username` → `BAA_JIRA_USERNAME` → `JIRA_USERNAME` |
| Token | settings `jira_api_token` → `BAA_JIRA_API_TOKEN` → `JIRA_API_TOKEN` |

三者齐全（非空）→ `jira_configured === true`。

### Resolve

```ts
// packages/sources/src/jira/config.ts
export interface JiraConfig {
  baseUrl: string;      // no trailing slash
  username: string;
  apiToken: string;
  timeoutMs: number;    // default 30_000
  source: "settings" | "env" | "mixed";
  fields: {
    priority: string;
    suite: string;
    precondition: string;
  };
  testIssueTypeName: string;
  /** REST path prefix for issues; Phase 1 fixed */
  apiIssuePathPrefix: "/rest/api/2"; // 不自动探测 v3
  synapseStepsPath: (key: string) => string;
}

export function resolveJiraConfig(stored: {
  baseUrl?: string | null;
  username?: string | null;
  apiToken?: string | null;
  fieldPriority?: string | null;
  fieldSuite?: string | null;
  fieldPrecondition?: string | null;
  testIssueTypeName?: string | null;
}): JiraConfig | null;
```

默认 field id / issue type 名写在 config 常量中；stored 非空则覆盖。

### GET `/api/settings` 增量

```ts
{
  jira_configured: boolean;           // settings|env 派生
  jira_base_url: string | null;       // settings 或 env 解析后展示
  jira_username: string | null;
  jira_api_token_set: boolean;        // stored token OR env token（对齐 midscene_api_key_set）
  jira_api_token_hint: string | null; // 仅对 stored token 做 ****xxxx；纯 env 时可 null 但 set=true
  jira_source: "settings" | "env" | "mixed" | null;
  jira_field_priority: string | null; // 回显生效值或默认
  jira_field_suite: string | null;
  jira_field_precondition: string | null;
  jira_test_issue_type_name: string | null;
}
```

### PUT `/api/settings` 增量

```ts
{
  jira_base_url?: string;
  jira_username?: string;
  jira_api_token?: string;            // 非空才写入；空 = 不改
  clear_jira_api_token?: boolean;
  jira_field_priority?: string;
  jira_field_suite?: string;
  jira_field_precondition?: string;
  jira_test_issue_type_name?: string;
}
```

**`updateSettings` 的 `hasAny` 必须包含上述全部 jira 字段**，否则仅改 Jira 会 400「No settings fields to update」。

### AppContext / composition（定案）

```ts
// packages/core/src/services.ts — AppContext 增量
export interface AppContext {
  // ...existing...
  /**
   * Resolve Jira REST client from latest settings + env.
   * Returns null when not configured (service maps to JIRA_NOT_CONFIGURED).
   */
  resolveJira: () => Promise<JiraRestClient | null>;
  /** Optional: expose config for browse URL / field map without second resolve */
  resolveJiraConfig?: () => Promise<JiraConfig | null>;
}
```

```ts
// apps/daemon/src/composition.ts
const resolveJiraConfigFn = async () =>
  resolveJiraConfig({
    baseUrl: await repos.settings.get("jira_base_url"),
    username: await repos.settings.get("jira_username"),
    apiToken: await repos.settings.get("jira_api_token"),
    fieldPriority: await repos.settings.get("jira_field_priority"),
    fieldSuite: await repos.settings.get("jira_field_suite"),
    fieldPrecondition: await repos.settings.get("jira_field_precondition"),
    testIssueTypeName: await repos.settings.get("jira_test_issue_type_name"),
  });

const resolveJira = async () => {
  const cfg = await resolveJiraConfigFn();
  if (!cfg) return null;
  return createJiraRestClient(cfg);
};

// createAppServices({ ..., resolveJira, resolveJiraConfig: resolveJiraConfigFn })
```

`importJiraCases` 开头：

```ts
const client = await ctx.resolveJira();
const cfg = ctx.resolveJiraConfig
  ? await ctx.resolveJiraConfig()
  : null;
if (!client || !cfg) {
  throw new DomainError(ErrorCode.JIRA_NOT_CONFIGURED, "…", 400);
}
```

---

## REST client interfaces

```ts
// packages/sources/src/jira/types.ts

export interface JiraIssue {
  key: string;
  id: string;
  fields: JiraIssueFields;
}

/** Avoid index signature fighting required props — use intersection */
export type JiraIssueFields = {
  summary: string;
  issuetype: { name: string; id?: string };
  description?: unknown; // string | ADF | null
} & Record<string, unknown>;

/** Prefer reading customs via helper, not fields[id] casts scattered */
// getCustomField(issue: JiraIssue, fieldId: string): unknown

/** SynapseRT public steps API item (docs + mcp) */
export interface SynapseTestStep {
  ID?: number | string;
  tcId?: number | string;
  step?: string;
  expectedResult?: string | null;
  sequenceNumber?: number;
}

export interface JiraRestClient {
  /** GET /rest/api/2/myself — auth probe */
  getMyself(): Promise<{ name?: string; displayName?: string }>;
  /** GET /rest/api/2/issue/{key}?fields=... */
  getIssue(key: string, fields?: string[]): Promise<JiraIssue>;
  /** GET /rest/synapse/latest/public/testCase/{key}/steps */
  getTestCaseSteps(key: string): Promise<SynapseTestStep[]>;
}
```

### 认证与 HTTP

- Basic Auth：`Authorization: Basic base64(username:apiToken)`。
- Phase 1 **固定** `/rest/api/2`（taimei Server/DC）；不做 v2/v3 自动探测。
- 错误映射：
  - 401/403 → `JIRA_AUTH_FAILED`（整批或 fail-remaining）
  - 404 issue → `JIRA_ISSUE_NOT_FOUND`（per-key）
  - 网络/超时/abort → `JIRA_NETWORK_ERROR` / `JIRA_IMPORT_CANCELLED`
  - 5xx → `JIRA_UPSTREAM_ERROR`
- **禁止**日志打印 token。

```ts
export function createJiraRestClient(
  config: JiraConfig,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): JiraRestClient;
```

---

## Response shape & field unwrapping

实现以 fixtures 为准；下列为 unwrap 契约（mcp 探查 + Jira 常见形态）。

### `unwrapFieldText(value: unknown): string | null`

| 输入形态 | 输出 |
|----------|------|
| `null` / `undefined` | `null` |
| `string` | trim；空 → `null` |
| `{ value: string }`（select option） | `value` |
| `{ name: string }` | `name` |
| `{ value: { value: string } }` | 递归一层 |
| `Array` of options | join `"; "` 或取 `[0]` 文本（suite 取 path 用 join `/` 若元素为 string） |
| ADF document (`type: "doc"`) | 递归提取 `text` 节点拼成纯文本；失败 → `null` + warning |
| number / boolean | `String(v)` |

### Priority

```ts
function mapPriority(raw: unknown): { priority: "p0"|"p1"|"p2"; warning?: string } {
  const s = (unwrapFieldText(raw) ?? "").trim().toUpperCase();
  if (/^P?0$/.test(s) || s === "最高" || s === "CRITICAL") return { priority: "p0" };
  if (/^P?2$/.test(s) || s === "低" || s === "LOW") return { priority: "p2" };
  if (/^P?1$/.test(s) || s === "中" || s === "MEDIUM" || s === "") return { priority: "p1" };
  return { priority: "p1", warning: `未识别用例等级「${s}」，默认 p1` };
}
```

### Suite → `group_key`

**定案：** 取 suite path **整串**写入 `group_key`（自由字符串，不强制映射 smoke/layout）；长度 > 64 时截断并 warning。空则 `null`。  
工作台未登记的 group 仍可展示（既有 workbench 对未知 key 的处理保持兼容）。

### Preconditions field

`unwrapFieldText` 后按 `\n` / `；` 拆行，过滤空行。

### Synapse steps 样本（fixture 形状）

```json
[
  {
    "ID": 101,
    "tcId": 55,
    "step": "点击保存按钮",
    "expectedResult": "出现成功提示",
    "sequenceNumber": 1
  },
  {
    "ID": 102,
    "tcId": 55,
    "step": "账号具备编辑权限",
    "expectedResult": "",
    "sequenceNumber": 2
  }
]
```

### Issue fields 样本（示意）

```json
{
  "key": "EIMAGE-40842",
  "id": "12345",
  "fields": {
    "summary": "示例验收用例",
    "issuetype": { "name": "测试用例" },
    "description": null,
    "customfield_12851": { "value": "P0" },
    "customfield_12746": "AI生成/EIMAGE-40291",
    "customfield_12859": "已登录业务系统"
  }
}
```

Fixtures 落盘：`packages/sources/src/jira/fixtures/`；PR2 测试绑定。路径经 mcp 探查，**本设计 review 未再打 live Jira**。

---

## Normalize → CaseForm / YAML 映射规则

### 中间模型

```ts
export interface JiraNormalizedCase {
  key: string;
  name: string;
  browseUrl: string;
  priority: "p0" | "p1" | "p2";
  groupKey: string | null;
  summary: string | null;       // 可用 summary 原文截断 120 字
  preconditions: string[];
  steps: { action: string; expected: string }[];
  warnings: string[];
  mappingSource: "synapse_steps" | "llm_fallback" | "rules_fallback";
}
```

### 字段映射表

| Jira | 本地 | 规则 |
|------|------|------|
| `fields.summary` | `name` | unwrap；空 → `JIRA_INVALID_ISSUE` |
| issue key | `source_ref` / `source.key` | 大写规范化 |
| browse URL | `source_url` / `source.url` | `${baseUrl}/browse/${key}` |
| — | `source.type` | `jira_test_case` |
| priority field | `priority` | `mapPriority(unwrap(...))` |
| suite field | `group_key` | 整串，≤64 |
| precondition field | `preconditions[]` | 拆行 |
| Synapse `step` / `expectedResult` | form steps | 按 `sequenceNumber` 升序 |
| 前置语义 + 空期望 | 挪到 preconditions | `looksLikePrecondition` |
| — | 始终含 `session.ready` | 与 `emptyCaseForm` 一致 |

### 无步骤 / 全前置

| 结果 | 错误 |
|------|------|
| Synapse `[]` 且无可用 description 文本 | `JIRA_STEPS_EMPTY` |
| normalize 后 `steps.length === 0`（含全部被识别为前置） | **`JIRA_STEPS_EMPTY`**（在调用 `formToCaseYaml` 之前显式失败，避免抛「至少需要一条可执行步骤」） |
| Synapse 空 + description 有文本 + `allowLlmFallback` | LLM → 规则；仍无 steps → `JIRA_STEPS_EMPTY` |

### 共享 helpers（PR2）

从 `packages/schema/src/plain-case.ts` **导出**：

- `isEmptyExpected`
- `looksLikePrecondition`

`@baa/sources` normalize 直接 import，禁止复制分叉。

### LLM / 规则 fallback

仅当 Synapse 无步骤且 `allowLlmFallback === true`（API 默认 **false** 以保持批量确定性；UI 可提供勾选）。若开启：description → `generateCaseFromPlain` / `importPlainTestCase`。  
**有 Synapse 步骤时禁止 LLM 改写。**

### 落盘 YAML

```ts
// sources: build form + source meta → yaml string
const form = { name, slug: proposedSlug, preconditions, steps: withKeys };
const caseYaml = formToCaseYaml(form);
caseYaml.source = { type: "jira_test_case", key, url: browseUrl };
const yamlBody = caseYamlToYamlString(caseYaml);
// core: parseCaseYaml(yamlBody) 必须 ok 才写库
```

**Slug：**

| 场景 | 规则 |
|------|------|
| 新建 | `key.toLowerCase()`（如 `eimage-40842`）；`getBySlug` 冲突则后缀短 ulid |
| 更新 / 复活 | **强制** `existing.slug`；写 YAML 前 `rewriteYamlId(yaml, existing.slug)` |

### Issue type

`issuetype.name !== config.testIssueTypeName` → per-key `JIRA_WRONG_ISSUE_TYPE`。

---

## Upsert algorithm

### CaseRepo 扩展（PR1 必须）

```ts
// packages/ports/src/case-repo.ts

export interface GetBySourceRefOptions {
  /** default false — only active rows */
  includeDeleted?: boolean;
}

export interface CaseRepo {
  // existing...
  getBySourceRef(
    sourceType: CaseRecord["sourceType"],
    sourceRef: string,
    opts?: GetBySourceRefOptions,
  ): Promise<CaseRecord | null>;

  /**
   * Clear deleted_at for a soft-deleted case; no-op fields otherwise.
   * Throws if id missing. If already active, returns current row.
   */
  restore(id: string): Promise<CaseRecord>;
}
```

**查询规则：**

```sql
-- active (default)
SELECT * FROM cases
WHERE source_type = ? AND source_ref = ? AND deleted_at IS NULL
LIMIT 1;

-- includeDeleted: prefer active; else latest soft-deleted
-- 实现：先查 active；若无则
SELECT * FROM cases
WHERE source_type = ? AND source_ref = ?
  AND deleted_at IS NOT NULL
ORDER BY deleted_at DESC
LIMIT 1;
```

**多个软删克隆：** 取 `deleted_at DESC` 最新一条复活；其余软删行保留（不自动物理删）。唯一索引仅约束 active，故多个 deleted 克隆可共存。

**`restore` SQL：**

```sql
UPDATE cases SET deleted_at = NULL, updated_at = ? WHERE id = ?;
```

### 校验路径（定案：禁止裸写无效 YAML）

Upsert **不得**绕过 schema 校验。实现结构：

```ts
async function persistImportedCase(
  services: /* internal */,
  input: {
    yamlBody: string;
    name: string;
    priority: CasePriority;
    summary: string | null;
    groupKey: string | null;
    sourceRef: string;
    sourceUrl: string;
    onExists: "update" | "skip" | "fail";
  },
): Promise<{ action: "created" | "updated" | "skipped"; case: CaseDetail }> {
  const parsed = parseCaseYaml(input.yamlBody);
  if (!parsed.ok) {
    throw new DomainError(ErrorCode.VALIDATION_FAILED, parsed.error, 400);
  }
  // 另：steps 已在 normalize 保证非空；双保险

  const active = await ctx.cases.getBySourceRef("jira_test_case", input.sourceRef);
  if (active) {
    if (input.onExists === "skip") {
      return { action: "skipped", case: toCaseDetail(active) };
    }
    if (input.onExists === "fail") {
      throw new DomainError(ErrorCode.VALIDATION_FAILED, `已存在: ${input.sourceRef}`, 409);
    }
    // 对齐 updateCase：yaml id 必须 == slug
    const yamlBody = ensureYamlId(input.yamlBody, active.slug);
    const reparse = parseCaseYaml(yamlBody);
    if (!reparse.ok) throw new DomainError(ErrorCode.VALIDATION_FAILED, reparse.error, 400);

    const updated = await ctx.cases.update(active.id, {
      name: input.name,
      yamlBody,
      // status: 保持 active 行现有 status（不强制改 archived→active）
      sourceType: "jira_test_case",
      sourceRef: input.sourceRef,
      sourceUrl: input.sourceUrl,
      priority: input.priority,
      summary: input.summary,
      groupKey: input.groupKey,
      checksum: checksum(yamlBody),
    });
    // 注意：若复用 this.updateCase，需扩展其入参支持 meta；
    // Phase 1 允许 services 内 private helper 共享 parse 规则，
    // 但禁止在 parse 失败时写库。单测覆盖 invalid yaml 零 INSERT/UPDATE。
    return { action: "updated", case: toCaseDetail(updated) };
  }

  const deleted = await ctx.cases.getBySourceRef(
    "jira_test_case",
    input.sourceRef,
    { includeDeleted: true },
  );
  // includeDeleted 实现返回 active 优先；此处 active 已无，故为最新软删
  if (deleted?.deletedAt) {
    if (input.onExists === "skip") {
      return { action: "skipped", case: toCaseDetail(deleted) };
    }
    if (input.onExists === "fail") {
      throw new DomainError(ErrorCode.VALIDATION_FAILED, `已存在(已删除): ${input.sourceRef}`, 409);
    }
    await ctx.cases.restore(deleted.id);
    const yamlBody = ensureYamlId(input.yamlBody, deleted.slug);
    parseOrThrow(yamlBody);
    const updated = await ctx.cases.update(deleted.id, {
      name: input.name,
      yamlBody,
      status: "active", // 复活后回到 active
      sourceType: "jira_test_case",
      sourceRef: input.sourceRef,
      sourceUrl: input.sourceUrl,
      priority: input.priority,
      summary: input.summary,
      groupKey: input.groupKey,
      checksum: checksum(yamlBody),
    });
    return { action: "updated", case: toCaseDetail(updated) };
  }

  // create — 可走 this.createCase({ yamlBody, sourceType, sourceRef, ... })
  const slug = await allocSlug(ctx.cases, input.sourceRef);
  const yamlBody = ensureYamlId(input.yamlBody, slug);
  const created = await /* validated create */ ({
    yamlBody,
    status: "active",
    sourceType: "jira_test_case",
    sourceRef: input.sourceRef,
    sourceUrl: input.sourceUrl,
    priority: input.priority,
    summary: input.summary,
    groupKey: input.groupKey,
  });
  return { action: "created", case: created };
}
```

**Update 覆盖策略（定案）：** re-import 时 **全量替换 `yaml_body`**，并以 Jira 映射覆盖 `name` / `priority` / `summary` / `group_key` / source 字段；**不**保留用户对步骤的本地修改（UI 文案声明）。`status` 对已 active 行保持不变；复活行设为 `active`。

---

## HTTP API

### `POST /api/cases/import/jira`

```ts
// ImportJiraCasesSchema
{
  text?: string;
  keys?: string[];
  onExists?: "update" | "skip" | "fail"; // default "update"
  allowLlmFallback?: boolean;            // default false
}
```

**Key 解析：** `\b[A-Z][A-Z0-9]+-\d+\b`、browse URL、去重保序、**上限 20**。

**Response 200：**

```ts
{
  summary: {
    total: number;
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    cancelled?: number; // budget 未跑完
  };
  results: Array<{
    key: string;
    ok: boolean;
    action?: "created" | "updated" | "skipped";
    caseId?: string;
    slug?: string;
    name?: string;
    warnings?: string[];
    mappingSource?: "synapse_steps" | "llm_fallback" | "rules_fallback";
    error?: { code: string; message: string };
  }>;
}
```

**整批错误（不跑池 / 认证失败）：**

| HTTP | code | 场景 |
|------|------|------|
| 400 | `JIRA_NOT_CONFIGURED` | resolve 失败 |
| 400 | `VALIDATION_FAILED` | 无 keys / 超 20 / body |
| 400 | `JIRA_AUTH_FAILED` | auth 探测 401/403 |
| 502 | `JIRA_NETWORK_ERROR` | 探测阶段网络失败（可选；也可 400） |

**HTTP 映射约定（定案）：** 配置/鉴权/校验类 **400**；上游 5xx **502**；单 key 失败仍 **200** + `results[].error`。  
`apps/daemon` `statusOf` / `DomainError.httpStatus` 按 code 设置；新增 code 在 `DomainError` 构造时带 httpStatus。

### 路由

`apps/daemon/src/app.ts`：`POST /api/cases/import/jira`（不与 `:id` 冲突）。

### AppServices

```ts
importJiraCases(input: ImportJiraCasesRequest): Promise<ImportJiraCasesResponse>;
```

### api-client

```ts
importJiraCases(body: ImportJiraCasesRequest): Promise<ImportJiraCasesResponse>;
```

---

## Web UI

### Settings

「Jira 连接」：Base URL、用户名、API Token、清除 token；显示 `jira_configured`。字段映射 **不进主 UI**（高级可后置）。

### Assets — 双入口心智（定案）

| 入口 | 行为 |
|------|------|
| **粘贴文本**（既有） | → 表单 → 用户核对后保存（或 AI 生成可选 save） |
| **从 Jira 导入**（新） | **多 key → 直接落库** → 结果表；**不**进表单预览 |

文案示例：

- Tab「从 Jira」：`粘贴多个 Issue Key 或浏览链接，导入后直接保存为用例资产；已存在同 Key 默认更新。`
- 不与「粘贴 Jira / 文档步骤，生成到表单后再核对保存」混用同一 lead 文案。

结果表：创建/更新/跳过/失败；成功可「打开编辑」。  
未配置：链到设置。  
**超时/长时间：** 按钮 loading；文案提示「最多约 90 秒；超时前已成功的 key 会保留」。  
可选：前端按 key 数粗估（不强制 SSE）。

**后置：** 单 key「填入表单不保存」。

---

## Data Model Changes / Migration

### 部分唯一索引

```sql
-- db/migrations/003_cases_source_ref_unique.sql
CREATE UNIQUE INDEX IF NOT EXISTS idx_cases_source_type_ref_active
ON cases(source_type, source_ref)
WHERE source_ref IS NOT NULL AND deleted_at IS NULL;
```

**失败策略：** 不自动软删重复行；`migrate()` 事务失败则该 version 不标记 applied。

**升级前运维查询（文档一行）：**

```sql
SELECT source_type, source_ref, COUNT(*) AS c
FROM cases
WHERE source_ref IS NOT NULL AND deleted_at IS NULL
GROUP BY source_type, source_ref
HAVING c > 1;
```

若有结果，手工处理后再启 daemon。本机干净库通常为空。

### DATA.md

- settings：去掉「`jira_configured` 落库 true/false」表述，改为派生。
- 补充部分唯一索引与 restore 语义。

### `import_records` 表

Phase 1 **不建**。

---

## Error taxonomy

```ts
// packages/schema/src/errors.ts 新增
JIRA_NOT_CONFIGURED: "JIRA_NOT_CONFIGURED",     // 400
JIRA_AUTH_FAILED: "JIRA_AUTH_FAILED",           // 400
JIRA_NETWORK_ERROR: "JIRA_NETWORK_ERROR",       // per-key 或探测 502
JIRA_UPSTREAM_ERROR: "JIRA_UPSTREAM_ERROR",     // 502 / per-key
JIRA_ISSUE_NOT_FOUND: "JIRA_ISSUE_NOT_FOUND",   // per-key
JIRA_WRONG_ISSUE_TYPE: "JIRA_WRONG_ISSUE_TYPE", // per-key
JIRA_STEPS_EMPTY: "JIRA_STEPS_EMPTY",           // per-key（含全前置）
JIRA_INVALID_ISSUE: "JIRA_INVALID_ISSUE",       // per-key
JIRA_IMPORT_CANCELLED: "JIRA_IMPORT_CANCELLED", // per-key budget
```

| code | 中文 message 示例 |
|------|-------------------|
| `JIRA_NOT_CONFIGURED` | 未配置 Jira，请在设置中填写地址、用户名与 API Token |
| `JIRA_AUTH_FAILED` | Jira 认证失败，请检查用户名与 API Token |
| `JIRA_WRONG_ISSUE_TYPE` | EIMAGE-1 不是「测试用例」类型（当前：故事） |
| `JIRA_STEPS_EMPTY` | 未得到可执行步骤（步骤为空或均被识别为前置条件） |
| `JIRA_IMPORT_CANCELLED` | 导入超过时间预算，本 Key 未处理 |

---

## Security & Privacy

| 威胁 | 缓解 | 严重度 |
|------|------|--------|
| Token GET 泄露 | 仅 set/hint | 高 |
| Token 进 case/run | 禁止 | 高 |
| SSRF baseUrl | 仅 http(s)；本机 daemon | 中 |
| 打爆 Jira | maxKeys=20、concurrency=2、90s | 低 |
| 前端持凭证 | 禁止 | 高 |

---

## Observability

- 日志：`[baa] jira import key=… action=… ms=…`；auth probe；budget cancel。
- 无 token；Phase 1 无 metrics。

---

## Alternatives Considered

### 1. 运行时嵌入 mcp-atlassian

否决：SPEC 方案 B；进程重、版本漂移。

### 2. 全部 LLM 映射

否决：编造期望；结构化优先。

### 3. Import 走 JobWorker

否决 Phase 1：与 execute 纠缠；20 key + 90s 足够。

### 4. 包放在 tools / skills 编排

否决：tools 纯度；skills 不双轨。normalize 在 sources，编排在 core。

### 5. 单 key only MVP

否决：产品已定多 key；超时用 budget 约束即可。单 key 省不掉 upsert/认证/映射主成本。

### 6. 批量仅预览不保存

否决 Phase 1：用户已定直接落库；与粘贴路径分流文案即可。预览后置。

---

## Rollout Plan

1. 门禁：`jira_configured`；无额外 feature flag。
2. PR 序列见 PR Plan。
3. 手测样本 key + fixtures 单测。
4. 回滚：停路由即可；索引无害；软删错误 case。

---

## Tests Plan

| 层 | 用例 |
|----|------|
| parse-keys | 分隔/URL/去重/上限 20 |
| field-unwrap | string/option/ADF/array |
| normalize | priority、空 expected、前置、**全前置 → STEPS_EMPTY**、排序 |
| client | mock 200/401/404；fixtures |
| upsert | create；update 保 slug；**soft-delete restore**；skip；**invalid yaml 不写库** |
| batch | auth 短路；budget cancel；部分失败保留成功 |
| settings | hasAny jira-only PUT；token_set OR env |
| 迁移 | 空库索引；null source_ref 多行合法 |

禁止 CI 打真实 Jira。

---

## Open Questions

（Phase 1 默认已锁定；仅保留真正后置项。）

1. ~~字段映射 UI~~ → **不做 UI**；settings key 可选写。
2. ~~group_key 策略~~ → **整串 suite path**，截断 64。
3. ~~update 覆盖~~ → **全量 yaml + Jira meta 覆盖**。
4. ~~API v2/v3~~ → **固定 api/2**。
5. ~~并发~~ → **2**；maxKeys **20**；budget **90s**。
6. **后置：** 单 key 填入表单不保存；字段映射可视化；JQL。

---

## References

- `docs/SPEC.md` §5.4 / §6.4 / §10  
- `docs/DATA.md` / `docs/LAYOUT.md`  
- `packages/schema/src/plain-case.ts`、`packages/core/src/services.ts`  
- `packages/data/src/sqlite/case-repo.ts`（update 拒删行 — 需 restore）  
- `packages/llm/src/openai-compatible.ts` resolve 模式  
- SynapseRT steps API；`.env.example` `JIRA_*`  
- Fixtures：`packages/sources/src/jira/fixtures/`（实现时从 mcp 样本落入）

---

## Risks

| 风险 | 严重度 | 缓解 |
|------|--------|------|
| Synapse 路径差异 | 中 | client 单点 + fixtures |
| customfield 形态 | 中 | unwrapFieldText + fixtures |
| 迁移重复行 | 低 | 升级前 SQL；失败显式 |
| re-import 覆盖本地改 | 中 | UI 声明；onExists=skip |
| HTTP 过久 | 中 | 20 keys / 90s / abort |
| 软删多克隆 | 低 | 取最新 deleted_at 复活 |

---

## Key Decisions

| # | 决策 | 理由 |
|---|------|------|
| 1 | 产品运行时 = 直连 Jira REST（方案 B） | SPEC；不嵌 MCP |
| 2 | 新建 `@baa/sources`；**core 编排；skills 不新增 import** | 单路径；sources 可测；避免双轨 |
| 3 | 导入入口仅多 key 列表 | 产品约定；JQL 后置 |
| 4 | `source_ref` 唯一 + 默认 onExists=update | 1 Jira ↔ 1 Case |
| 5 | **软删：始终复活最新 `(source_type,source_ref)` 软删行**（`restore` + update）；禁止为同 key 再造 ULID | 保 suite/历史 id；对齐 CaseRepo 现状需扩展 API |
| 6 | Synapse 直映；不强制 LLM | 空期望不编造 |
| 7 | LLM/规则 fallback 默认关（`allowLlmFallback=false`） | 批量确定性 |
| 8 | 不走 JobWorker | 与 execute 解耦 |
| 9 | 凭证 settings+env；GET 脱敏；`jira_configured` 派生；`jira_api_token_set` **OR env** | 对齐 midscene |
| 10 | Update/复活 **保留 slug**；**全量替换 yaml_body** + Jira meta | suite 引用；re-import=以 Jira 为准 |
| 11 | 部分唯一索引仅 active + non-null source_ref | 允许多 null；允许多历史软删 |
| 12 | 仅「测试用例」类型 | SPEC |
| 13 | **落库前必须 parseCaseYaml**；与 create/update 校验同级 | 防 slug/id 漂移与空 steps 脏写 |
| 14 | maxKeys=20；concurrency=2；maxDurationMs=90s；**每 key 独立 commit** | 控 HTTP 时长；部分成功可保留 |
| 15 | Auth：**先串行 probe**（myself 或 first key）；401 整批失败；池内再 401 则 fail-remaining | 消除并发下「两次 first」歧义 |
| 16 | **批量 UX = 直接保存**；粘贴路径仍表单预览 | 产品约定；双入口文案分离 |
| 17 | group_key = suite path 整串（截断 64） | 免猜映射；工作台可展示自由 key |
| 18 | REST 固定 `/rest/api/2` | taimei DC；避免探测复杂 |
| 19 | 无步骤或全前置 → `JIRA_STEPS_EMPTY` | 统一错误；避免 formToCaseYaml 抛错泄漏 |
| 20 | schema 导出 `isEmptyExpected` / `looksLikePrecondition` | 单一实现；PR2 |
| 21 | 字段映射 Phase 1 无 UI；settings key 可选 | 减范围；默认 taimei field id |
| 22 | `JiraIssueFields` 用 intersection，不用冲突 index signature | 可编译可维护 |
| 23 | 配置/鉴权错误 HTTP 400；上游 5xx → 502；单 key 失败仍 200 | 统一 statusOf |

---

## PR Plan

### PR1 — Data: ports restore + getBySourceRef + 迁移 + 错误码

- **标题：** `feat(data): source_ref unique index, getBySourceRef, restore`
- **文件：**
  - `db/migrations/003_cases_source_ref_unique.sql`
  - `packages/ports/src/case-repo.ts` — `getBySourceRef`（includeDeleted）、`restore`
  - `packages/data/src/sqlite/case-repo.ts` + 单测（含 soft-delete 复活）
  - `packages/schema/src/errors.ts` — Jira codes
  - （可选）`docs/DATA.md` 索引与运维 SQL 一行
- **不做：** `ImportJiraCasesSchema` / UpdateSettings jira 字段（放到 PR3，保持 PR1 纯 data）
- **依赖：** 无

### PR2 — `@baa/sources` + schema helpers + fixtures

- **标题：** `feat(sources): jira client, unwrap, normalize, fixtures`
- **文件：**
  - `packages/sources/**`（config 含 timeoutMs/fields、client、normalize、parse-keys、field-unwrap、fixtures）
  - `packages/schema/src/plain-case.ts` — **export** `isEmptyExpected`、`looksLikePrecondition`
  - `packages/schema` 导出与测试
  - `docs/LAYOUT.md` — 包图 + 依赖白名单增加 `@baa/sources`
- **依赖：** PR1（errors 可选）；schema export 可与 PR1 并行但建议 PR2 含 export
- **说明：** mock fetch + fixtures；无 daemon

### PR3 — Core: settings + importJiraCases

- **标题：** `feat(core): jira settings and importJiraCases`
- **文件：**
  - `packages/schema/src/api.ts` — `ImportJiraCasesSchema`、`UpdateSettings` jira 字段
  - `packages/core/src/services.ts` — AppContext.`resolveJira`、settings hasAny、getSettingsPublic（token_set OR env）、`importJiraCases`（auth probe、budget、validated upsert）
  - `packages/core/package.json` — `@baa/sources`
  - core 单测：mock client + repo；invalid yaml 不写库；restore 路径
- **依赖：** PR1、PR2
- **说明：** **不**改 skills package

### PR4 — Daemon 路由 + composition + api-client

- **标题：** `feat(daemon): POST /api/cases/import/jira`
- **文件：**
  - `apps/daemon/src/app.ts`、`composition.ts`（完整 field map 加载）
  - `DomainError` / `statusOf` 与 Jira code HTTP 映射核对
  - `packages/api-client/src/index.ts`
  - `.env.example` 注释更新
- **依赖：** PR3

### PR5 — Web Settings + Assets 多 key 直接导入

- **标题：** `feat(web): jira settings and batch import UI`
- **文件：**
  - `SettingsPage.tsx`、`AssetsPage.tsx`、client、文案/CSS
  - 双入口文案；loading/超时提示；结果表
- **依赖：** PR4

### PR6 — 文档收尾

- **标题：** `docs: jira import phase 1 SPEC/LAYOUT/README`
- **文件：**
  - `docs/JIRA-IMPORT.design.md`（定稿）
  - `docs/SPEC.md` API 表与 M1.5
  - `README.md` Jira 设置
- **依赖：** PR5（可并行文档）

### 依赖图

```mermaid
flowchart LR
  PR1 --> PR2
  PR1 --> PR3
  PR2 --> PR3
  PR3 --> PR4
  PR4 --> PR5
  PR5 --> PR6
```
