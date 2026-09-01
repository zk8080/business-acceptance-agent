# AGENTS.md

给编码 Agent 的常驻约定。本文件只写**换会话也会踩、错一次代价高**的硬规则。

当前分支、待办、本机用例名、踩坑叙事：**不要写进本文件**。先读 `docs/PLAYWRIGHT-FIRST-UIDRIVER.design.md` 文首「落地状态与下一轮交接」。

---

## 产品身份

- 本仓是 **业务验收 Agent**（YAML 资产 + SQLite + 工作台 + CDP 人登录 + 单 execute），**不是** Playwright Test 控制台。不要把用例编成 `spec.ts`，不要换 runner。
- 智能在**生成 / 编写**；执行不自由规划、不探索、不在跑的时候用模型决定走 Playwright 还是视觉模型（VL）。
- 判定「这句能不能走 DOM」用冻结启发式（`packages/schema` 解析 + `packages/drivers` 路由），**不要为此再调 LLM**。
- daemon 是唯一执行权威；Web / CLI 只打 HTTP。前端不直连 CDP、大模型或 Jira。
- `ui_driver_mode=midscene` 时未配密钥必须失败；**禁止**静默 noop 当验收通过。
- 同时只跑 1 个 execute。运行中暂停只在步骤之间停车，**不改 job 状态**。中止同样等当前步结束，然后 job/run 标 `aborted`，不再继续。
- 不自动登录、不填密码、不点「发送验证码」。人登录后 CDP 附着。

---

## 本机事实

- 用例正文真相是 **`data/baa.sqlite`，不在 git**。`data/cases/*.yaml` 是导出/交换副本，可能落后。不要双写「文件 + DB」两套真相。
- 改 `packages/*` 后必须 `pnpm build`，`apps/web` 才吃到新 schema / driver。
- 常用：`pnpm build` · `pnpm test` · `pnpm dev`（daemon + web）。daemon `http://127.0.0.1:7777`，web `http://127.0.0.1:5173`。
- 目标业务 UI 的 Ant 前缀是 **`susar-`**（`.susar-input` / `.susar-select` / `.susar-modal`），不是默认 `ant-`。`ant-` 只当回退。

---

## `ui_exec_policy`

三态：`playwright_first` | `midscene_only` | 空（跟随 `STAGE_DEFAULT`）。与 `ui_driver_mode` 正交。env 兜底 `BAA_UI_EXEC_POLICY`。

- 当前 `STAGE_DEFAULT` 是 **`playwright_first`**（PR2.1，门禁已过）。要锁回旧路径：设置里选「全部走 Midscene」。
- **禁止**在 `seedDefaults` 里写入 `ui_exec_policy`。seed 只在 key 缺失时写；一旦写入，改代码默认对已有 SQLite **永久无效**。
- 设置页「跟随默认」必须 PUT `ui_exec_policy: ""` 或 `clear_ui_exec_policy: true`。禁止 omit（清不掉已存值），禁止把解析后的生效值写回库。

---

## Playwright-first 红线

精确下拉 / 勾选 / 引号点击 / 日期：找不到或重名 **直接抛错，不回退 `aiAct`**。Midscene 会把「点击保存」理解成任务完成条件，校验失败就 Replan。

| 做 | 不要 |
|----|------|
| 选项必须写出精确名 | `.first()`；「第一个可见 / 任意一个 / 至少两（不写名）」继续 VL |
| 下拉：先把已开着的 `*-select-dropdown` 设 `pointer-events:none`，再 Playwright `click({ force: true })` 目标 `*-select-selector`（antd 认 **mousedown**）；先点唯一项；**点不到且面板已开**再 `fill` search | `HTMLElement.click()`（只派发 click，列表不开）；不静音就坐标 click（会点穿仍开着的「类型」列表：选「项目」变成「按化合物」）；一打开就填隐藏 search；面板没开还往 search 赋值 |
| 下拉还开着就再点选择器收起 | Esc（关掉 susar/antd Modal）；Enter（确认高亮或触发表单保存） |
| form-item 只认 class token **以 `-form-item` 结尾的根** | `[class*='form-item']`（会命中 `-row` / `-label` / `-control`） |
| Select 读 `*-select-selection-item`（或 title） | 读内部空 `type=search`（`assertDom` 会变成「(空)」） |
| 必填红框只认 `*-form-item-has-error` / `*-form-item-explain-error`（`fields.error: true`） | 比对「必填 / 请选择」文案；整页 `aiAssert`「都变红」 |
| `「名称」、「导出类型」必填；「描述」选填`（可前缀 `「新增」弹窗：`）认 label `*-form-item-required`，找不到/星号不符抛错，不回退 VL。口语「弹出…字段为」只轻量收成这句，不进目录 | 用视觉模型对截图数星号；把打开时的必填星号写成「校验失败」；把整段口语焊进 parse* |
| `弹窗关闭，提示「新增成功」` 等遮罩卸掉 + message，点保存后不要立刻截图 | 保存成功立刻 `aiAssert`（弹窗还开着）；把「能保存成功」当弹窗关闭 |
| `列表第一行「任务列表」为 0`：关键词是「列表第一行」，先等弹窗关再按表头读第一行 | 对截图猜第几行；用「新增成功」当路由去等弹窗 |
| `「名称」为「自动化测试-月度」的「任务列表」加 1`：列值定位唯一行再读单元格；加 N 对比点击该行前记下的数字 | 写成表单 `「名称」为「…」`（会去找 form-item）；对截图猜加了几 |
| 搜索框 `将「搜索框」输入为「文案」` 走列表 Input.Search / placeholder「请输入」，**只填不提交**。提交写 `点击「搜索图标」`（点 `*-input-search-button` 或外壳里的放大镜；没有按钮才回车） | 按 form-item label「搜索框」找；按字面找按钮文案「搜索图标」；把回车焊进「输入为」 |
| 搜索结果 `列表「名称」均含「关键字」`；清空后再搜 `列表「名称」不只含「关键字」`；`分页在第 1 页`。按表头读可见行 | 写「恢复全量列表」「该关键字」让视觉模型猜；编造「共 N 条」；对截图数行 |
| 表头漏斗 `点击「导出类型」列筛选`：按列名找唯一 `*-table-filter-trigger`。已开=面板里看得见勾选/确定，不是漏斗变蓝。确定/重置后等面板卸掉。面板里 `勾选` / `点击「确定」` / `点击「重置」` 走现句 | `点击「漏斗图标」`（没字、多列都会有）；`将「导出类型」选择为`（那是表单 Select）；把筛过的蓝漏斗当成面板还开着 |
| 漏斗里搜选项 `将「筛选项搜索」输入为「A10」`（也认 `在「在筛选项中搜索」输入「A10」`）：填面板里 placeholder「在筛选项中搜索」，**只填不回车** | `将「搜索框」输入为`（那是列表顶栏 Input.Search）；面板没开还往里填 |
| 列多选为或 `列表「导出类型」均为「周度存档」或「月度存档」`：可见行精确落在集合里 | 用 `均含` 塞两种值；对截图数「同时显示」；漏斗变蓝变灰 |
| 列值行操作 `点击「名称」为「自动化测试-周度」的「删除」`：唯一列 + 单元格精确等于值的唯一行，再点该行操作（有「操作」列则只在该列找）。无文本图标认 Tooltip / aria-label / title。固定列克隆按 `data-row-key` 合并，优先点 `*-cell-fix-right`。找不到或真·重名抛错 | `点击「删除」`（每行都有）；`点击列表第一行「删除」`（`.first()`）；把固定列的克隆行当成两行 |
| 空等 `等待 2 秒`（或 `等待 500 毫秒`）sleep，不打视觉 | `等待刷新` / `等待一会儿`（没数字） |
| checkbox 先找 `label.susar-checkbox-wrapper` | `[class*='-checkbox-wrapper']` |
| 读 label / option 用 `evaluate()` | `innerText()`（布局动画时默认等稳定 30s × N） |
| 滚动只改已解析容器的 `scrollTop` / `scrollLeft` | 裸 `scrollIntoViewIfNeeded`（会带动整页） |
| `hasText` 用整段边界（`A1` 不得命中 `A10`） | 子串模糊点选项 |
| `visibleCount === 1` 才点 | `locator.count()` 当可见数；多壳时不要自己排 z-index |
| 单日 `将「报告日期」填 YYYY-MM-DD`；日期时间 `将「开始时间」填 YYYY-MM-DD HH:mm:ss`（时:分:秒）；区间 `开始填 …、结束填 …`。点 `*-picker-cell-in-view[title=…]`，有时刻再点时分秒列 + 面板「确定」 | 把单日句塞进 RangePicker；`fill` readonly 日期 input；Esc/Enter 关日历（会关 Modal 或误保存）；丢掉时刻收成单日；仅时分的 TimePicker / 周月（未做） |
| 普通输入 `将「名称」输入为「文案」`；清空 `将「描述」清空`。form-item 根上可编辑 input/textarea | 用日期的「填」写文本；`fill` Select search / readonly picker；找不到回退 `aiInput` |
| `locator.evaluate(fn, arg, { timeout })` 超时在**第三参** | `evaluate(fn, { timeout: 800 })`（第二参是 arg，默认仍 30s；化合物选完后「生成任务的项目」会卡数分钟） |

`assertDom` 失败不回退 VL。无 `until` 的 `singleAction` 滚动仍走今日 `aiScroll`。

---

## 改哪里

| 意图 | 位置 |
|------|------|
| 句式能不能走 PW | `packages/schema`：`dropdown-act.ts` / `checkbox-act.ts` / `date-act.ts` / `input-act.ts` / `column-filter-act.ts` / `row-action-act.ts` / `row-cell-assert.ts` / `list-assert.ts` / `field-state.ts` / `plain-case.ts` |
| 点击 / 筛选 / 收起 / 滚动 / 日期点格 / 普通输入 / 搜索图标 / 列漏斗 / 列值行操作 / 列值单元格 / 列表列 | `packages/drivers/src/ui/locators.ts` |
| 字段断言、label、可见性、必填红框 class | `packages/drivers/src/ui/dom-assert.ts` |
| 步路由（PW → 抛错或 VL） | `packages/drivers/src/ui/midscene-ui-driver.ts` |
| 绿/灰预览（将走 PW / VL） | `previewFormStep`（`field-state.ts`）+ `apps/web` `AssetsPage`。卡片有操作+期望时，两边都能走 DOM 才标绿；一边 PW 一边 VL 标「操作 Playwright · 期望视觉」，不要当成点击也走了视觉 |
| policy 解析 | `packages/ports/src/exec-policy.ts`；注入在 `apps/daemon` `composition.resolveUi` |

路由关在 driver。skill 只认 `UiTools`，不要让 skill 知道 Playwright / Midscene。

包边界见 `docs/LAYOUT.md`：`apps/web` **不得**依赖 data / drivers / tools / skills / core / llm。`@baa/schema` 无 IO。业务只经 Repository，禁止 skill 裸 SQL。

改完相关包后跑对应用例（至少 `@baa/schema`、`@baa/drivers`），并更新交接文档文首状态——**不要**在本文件维护待办表。

---

## 先读哪份文档

| 文档 | 何时 |
|------|------|
| `docs/PLAYWRIGHT-FIRST-UIDRIVER.design.md` 文首交接 | 动 UiDriver / 用例句式 / policy **之前** |
| `docs/CASE-STEP-COMPILE.design.md` | 编写期编译（目录 / 规则 / 门禁 / 来源正文） |
| `docs/SPEC.md` | 产品与架构红线 |
| `docs/LAYOUT.md` | 包依赖白名单 |
| `docs/DATA.md` | SQLite、settings、artifacts |
| `docs/WORKBENCH-MIDSCENE-CHANGEPLAN.md` | 工作台 + Midscene 已落地范围 |
| `README.md` | 安装、CDP、env、操作台入口 |
| `PRODUCT.md` | UX 基调 |

不要把上述文档整节搬进本文件。
