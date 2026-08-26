# 设计文档：用例步骤编译（编写期约束编译器）

| 项 | 内容 |
|----|------|
| **文档** | Case Step Compile — authoring-time constrained compiler |
| **作者** | （待填） |
| **日期** | 2026-08-20（落地更新 2026-08-24） |
| **状态** | **已落地**（`feat/authoring-compile-preview`）。执行句式以 `docs/PLAYWRIGHT-FIRST-UIDRIVER.design.md` 文首交接为准 |
| **关联** | `docs/requirements/用例步骤编译_需求文档.md`（产品已锁）；`docs/PLAYWRIGHT-FIRST-UIDRIVER.design.md`；`docs/JIRA-IMPORT.design.md`；`docs/SPEC.md` / `DATA.md` / `LAYOUT.md` |
| **仓** | `business-acceptance-agent` |
| **产品选项** | **Option B**：显式编写期约束编译器（规则 → 白名单模板 LLM → 句式门禁 → 人确认）。不是保存时静默改写，也不是 Jira 导入时 LLM 改写。 |

---

## 落地状态（2026-08-24）

新开会话先读 `AGENTS.md`，再读 Playwright-first 文首交接；本文件是编写期编译契约。

**已落地：** 规范句目录 `packages/schema/src/canonical-catalog.ts`；粘贴「AI 转为规范句」→ 目录句 → `parse*`；规则段只拆步、不猜口语下拉/日期；`compileGate` 强制 `playwright_first`；来源 `source_yaml_body` / 指纹（`004`）+ 粘贴原文 `source_plain_text`（`005`，否则无法再点 AI 转换）；编译 HTTP + Assets 三列候选 / 接受 / 重置；工作台编译徽章。搜索相关目录句：`将「搜索框」输入为`、`点击「搜索图标」`、`列表「名称」均含 / 不只含`、`分页在第 1 页`。口语「该关键字 / 恢复全量列表」只在编译时用上一步搜索框输入收成目录句。表头漏斗：`点击「导出类型」列筛选`（口语「列头的漏斗图标」规则收成目录句；不要收成 `选择为` 或 `点击「漏斗图标」`）。列多选或：`列表「导出类型」均为「周度存档」或「月度存档」`。列值行操作：`点击「名称」为「自动化测试-周度」的「删除」`（口语「等于 / 行的 / 图标」规则收成目录句；不要收成 `点击「删除」` 或 `点击列表第一行「删除」`）。列值单元格：`「名称」为「自动化测试-月度」的「任务列表」加 1`（口语「任务列表数字加1」规则收成目录句；不要收成表单 `「名称」为「…」`）。日期时间：`将「开始时间」填 2026-08-24 10:00:00`。

**仍按设计不做：** CLI 编译、批量、别名词典设置页、仅时分的 TimePicker / 周月、保存时静默把口语下拉收成「选择为」。

下文「当前状态」表是**设计时调研**，实现后以本节与 Playwright-first 交接为准。

---

## Overview

验收平台已经能从 Jira / 粘贴把用例收进 SQLite 并跑起来，但进系统只是**复印步骤**。运行侧 Playwright-first 已能识别精确下拉、单日/区间日期、精确勾选、引号点击、字段只读/默认值/必填红框、带 until 的滚动；缺口在编写侧：生成语料仍教「任意一个可见」并对截图，`expandDropdownVerifySteps` 会把字典校验拆成「打开并选择一个选项」（现网 `parseDropdownAct` 否决，预览灰），存量 Jira 口语也没有收成规范句。

本设计在**编写期**增加一条显式编译管线：以来源正文为输入，先做确定性规则收口，再对 **`try_llm` 步**用生成模型按现已支持的白名单句式改写，输出必须通过强制 `playwright_first` 的句式门禁才能标绿；人确认后才整份写入执行正文。Jira 再导入对已编译（含「来源已更新」）用例只更新来源。编译不附着浏览器、不占用唯一 execute 槽、不改执行引擎。

运行时真相仍是 `data/baa.sqlite` 的 `cases.yaml_body`（执行正文）。`data/cases/*.yaml` 仍是导出/交换副本。候选只存在于单次 HTTP 响应与前端内存，**不建** `case_compile_drafts` 表。

---

## Background & Motivation

### 当前状态（代码事实，禁止发明）

| 能力 | 状态 | 关键代码 |
|------|------|----------|
| 句式识别（冻结启发式） | 已落地 | `packages/schema`：`parseDropdownAct` / `parseDateAct` / `parseCheckboxAct` / `parseInputAct` / `parseFieldStateAssert` / `parseRequiredMarkAsserts` / `previewFormStep` |
| 保存/导入轻量整理 | 已落地 | `promoteQuotedClicks`、`promoteFieldStateAsserts`、`promoteScrollSteps`、`promoteCaseYamlSteps`（`createCase` / `updateCase`） |
| 下拉字典「校验」拆步 | **有害** | `expandDropdownVerifySteps`（`plain-case.ts`）：无精确名写成「打开并选择一个选项」；dualSwitch 写成「选择当前项目下的一个可选值」。`importPlainTestCase` 与 `generate-case.ts` `coerceForm` 都会调用。`plain-case.test.ts` **现有唯一用例就是 dualSwitch** |
| 生成语料 | **过时** | `SYSTEM_PROMPT` 仍教「任意一个可见的试验编号」并对截图；**未收录**单日/区间日期规范句 |
| 执行策略 | 已落地 | `@baa/ports` `parseUiExecPolicy`；`STAGE_DEFAULT = playwright_first`；`seedDefaults` **不**写 `ui_exec_policy` |
| 绿/灰预览 | 已落地 | `previewFormStep(step, { policy })` 在 `@baa/schema`，**不**读 settings。`AssetsPage` 已从 schema import 该函数。`midscene_only` 时精确句也显示「将走视觉模型」 |
| `点击保存` 预览 | 已是 PW | `ACT_CLICK_BARE`：`previewFormStep` 在 `playwright_first` 下 `backend: "playwright"` 且 `canRewrite: true`。规则若「先看门禁再 promote」会跳过补引号 |
| Jira 再导入 | **整份覆盖执行** | `persistJiraCase`（`services.ts` ~1170）active/restore **总是** `ctx.cases.update({ yamlBody })`，**不**经 `updateCase`；`importJiraCasesImpl` 只把 `normalized.warnings` 写入 `results[].warnings` |
| Repo update | `??` 陷阱 | `SqliteCaseRepo.update`：`yamlBody: input.yamlBody ?? current.yamlBody`（省略时能保执行）；`sourceRef` 等已用 `!== undefined`。`null ?? current` **清不掉**。`mapCase` **显式列字段**，不是把 `SELECT *` 行原样摊开 |
| 用例列表 | 无编译字段 | `listCases` 映射时丢掉 `yamlBody`；repo `list()` 仍是 `SELECT *`（进程内有正文，HTTP 没有） |
| 工作台 | 无编译标记 | `WorkbenchCaseItem`；已对每条 `listCaseHistory`（N+1 历史，不要再 parse YAML） |
| LLM 客户端 | 双接口、无 signal | `LlmComplete`（`generate-case.ts`）与 `LlmClient`（`openai-compatible.ts`）都是 `complete(messages)` **一参**；内部 `AbortController` 默认 **600000ms**。core **不**依赖 `@baa/llm`，由 daemon `resolveLlm()` 注入。`@baa/llm` 现 `passWithNoTests` |
| JobWorker | 只跑 execute | `findActiveExecute()`；generate / Jira import 已是同步 HTTP |
| HTTP 错误映射 | 无 504 | `apps/daemon/src/app.ts` `statusOf`：404/409/502/≥500→500/其余 400。`api-client.request` 网络/Abort → `DAEMON_UNAVAILABLE` |
| Node | `>=20` | 根 `package.json` `engines.node`；`AbortSignal.any` 可用 |

Playwright-first 交接待办 #4「保存时 `选择中心编号271183` → `选择为「271183」」」**并进本编译规则段**，不再做独立前置项目。只补「选择为」仍缺页面字段名；现网认的是 `将「生成任务的中心」选择为「271183」`（两边都有引号）。`parseDropdownAct` **今天解析不了**无引号口语。

### 痛点

1. 人手把 Jira 口语改成规范句，比在 Jira 里写用例更耗时。
2. 保存时静默改写会和「来源对照 + 人确认」打架，也会把金标用例改乱。
3. 生成/规则解析把本可走 PW 的精确下拉改成灰句。
4. 若编译门禁用「当前设置」的预览，`midscene_only` 时规范句变灰，会被 LLM 再写一遍。

---

## Goals & Non-Goals

### Goals（对本期）

1. **两层正文**：`source_yaml_body`（来源）vs `yaml_body`（执行）。指纹判定未编译 / 已编译 / 来源已更新。指纹对象是 **form JSON**，不是 `CaseStep` YAML。
2. **显式单条编译**：规则 →（可选）LLM 白名单改写 → 强制 `playwright_first` 门禁 → 人确认后整份写入执行。
3. **Jira 再导入**：未编译覆盖来源+执行；`compiledFromFingerprint` 非空（已编译 **或** 来源已更新）只更新来源与元数据。
4. **保存语义**：未编译保存同步来源=执行；已编译保存不碰来源。
5. **生成语料对齐现网**；`expandDropdownVerifySteps` 单段 **与** dualSwitch 都不得再发明「打开并选择一个选项 / 选择一个可选值」。
6. Web：可折叠只读来源、候选三列、弹窗拉宽；列表编译状态 + 绿/灰；工作台文字徽章。不新增第四 Tab。
7. LAYOUT：web 只依赖 `api-client` + `schema`（含纯函数）；schema 无 IO；skills 不知道 Playwright / Midscene；编译不占 execute 槽。

### Non-Goals（产品已锁）

| 项 | 说明 |
|----|------|
| 列表多选 / 批量编译 / CLI 编译 | 下期 |
| 字段别名设置页 | 写死生成任务弹窗 |
| 对着已打开业务页读标签再编译 | 不附着浏览器 |
| 导入瞬间 LLM 改 Jira 步骤 | 有步骤时禁止 |
| 「任意一个 / 第一个可见」收成精确点击 | 禁止 `.first()` |
| 仅时分的 TimePicker / 周月 | 现网未做。日期时间用 `将「开始时间」填 YYYY-MM-DD HH:mm:ss` |
| 用日期「填」写普通文本 | 普通输入已用「输入为 / 清空」，与「填 YYYY-MM-DD」拆开 |
| 保存时把全部口语静默改成规范句 | 轻量整理保留；口语收口只在编译规则段 |
| 写回 Jira / 用例变量 / 菜单地图 | 不做 |
| 用 JobWorker 做 compile job | 本期同步 HTTP |
| seed `ui_exec_policy` | 红线 |
| `accepted_execution_fingerprint` 新列 | 不需要；脏表单用客户端 dirty flag |
| `case_compile_drafts` 表 | 候选只在请求/内存 |

---

## Proposed Design

### 架构总览

```mermaid
flowchart TB
  subgraph Trigger["触发面"]
    Web["apps/web AssetsPage\n编译 / 按新来源编译 / 接受"]
  end

  subgraph Daemon["apps/daemon"]
    HTTP["POST /api/cases/:id/compile\nPOST .../compile/accept\nPOST .../reset-execution"]
    Svc["@baa/core compileCaseImpl\nwall 60s 与 LLM 45s 两路 AbortSignal"]
  end

  subgraph Domain["领域包"]
    Schema["@baa/schema\ncompileByRules / compileGate / classifyAfterRules\ncanonicalizeFormBody / previewFormStep"]
    Skill["@baa/skills compile-rewrite"]
    Llm["@baa/llm LlmClient.complete(..., { signal })"]
    Ports["@baa/ports CaseRepo 新列"]
    Data["@baa/data SqliteCaseRepo\n!== undefined"]
  end

  Web --> HTTP
  HTTP --> Svc
  Svc --> Schema
  Svc --> Skill
  Skill --> Llm
  Svc --> Ports
  Ports --> Data
```

编译路径**不**进入 `JobWorker` / `execute-pipeline` / `MidsceneUiDriver` / CDP。

### 端到端序列

```mermaid
sequenceDiagram
  participant U as AssetsPage
  participant D as daemon HTTP
  participant C as compileCaseImpl
  participant R as rules + gate + classify
  participant L as rewriteUncanonicalSteps
  participant Repo as CaseRepo

  U->>D: POST /api/cases/:id/compile（65s client signal）
  D->>C: wallSignal=60s
  C->>Repo: get(id)
  alt source_yaml_body 空
    C->>Repo: 惰性回填 source=yaml_body<br/>写 source_fingerprint；compiled_from 仍空
  end
  C->>R: compileByRules → classifyAfterRules
  alt 存在 try_llm 且 generator_configured
    C->>L: 仅 try_llm 行；llmSignal=45s（与 wall 独立）
    alt llmSignal abort / 5xx / 空内容
      L-->>C: 这些行保持规则后原文，reason=llm_failed
      C-->>U: 200 候选
    else 逐步 compileGate
      C-->>U: 200 候选（未过门禁则 llm_rejected）
    end
  else 未配置模型
    C-->>U: 200；try_llm 行 reason=未配置生成模型
  end
  alt wallSignal abort
    C-->>U: 504 COMPILE_TIMEOUT，无候选<br/>不写 compiled_from；惰性来源回填保留
  end
```

---

## 包放置（对照 LAYOUT.md）

| 模块 | 落点 | 理由 |
|------|------|------|
| 规则、别名、拆步、口语下拉/日期、分类器、门禁、form canonical | **`@baa/schema`** | 零 IO；web 可 import `compileGate` / `canonicalizeFormBody` |
| SHA-256 | **`@baa/core`** `createHash` | schema 禁止 `node:crypto` |
| LLM 白名单改写 | **`@baa/skills`** `compile-rewrite.ts` | 只认 `LlmComplete`；禁止 import drivers |
| `complete(..., { signal })` | **`@baa/llm`** `LlmClient` **和** skills `LlmComplete` 签名对齐 | 只改 skills 接口 **到不了 fetch** |
| HTTP 编排、墙钟、惰性回填、保存/Jira | **`@baa/core`** | 对齐 `importJiraCasesImpl` |
| HTTP DTO / ErrorCode | **`@baa/schema`** `api.ts` / `errors.ts` | LAYOUT：新 API 字段从 schema 出发 |
| 列与 Repo | `004` + ports + data | `update` 一律 `!== undefined` |
| 路由 | `apps/daemon/src/app.ts` | `statusOf` 增加 504 |
| 客户端 | `@baa/api-client` | compile 的 AbortError → `COMPILE_TIMEOUT`，不是 `DAEMON_UNAVAILABLE` |
| UI | `apps/web` | api-client + schema 纯函数 |

**禁止：** 门禁进 skills；web import skills/core/drivers；新建包；`seedDefaults` 写 `ui_exec_policy`。

建议文件：

```text
packages/schema/src/
  compile-alias.ts          # 别名 + RANGE/SINGLE + resolveFieldAlias
                            # + ORAL_CODE / quotedDropdownOptions / resolveStepField
  compile-rules.ts          # compileByRules（轻量整理先于门禁）
  compile-gate.ts           # compileGate / vetoNonCanonicalDate
  compile-classify.ts       # classifyAfterRules
  compile-source.ts         # canonicalizeFormBody / deriveCompileStatus
  compile-reasons.ts        # 固定中文
packages/llm/src/openai-compatible.ts   # LlmClient.complete 第二参
packages/skills/src/
  compile-rewrite.ts
  generate-case.ts          # LlmComplete 对齐；SYSTEM_PROMPT
packages/core/src/
  compile-case.ts
  services.ts               # create/update/persistJira/list/get + AppServices 三方法
```

LAYOUT 5.3 现状：web **已经** import `previewFormStep` 等纯函数，不是「仅类型」。本期同样 import `compileGate` / `canonicalizeFormBody`。Rollout 给 LAYOUT 加脚注，避免后人按「仅类型」误报越界。

---

## Data Model Changes

### 新列

**`db/migrations/004_cases_compile_source.sql`**（已有 001 / 002 / 003）：

```sql
ALTER TABLE cases ADD COLUMN source_yaml_body TEXT;
ALTER TABLE cases ADD COLUMN source_fingerprint TEXT;
ALTER TABLE cases ADD COLUMN compiled_from_fingerprint TEXT;
```

| 列 | 类型 | 可空 | 含义 |
|----|------|------|------|
| `source_yaml_body` | TEXT | YES | 来源步骤 YAML（同 `yaml_body` 语法），给编译指纹用。**不是**运行真相 |
| `source_plain_text` | TEXT | YES | **`005`：** 粘贴/大白话原文。编辑页「来源正文」优先展示它，可再次 AI 转为规范句 |
| `source_fingerprint` | TEXT | YES | `sha256(canonicalizeFormBody(caseYamlToForm(parse(source))))` hex 64 |
| `compiled_from_fingerprint` | TEXT | YES | 最近一次**接受编译**时的 `source_fingerprint`；从未编译或重置后 NULL |

**`yaml_body` 不变**：执行正文；工作台 / verify / snapshot / 导出 **只读它**。

不新增 `compile_status` 列。派生：

| 状态 | 判定 |
|------|------|
| `uncompiled` | `compiled_from_fingerprint` 为空（含存量未来源） |
| `compiled` | 非空 **且** `=== source_fingerprint` |
| `source_updated` | 非空 **且** `!== source_fingerprint` |

```ts
export function deriveCompileStatus(row: {
  compiledFromFingerprint: string | null;
  sourceFingerprint: string | null;
}): CompileStatus {
  const from = row.compiledFromFingerprint;
  if (!from) return "uncompiled";
  if (from === row.sourceFingerprint) return "compiled";
  return "source_updated";
}
```

Jira「是否跳过覆盖执行」用 **`Boolean(compiledFromFingerprint)`**（`compiled` **与** `source_updated` 都不冲执行），**不要** `deriveCompileStatus === "compiled"`。

### 指纹算法（定案：form JSON，不是 CaseStep YAML）

`CaseStepSchema` 是单 shape 联合；`formToCaseYaml` 会把一对 action/expected 拆成 `{ act }` + `{ assert }` / `{ assertDom }`。`promoteCaseYamlSteps` 把大白话 expected 收成 `assertDom`。若对 YAML `steps` 做 `stringifyYaml`，金标第一次 accept 后编码变了、作者文本没变，`executionDiverged` 会 **永远 true**，每次再编译都弹覆盖确认。

schema（无 crypto）：

```ts
// packages/schema/src/compile-source.ts
export interface CanonicalFormBody {
  preconditions: string[];
  steps: Array<{
    kind: "step" | "scroll";
    action: string;
    expected: string;
    scrollTarget: string;
    scrollDirection: string;
    scrollType: string;
    scrollDistance: number | "";
    scrollUntil: string;
  }>;
}

export function canonicalizeFormBody(form: {
  preconditions: string[];
  steps: CaseFormStep[];
}): string {
  const body: CanonicalFormBody = {
    preconditions: form.preconditions.map((p) => p.trim()).filter(Boolean),
    steps: form.steps.map((s) => ({
      kind: s.kind === "scroll" ? "scroll" : "step",
      action: (s.action ?? "").trim(),
      expected: (s.expected ?? "").trim(),
      scrollTarget: (s.scrollTarget ?? "").trim(),
      scrollDirection: s.scrollDirection ?? "down",
      scrollType: s.scrollType ?? "singleAction",
      scrollDistance:
        s.scrollDistance === undefined || s.scrollDistance === ""
          ? ""
          : s.scrollDistance,
      scrollUntil: (s.scrollUntil ?? "").trim(),
    })),
  };
  // 对象字面量键序固定；不包含 CaseFormStep.key
  return JSON.stringify(body);
}

export function formBodyFromYaml(yamlBody: string): string | null {
  const parsed = parseCaseYaml(yamlBody);
  if (!parsed.ok) return null;
  return canonicalizeFormBody(caseYamlToForm(parsed.data));
}
```

`caseYamlToForm` 对 `assertDom` 走 `formatAssertDomPlain`，故「YAML 里是 `assertDom`」与「大白话 expected」在 form 层相同 → **同一指纹**。

core：

```ts
function fingerprintCanonical(canonical: string): string {
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}
function fingerprintYamlBody(yamlBody: string): string | null {
  const c = formBodyFromYaml(yamlBody);
  return c ? fingerprintCanonical(c) : null;
}
```

`checksum(yaml_body)` **仍是** `sha256(yaml_body).slice(0, 16)`，只做脏写检测，与指纹分开。

`executionDiverged`（仅 `getCase`）：`fingerprintYamlBody(yaml_body) !== source_fingerprint`。金标幂等编译后两者相等。非金标接受后执行已改写，此标志为 true 是 **预期**（表示库内执行≠来源），**不要**单靠它当「人改过」；见 Web dirty flag。

锁测：

1. 改 `name` / `source.key` / `source.url` → fp 不变。
2. 同一字段状态：`assert` 大白话 YAML vs `assertDom` YAML → **同一 fp**。
3. 改一步 `action` → fp 变。

### 回填 / 惰性填充

迁移 **不做** 回填。存量来源空 = 未编译。

| 时机 | 行为 |
|------|------|
| 未编译 `createCase` | 第二步 UPDATE（与今日 checksum 同一模式）：`source_yaml_body = yaml_body`，算 fp，`compiled_from=null` |
| 未编译 `updateCase` | 覆盖来源 = 新执行 |
| 已编译 `updateCase` | **不**改来源两列 |
| 第一次编译且来源空 | **先**回填来源=当前执行并 **commit** `source_fingerprint`，再编译。其后 60s 超时：**保留来源快照**，**不**写 `compiled_from`，**不**改 `yaml_body` |
| Jira 新建 | `createCase` → 来源=执行，未编译 |
| 重置执行 | 执行=来源（经 promote）；`compiled_from = null`（必须能写成 SQL NULL） |

**AC 26 解读（设计对 PRD 的实现注，PRD 原文不改）：** 「执行正文与指纹不变」中的指纹指 **`compiled_from_fingerprint` 与执行 `yaml_body`**。惰性来源快照允许在超时前落库——那是未编译的来源正文，不是「已编译」。LLM 单段失败见超时表（200 降级），不是整次失败。

### Repo：`!== undefined` 是清 NULL 的唯一写法

现网 `yamlBody: input.yamlBody ?? current.yamlBody` 在 **省略** 时碰巧能保住执行；但 `compiledFromFingerprint: null` 走 `??` **清不掉**，重置与未编译 Jira 会留下旧指纹，之后 `Boolean(compiledFromFingerprint)` 把行当成已编译，再导入 **误跳过执行**（或反过来永远冲执行）。

**每个可空列（含 `yamlBody`、三新列、checksum）一律：**

```ts
yamlBody: input.yamlBody !== undefined ? input.yamlBody : current.yamlBody,
sourceYamlBody: input.sourceYamlBody !== undefined ? input.sourceYamlBody : current.sourceYamlBody,
sourceFingerprint: input.sourceFingerprint !== undefined ? input.sourceFingerprint : current.sourceFingerprint,
compiledFromFingerprint:
  input.compiledFromFingerprint !== undefined
    ? input.compiledFromFingerprint
    : current.compiledFromFingerprint,
```

`CaseRow` + `mapCase` **必须显式拷贝三新列**。`SELECT *` 不会自动出现在 `CaseRecord` 上；漏了则 Jira 跳过执行 **恒为 false**，已编译行被整份覆盖（今日行为）。

`CreateCaseInput` 可带三列；`createCase` 允许 INSERT 后再 UPDATE（与今日 checksum 两步相同）。

`UpdateCaseInput` 三列均为 `string | null | undefined`（`undefined` = 不改，`null` = 清空）。

---

## 编译管线（函数级）

### 类型

```ts
export const COMPILE_GATE_POLICY = "playwright_first" as const;
export const COMPILE_WALL_MS = 60_000;
export const COMPILE_LLM_MS = 45_000;

export type CompileKeepGreyReason =
  | "nav"
  | "business"
  | "first_visible"
  | "no_option"
  | "no_date"
  | "datetime"
  | "plain_input"
  | "no_field"
  | "range_as_single"
  | "no_generator"
  | "llm_rejected"
  | "llm_failed";

export type ClassifyKind = "canonical" | "keep_grey" | "try_llm";
```

固定文案（`compile-reasons.ts`，测试锁死）：

| code | 文案 |
|------|------|
| `nav` | `入口/导航，保持视觉` |
| `business` | `业务结果断言，保持视觉` |
| `first_visible` | `任意一个/第一个可见，禁止收成精确点击` |
| `no_option` | `缺精确选项` |
| `no_date` | `缺精确日期` |
| `datetime` | `日期时间/周月未支持` |
| `plain_input` | `普通输入未写成「输入为」/「清空」` |
| `no_field` | `缺字段名` |
| `range_as_single` | `区间字段不能用单日句` |
| `no_generator` | `未配置生成模型` |
| `llm_rejected` | `模型输出未通过句式校验` |
| `llm_failed` | `生成模型失败或超时，保持原文` |
| alias 说明 | `将「中心编号」对应为「生成任务的中心」`（按实际） |

绿标帮助（候选区必须出现）：

> 「将走 Playwright」只表示句式能被识别、运行时会走页面结构。页面上没有该字段、选项不存在或重名时仍会失败，且不会改走视觉。编译成功不等于运行通过。

### 字段别名

```ts
export const FIELD_ALIASES: Record<string, string> = {
  中心编号: "生成任务的中心",
  中心: "生成任务的中心",
  试验编号: "项目",
  项目: "项目",
  化合物: "化合物",
  类型: "类型",
  生成任务类型: "生成任务类型",
  角色: "接收方角色",
  接收方角色: "接收方角色",
  个例任务分发时间: "个例任务分发时间",
  分发时间: "个例任务分发时间",
  报告日期: "报告日期",
  汇总文件要求: "汇总文件要求",
};

/** 页面标签（别名解析之后） */
export const RANGE_DATE_FIELDS = new Set(["个例任务分发时间"]);
export const SINGLE_DATE_FIELDS = new Set(["报告日期"]);

export function resolveFieldAlias(raw: string): string {
  const n = normalizeLabelText(raw);
  return FIELD_ALIASES[n] ?? n;
}

export function isRangeDateField(raw: string): boolean {
  return RANGE_DATE_FIELDS.has(resolveFieldAlias(raw));
}

/** 与 dropdown-act.ts quotedParts 同一正则，禁止另写一套。 */
const QUOTE = /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/g;

export const ORAL_CODE =
  /(?:选择|选)\s*(?:为\s*)?(?:试验编号|中心编号|编号)?\s*([A-Za-z0-9][A-Za-z0-9._-]{0,24})\s*$/;

export function quotedDropdownOptions(text: string): string[] {
  return [...text.matchAll(QUOTE)]
    .map((m) => (m[1] ?? "").trim())
    .filter(Boolean);
}

/**
 * 分类/门禁用控件名。禁止对整句做别名表子串扫描（否则「选择 271183」会误当成有字段去送 LLM）。
 * 口语规则段（compileByRules 步骤 2）仍可用动词里的「中心编号」走 FIELD_ALIASES——那是写规范句，不是本函数。
 */
export function resolveStepField(
  step: CaseFormStep,
  prev?: CaseFormStep,
): string | null {
  const action = (step.action ?? "").trim();
  const quoted = quotedDropdownOptions(action);
  if (quoted[0]) return resolveFieldAlias(quoted[0]);
  const fromPrev = inferFieldNameFromContext({
    action: prev?.action,
    expected: prev?.expected,
    scrollUntil: prev?.scrollUntil,
  });
  return fromPrev ? resolveFieldAlias(fromPrev) : null;
}
```

**「类型」与「生成任务类型」不得互换。** 解析、写规范句、`vetoNonCanonicalDate` **一律先** `resolveFieldAlias`。`将「分发时间」填 2026-07-01`：`parseDateAct` 得到 `field: "分发时间"` → alias → `个例任务分发时间` ∈ RANGE → **不得**当单日绿，**不得**输出 `将「分发时间」填 …`。两个 `YYYY-MM-DD` 才输出 `将「个例任务分发时间」开始填 …、结束填 …`。

`classify` / `resolveStepField` 的控件名：**只**认本步引号字段 → `inferFieldNameFromContext(prev)`；对不上 → `null`（`缺字段名`）。**不要**用别名表对 action 做子串匹配。

### 规则段 `compileByRules`（顺序锁死）

输入：`caseYamlToForm(parse(source_yaml_body))`。不调用 LLM。

**禁止**「先 `compileGate.ok` 再轻量整理」：`点击保存` 在 pf 下已经是绿（`ACT_CLICK_BARE`），会跳过 `promoteQuotedClicks`。

对来源每一步（记录 `sourceIndex`），顺序：

0. **轻量整理（恒执行，幂等）**
   - `promoteQuotedClicks`：`点击保存` → `点击「保存」`。已是 `点击「保存」` 不改。
   - 勾选补引号：`^(勾选|点选|取消勾选)\s*([^\s「"'【\[\]]{1,12})$` → `勾选「邮件」`。已过 `parseCheckboxAct` 不改。
   - `kind=scroll` 保持。字段只读/红框 **保持大白话** expected（`parseFieldStateAssert` 已能让门禁绿）。**不要**在候选里写成 `DOM断言 scope=`——那是 `promoteFieldStateAsserts` 的落盘编码；accept 时 `formToCaseYaml` 会再 promote。
1. **若 `compileGate.ok` → 停止口语改写**，该步候选=整理后原文，`canonical=true`。金标精确句走这里。
2. **口语下拉**（待办 #4）。`parseDropdownAct` 已非 null → 不改。否则用 `compile-alias.ts` 的 `ORAL_CODE` / `quotedDropdownOptions`（与 `dropdown-act.ts` 编号捕获、引号提取对齐）。

   `const ORAL_VETO = /任意一个|第一个可见|至少两/;`  
   `选择一个中心`：命中「选择一个」且无编号 → **不**当口语成功（交给 classify `no_option`）。  
   `选择中心编号271183` / `选择为 271183`：抽出 option；字段=动词里的「中心编号」走 `FIELD_ALIASES`，或 `resolveStepField(step, prev)`（上一步引号）。写出 **两边引号**：`将「生成任务的中心」选择为「271183」`。写出后 **`parseDropdownAct` 必须非 null**，否则丢弃该改写（现网 verb 解析只认引号选项）。禁止「任意一个」「打开并选择一个选项」。`选择 271183` 且无 prev 字段 → 规则不改写，交给 classify `no_field`。
3. **日期**（先 alias）。无时刻/周月。一个 `YYYY-MM-DD` 且 **不是** range 字段 → `将「报告日期」填 2026-07-01`（填写/填/选择/改为；**不用** `选择为`）。两个日期或「开始/结束」且是 range 字段 → `将「个例任务分发时间」开始填 …、结束填 …`。一个日期 + range 字段 → **不写单日句**，保持原文，后续 classify/veto `range_as_single`。
4. **拆步**：连接词 `然后` / `接着` / `并且` / `，`；每段都以 `点击|选择|填写|勾选|点选` 开头。期望只挂最后一段。  
   **任一段匹配 `parseDateAct` 或 `/开始填|结束填/` → 整步不拆**（避免 `将「个例任务分发时间」开始填 2026-07-01，结束填 2026-07-10` 被 `，` 撕开）。无法判断则不拆。拆出的行 `splitOffset = 0..n-1`，`sourceIndex` 相同。
5. **普通文本输入**不收成 PW。
6. **不得**编造选项/日期，**不得**补空期望。

测：`点击保存` 候选 action 为 `点击「保存」`；金标已引号点击不变。

### 门禁 `compileGate`

**不**读 settings / `parseUiExecPolicy` / `STAGE_DEFAULT`。schema **不得**依赖 `@baa/ports`（会反转 LAYOUT）。

```ts
export function compileGate(step: CaseFormStep): {
  ok: boolean;
  preview: StepPreview;
  vetoReason?: CompileKeepGreyReason;
} {
  const dateVeto = vetoNonCanonicalDate(step);
  const preview = previewFormStep(step, { policy: COMPILE_GATE_POLICY });
  if (dateVeto) return { ok: false, preview, vetoReason: dateVeto };
  return { ok: preview.backend === "playwright", preview };
}

function vetoNonCanonicalDate(step: CaseFormStep): CompileKeepGreyReason | null {
  const action = (step.action ?? "").trim();
  if (
    (/\d{1,2}:\d{2}(?::\d{2})?/.test(action) || /(?:按)?[周月]/.test(action)) &&
    /填|日期|开始填|结束填/.test(action)
  ) {
    return "datetime";
  }
  const parsed = parseDateAct(action);
  if (parsed?.kind === "single" && isRangeDateField(parsed.field)) {
    return "range_as_single";
  }
  return null;
}
```

`isRangeDateField("分发时间")` 与 `isRangeDateField("个例任务分发时间")` 均为 true。空步骤不计入绿/灰。

列表/编辑卡给人看的绿灰仍用 **live** `ui_exec_policy`。

### `classifyAfterRules`（有序算法，LLM 只吃 `try_llm`）

在规则之后、送 LLM 之前，对 **每个候选行**（含拆步后的行）执行。文件 `compile-classify.ts`。

```ts
import {
  ORAL_CODE,
  quotedDropdownOptions,
  resolveStepField,
} from "./compile-alias.js";

export function classifyAfterRules(
  step: CaseFormStep,
  prev?: CaseFormStep,
): {
  kind: ClassifyKind;
  reason?: CompileKeepGreyReason;
} {
  const gate = compileGate(step);
  if (gate.ok) return { kind: "canonical" };
  if (gate.vetoReason) return { kind: "keep_grey", reason: gate.vetoReason };

  const action = (step.action ?? "").trim();
  const expected = (step.expected ?? "").trim();
  const text = `${action}\n${expected}`;
  const ISO = /\d{4}-\d{2}-\d{2}/;

  // 1 — 任意一个 / 第一个可见（禁止收成精确点击）
  if (/任意一个|第一个可见|至少两/.test(text)) {
    return { kind: "keep_grey", reason: "first_visible" };
  }
  // 2 — 入口/导航
  if (/打开.{0,24}(页面|配置页)|进入.{0,24}(页面|配置)/.test(text)) {
    return { kind: "keep_grey", reason: "nav" };
  }
  // 3 — 业务结果
  if (/系统判定|为满足|页面加载成功/.test(text)) {
    return { kind: "keep_grey", reason: "business" };
  }
  // 4 — 像日期但无 YYYY-MM-DD
  if (
    /(?:报告)?日期|分发时间|选(?:择)?日期/.test(text) &&
    !ISO.test(text) &&
    !parseDateAct(action)
  ) {
    return { kind: "keep_grey", reason: "no_date" };
  }
  // 5 — 普通填写（非日期）
  if (
    /^(?:填写|输入|填入)/.test(action) &&
    !ISO.test(text) &&
    !parseDateAct(action)
  ) {
    return { kind: "keep_grey", reason: "plain_input" };
  }
  // 6 — 像下拉但无精确选项（无引号选项、无 编号+code）
  const hasExactOpt =
    quotedDropdownOptions(action).length > 0 ||
    ORAL_CODE.test(action);
  if (/选择|下拉|字典/.test(text) && !hasExactOpt) {
    return { kind: "keep_grey", reason: "no_option" };
  }
  // 7 — 有值/日期但解析不出字段（不扫别名表子串）
  if ((hasExactOpt || ISO.test(text)) && !resolveStepField(step, prev)) {
    return { kind: "keep_grey", reason: "no_field" };
  }
  return { kind: "try_llm" };
}
```

遍历候选时 `prev` = **来源/候选上一行**（拆步后的前一行；`splitOffset>0` 时仍用该来源步的前一条来源步）。

`no_generator` / `llm_*` **不是**本函数输出，由 core 在 LLM 段写入。

**分类金表**（`compile-classify.test.ts` 锁；「规则后」是 `compileByRules` 对该句的输出）：

| 输入 | 规则后 | classify | 送 LLM |
|------|--------|----------|--------|
| `选择中心编号271183` | `将「生成任务的中心」选择为「271183」` | canonical | 否 |
| `选择为 271183`（上一步字段「生成任务的中心」） | 同上 | canonical | 否 |
| `选择一个中心` | 原文 | `no_option` | 否 |
| `任意一个` | 原文 | `first_visible` | 否 |
| `选择报告日期` | 原文 | `no_date` | 否 |
| `打开项目进度配置页` | 原文 | `nav` | 否 |
| `系统判定为满足` | 原文 | `business` | 否 |
| `填写合同编号` | 原文 | `plain_input` | 否 |
| `将「分发时间」填 2026-07-01` | 原文（禁止单日） | `range_as_single` | 否 |
| `将「个例任务分发时间」填 2026-07-01` | 原文 | `range_as_single` | 否 |
| `把项目改成 219606`（规则未覆盖） | 原文 | `try_llm` | 是 |
| `选择 271183`（无上一步字段） | 原文 | `no_field` | 否 |

LLM **只**收到 `kind==="try_llm"` 的行。canonical / keep_grey **永不**进 prompt。过宽会把导航收成 `点击「项目」` 并过门禁变绿；过严则口语编号走不到规则（AC 11 应由 **规则**变绿，不依赖 LLM）。

### LLM 段

- `ctx.resolveLlm()`，与生成同一 settings/env。未配置：HTTP 仍 200；原 `try_llm` 行改 `no_generator`。
- **一批** JSON。输入 **仅** `try_llm` 行：

```json
{ "steps": [{ "index": 7, "action": "把项目改成 219606", "expected": "" }] }
```

`index` = **`candidateSteps` 数组下标**（拆步之后），不是 `sourceIndex`。输出必须回同一 index；未知 index **丢弃**。`kind` 只允许 `step` | `scroll`。scroll 仍走 `compileGate`（无 until 的 scroll 保持灰）。

- 模型句 `compileGate.ok` 才替换；否则该 index 保持规则后原文，`llm_rejected`。
- skills prompt：PRD 6.6 白名单；禁止编造期望/选项/日期；禁止「任意一个可见」；禁止别名表外字段名；禁止改规范句；禁止把「页面加载成功 / 系统判定为满足」收成字段断言。**不出现** Playwright / Midscene / aiAct。
- **两路 signal，禁止 `AbortSignal.any` 混在一起导致无法区分：**
  - `wallSignal`：`AbortSignal.timeout(60000)`，包整次 `compileCaseImpl`。触发 → **504**，响应无候选。
  - `llmSignal`：`AbortSignal.timeout(45000)`，**只**传给 `LlmClient.complete`。触发 / HTTP 5xx / 空内容 → **200**，这些行 `llm_failed`，规则段候选仍返回。

不要把编译套进 `BAA_GENERATOR_TIMEOUT_MS`（600s）。

#### `LlmClient` / `LlmComplete`（现网两套结构类型必须一起改）

```ts
// packages/llm/src/openai-compatible.ts
export interface LlmClient {
  complete(
    messages: ChatMessage[],
    opts?: { signal?: AbortSignal },
  ): Promise<string>;
}

// packages/skills/src/generate-case.ts — 字段对齐
export interface LlmComplete {
  configured: boolean;
  model: string | null;
  baseUrl?: string | null;
  source?: string | null;
  complete(
    messages: { role: "system" | "user" | "assistant"; content: string }[],
    opts?: { signal?: AbortSignal },
  ): Promise<string>;
}
```

`createOpenAICompatibleClient`：内部仍有 600s timer（生成默认）。若传入 `opts.signal`，用 `AbortSignal.any([internal, opts.signal])`（`engines.node >= 20`）作为 **fetch** 的 signal。无 outer signal 时行为与今日相同。

`@baa/llm` 增加单测：outer abort 在 600s 之前触发（mock fetch hanging）。去掉「无测试也过」的依赖：本 PR 起 `vitest run` 要有真实用例。

core 仍不依赖 `@baa/llm` 包；daemon composition 注入的对象必须满足带 signal 的 `complete`。

### 超时 / 失败表（与 AC 26 对齐的唯一表）

| 事件 | HTTP | Body | DB |
|------|------|------|-----|
| 来源 YAML 无法 `parseCaseYaml` | **400** `VALIDATION_FAILED` | 无候选 | 不改执行、不写 `compiled_from`。若本次已惰性回填来源则保留 |
| 整请求墙钟 60s（`wallSignal`） | **504** `COMPILE_TIMEOUT` | **无候选**（`partial=false`） | 不改执行、不写 `compiled_from`。惰性来源快照可已存在 |
| LLM 45s / 5xx / 空内容（`llmSignal`） | **200** | 候选；相关行 `llm_failed` | 不写 `compiled_from` |
| 规则段抛错（非校验） | **502** `COMPILE_FAILED` | 无候选 | 同超时（不写 compiled_from） |
| 未配置生成模型 | **200** | 候选；原 try_llm 行 `no_generator` | 不写 compiled_from |

**不是** 400 超时。`DomainError(..., 504)`；`statusOf` 增加 `httpStatus === 504 → 504`（今日会把 504 收成 500）。

PRD AC 26「编译超时或生成模型失败 → 提示失败；执行与指纹不变」：**超时** = 上表 504，前端提示失败且无三列；**生成模型失败** = 上表 200 降级（规则候选仍在，灰步写明原因）。若把 LLM 失败做成整次 5xx，未配置密钥时规则编译可用、配了密钥反而整单作废——与「规则段不依赖密钥」冲突。

### 幂等（金标）

对 `data/cases/sheng-cheng-ren-wu-{bi-tian,an-xiang-mu,an-hua-he-wu}.yaml`：`compileByRules` 后 `canonicalizeFormBody` 与编译前相等（trim 后的 action/expected/scroll 字段）。比较 **form**（`caseYamlToForm`，必要时再 `promoteQuotedClicks`），**不要**比 YAML dump。CI 读 git YAML，不以 sqlite 为测试真相。

### 人改候选

前端改候选后本地 `compileGate` 重算。接受不要求全绿。接受 = **整份**替换执行 steps，不按行号 merge。无草稿表。

---

## HTTP API / Zod DTO

LAYOUT：新字段 `@baa/schema` `api.ts` → daemon → api-client → web。现网 `CaseDetail` 是 **core 手写 interface**，不是 Zod。本期把 **HTTP 契约**放进 schema；core `toCaseDetail` 返回该类型（core 可 `export type CaseDetail = z.infer<typeof CaseDetailSchema>`，避免两份字段）。

### Zod（`packages/schema/src/api.ts`）

```ts
export const CompileStatusSchema = z.enum([
  "uncompiled",
  "compiled",
  "source_updated",
]);
export const PreviewCountsSchema = z.object({
  playwright: z.number().int().nonnegative(),
  midscene: z.number().int().nonnegative(),
});

export const CompileFormStepSchema = z.object({
  kind: z.enum(["step", "scroll"]).optional(),
  action: z.string().optional(),
  expected: z.string().optional(),
  scrollTarget: z.string().optional(),
  scrollDirection: z.enum(["up", "down", "left", "right"]).optional(),
  scrollType: z.string().optional(),
  scrollDistance: z.union([z.number(), z.literal("")]).optional(),
  scrollUntil: z.string().optional(),
});

export const AcceptCompileSchema = z.object({
  steps: z.array(CompileFormStepSchema).min(1),
});

export const StepPreviewDtoSchema = z.object({
  backend: z.enum(["playwright", "midscene"]),
  label: z.string(),
  hint: z.string(),
  canRewrite: z.boolean().optional(),
});

export const CompileCandidateStepSchema = CompileFormStepSchema.extend({
  key: z.string(),
  sourceIndex: z.number().int().nonnegative(),
  splitOffset: z.number().int().nonnegative(),
  gate: StepPreviewDtoSchema,
  canonical: z.boolean(),
  reason: z.string().nullable(),
  ruleApplied: z.string().optional(),
});

/** 列表项：无 yaml 正文 */
export const CaseListItemSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  status: z.string(),
  priority: z.string(),
  summary: z.string().nullable(),
  groupKey: z.string().nullable(),
  updatedAt: z.string(),
  compileStatus: CompileStatusSchema,
  sourceFingerprint: z.string().nullable(),
  compiledFromFingerprint: z.string().nullable(),
  previewCounts: PreviewCountsSchema,
});

export const CaseDetailSchema = CaseListItemSchema.extend({
  yamlBody: z.string(),
  sourceType: z.string(),
  sourceRef: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  createdAt: z.string(),
  sourceYamlBody: z.string().nullable(),
  executionDiverged: z.boolean(),
});

export const CompileCaseResultSchema = z.object({
  case: CaseDetailSchema,
  generatorConfigured: z.boolean(),
  elapsedMs: z.number(),
  sourceSteps: z.array(CompileFormStepSchema.extend({ key: z.string() })),
  candidateSteps: z.array(CompileCandidateStepSchema),
  executionSteps: z.array(CompileFormStepSchema.extend({ key: z.string() })),
  executionStepCountMismatch: z.boolean(),
  hint: z.string(),
});
```

**不要** `CompileCaseResult & CaseDetail`（`compileStatus` 重叠）。嵌套 `case`。

### ErrorCode

```ts
COMPILE_TIMEOUT: "COMPILE_TIMEOUT", // HTTP 504
COMPILE_FAILED: "COMPILE_FAILED",   // HTTP 502
```

**删除**草案里的 `COMPILE_CASE_NOT_SAVED`：路由必有 `:id`；未保存是 UI「请先保存用例再编译」，与「请先保存用例再运行」相同，不打 API。

`DomainError` 的 `code` 类型是 `ErrorCodeValue`，必须先加枚举。

### `AppServices` 增量

```ts
listCases(): Promise<CaseListItem[]>;
getCase(id: string): Promise<CaseDetail>;
compileCase(id: string): Promise<CompileCaseResult>;
acceptCompile(id: string, input: AcceptCompileRequest): Promise<CaseDetail>;
resetCaseExecution(id: string): Promise<CaseDetail>;
```

`toCaseDetail` / `listCases` **都**填 `compileStatus`、`previewCounts`。list 的 `previewCountsOf(row.yamlBody, parseUiExecPolicy(settings))` 在 **进程内** parse repo 行，**JSON 不返回** `yamlBody`。工作台 **只**用两指纹派生 `compileStatus`，**不要**再 parse YAML（已有 `listCaseHistory` N+1）。

`getCase.executionDiverged`：form-fp(exec) !== `source_fingerprint`（来源空则为 false）。

### 路由

`apps/daemon/src/app.ts`：

```
POST /api/cases/:id/compile
POST /api/cases/:id/compile/accept
POST /api/cases/:id/reset-execution
```

今日 **没有** `POST /api/cases/:id`（只有 PUT/DELETE/GET）。`POST /api/cases/generate` 与 `POST /api/cases/import/jira` 是静态段，保持注册在前即可。仍把三条 compile 路径写在 `:id` 的 GET/PUT **附近且完整子路径**，避免以后加 `POST /api/cases/:id` 误伤。

`statusOf`：

```ts
function statusOf(err: DomainError): 400 | 404 | 409 | 502 | 504 | 500 {
  if (err.httpStatus === 404) return 404;
  if (err.httpStatus === 409) return 409;
  if (err.httpStatus === 504) return 504;
  if (err.httpStatus === 502) return 502;
  if (err.httpStatus >= 500) return 500;
  return 400;
}
```

### `POST /api/cases/:id/compile`

Body `{}` 可省略。输入 **永远是库里的来源**。200 = `CompileCaseResult`。错误见超时表。未配置模型 → 200。

### `POST /api/cases/:id/compile/accept`

Body：`AcceptCompileSchema`。`CompileFormStep` **无 `key`**。实现：

1. 每步 `key: \`s-${random}\``（与 `plain-case.ts` `newKey` 同形），再 `formToCaseYaml`。
2. `formToCaseYaml` 今日只调 `promoteQuotedClicks` + `promoteFieldStateAsserts`，**不**调 `expandDropdownVerifySteps`——**单测锁死，禁止以后加进去**。
3. `parseCaseYaml` 失败 → 400。
4. `cases.update`：`yamlBody` + `checksum`；`compiledFromFingerprint = sourceFingerprint`；**省略** `sourceYamlBody`（不改来源）。
5. 立即保存。返回 `CaseDetail`。

**不**走 `updateCase`（未编译 update 会把执行同步到来源）。

金标「逐字相等」比较 **promote 后的 form 字段**，不是 YAML dump（accept 会把只读 expected 收成 `assertDom`）。

### `POST /api/cases/:id/reset-execution`

无来源 → 400 `VALIDATION_FAILED`。

```ts
const parsed = parseCaseYaml(current.sourceYamlBody);
const promoted = promoteCaseYamlSteps(parsed.data);
const yamlBody = ensureYamlId(caseYamlToYamlString(promoted), current.slug);
await ctx.cases.update(id, {
  yamlBody,
  checksum: checksum(yamlBody),
  compiledFromFingerprint: null, // 必须 !== undefined 才能写成 NULL
});
```

`ensureYamlId`（`packages/sources/src/jira/normalize.ts`）**只改** YAML 首行 `id:`。PRD 6.4 重置要轻量整理：故先 `promoteCaseYamlSteps`。Jira 来源已经过 `normalizedToForm` 的 quoted/field/scroll promote，通常幂等。

### api-client

```ts
compileCase(id: string): Promise<CompileCaseResult> {
  const ac = AbortSignal.timeout(65_000);
  try {
    return await request(`/api/cases/${id}/compile`, {
      method: "POST",
      signal: ac,
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
  } catch (err) {
    if (err instanceof BaaApiError && err.code === ErrorCode.COMPILE_TIMEOUT) throw err;
    if (err instanceof DOMException || (err instanceof Error && err.name === "AbortError")) {
      throw new BaaApiError(504, "编译超时，请重试", ErrorCode.COMPILE_TIMEOUT);
    }
    throw err;
  }
}
```

**必须**覆盖：今日 `request()` 把 fetch abort 映射成 `DAEMON_UNAVAILABLE`（「Network error」）。compile 专用包装；不要改坏其它 API 的 abort 语义。服务端 504 走 `!res.ok` 已带 `code`。

---

## Jira persist 变更

**改点就是** `persistJiraCase`（active ~1193 与 restore ~1223）。不要改 `updateCase` 来「顺便」跳过。

今日函数签名只返回 `{ action, case }`，内部 **没有** `warnings` 数组。`importJiraCasesImpl` 只赋 `warnings: normalized.warnings`。必须改返回值，否则 AC 4 文案进不了 HTTP。

```ts
async function persistJiraCase(...): Promise<{
  action: "created" | "updated" | "skipped";
  case: CaseDetail;
  executionPreserved: boolean;
  persistWarnings: string[];
}> {
  // skip / fail 分支：executionPreserved=false, persistWarnings=[]
}

// importJiraCasesImpl 成功项：
warnings: [...normalized.warnings, ...persisted.persistWarnings],
```

判定：**`const preserveExec = Boolean(row.compiledFromFingerprint)`**（覆盖 `source_updated`）。不要用 `deriveCompileStatus === "compiled"`。

active + `onExists==="update"`：

```ts
const sourceYamlBody = ensureYamlId(input.yamlBody, active.slug);
const fp = fingerprintYamlBody(sourceYamlBody);
if (preserveExec) {
  await ctx.cases.update(active.id, {
    name: input.name,
    // yamlBody 省略
    sourceType: "jira_test_case",
    sourceRef: input.sourceRef,
    sourceUrl: input.sourceUrl,
    priority: input.priority,
    summary: input.summary,
    groupKey: input.groupKey,
    sourceYamlBody,
    sourceFingerprint: fp,
    // compiledFromFingerprint 省略 → 保持 → 与新 fp 不等即为 source_updated
  });
  return {
    action: "updated",
    case: toCaseDetail(updated),
    executionPreserved: true,
    persistWarnings: ["已更新来源，执行正文未改（来源已更新）"],
  };
}
await ctx.cases.update(active.id, {
  name: input.name,
  yamlBody: sourceYamlBody,
  checksum: checksum(sourceYamlBody),
  sourceYamlBody,
  sourceFingerprint: fp,
  compiledFromFingerprint: null,
  // meta…
});
```

**restore 路径在 `restore()` 之后用同一 `preserveExec` 分支**（软删行若带 `compiledFromFingerprint` 仍只更新来源；复活 `status: "active"`）。

`onExists: "skip"`：不改行。

新建走 `createCase`（来源=执行，未编译）。

导入 **不得**自动 compile。`normalizedToForm` **继续不调** `expandDropdownVerifySteps`。

---

## 保存语义

`promoteCaseYamlSteps` 保留。不再把口语下拉/日期挂在 save 上。

```ts
async createCase(input) {
  // parse + promoteCaseYamlSteps + insert（与今日相同）
  const fp = fingerprintYamlBody(yamlBody);
  await ctx.cases.update(created.id, {
    checksum: checksum(yamlBody),
    sourceYamlBody: yamlBody,
    sourceFingerprint: fp,
    compiledFromFingerprint: null,
  });
}

async updateCase(id, input) {
  const preserveSource = Boolean(current.compiledFromFingerprint);
  const patch: UpdateCaseInput = { name, yamlBody, checksum, ...meta };
  if (!preserveSource) {
    patch.sourceYamlBody = yamlBody;
    patch.sourceFingerprint = fingerprintYamlBody(yamlBody);
    patch.compiledFromFingerprint = null;
  }
  return ctx.cases.update(id, patch);
}
```

`Boolean(compiledFromFingerprint)` 为 true 时（已编译或来源已更新）保存 **都不**改来源。generate `save: true` 走 `createCase`，未编译。

---

## Generate / 粘贴路径

入口保持分立，不得与「编译步骤」合成一按钮。

### `SYSTEM_PROMPT`

删除：「任意一个可见的试验编号」「与刚才不同的另一个选项」；把无精确名下拉导向截图。

保留：until 滚动、只读/红框、空期望不编造、session.ready。

增补：精确下拉（`将「化合物」选择为「A1」和「A10」` / 选择框+试验编号）；单日 `将「报告日期」填 YYYY-MM-DD`；区间 `开始填`/`结束填`；无精确值保持原文；勾选/引号点击规范句。

单测：`system` 含 `开始填` 与 `将「报告日期」填`；**不含** `任意一个可见的试验编号`。

### `expandDropdownVerifySteps`

现网 dualSwitch 会生成「选择当前项目下的一个可选值」；单段生成「打开并选择一个选项」。两者都要改。

1. 抽出精确选项：引号，或 `试验编号|中心编号|编号\s*([A-Za-z0-9._-]+)`。
2. 有精确名 → `将「${field}」选择为「${opt}」`（多项「和」）。已过 `parseDropdownAct` 不改。
3. 无精确名 → **原样保留**；warning `「${field}」下拉无精确选项，保持原文（将走视觉模型）」`。禁止那两句有害套话。
4. dualSwitch **同理**：无精确名 **不**拆成四步假选值。

`plain-case.test.ts` **两条**都改写（当前唯一用例是 dualSwitch）：

- dualSwitch 无精确名：steps 文本不含「选择一个可选值」「打开并选择一个选项」。
- 单段「验证下拉」+ `选择「A1」`：收成规范句且 `parseDropdownAct` 非 null。

Jira normalize 仍不调用此函数。

---

## Web UI

不新增第四 Tab。未保存新建：无来源折叠；点编译 →「请先保存用例再编译」（不打 API）。

### 客户端 dirty flag（AC 17 / 24 / 32）

编译输入永远是 **已保存来源**，不是未保存表单。

状态（打开/保存/接受/重置后都要刷新）：

```ts
lastSavedCanonical = canonicalizeFormBody(form); // 当前表单，刚与库对齐
sourceCanonical = sourceYamlBody
  ? canonicalizeFormBody(caseYamlToForm(parseCaseYaml(sourceYamlBody).data))
  : lastSavedCanonical; // 未编译：来源=执行
dirty = canonicalizeFormBody(form) !== lastSavedCanonical;
compileStatus = /* 从 getCase / accept / reset / save 响应刷新 */
```

点「编译步骤」/「按新来源编译」——**只认下表，不要再叠 `compileStatus !== uncompiled` 一律确认**：

| 条件 | 行为 |
|------|------|
| `uncompiled && dirty` | `confirm`：请先保存（编译输入是来源=上次保存的执行）。**确定 → 先 `save()` 再 `compileCase`**（只此一条路径，不要「确定后让用户自己再点保存」） |
| `canonicalizeFormBody(form) !== sourceCanonical` | `confirm`：将以来源重新编译，表单里改过的执行步骤在接受后会被覆盖。确定才请求 |
| 其余 | 直接编译，**不确认** |

推论（不要另写一套规则）：未编译且不 dirty → 来源==执行 → 不确认。金标已编译且不 dirty → form==source → 不确认。已编译口语改写后的执行 / 人手改过执行 → form≠source → 确认。

`acceptCompile` / `resetCaseExecution` / `save` / `openEdit` 成功后：**必须** `lastSavedCanonical = canonicalizeFormBody(form)`，并从响应刷新 `compileStatus`（以及 `sourceYamlBody` / `sourceCanonical`）。

**不**新增 `accepted_execution_fingerprint`。`getCase.executionDiverged` 仅展示库内执行≠来源；确认框用上表（客户端 form vs `sourceCanonical`）。

关闭弹窗有未接受候选：AC 32 原文确认。

### 平时 / 候选态

其余同前：折叠来源（1A）；`source_updated` 只黄条「按新来源编译」，不要第二颗「编译步骤」；2A 拉宽 `min(calc(100vw - 2.5rem), 1440px)` 且 ≥720；步骤卡默认收起；三列按候选行对齐；`splitOffset>0` 来源列「由上一步拆出」。

候选芯片：`compileGate`（schema）。执行卡：`previewFormStep(..., { policy: execPolicy })`。

AC 23：`midscene_only` 时候选门禁仍可绿；步骤卡灰；旁注「当前执行策略为全部走视觉」。

### 列表 / 工作台 / 设置

列表：编译状态文字 + `绿 n · 灰 m`（list DTO 的 live `previewCounts`）。改执行策略后 `refresh()`。

工作台：仅 `uncompiled` / `source_updated` 文字；不拦截运行；**不**算绿/灰。

设置文案：「用于「AI 转为规范句」和「编译步骤」，不覆盖 Midscene。」tab desc：`规范句转换与步骤编译`。

---

## Tests

禁止 CI 打真实 LLM / Jira / 浏览器。core 内存 CaseRepo（`services.test.ts` `unusedRepos`）必须长出三列，否则 update 抛错。

| 包 | 覆盖 |
|----|------|
| schema `compile-source.test.ts` | Issue 1 三条：改 name/source 不变 fp；assert 大白话 vs assertDom 同 fp；改 action 变 fp |
| schema `compile-rules.test.ts` | AC 11 口语+别名且事后 `parseDropdownAct` 非 null；`选择为 271183`+上一步字段；12 单日/区间；15–16 日期 veto；18 空期望；20 拆步；**不拆** `开始填 …，结束填`；21–22 金标 form 相等；`点击保存`→`点击「保存」`；已引号不改 |
| schema `compile-gate.test.ts` | AC 23：精确下拉 `ok`，函数无 policy 参数。`将「个例任务分发时间」填 …` 与 `将「分发时间」填 …` → `range_as_single` |
| schema `compile-classify.test.ts` | 分类金表整表（含 `选择 271183` 无 prev → `no_field`） |
| schema `plain-case.test.ts` | **改写 dualSwitch 旧用例** + 单段精确「A1」；皆不含「打开并选择一个选项」「选择一个可选值」（AC 28–29） |
| skills `generate-case.test.ts` | SYSTEM_PROMPT 日期模板；无「任意一个可见的试验编号」；coerce 无有害套话 |
| llm `openai-compatible.test.ts` | outer `signal` abort 早于 600s |
| data case-repo | 省略 `yamlBody` 执行不变；**`compiledFromFingerprint: null` 清成 null**；`mapCase` 返回三列；旧行三列 null → uncompiled。`:memory:` migrate 含 004（同 `run-repo.test.ts` 路径） |
| core persistJira | AC 1–2 新建经 `createCase` 来源已填；AC 3 未编译覆盖 yaml+source；AC 4 已编译不改 yaml/checksum/`compiledFromFingerprint`、改 source fp、状态 `source_updated`、warnings **拼接后**含精确 PRD 句；restore 已编译=只更新来源；`onExists: skip` 不变。对 **mapCase 后的 CaseRecord** 断言，不要只查 raw SQL |
| core compile-case / services | AC 17 未编译 update 后 compile 输入是新来源；accept 写 compiled_from；reset 指纹 null；墙钟 504 无候选且无 compiled_from；LLM 失败 200 + `llm_failed`；惰性回填超时后来源在、compiled_from 空；AC 23 list `previewCounts` 在 `midscene_only` 下 playwright=0（精确句 yaml 仍在） |
| core 内存 repo | 三字段读写 |
| web（可选） | `compileStatus → 徽章文案` 纯函数；确认谓词：`uncompiled&&dirty` / `form!==sourceCanonical`。不强制 RTL |

---

## Alternatives Considered

### A. 保存时静默改写

否决：来源对照、金标、缺字段名。

### B. Jira 导入时 LLM 改写

否决：有步骤禁止 LLM；批量确定性。

### C. 编写期约束编译器（定案）

规则 + 白名单 LLM + 门禁 + 人确认。

### D. compile 走 JobWorker

否决：Worker 仅 execute。

### E. 列表绿/灰纯客户端

否决：list HTTP 无 yamlBody → N+1。改为进程内 parse repo 行。

### F. 接受折进 `PUT /api/cases/:id`

否决：未编译 PUT 必须同步来源。

### G. 指纹 hash CaseStep YAML dump vs form JSON（定案 **form JSON**）

YAML dump 会因 `act`/`assert`/`assertDom` 编码差使金标假漂移。form JSON（`caseYamlToForm` + 固定键、无 `key`）与作者看到的操作/期望一致。

### H. 候选落库 vs 内存（定案 **内存/单次响应**）

取消即丢弃。不建 `case_compile_drafts`。Accept 整份替换 steps。

---

## Security & Privacy

| 威胁 | 缓解 | 严重度 |
|------|------|--------|
| 生成模型 key 进 YAML | 禁止 | 高 |
| Prompt 把导航收成精确点击 | classify 不送 LLM；门禁丢弃非白名单；人确认 | 中 |
| 编译附着已登录页 | 不调 CDP / resolveUi | 高 |
| 抢 execute | 不占 job | 中 |

本机单用户，无新鉴权。

---

## Observability

```
[baa] compile case=<id> rulesMs=.. llmSteps=n llmMs=.. gateGreen=n grey=n totalMs=..
[baa] compile timeout case=<id>
[baa] compile accept case=<id> steps=n
[baa] jira import key=… executionPreserved=true
```

无 key、无 prompt dump。无新 metrics。

---

## Rollout Plan

1. 无 feature flag。未配置生成模型时规则段可用。
2. 迁移 004 可空列；回滚=停路由。
3. 手测：金标幂等；Jira 再导入不冲已编译执行；`midscene_only` 门禁仍绿、卡片灰。
4. **禁止** `seedDefaults` 写 `ui_exec_policy` / compile key。
5. `packages/*` 改完必须 `pnpm build`。
6. **文档同期（PR7）：**
   - `docs/DATA.md`：`cases` 三列 + §10 迁移表写上 003（已存在）与 004。
   - `docs/PLAYWRIGHT-FIRST-UIDRIVER.design.md` 待办 #4 →「并入 compile rules，非保存时改写」。
   - `docs/LAYOUT.md` 5.3 脚注：web 可 import schema **纯函数**（`previewFormStep`、`compileGate`、`caseYamlToForm`、`canonicalizeFormBody`），不得 import Node 包。

---

## Risks

| 风险 | 严重度 | 缓解 |
|------|--------|------|
| YAML 编码导致金标假 `executionDiverged` | 高 | form JSON 指纹 + 单测 |
| `??` 清不掉 `compiledFromFingerprint` | 高 | 一律 `!== undefined`；null 单测 |
| `mapCase` 漏列 → Jira 永不跳过执行 | 高 | mapCase 单测 + persist 用 CaseRecord |
| 只改 `LlmComplete` 到不了 fetch | 高 | 同时改 `LlmClient`；llm 包 abort 单测 |
| 门禁先于 promote，跳过 `点击保存` | 高 | 规则顺序 0→1 |
| `分发时间` 单日句标绿、运行 miss | 高 | alias 后再 veto RANGE |
| LLM 默认 600s | 高 | 45s llmSignal + 60s wall；不复用生成超时 |
| classify 过宽/过窄 | 高 | 金表单测；LLM 只吃 try_llm |
| 拆 `，` 撕开区间日期 | 中 | 开始填/结束填不拆 |
| 弹窗全宽小屏 | 中 | min 720 / max 1440 / 三列横滑 |
| list parse YAML | 低 | 本机规模；进程内；工作台不算 |
| 惰性回填 vs AC 26 | 低 | 文档：只保证 compiled_from+执行 |
| `seedDefaults` 写 policy | 高 | 零 seed |
| HTTP 先于 Jira skip 合入 | 高 | PR 顺序：persist 在 accept 之前 |

---

## Open Questions

产品已锁。原「AC 26 整次失败 vs 降级 200」在本文超时表 **已拍板**（墙钟 504 无候选；LLM 失败 200 + `llm_failed`）。无剩余需产品再拍的项。

实现注：若 `JSON.stringify` 在未来环境改动键序——对象字面量键序已固定；不要改回 YAML dump。

---

## References

- `docs/requirements/用例步骤编译_需求文档.md`
- `docs/requirements/references/product-playbook.md` / `lessons-learned.md`
- `docs/PLAYWRIGHT-FIRST-UIDRIVER.design.md`
- `docs/JIRA-IMPORT.design.md`（persist 全量替换 yaml_body 将被收窄）
- `docs/LAYOUT.md` / `DATA.md` / `SPEC.md` / `Agents.md`
- `packages/schema/src/{field-state,dropdown-act,date-act,checkbox-act,plain-case}.ts`
- `packages/skills/src/generate-case.ts` `LlmComplete`
- `packages/llm/src/openai-compatible.ts` `LlmClient`
- `packages/core/src/services.ts` `persistJiraCase` / `createCase` / `updateCase`
- `packages/data/src/sqlite/case-repo.ts` `update` / `mapCase`
- `packages/ports/src/exec-policy.ts`
- `apps/daemon/src/app.ts` `statusOf`
- `apps/web/src/pages/AssetsPage.tsx`
- `data/cases/sheng-cheng-ren-wu-*.yaml`

---

## Key Decisions

| # | 决策 | 理由 |
|---|------|------|
| 1 | Option B 显式编译 + 人确认 | 产品锁 |
| 2 | 规则+门禁+classify+canonical 在 schema；改写在 skills；编排在 core | LAYOUT |
| 3 | 门禁写死 `playwright_first` + alias 日期 veto；不读 settings、不 seed | AC 23；schema 不依赖 ports |
| 4 | 三列可空；状态由指纹派生；迁移不回填 | 存量执行零改写 |
| 5 | `yaml_body` 唯一执行/导出正文 | DATA |
| 6 | 同步 HTTP；不占 execute | 与 generate/Jira 一致 |
| 7 | 未配置模型仍 200 | 规则不依赖密钥 |
| 8 | `Boolean(compiledFromFingerprint)` 时 Jira 只更新来源 | 含 source_updated |
| 9 | 未编译保存同步来源 | AC 17 |
| 10 | 接受/重置独立 POST | 避免 updateCase 同步来源 |
| 11 | list 绿/灰进程内 parse；候选芯片 `compileGate` | 无 N+1 HTTP；web 已用 schema 函数 |
| 12 | 别名写死；类型 ≠ 生成任务类型 | 无词典页 |
| 13 | expandDropdown 无精确名保持原文（单段+dualSwitch） | 现网测试就是 dualSwitch |
| 14 | 生成与编译按钮分立 | PRD 6.7 |
| 15 | 区间字段禁止单日句（含「分发时间」别名） | 运行 miss 不回退 VL |
| 16 | 编译成功 ≠ 运行通过 | 精确句找不到仍抛 |
| 17 | 来源已更新只显示「按新来源编译」 | 禁止双按钮 |
| 18 | LLM 一批、index=候选下标；墙钟与 LLM 两路 signal | 60s 预算可诊断 |
| 19 | hash 在 core；canonical 在 schema | 无 node:crypto |
| 20 | 工作台不拦截未编译 | 当 VL 跑 |
| 21 | **指纹 = form JSON**（`caseYamlToForm` + 固定键、无 key），不是 CaseStep YAML | 否则金标假漂移 |
| 22 | **`classifyAfterRules` 有序算法 + 金表**；LLM 只吃 `try_llm` | 否则无法实现 AC 13/14/19 |
| 23 | **规则先轻量整理，再门禁停口语** | `点击保存` 已是预览绿 |
| 24 | **确认谓词唯一**：`uncompiled && dirty` → save then compile；`form !== sourceCanonical` → 覆盖确认；否则不确认。金标不 dirty 不确认。不新增 accepted_execution_fingerprint | PRD 6.4；表与正文不得再分叉 |
| 25 | **超时表唯一**：YAML 400；墙钟 **504** 无候选；LLM 失败 **200** `llm_failed`。AC 26 实现注如上 | 规则编译在模型宕机时仍可用 |
| 26 | **同时改 `LlmClient` 与 `LlmComplete`**；fetch 合并 inner 600s 与 outer signal | 只改 skills 接口到不了网络 |
| 27 | **Repo 可空列 `!== undefined`**；`mapCase` 显式三列 | `null ?? current` 清不掉指纹 |
| 28 | **Jira persist 先于 compile HTTP/UI 合入** | 否则再导入冲掉已接受执行 |
| 29 | HTTP DTO 用 Zod 放 schema；`CaseDetail` 与 list 分 schema；compile 结果嵌套 `case`；去掉 `COMPILE_CASE_NOT_SAVED` | 现网 CaseDetail 在 core，契约必须可编译 |
| 30 | accept mint `key`；`formToCaseYaml` 禁止调用 expandDropdown | `CaseFormStep.key` 现网必填 |

---

## PR Plan

每 PR 可独立 review。**不要**在 Jira skip-execution 之前合并 accept HTTP——一旦有人接受编译，再导入仍会 `yamlBody` 全量覆盖，Option B 失去意义。

生成语料（停「打开并选择一个选项」）**不**依赖新列，可与规则 PR 并行。

### PR1 — Data: 列 + `!== undefined` + mapCase

- **标题：** `feat(data): cases source yaml and compile fingerprints`
- **文件：** `db/migrations/004_cases_compile_source.sql`；`packages/ports/src/case-repo.ts`；`packages/data/src/sqlite/case-repo.ts`（INSERT/UPDATE/mapCase）；data 单测（省略 yamlBody；**null 清空 compiledFromFingerprint**；legacy 三列 null；migrate `:memory:`）
- **依赖：** 无
- **说明：** **无 HTTP、不改 persist/save 行为。** 漏 mapCase 则后续 Jira 跳过恒 false。

### PR2 — Schema: 规则 / 门禁 / classify / form canonical

- **标题：** `feat(schema): compile rules, gate, classify, form fingerprint`
- **文件：** `compile-alias.ts` / `compile-rules.ts` / `compile-gate.ts` / `compile-classify.ts` / `compile-source.ts` / `compile-reasons.ts`；`index.ts`；对应单测 + 金标 YAML 夹具
- **依赖：** 无（可不叠 PR1）。**不含** `expandDropdownVerifySteps`（放 PR3）
- **说明：** 无 IO。锁 AC 11–22、分类金表、form 指纹稳定性、`分发时间` veto、`点击保存` 补引号。

### PR3 — Generate 语料 + expandDropdown（可与 PR2 并行）

- **标题：** `feat(skills): align generate corpus; stop harmful dropdown expand`
- **文件：** `packages/schema/src/plain-case.ts` `expandDropdownVerifySteps` + **改写 dualSwitch 与单段**测试；`packages/skills/src/generate-case.ts` `SYSTEM_PROMPT` / `coerceForm`；`generate-case.test.ts`
- **依赖：** 无新列。与 PR2 并行
- **说明：** 高价值、可先于编译器上线。不接 compile HTTP。

### PR4 — Save 语义 + Jira persist skip-execution（必须先于 accept）

- **标题：** `feat(cases): sync source on uncompiled save; preserve compiled execution on Jira re-import`
- **文件：** `packages/core/src/services.ts` `createCase` / `updateCase` / `persistJiraCase` / `importJiraCasesImpl`（warnings 拼接）；core 单测 AC 1–5；`fingerprintYamlBody` 用 PR2 helper
- **依赖：** PR1 + PR2
- **说明：** **本 PR 合入前不得 merge PR5。** createCase 仍两步 UPDATE checksum/来源。

### PR5 — LLM abort + 改写 skill + compile HTTP（仍无 UI）

- **标题：** `feat(compile): llm abort, compile/accept/reset HTTP`
- **文件：** `packages/llm` `LlmClient.complete` + 单测；skills `LlmComplete` + `compile-rewrite.ts`；schema `api.ts` Zod + `errors.ts`；`packages/core/src/compile-case.ts`；`AppServices` 三方法；`apps/daemon/src/app.ts` 路由 + `statusOf` 504；`packages/api-client` compile 包装 AbortError；list/get DTO 预览计数
- **依赖：** PR1–PR4（尤其 PR4）
- **说明：** 不占 JobWorker。超时表单测。内存 CaseRepo 长三列。

### PR6 — Assets 编译 UX

- **标题：** `feat(web): compile dialog, source panel, candidate columns`
- **文件：** `AssetsPage.tsx` / `styles.css`（来源 details、2A 拉宽、三列、列表编译列与绿/灰、dirty flag）
- **依赖：** PR5（及 PR4）
- **说明：** 1A/2A；来源已更新只一颗编译按钮；候选 `compileGate`；执行卡 live policy。

### PR7 — 工作台徽章 + 设置文案 + 文档交接

- **标题：** `feat(web): workbench compile badges and docs`
- **文件：** `WorkbenchPage.tsx`；`packages/core/src/workbench.ts` `compileStatus`；`SettingsPage.tsx`；`docs/DATA.md`；`docs/PLAYWRIGHT-FIRST-UIDRIVER.design.md` 待办 #4；`docs/LAYOUT.md` 纯函数脚注
- **依赖：** PR1 DTO 字段（工作台只要指纹）；徽章文案可与 PR6 并行，文档放本 PR
- **说明：** 不拦截运行。工作台 **不** parse YAML 算绿/灰。

### 刻意不做

- CLI compile、批量、别名词典页、seed policy、改 driver 失败回退、草稿表、`accepted_execution_fingerprint` 列。
