# 设计文档：Playwright-first UiDriver（滚动 until-visible 优先）

| 项 | 内容 |
|----|------|
| **文档** | Playwright-first inside MidsceneUiDriver |
| **作者** | BAA / Grok |
| **日期** | 2026-08-19（交接更新 2026-08-24） |
| **状态** | PR1–PR5 + PR2.1 已落地；编写/搜索/列表筛选补丁在 `feat/authoring-compile-preview`。默认 `playwright_first` |
| **关联** | `docs/SPEC.md` · `docs/DATA.md` · `docs/LAYOUT.md` · `docs/WORKBENCH-MIDSCENE-CHANGEPLAN.md` |
| **仓** | `Documents/learn/business-acceptance-agent` |

---

## 落地状态与下一轮交接（2026-08-24）

新开会话请先读仓库根目录 `AGENTS.md`（常驻红线），再读本节（分支 / 待办 / 本机用例），然后按需翻后面的原文契约。编写期编译细节见 `docs/CASE-STEP-COMPILE.design.md`。

**编写管线（`feat/authoring-compile-preview`）：** 规范句目录 `packages/schema/src/canonical-catalog.ts`；粘贴主路径是「AI 转为规范句」→ 目录句 → `parse*`。规则解析只拆步。编译规则段不再猜口语下拉/日期。普通输入：`将「名称」输入为「文案」` / `将「描述」清空`（「填」只跟日期）。列表搜索拆两步：`将「搜索框」输入为「文案」` 只填；`点击「搜索图标」` 点 Input.Search 按钮/图标（不是按字面找「搜索图标」；无按钮才回车；**不要把回车焊进输入为**）。搜索结果：`列表「名称」均含「关键字」`；清空后再搜：`列表「名称」不只含「关键字」`；可加 `分页在第 1 页`。表头漏斗：`点击「导出类型」列筛选`（按列头找漏斗，不是 `点击「漏斗图标」`，也不是表单 `选择为`）。列多选为或：`列表「导出类型」均为「周度存档」或「月度存档」`（精确匹配，不要对漏斗颜色）。列值行操作：`点击「名称」为「自动化测试-周度」的「删除」`（唯一行；无文本图标认 Tooltip / aria-label / title；不要写 `点击「删除」` 或 `点击列表第一行「删除」`）。列值单元格：`「名称」为「自动化测试-月度」的「任务列表」加 1`（点该行时记下数字；不要写成表单 `「名称」为「…」`）。必填/选填星号：目录句 `「名称」、「导出类型」必填；「描述」选填`（可前缀 `「新增」弹窗：`），一步列完，不拆。口语「弹出…字段为」只轻量收成目录句。保存成功：`弹窗关闭，提示「新增成功」` 等遮罩卸掉；表格 `列表第一行「任务列表」为 0` 按表头读第一行。卡片绿/灰看操作+期望两边；一边 PW 一边 VL 标「操作 Playwright · 期望视觉」，不要当成点击也走了视觉。粘贴原文在 `source_plain_text`（`005`），否则无法再点「AI 转为规范句」。日期时间：`将「开始时间」填 YYYY-MM-DD HH:mm:ss`。**仍未做：** 仅时分的 TimePicker / 周月。

### 代码在哪

| 位置 | 说明 |
|------|------|
| 分支 | 工作分支 **`feat/authoring-compile-preview`**（叠在 execute-plan PR4 顶上） |
| 栈（已 push origin） | `execute-plan/6a629cdc-pr-1-…` → pr-2 → pr-5 → pr-3 → pr-4 |
| `origin/main` | 仍是改造前（`d2777ea`） |
| 用例正文 | 在本机 **`data/baa.sqlite`**，**不在 git** |

本地跑：`pnpm build && pnpm dev`。`STAGE_DEFAULT=playwright_first`（PR2.1，**不 seed**）。要锁回旧路径：设置 → 会话与执行 → **全部走 Midscene**。业务 UI 的 Ant 前缀是 **`susar-`**（`.susar-input` / `.susar-select` / `.susar-modal`），不是默认 `ant-`。

### 文档 PR 计划对照

| 文档项 | 状态 |
|--------|------|
| PR1 元数据 + `ui_exec_policy` 三态、不 seed | **已做** |
| PR2 scroll-until（容器 `scrollTop`，禁止裸 `scrollIntoViewIfNeeded`） | **已做** |
| PR3 Assets/import/generate 偏向 until | **已做** |
| PR4 引号 click / 可见消失 / 短 input / URL wait | **已做** |
| PR5 工作台/Runs backend 与 VL 计数 | **已做** |
| **PR2.1** 翻 `STAGE_DEFAULT=playwright_first` | **已做**（门禁 run `01M0BZFB0WABFXC4YWRFNE3DWE`：until / 精确下拉含化合物多选 / 勾选 `modelCalls=0`） |
| 文档「刻意不做」：Alt D until 循环、iframe/shadow、CI daemon | **仍不做** |

### 文档之后补上的能力（原文 v1 未写或写了「下拉必 VL」）

| 能力 | 入口 |
|------|------|
| 保存/粘贴/Jira/生成：只读+默认值 → `assertDom.fields`；`点击保存` → `点击「保存」` | `packages/schema/src/field-state.ts`，`promoteCaseYamlSteps` 在 `services` create/update |
| Assets 每步绿/灰预览（将走 PW / VL） | `previewFormStep` + `AssetsPage` |
| Assets 选中步骤卡片后在下方插入 | `AssetsPage`「在下方新增」菜单；顶栏 +步骤/+滚动插到选中卡后 |
| 运行中暂停/继续/中止 | `run-control.ts`；步骤之间停车。暂停不改 job 状态；中止把 job/run 标 `aborted`。工作台暂停/继续/中止 |
| `assertDom.fields`：`name` / `value` / `disabled` / `readonly` / `error`，失败不回退 VL | `dom-assert.ts`；精确 label 找 **form-item 根**。`error: true` **只认 class**：`*-form-item-has-error` / `*-form-item-explain-error`，不比对「必填」文案；折行外也能判 |
| 精确下拉：`类型选择为「…」`、`操作「项目」选择框：选择试验编号 219606`、`将「化合物」选择为「A1」和「A10」` | `parseDropdownAct` + `tryDropdownSelect(options[])`。先把已开着的 `*-select-dropdown` 设 `pointer-events:none`，再 Playwright `click({ force: true })` 目标 `*-select-selector`（antd 认 mousedown）。不要 `HTMLElement.click()`；不要**不静音**就坐标 click（会点穿仍开着的「类型」列表）。开一次、先点唯一项；**点不到且面板已开** 再往 search `fill`。已选跳过（「219606」=「219606 项目A」）；点完若下拉还开着则再点选择器收起，**不用 Esc**。找不到/重名抛错，不回退 `aiAct`。**「第一个可见 / 任意一个 / 至少两个（不写名）」仍 VL** |
| Checkbox 组：`勾选「邮件」` / `在「汇总文件要求」中勾选「邮件」和「递交信」` | `parseCheckboxAct` + `tryCheckboxCheck`。先找 **`label.susar-checkbox-wrapper`**（其次 `ant-` / `label[class$=-checkbox-wrapper]`），不要用宽泛的 `[class*='-checkbox-wrapper']`。多项必须写出每个选项名 |
| 日期：单日 `将「报告日期」填 2026-07-01`（也认 `填写` / `选择` / `改为`）；日期时间 `将「开始时间」填 2026-08-24 10:00:00`（`HH:mm` 补秒 `00`）；区间 `将「个例任务分发时间」开始填 2026-07-01、结束填 2026-07-10` | `parseDateAct` + `tryDateFill` / `tryDateRangeFill`。**readonly** `susar-picker`（1 个 input）或 `susar-picker-range`（开始/结束 2 个）。点日历 **`*-picker-cell-in-view[title=YYYY-MM-DD]`**，有时刻再点 `*-picker-time-panel-column` 时分秒（列容器 `scrollTop`，不 `scrollIntoViewIfNeeded`），再点面板 `*-picker-ok` / 「确定」，**不用 Esc/Enter**（会关 Modal 或误保存）。单日句遇到 Range（2 input）当 miss，不猜开始。带时刻的句遇到没有时间列的日历当 miss。`选择为` 仍是下拉。找不到或重名抛错，不回退 `aiAct`。**未做：** 仅时分的 TimePicker / 周月选择器 |
| 普通输入 / 清空 / 搜索框 | `parseInputAct` + `tryTextInputFill`。`将「名称」输入为「文案」` 走 form-item；`将「搜索框」输入为「文案」` 走列表顶栏 Input.Search / placeholder「请输入…」，**只填不提交**。提交是目录句 `点击「搜索图标」`：点 `*-input-search-button` 或 suffix 放大镜，没有按钮才在搜索框回车。图标按钮没有「搜索图标」四个字，不按字面找。找不到或重名抛错，不回退 VL |
| 必填/选填星号 | `parseRequiredMarkAsserts` + `assertDom.fields.required`。目录句 `「新增」弹窗：「名称」、「导出类型」、「化合物」必填；「描述」选填`（一步，不拆）。**必填=label `*-form-item-required`**，不是校验失败红框。口语 `弹出「新增」弹窗，字段为：名称（必填）…` 只经 `rewriteOralFieldMarks` 收成目录句（保存/编译/存量执行），不进目录。找不到或星号不符抛错，不回退 `aiAssert`。卡片同时有操作和期望时两边都能走 DOM 才标绿 |
| 弹窗关闭 / 成功提示 | `parseDismissResultAssert` + `waitModalClosed` / `waitToastVisible`。目录句 `弹窗关闭，提示「新增成功」` |
| 列表第一行 | 关键词是「列表第一行」：先等弹窗/遮罩卸掉，再按表头读第一行单元格。目录句 `列表第一行「任务列表」为 0`。句中若带「新增成功」只当 toast，不当路由。没有「列」为「值」时等关弹窗后再视觉看第一行 |
| 列表筛选 / 恢复 | `列表「名称」均含「关键字」` / `列表「名称」不只含「关键字」` / `分页在第 1 页`。按表头读可见行，不看截图。不要写「恢复全量列表」「该关键字」。口语只在编译时用上一步搜索框输入收成目录句，不发明共 N 条 |
| 表头漏斗 | `parseColumnFilterAct` + `tryColumnFilterClick`。目录句 `点击「导出类型」列筛选`：唯一列头 `*-table-filter-trigger`。**已开=面板里看得见勾选/确定**，不是漏斗变蓝或 trigger 残留 `dropdown-open`。确定/重置后等面板卸掉再点下一次。找不到/重名抛错，不回退 VL。不要写 `点击「漏斗图标」`，不要收成 `将「导出类型」选择为` |
| 筛选项搜索 | `将「筛选项搜索」输入为「A10」`（也认 `在「在筛选项中搜索」输入「A10」` / `将「在筛选项中搜索」清空`）。填已打开漏斗面板里的搜索框，只填不回车。不要用列表 `将「搜索框」输入为` |
| 列值属于集合 | `列表「导出类型」均为「周度存档」或「月度存档」`：可见行精确等于集合中某一项。`均含` 仍是单针子串。空表当 miss |
| 列值行操作 | `parseRowActionClick` + `tryRowActionClick`。目录句 `点击「名称」为「自动化测试-周度」的「删除」`：唯一表头列 + 单元格精确等于值的唯一行，再点该行「操作」（无「操作」列则在该行找）。无文本图标认 Tooltip / aria-label / title。antd 固定列会克隆行：按 `data-row-key`（否则同一 y）合并，优先点 `*-table-cell-fix-right`。找不到或重名抛错，不回退 VL。不要写 `点击「删除」` 或 `点击列表第一行「删除」` |
| 列值单元格 | `parseRowCellAssert` + `assertKeyedRowCell`。目录句 `「名称」为「自动化测试-月度」的「任务列表」加 1`（点该行操作时记下数字，再比当前值）；绝对值 `…的「任务列表」为 1`。口语 `…的任务列表数字加1` 执行认。先等弹窗关。找不到/重名抛错，不回退 VL。不要写成表单 `「名称」为「…」`（会去找 form-item） |

### 本机用例（SQLite）

生成任务已拆成三条（原合并用例 `sheng-cheng-ren-wu-ru-kou-yu-dan-kuang` **已归档**）：

| slug | 名称 | 覆盖 |
|------|------|------|
| `sheng-cheng-ren-wu-bi-tian` | 生成任务 · 空保存必填校验 | 按项目类型下空保存，`fields.error: true` 认错误 class；点「取消」关掉弹窗 |
| `sheng-cheng-ren-wu-an-xiang-mu` | 生成任务 · 按项目生成中心任务 | 项目 `219606` / 中心 `271183` / 角色 `主要研究者` → 保存消失 |
| `sheng-cheng-ren-wu-an-hua-he-wu` | 生成任务 · 按化合物生成中心任务 | 化合物 `A1`+`A10` / 项目 `212358` / 中心 `258083` → 保存消失 |
| `sheng-cheng-ren-wu-dan-chuang-gun-dong-dao-ke-jian` | 生成任务弹窗滚动直到底部字段可见 | 短滚动门禁 |
| `export-management-search` | 导出管理搜索 | 搜索框只填 + `点击「搜索图标」`；筛选 `列表「名称」均含`；清空后再搜 `不只含` |
| `export-type-filter` | 导出管理-导出类型漏斗筛选 | `点击「导出类型」列筛选` + 勾选/确定/重置；单选 `均含`；多选或 `均为「周度存档」或「月度存档」`；重置后 `不只含`。前置：列表已有两种导出类型 |

导出副本在 `data/cases/*.yaml`（进 git；**SQLite 仍是运行真相**）。空保存不比对「必填」文案。已删仍有效：日期先后、去空格、反复切类型（那些还是视觉/用例噪音）。
- 已改精确 PW：化合物 `A1`/`A10`；项目 `219606` / `212358`；中心 `271183` / `258083`；角色 `主要研究者`；区间日期 `2026-07-01`～`2026-07-10`。
- **RangePicker 本机已跑通**（`个例任务分发时间`，run `01M0C0CW9NKP46BHHQ98KWCXEY`，`date-range` `modelCalls=0`）。
- **单日 DatePicker：不要往本用例加。** 生成任务弹窗没有单日字段；硬写 `将「报告日期」填 …` 会找不到并抛错。代码 + fixture 已覆盖（`tryDateFill`、miss 不回退 VL）。本机验收单日要另开**短用例**，且必须点到业务里真的是一个 `susar-picker` 的表单项（列表上的「首次报告日期 / Day0 / 研究者获知日期」多半是列，不是可填控件）。还不知道字段就先别开。
- 残留 `act: DOM断言` 已收成大白话并 promote 为 `assertDom`。编写页从 YAML 还原时用 `formatAssertDomPlain`，卡片「期望」显示 `「生成任务的中心名称」不可改` / `「生成任务类型」为「汇总分发」且不可改`，**不再**显示 `DOM断言 scope=`。`act()` 仍兼容旧编码。导出 YAML 落后于 SQLite（先不管）。

### 本机验证里踩过的坑

- 步骤 4 `assertDom`「类型」应为「按项目生成中心任务」、实际「(空)」：控件是 **susar-select**，展示文案在 `selection-item`，`getByLabel` 落到空的 `type=search` input。已修（`readControlValue` 爬 Select 根）。
- 步骤 23 `assertDom`「生成任务类型」匹配到多个控件：antd 同时有 `susar-form-item` 和 `susar-form-item-row`，旧选择器 `[class*='form-item']` 双边命中。已改为只认 form-item **根**。该字段是只读 **susar-input**（默认「汇总分发」），和「类型」不是同一个字段。
- 步骤 25 `点击「保存」` 报 `Replanned 40 times`：用例本意是**单击**触发必填红框（下一步才 assert），不是保存成功。PW 没点到按钮（antd 两字文案常为「保 存」；且当时 miss 会回退 `aiAct`），Midscene 把「点击保存」理解成任务完成条件，校验失败就反复 Tap。已改：弹窗 footer 优先 + 忽略中间空格；**精确引号点击不再回退 aiAct**。
- 步骤 26 视觉断言「项目、分发时间、中心、汇总文件要求都变红且下方提示必填」失败：滚动条把上半截字段滚出视口，截图里只剩红星号。这是**用例写法问题**，不是产品没校验。必填已拆成独立用例 `sheng-cheng-ren-wu-bi-tian`，用 `fields.error: true` 认错误 class，不再整页视觉。
- 第一次保存成功后第二次点「生成任务」找不到：弹窗标题也叫「生成任务」，关闭动画时 click 还锁在 dialog 里，点到标题而不是工具栏。不要傻 sleep。`「保存」消失` 会等到 mask/dialog 卸掉；弹窗里没有该按钮则回退到页面。用例在两条路径之间加了 `「生成任务」可见`。
- 类型下拉打开后一律往隐藏 `input[type=search]` 填选项名：非筛选 Select 列表被搅空。已改成**先点唯一项，点不到再筛选**。
- 选完下拉按 Esc 收起：单选列表已关，Esc 落到 susar/antd Modal，整窗关掉。已改成**不用 Esc**，还开着就再点选择器。Enter 也不用（会确认高亮或触发表单保存）。
- 「生成任务的项目」选 212358 卡约 5 分钟：`findFieldControl` 对每个 form-item `innerText()` 等稳定（默认 30s），化合物多选后布局还在动。已改成 `evaluate` 读文本。
- 「生成任务的项目」选 `212358` 报假重名：截图里列表只有一项，但 `SELECT_DROPDOWN_OPEN_SEL` 把 **dropdown 面板 + 内层 `role=listbox`** 合成 2 个 root，`getByRole('option')` / `[class*='-select-item']` 把同一行（option + `*-select-item-option-content`）数成两个。已改：只认 dropdown **面板**、option **行**；按面板分别找；嵌套节点去重。真·两个兄弟选项同名仍抛，不 `.first()`。
- 日期 input 是 **readonly**，不能 `fill`；点日历格。区间是 `susar-picker-range` 两个 input；单日是 `susar-picker` 一个 input。日历关窗不用 Esc（会关 Modal）。
- 「生成任务的项目」选 `212358` 卡几分钟、项就在第一页（本机复现：form-item `label.evaluate({timeout:800})` 仍等了 **30000ms**）。两层原因：① `locator.evaluate(fn, { timeout: 800 })` 的第二参是 **arg 不是 options**，超时没生效，默认仍 30s；② `getByLabel` 命中 Select 内部空的 `type=search`，`click`/`evaluateHandle` 要等布局稳定，化合物多选后表单还在动。已改：按 label 标 `*-select-selector`；`evaluate(fn, arg, { timeout })` 必须第三参才是超时。选项用 `evaluate` 对**行** dispatch 鼠标事件（`title`/文案，无 `role=option` 也能点）。找不到且面板已开再往该字段的 search `fill({ force: true })`。
- 步骤 5 选「项目」`219606` 报 miss，截图里框里却有 `219606`：`HTMLElement.click()` 只派发 `click`，**不派发 mousedown**。rc-select / antd 在 **mousedown** 打开下拉。列表没开，随后把 search `input.value` 设成 `219606`（看起来像选中）。已改：静音已开下拉后 Playwright `click({ force: true })`（可信 mousedown）；**面板没开不要往 search 填**；筛选用 `fill`，不要裸赋值。
- 选「按项目生成中心任务」后页面变成「按化合物」（run `01M0CG8ZAFH623F9Y5H96K1EEA`）：步骤 4 `assertDom` 仍是按项目，步骤 5 坐标点「项目」时类型列表还开着、盖在项目选择器上，mouseup 点到「按化合物」。已改：打开前把已有 `*-select-dropdown` 设 `pointer-events:none`，再点目标选择器；点选项从最新面板开始、对行节点 dispatch。单测锁：类型选项盖住项目选择器时不得改类型。
- `将「搜索框」输入为` 报找不到 form-item「搜索框」：列表顶栏是 antd **Input.Search**，没有 form-item label。已改：`isSearchInputField` 走 `*-input-search` / placeholder「请输入」，不是表单项。
- `点击「搜索图标」` 报找不到按钮：精确单击按**按钮上的字**找，放大镜没有「搜索图标」四个字。已改：点 `*-input-search-button` 或外壳里的 `icon-search` / `aria-label=search`；没有按钮才回车。**不要**把回车焊进「输入为」（句子只说填）。
- 编写页灰、运行记录 PW：YAML 相邻 `act` + `assert` 在表单合成一张卡；期望「列表只剩…」仍是口语时整张标视觉。已改：两边不全绿时标「操作 Playwright · 期望视觉」。
- `恢复全量列表` 视觉失败（run `01M0HPE9KFE0JF6VSFAW7ZNJYX`）：截图已是空搜索框 + 共 8 条，模型按字面找「恢复全量列表」四字，还把 8 行说成 1 条。已改目录句 `列表「名称」均含 / 不只含` + `分页在第 1 页`，按表头读单元格，不看截图。口语「该关键字 / 恢复全量列表」只在编译时用上一步搜索框输入收成目录句，不发明共 N 条。
- `勾选「月度存档」` 找不到（run `01M0RRD5RDWHF900TJ269S1J2E`）：第一次漏斗筛完漏斗变蓝，面板已关，第二次 `点击「导出类型」列筛选` 把 trigger 的 open/aria-expanded 残留当成已打开就跳过。截图是关着的面板。已改：只有面板里真有勾选/确定才算开着；点确定/重置后等面板卸掉；关着再点一次。
- `点击「名称」为「自动化测试-周度」的「新增导出任务」` 报多行（run `01M0SBQ7RBTVRSA3CF7G49RRK8`）：截图里名称唯一，「操作」是右侧固定列。antd 把同一行克隆进主表 + `*-cell-fix-right`，旧逻辑把两个 table-container 当成两行。已改：按 `data-row-key`（没有则同一 y）合并克隆，优先点固定列上的按钮。真·两行同名仍抛错。
- 同上句随后报该行多个「新增导出任务」（run `01M0SD7Z1KD7R6CJB83WKVZ2P9`，1.6s）：操作列是编辑 / + / 删除三个无文本图标，认 Tooltip。hover 到 + 后「新增导出任务」还没卸，下一个图标也被算成命中。已改：只认当前图标的 `aria-describedby` 或对准该图标的 Tooltip，不把残留气泡算成第二个。

### 本轮已做：下拉多选走 Playwright（精确名）；没有做「第一个可见」（2026-08-18）

讨论结论：工程量都不大，贵的是验收含义变飘。

| 需求 | 开发成本 | 风险 | 决策 |
|------|----------|------|------|
| **写死每个选项名的多选**，如 `将「化合物」选择为「A1」和「A10」` | **低** | 中：点完关不关面板、已选再点会取消、多选 tag DOM 和单选不同、虚拟列表 | **已做**。句式对齐 checkbox；找不到或重名直接抛，不回退 VL |
| **「第一个可见 / 任意一个」** | 低（`.first()`） | **高**：排序/权限/接口一变就点错；虚拟列表 DOM 第一项 ≠ 看见的第一项；点到「请选择」「暂无数据」或 disabled；残留 hidden dropdown 抢 first | **仍不做**。继续 VL，或改用例写成精确编号（`将「生成任务的中心」选择为「CES01」`） |
| **「至少两个不同的」但不写名** | 中 | 和高：不知道测的是哪两个 | **仍不做**。必须写出名字 |

**落地对照：**

1. `packages/schema/src/dropdown-act.ts`：解析 `将「化合物」选择为「甲」和「乙」` / `在弹窗中操作「化合物」选择框：选择「甲」、「乙」`。**继续 veto**：`第一个可见` `至少两` `任意一个` `筛选后选择`（无精确名）。
2. `tryDropdownSelect(page, field, options: string[])`：静音已开下拉 → Playwright `click({ force: true })` 打开（antd 认 mousedown）；先点唯一 option（最新面板优先）；点不到且面板已开再 `fill` search（虚拟列表）；已选则跳过；还开着再点选择器收起，**不用 Esc/Enter**。不要 `HTMLElement.click()`，不要不静音就坐标 click。选择器：`role=option` / `*-select-item`，前缀 **`susar-`**。`hasText` 用整段正则，避免 `A1` 命中 `A10`。文案可以是 `219606 项目A`。
3. `previewFormStep`：精确多选 = 将走 Playwright；「第一个可见」仍灰。
4. 用例：化合物 `A1`/`A10`，项目/中心/角色已写精确名。生成任务拆成必填 / 按项目 / 按化合物 三条；YAML 在 `data/cases/`。
5. 单测：两个 option 都点上、`modelCalls=0`；miss 不回退 `aiAct`；「第一个可见」`parseDropdownAct === null`；选完弹窗还在；mousedown 才打开 + 虚拟列表筛选；面板没开不往 search 填；类型选项盖住项目选择器时不得改类型。日期：Range / 单日点格 `modelCalls=0`，miss 不回退 VL。
6. 精确下拉失败不回退 `aiAct`（与勾选/精确点击相同）。**单选精确选项同样不再回退。**

**不要做（仍有效）：** `.first()`、换 Playwright Test runner、seed `ui_exec_policy`、执行期用 AI 判 PW/VL。

### 待办（按序）

| # | 项 | 状态 |
|---|----|------|
| 1 | 开实验开关跑通两条生成任务主路径；until / 精确下拉（含化合物多选）/ 勾选绿步 `modelCalls=0` | **已做**。残留 `act: DOM断言` 已改走 `assertDom`（预览/记录应一致，不再 VL） |
| 2 | **PR2.1** 翻 `STAGE_DEFAULT=playwright_first`（门禁：上一条绿步 0 VL） | **已做** |
| 3 | 日期控件 Playwright | **已做** RangePicker 本机跑通；单日 DatePicker 代码+fixture 已补。**不新开生成任务用例**；单日本机验收等有真实单日字段再写短用例 |
| 4 | 编写期把口语收成规范句（保存时 `选择中心编号271183` → `选择为「271183」`） | **已做编译管线**（目录 + 规则拆步 + AI 改写 + 门禁）。规则段仍不猜无字段名的口语下拉 |
| 5 | 必填红框用 `assertDom` 认 `form-item-explain`（若要加回空保存用例） | **已做**。`fields.error: true/false` 只认错误 class，不比对文案。独立用例 `sheng-cheng-ren-wu-bi-tian` |
| 6 | `feat/authoring-compile-preview` 补进文档栈 / 开 PR；用例 YAML 导出进仓库 | YAML 已进 `data/cases/*.yaml`（sqlite 仍 ignore）。**开 PR / 补进文档栈未做** |

### 新会话最小上下文

```
仓：/Users/zhangkang/Documents/learn/business-acceptance-agent
分支：feat/authoring-compile-preview
红线：AGENTS.md（常驻）
文档：docs/PLAYWRIGHT-FIRST-UIDRIVER.design.md（先读本节）
前缀：susar- 不是 ant-
开关：STAGE_DEFAULT=playwright_first（不 seed；锁回旧路径选 midscene_only）
已做：精确单选/多选 PW；静音残留下拉再打开；点不到且面板已开再 fill；不 Esc；勾选；RangePicker 本机 + DatePicker fixture；日期时间 `将「开始时间」填 YYYY-MM-DD HH:mm:ss`；选中卡下方插步；运行暂停/中止；PR2.1 默认；AGENTS.md 入库；必填红框只认错误 class；生成任务拆成必填/按项目/按化合物；普通输入「输入为 / 清空」（「填」只跟日期/日期时间）；搜索框只填 + 点击「搜索图标」；列表均含/不只含/分页；表头漏斗 `点击「列」列筛选` + 列值 `均为「A」或「B」`；列值行操作 `点击「名称」为「…」的「删除」`；列值单元格 `「名称」为「…」的「任务列表」加 1`（点该行时记下数字）；保存时 `等待 2 秒`+期望仍配回一张卡；「字段」必填/选填星号（一步目录句）+ 卡片操作/期望同时绿才标 PW；混合卡标「操作 Playwright · 期望视觉」
待做：开 PR / 补进文档栈。单日 DatePicker 本机用例：有真实字段再说，别塞进生成任务。仅时分的 TimePicker / 周月仍未做。点筛选面板外空白 / 漏斗激活色 / 点击列表第一行「删除」 不做。
入口：dropdown-act.ts + date-act.ts + input-act.ts + column-filter-act.ts + row-action-act.ts + list-assert.ts + tryDropdownSelect / tryDateFill / tryDateRangeFill / tryTextInputFill / tryColumnFilterClick / tryRowActionClick / tryQuotedClick / assertListFilter；必填红框 `fields.error: true`（只认 class）
```

---

## Overview

BAA 已是完整的验收 Agent：YAML 用例资产、SQLite 真相、JobWorker 单 execute、CDP `connectOverCDP`、`session_ready` 门禁、工作台、Jira/LLM 生成、Midscene 视觉执行。当前痛点不是「缺 Playwright Test runner」，而是 **几乎每一步都走 Midscene VL**（`aiAct` / `aiInput` / `aiAssert` / `aiWaitFor` / `aiScroll`）。滚动尤其差：作者必须猜 `distance` / `scrollType: singleAction`，`until` 只是滚完之后的 `aiWaitFor`，滚不到目标就失败或误滚页面。

本设计 **不换 runner、不把 YAML 编成 spec.ts**。在现有 `MidsceneUiDriver`（`packages/drivers/src/ui/midscene-ui-driver.ts`）内落地 **Playwright-first**：确定性 locate/fill/visible/容器内滚动先走 DOM；只有冻结启发式判定「不够简单」或 DOM 失败时才回退 Midscene。**有 `until` 且 `playwright_first`** 时滚动语义改为滚到目标可见（只改已解析容器的 `scrollTop`/`scrollLeft` + rAF 增量）；无 `until` 的 `singleAction` 保持今日 `aiScroll`。`assertDom`（`dom-assert.ts`）已是该模式的样板。

**量化目标（表单密集型业务 case，典型 8–15 步，在 PR4 + 默认 `playwright_first` 之后）：** VL 调用次数下降 **≥50%**。scroll-until 在非虚拟列表弹窗上 **0 次模型调用** 是 **PR2 手工门禁**（真实 antd 弹窗 case），不是 fixture 单测的退出标准，也不是 PR2 改全局默认的理由。

不改变「`ui_driver_mode=midscene` 时 `resolveUi` 仍要求 Midscene 密钥」红线：未配置不得开跑。`ensureAgent` 只延迟到第一次 VL 调用，以免纯 PW 步生成空 HTML；**不能**因此让无密钥的 midscene 模式跑完全 PW case 并标为验收通过。

---

## Background & Motivation

### 当前执行路径（已落地，不变的外壳）

```text
POST /api/runs
  → JobWorker（packages/core/src/job-worker.ts）
  → runExecuteJob（packages/core/src/execute-pipeline.ts）
  → sessionReady（CDP attach + select_page + bringToFront）
  → composition.resolveUi() → MidsceneUiDriver + createUiTools
  → verifySuite / verifyCase（packages/skills）
  → run_cases / run_steps + artifacts + midscene HTML
```

`UiDriver` 契约在 `packages/ports/src/ui-driver.ts`；tools 门面 `packages/tools/src/ui.ts` 原样转发；skill 只认 `UiTools`，不知道 Playwright / Midscene。

### 现状：几乎每步都打模型

| 方法 | 当前实现 | 模型？ |
|------|----------|--------|
| `act` | `agent.aiAct(instruction)` | 是（含 replan，默认 40 轮） |
| `input` 非空 | `agent.aiInput(target, { value, mode: "replace" })` | 是 |
| `input` 空 | `aiLocate` + DOM 清空，失败再 `aiClearInput` | 是（至少 locate） |
| `assert` | `agent.aiAssert` | 是 |
| `assertDom` | `runAssertDom(page, params)` | **否**（已是 Playwright） |
| `query` | `agent.aiString` | 是 |
| `wait.for` | `agent.aiWaitFor` | 是 |
| `wait.ms` | `setTimeout` | 否 |
| `scroll` | `agent.aiScroll` + 可选 `aiWaitFor(until)` | 是（until 再加一次） |
| `screenshot` | `page.screenshot` | 否 |

`scroll` 的产品形态（`packages/schema/src/case.ts` `ScrollStepSchema`、`plain-case.ts`、`AssetsPage.newScrollStep`）把 Midscene `aiScroll` 参数直接暴露给作者：

- 默认 `scrollType: "singleAction"`、`scrollTarget: "弹窗表单区域"`、`scrollDistance: ""`、`scrollUntil: ""`
- 表单主字段是「方式 / 距离 px / 滚到可见（可选，滚完后等待）」
- import/generate **已经能**从「直到合同编号可见」抽出 `until`（`parseScrollHint`、`generate-case.ts` SYSTEM_PROMPT），但 driver 把它当 after-the-fact wait，而不是滚动终止条件

作者痛点可复现：弹窗长表单要滚到「合同编号」，猜 400px 不够、800px 又滚过头；`target` 是自然语言，最终仍靠 `aiLocate` 找容器，经常滚了 **page** 而不是 `.ant-modal-body`。

### 为何不换成 Playwright Test

`vc-08-test-platform` 是 **Playwright Test 控制台 + spec 文件**。BAA 是 **验收 Agent**：YAML 资产、SQLite、工作台、Jira/LLM 生成、CDP 人登录、单 execute、双报告。合并 runner 会拆掉 SPEC 已拍板的产品身份（见 §Alternatives A/B）。高 ROI 用法是 **在现有 driver 里用 Playwright**，与 `assertDom` 同一层。

### 已有可复用积木

| 积木 | 路径 | 本设计怎么用 |
|------|------|----------------|
| `runAssertDom` / `resolveDomScope` / `labelMatchesField` | `packages/drivers/src/ui/dom-assert.ts` | 容器启发式、until 文本精确匹配（「项目」≠「生成任务的项目」） |
| `ScrollParams.until` | `packages/ports/src/ui-driver.ts` | 升级为滚动终止条件，不再只是事后 wait |
| `parseScrollHint` | `packages/schema/src/plain-case.ts` | 继续识别「直到…可见」；停止鼓励 distance |
| `assertDom` 永不走模型 | `midscene-ui-driver.ts` `assertDom` | 路由策略样板：确定性路径失败要 **抛错**，不是 noop |
| `step_payload_json` | `run_steps` | 附加 `_exec` 元数据，避免加列迁移 |
| settings KV | `docs/DATA.md` §4.2 | 新 key `ui_exec_policy` 做 rollback |

---

## Goals & Non-Goals

### Goals

1. **Step 路由策略可实现、可测**：每个现有 step 类型写清「先 Playwright / 回退 Midscene / 永不打模型」。
2. **滚动 P0**：有 `until` 且 `playwright_first` 时，语义 = 滚到可见。`distance` / `scrollType` 降为高级。Driver：解析容器 → 廉价 DOM 找 until → **只在已解析容器上**改 `scrollTop`/`scrollLeft`（不用会带动页面的裸 `scrollIntoViewIfNeeded`）→ rAF yield 后增量 → 耗尽才 `aiScroll`/`aiWaitFor`。`midscene_only` **不进入**该循环，保持今日 `aiScroll` + 可选 `aiWaitFor`。
3. **act / input / assert / wait** 走廉价 Playwright 路径。v1 act **仅**「点击「引号精确名」」；判断是否简单用冻结的启发式 + 语料表，**不为此再调 LLM**。
4. **不膨胀 step 动物园**：不新增 `click` / `fill` / `expectVisible` / `scrollUntil` 作为一等 YAML 类型；新类型仅当不可避免并在本文论证。
5. **可观测**：每步记录 `playwright` \| `midscene` \| `playwright_then_midscene`；FailureCard / Runs 能看见；每 run 统计 VL 次数。
6. **可回滚**：settings 显式写入 `midscene_only`；**不 seed** 该 key。未设置 = 阶段默认（PR1–PR2.1 前为 `midscene_only`）。全局改 `playwright_first` 只在真实弹窗 case 门禁之后（PR2.1 或 PR4），不是 PR2 fixture 绿了就翻。
7. 保持「不要静默 noop」：`resolveUi` 在 `ui_driver_mode=midscene` 时仍要求密钥。Playwright 失败且 Midscene 不可用时 **抛错**（`assertDom` 本身失败也抛错）。`midscene_only` 的 scroll **永不**在 PW 循环后再 throw 代替 `aiScroll`。

### Non-Goals（本设计 P0 明确不做）

| 项 | 说明 |
|----|------|
| Playwright Test runner | 不 `npx playwright test`，不引入 `@playwright/test` runner API 作为执行权威 |
| YAML → 临时 spec.ts 再 spawn | 见 Alternative B |
| 用例迁到 `*.spec.ts` | YAML + SQLite 仍是资产真相 |
| 自动登录 / `storageState` | `SessionProvider` 后置（SPEC §4.3） |
| CI 作为 P0 | 可在 Open Questions / 后续提及 |
| Reason v2 | 失败截图 + 生成模型二次总结仍可选 |
| Jira 写回测试结果 | 导入保持只读 |
| 对比度 / axe / a11y 扫描 | 可复用 boundingBox，本设计只预留 |
| 探索模式 / 执行期自由规划 | SPEC 红线不变 |
| 改 `ui_driver_mode` 语义 | 仍是 `midscene` \| `noop` \| `stub`；新政策是 **独立 key** |

---

## Proposed Design

### 1. 落点与分层（不改 monorepo 边界）

```text
packages/ports/src/ui-driver.ts          # UiStepExecMeta、getLastExec、ScrollParams 注释
packages/drivers/src/ui/
  midscene-ui-driver.ts                  # 路由入口 + lastExec + 延迟 ensureAgent
  dom-assert.ts                          # 已有；容器/label 复用
  locators.ts                            # 新增（PR2）：extractQuotedName / extractUntilRef / visibleCount
  scroll-into-view.ts                    # 新增（PR2）：仅 playwright_first + until
  exec-policy.ts                         # 纯函数 parseUiExecPolicy(raw, env)；不计 IO
packages/tools/src/ui.ts                 # 透传 getLastExec
packages/skills/src/verify-case.ts       # 仅 pass/fail 读 getLastExec → event.exec
packages/core/src/execute-pipeline.ts    # 只持久化 event.exec；失败截图后禁止再读 lastExec
packages/core/src/services.ts            # getSettingsPublic / updateSettings / getRun
packages/core/src/workbench.ts           # latestRun 计数（PR5）
packages/schema/src/case.ts              # scroll 注释
packages/schema/src/plain-case.ts        # until-first；distance 降级
packages/schema/src/api.ts               # ui_exec_policy
packages/skills/src/generate-case.ts     # prompt 不再鼓励 distance
packages/sources/src/jira/normalize.ts   # 导入后 promoteScrollSteps
apps/daemon/src/composition.ts           # 解析 policy 注入 driver；不 seed 该 key
apps/web AssetsPage / Settings / Runs / Workbench
docs/DATA.md                             # §4.2 增加 ui_exec_policy 行
docs/SPEC.md                             # §7.1 配置表一行
```

**原则：** skill 仍然只调 `ui.scroll` / `ui.act`；路由关在 driver。`exec-policy.ts` **不得**依赖 `SettingsRepo`（LAYOUT：drivers 只实现 ports）。`composition.resolveUi` 读 settings/env，调用 `parseUiExecPolicy`，把枚举注入 `MidsceneUiDriver` 构造参数。

### 2. 执行政策与回滚

新 settings key（KV，**无需 migration，PR1 也不 seed**）：

| key | 值 | 未写入时 |
|-----|----|----------|
| `ui_exec_policy` | `playwright_first` \| `midscene_only` \| `""`（unset / follow default） | 使用 **阶段默认**（代码常量 / `parseUiExecPolicy` 第三参），**不是**库里的一行 |

**禁止**在 `seedDefaults` 里 `settings.set("ui_exec_policy", …)`。现有 seed 模式（`composition.ts`）只在 key 缺失时写入；一旦 PR1 写入 `midscene_only`，之后改代码默认对已有 `data/baa.sqlite` **永久无效**。

解析（`packages/drivers/src/ui/exec-policy.ts`，**纯函数**）：

```ts
export type UiExecPolicy = "playwright_first" | "midscene_only";

/** stageDefault：PR1/PR2 = midscene_only；门禁后的 PR2.1/PR4 改为 playwright_first */
export function parseUiExecPolicy(
  stored: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
  stageDefault: UiExecPolicy = "midscene_only",
): UiExecPolicy {
  const raw = (stored ?? "").trim() || (env.BAA_UI_EXEC_POLICY ?? "").trim();
  if (raw === "playwright_first" || raw === "midscene_only") return raw;
  return stageDefault;
}
```

顺序：**仅当用户/API 写过** 的 settings 值 → env `BAA_UI_EXEC_POLICY` → `stageDefault`。空字符串视为未设置。

与现有 `ui_driver_mode` 正交：

| `ui_driver_mode` | 生效 policy | 行为 |
|------------------|------------|------|
| `midscene` | `playwright_first` | 本设计目标路径（门禁后默认） |
| `midscene` | `midscene_only` | **今日路径原样**：除 `assertDom` / `screenshot` / `wait.ms` 外全部 Midscene（scroll = `aiScroll` + 可选 `aiWaitFor`，**零**增量循环） |
| `noop` / `stub` | 忽略 policy | 调试；仍禁止当验收 |

`composition.resolveUi()`：

1. 与今日相同：`ui_driver_mode=midscene` 时 `resolveMidsceneConfig` 失败则 **立刻抛**「UI 执行需要 Midscene 模型配置…」。纯 PW 跑通仍要求密钥已配置；「无视觉报告」只表示没建 Agent / 没 HTML。
2. `const policy = parseUiExecPolicy(await settings.get("ui_exec_policy"), process.env, STAGE_DEFAULT)`。
3. `new MidsceneUiDriver({ …, execPolicy: policy })`。

Settings「会话与执行」Tab 控件是 **三态**，禁止用「解析后的生效值」初始化并随 `saveTab("session")` 原样写回——否则第一次保存 CDP 就会把 `stageDefault` 钉进库，PR2.1 改常量失效（与 seed 同等锁死）。

| UI 值 | 含义 | PUT |
|-------|------|-----|
| `follow_default` | 跟随 `stageDefault` | **必须** PUT `ui_exec_policy: ""` **或** `clear_ui_exec_policy: true`。**禁止 omit**（omit 清不掉已存的 `playwright_first`） |
| `playwright_first` | 用户显式选择 | PUT `"playwright_first"` |
| `midscene_only` | 用户显式选择 | PUT `"midscene_only"` |

加载：`ui_exec_policy_set === false`（或 `ui_exec_policy_stored === ""`）→ 选中 `follow_default`，**不要**把 GET 里已解析的生效值填进 select。括号里只读展示当前 `stageDefault` 解析结果。

`saveTab("session")`：select 为 `follow_default` 时 **每次**带 `ui_exec_policy: ""` 或 `clear_ui_exec_policy: true`。不可 omit、不可写回解析后的生效值。只有该控件根本不在本次 payload 里（别的 Tab）才允许缺字段。

`updateSettings`：`hasAny` 必须包含 `ui_exec_policy` **和** `clear_ui_exec_policy`。`ui_exec_policy === ""` 或 `clear_ui_exec_policy === true` → **写入空串**（unset），**不是**「空串表示不改」（不要抄 API key 的 ignore 语义）。`parseUiExecPolicy` 已把空串当未设置。

GET `getSettingsPublic`：

- `ui_exec_policy`：解析后的 **生效**值（给只读提示 / daemon 诊断）
- `ui_exec_policy_set: boolean`：库里是否有非空值
- 可选 `ui_exec_policy_stored: "" | "playwright_first" | "midscene_only"`：库原文，给表单回填（空 = follow_default）

PR1 必测：

1. 库无该 key → GET `set=false` → select=`follow_default` → `saveTab` PUT `""` / `clear_ui_exec_policy` → 库仍无非空值 → 改 `STAGE_DEFAULT` 后 execute 跟新默认。
2. 库已是 `playwright_first` → 用户改回 `follow_default` → save → key 为空 → `parseUiExecPolicy` 走 `STAGE_DEFAULT`（不是仍钉在 `playwright_first`）。

| 阶段 | 开关文案（三项） |
|------|------------------|
| PR1–PR2 | 「跟随产品默认（当前：全部 Midscene）」 / 「滚动步骤优先 Playwright（实验）」 / 「全部走 Midscene（锁定旧路径）」 |
| PR2 合入、默认未翻 | 同上；实验项写「滚动步骤优先 Playwright」，**不要**写「确定性步骤优先」全集 |
| PR2.1/PR4 翻默认后 | 「跟随产品默认（当前：Playwright-first）」 / 「确定性步骤优先 Playwright」 / 「全部走 Midscene（旧路径）」 |

`docs/DATA.md` §4.2 预置 key 表、`docs/SPEC.md` §7.1 各加一行（PR1）。

**不要静默 noop：** Policy 不是第三种 `ui_driver_mode`。未配模型不能跑 midscene 模式。`playwright_first` 下某步 DOM 失败则 `ensureAgent` + Midscene；Agent 因配置缺失建不起来则抛错（正常情况下 `resolveUi` 已挡掉）。

### 3. 每步返回执行元数据（契约）

**拍板：不改 8 个方法的 `Promise<void>`，用 `lastExec` 副作用通道。** 见 KD13。

```ts
export type UiExecBackend =
  | "playwright"
  | "midscene"
  | "playwright_then_midscene";

export interface UiStepExecMeta {
  backend: UiExecBackend;
  /** aiAct/aiInput/aiAssert/aiWaitFor/aiScroll/aiLocate/aiString/aiClearInput 各计 1 */
  modelCalls: number;
  strategy?: string;
  fallbackReason?: string;
}
```

`UiDriver` / `UiTools` 增加 `getLastExec(): UiStepExecMeta | null`（实现类必做；端口上可 optional 以便 stub 渐进）。

#### 3.1 `_exec` 唯一写协议（必须按此实现）

今日流水线（`execute-pipeline.ts` 323–367）：`onStep(running)` → `createRunStep(payload=stepPayloadOf(step))` → `runStep` → 失败则 `ui.screenshot(...)` → `updateRunStep(status/error/duration/evidence)`。`updateRunStep` 目前 **不能** 写 `step_payload_json`。失败截图若也写 `lastExec`，pipeline 若在截图后再 `getLastExec()`，失败步会被记成 `strategy=screenshot`。

固定协议：

1. **Driver 每个公开方法**在 **本方法** 的 `finally` 里把 **局部 `exec`** 赋给 `this.lastExec`。局部变量随工作推进更新；抛错时 `finally` 仍写入本步（不能依赖「成功路径末尾赋值」，也不能依赖子函数在 throw 前写好）。空 `finally { /* 已由子路径写入 */ }` **不合格**。

```ts
async act(instruction: string): Promise<void> {
  let exec: UiStepExecMeta = { backend: "midscene", modelCalls: 0, strategy: "pending" };
  try {
    if (this.tryPlaywrightClick(instruction)) {
      exec = { backend: "playwright", modelCalls: 0, strategy: "quoted-click" };
      return;
    }
    exec = { backend: "midscene", modelCalls: 1, strategy: "aiAct" };
    await this.ensureAgent();
    await this.agent!.aiAct(instruction);
  } finally {
    this.lastExec = exec;
  }
}

async scroll(params: ScrollParams): Promise<void> {
  let exec: UiStepExecMeta = { backend: "midscene", modelCalls: 0, strategy: "aiScroll" };
  try {
    if (this.options.execPolicy !== "playwright_first") {
      exec = await this.scrollMidsceneOnly(params, exec);
      return;
    }
    exec = await this.scrollPlaywrightFirst(params, exec);
  } finally {
    this.lastExec = exec; // aiScroll 抛错也是本步 midscene，不是上一步
  }
}

private async scrollMidsceneOnly(
  params: ScrollParams, exec: UiStepExecMeta,
): Promise<UiStepExecMeta> {
  const agent = await this.ensureAgent();
  exec = { ...exec, backend: "midscene", modelCalls: 1, strategy: "aiScroll" };
  await agent.aiScroll(/* … */); // 今日失败点：此时 exec 已是本步
  if (params.until?.trim()) {
    exec = { ...exec, modelCalls: 2, strategy: "aiScroll+aiWaitFor" };
    await agent.aiWaitFor(params.until.trim(), { timeoutMs: 15_000 });
  }
  return exec;
}
```

   子路径 **返回** 更新后的 `exec`，不要自己写 `this.lastExec`（避免与 public `finally` 双写、漏写）。PR4 的 `act`/`input`/`assert`/`wait` 复制同一模式。

2. **`screenshot` 不得污染业务步：** 嵌套 save/restore。`finally` **只 restore `prev`**，不要把 screenshot 的 meta 留在 `lastExec` 上。

```ts
async screenshot(label?: string): Promise<string | null> {
  const prev = this.lastExec;
  try {
    // page.screenshot …
    return file;
  } finally {
    this.lastExec = prev;
  }
}
```

   测试 A：失败 `scroll` 之后 `screenshot`，`getLastExec()` 仍是 scroll。  
   测试 B（PR1 必加）：`aiScroll` **内部 throw**（不要在调用前 mock 掉），`event.exec.backend === "midscene"` 且 `strategy` 含 `aiScroll`，**不是**上一步 `act`、也不是 `null`。

3. **`verifyCase` 只在 pass/fail 读 `ui.getLastExec?.()`**，写入 `VerifyCaseStepEvent.exec`。`status === "running"` 的事件 **不带** `exec`、不读 lastExec。
4. **Pipeline 只持久化 `event.exec`：**

```ts
// onStep passed | failed
const payload = {
  ...event.payload, // 仍是 stepPayloadOf：{ scroll: {…} } 等
  ...(event.exec ? { _exec: event.exec } : {}),
};
await deps.runs.updateRunStep(stepId, {
  status: event.status,
  errorMessage: event.errorMessage ?? null,
  durationMs: event.durationMs ?? null,
  evidencePath,
  stepPayloadJson: JSON.stringify(payload),
});
```

5. **Pipeline 禁止**在失败截图之后调用 `ui.getLastExec()`。截图只用于 `evidencePath`。
6. `stepPayloadOf` 保持纯 step，不包含 `_exec`。
7. Noop：`backend: "playwright", modelCalls: 0, strategy: "noop"`。Stub 失败：`backend: "midscene", modelCalls: 0, strategy: "stub"`（与「未实现」语义一致即可）。

PR1 **必须**有：sqlite `updateRunStep` 写回 payload；pipeline：`aiScroll` throw 后 `_exec` 是本步 `midscene`/`aiScroll`（不是上一步）；同测再 `screenshot` 后 `_exec` 仍是该 scroll，不是 `screenshot`。

#### 3.2 延迟 `ensureAgent` vs `resolveUi` 门禁

| 检查点 | 规则 |
|--------|------|
| `resolveUi`（`composition.ts` 82–93） | `ui_driver_mode=midscene` 时 **仍要求** `resolveMidsceneConfig` 成功。密钥缺失 → 任务不启动。 |
| `act` / `input` / `assert` / `wait` / `scroll` | **禁止**再在方法第一行 `await this.ensureAgent()`。先走 PW（若 policy 允许）；只有回退 VL 时才 `ensureAgent`。`input("")` 今日在 DOM 清空前就建 Agent——PR4 改掉。PR2 的 `scroll()` 必须先挪走该调用。 |
| `query` | v1 总是 VL，可立即 `ensureAgent`。 |
| `assertDom` / `screenshot` / `wait.ms` | 永不 `ensureAgent`（与今日一致）。 |

纯 PW 跑完可以没有 Midscene HTML（没建 Agent）。这 **不是**「无密钥也可验收」：密钥已在 `resolveUi` 查过。`finalize()` 无 report 时 pipeline 回退 `run.json`。

### 4. Step 路由政策（决策表）

判定函数放在 `packages/drivers/src/ui/locators.ts`（**PR2 落地** `extractQuotedName` / `extractUntilRef` / `visibleCount` / `VIS_SUFFIX`；PR4 只加 act/assert 路由与语料）。纯函数 + 单测，禁止为此再调生成模型。

**OQ1 关闭（KD5）：v1 act 只走「点击 + 成对引号 + 精确 name」。** 无引号的「点击保存」v1 **不**走 DOM。下表与语料是实现契约。

#### 4.1 两个提取函数（禁止混用）

**不要**做一个「捕获组再丢进会找引号的 `extractRef`」——捕获组无引号，会恒为 null，v1 全部掉进 VL。

```ts
const VIS_SUFFIX = /(可见|出现|显示|能看到|字段|表单项|输入框)+$/;
const QUOTE = /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/;

/** 仅 act：引号内原文 + normalizeLabelText。不剥 VIS_SUFFIX。 */
export function extractQuotedName(text: string): string | null {
  const q = text.trim().match(QUOTE);
  if (!q?.[1]) return null;
  const raw = normalizeLabelText(q[1]);
  return raw.length >= 1 ? raw : null;
}

/** until / assert / wait 可见性 / input.target：剥可见与「字段」后缀。允许无引号。 */
export function extractUntilRef(text: string): string | null {
  const t = text.trim();
  const q = t.match(QUOTE);
  let raw = (q?.[1] ?? t).replace(VIS_SUFFIX, "").trim();
  raw = normalizeLabelText(raw);
  return raw.length >= 1 && raw.length <= 40 ? raw : null;
}

export async function visibleCount(loc: Locator): Promise<number> {
  return loc.filter({ visible: true }).count();
}
```

| 调用方 | 函数 | 例 |
|--------|------|----|
| act `点击「保存」` | `extractQuotedName(整句)` | `保存` |
| act `点击「显示」` | 同上，**不剥**「显示」 | `显示` |
| act `点击「更多字段」` | 同上，**不剥**「字段」 | `更多字段` |
| until `合同编号字段可见` | `extractUntilRef` | `合同编号` |
| assert `「合同编号」可见` | `extractUntilRef` | `合同编号` |
| input.target `合同编号` | `extractUntilRef` | `合同编号` |

已删除「共享 `extractRef`」。无引号 until（纯 `合同编号`）只走 `extractUntilRef`。

`visibleCount !== 1` → 不猜，回退 VL（`fallbackReason: "ambiguous-locator"`）。禁止 `.first()`。禁止裸 `locator.count()`。

#### 4.2 v1 act：只允许「点击「引号」」

**接受（整句 match，trim 后）：**

```
/^(点击|点开|单击|按下)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*$/
```

`ref = extractQuotedName(整句)`，或等价 `normalizeLabelText(m[2])`。**不要**把捕获组传入任何「内部再 match 引号」的函数。然后 **按顺序** 尝试下列 locator，**每个**要求 `visibleCount === 1` 才 click，否则试下一个；全部失败或中途 `visibleCount > 1` → VL（`>1` 立即 VL，不再试后续 role）：

1. `getByRole("button", { name: ref, exact: true })`
2. `getByRole("link", { name: ref, exact: true })`
3. `getByRole("tab", { name: ref, exact: true })`
4. `getByRole("menuitem", { name: ref, exact: true })`
5. `getByLabel(ref, { exact: true })`
6. `getByText(ref, { exact: true })`

**一票否决（不尝试 DOM）——冻结词表，不要「两侧都像动作」这种未定义谓词：**

- 句中出现：`然后` `接着` `同时` `之后` `并且` `打开并` `搜索并选择`
- `展开` 且（`选` 或 `选择`）
- 两个或以上独立引号块
- 规划词：`如果` `任意` `大概` `附近` `看起来` `应该是`
- 下拉/字典：`下拉` `字典` `筛选`（与 `expandDropdownVerifySteps` 长 act 对齐）
- 不匹配上面的整句正则（含无引号「点击保存」、含中文逗号的「在弹窗中，点击「保存」」）

**v1 语料（`locators.test.ts` 必测；`pw` = 尝试 DOM，`vl` = 不尝试）：**

| # | 输入 | 期望 |
|---|------|------|
| 1 | `点击「保存」` | pw，ref=`保存` |
| 2 | `点开「新建」` | pw |
| 3 | `单击「确定」` | pw |
| 4 | `按下「提交」` | pw |
| 5 | `点击保存` | **vl**（无引号） |
| 6 | `点击「保存」然后点击「取消」` | vl（然后 + 两引号） |
| 7 | `在弹窗中，点击「保存」` | vl（非整句正则） |
| 8 | `打开并选择「项目」` | vl |
| 9 | `展开「生成任务的中心」下拉并选择` | vl |
| 10 | `点击「保存」和「取消」` | vl（两引号） |
| 11 | `如果出现「保存」则点击` | vl |
| 12 | `点击「生成任务的项目」` | pw，ref 精确，不得点到「项目」 |
| 13 | `搜索并选择多个选项` | vl |
| 14 | `点击「 保存 」` | pw，normalize 后 `保存` |
| 15 | `hover「更多」` | vl |
| 16 | `双击「行」` | vl |
| 17 | `点击「确定」按钮` | pw，剥尾缀「按钮」，ref=`确定` |
| 18 | `点击「显示」` | pw，ref=`显示`（**不**因 VIS_SUFFIX 变空） |
| 19 | `点击「更多字段」` | pw，ref=`更多字段`（**不**剥成 `更多`） |

无引号短按钮（「点击保存」）列为 **P1 / PR4.1**，不在 v1。

#### 4.3 assert / wait / input / URL

**assert 走 PW 当且仅当** trim 后匹配其一：

- `/^[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(可见|出现|显示|能看到)\s*$/`
- `/^(出现|显示)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*$/`
- `/^[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(消失|不可见|不显示)\s*$/`
- URL 句（见下）

`ref = extractUntilRef(instruction)`（剥可见/字段后缀；assert 白名单已要求引号）。可见：`getByLabel` → `getByRole(textbox|button|heading, { name: ref, exact: true })` → `getByText(ref, { exact: true })`，`visibleCount===1` 后 `waitFor({ state: "visible", timeout })`。消失：`hidden`。超时默认 **5s**。

**wait：**

- 仅 `ms`、无 `for`：`setTimeout`，上限 120s（今日行为）。
- **有 `for`：`ms` 只当 timeout**（与今日 `aiWaitFor(for, { timeoutMs: params.ms && params.ms > 0 ? params.ms : 15_000 })` 一致）。PW 路径同样把 `params.ms`（>0）当 timeout，缺省 15s。
- `for` 匹配 URL 句 → `page.waitForURL`。
- `for` 匹配 assert 可见/消失句 → `locator.waitFor`。
- 否则 VL `aiWaitFor`。

**URL 句（冻结）：**

```
/^(?:页面)?(?:地址|URL|url|路径)\s*(?:包含|为|是)\s*(\S+)\s*$/
```

或 `for`/`assert` 整段匹配 `^\/[A-Za-z0-9_./?&=%-]+$`（以 `/` 开头的路径）。`包含` → glob `**${path}**`；`为|是` → 精确或 `**${path}`。不要用「ref 像 /...」这种未定义说法。

**input：**

- `params.target` 经 `extractUntilRef`（允许无引号；长度 1–40；剥 `VIS_SUFFIX`）。超过 40 或含 `然后`/`下拉` → VL。
- 顺序：`getByLabel(ref, { exact: true })` → `getByRole("textbox"|"searchbox"|"spinbutton", { name: ref, exact: true })` → `getByPlaceholder(ref, { exact: true })`，均 `visibleCount===1`。
- 非空：`fill(text)`。空：`fill("")` 或 `clear()`，**先于** `aiLocate`（改今日「先 ensureAgent」）。
- 控件不是可 fill 的（自定义下拉）→ 捕获异常，VL。

**assert / wait 语料（节选，测试补全）：**

| 输入 | 期望 |
|------|------|
| `「合同编号」可见` | pw，ref=`合同编号` |
| `「合同编号字段」可见` | pw，ref=`合同编号`（剥「字段」） |
| `合同编号可见` | **vl**（assert v1 要求引号，避免「项目可见」误伤） |
| `出现成功提示` | vl（无引号） |
| `地址包含 /tasks` | pw，waitForURL |
| `布局不错` | vl |

until（scroll）**允许**无引号，因为字段是结构化的，不是整句 NL。

#### 4.4 分类型决策表

| Step | 永不打模型 | 先 Playwright | 回退 Midscene | v1 不新增类型 |
|------|------------|---------------|---------------|----------------|
| **assertDom** | 是。现有 `runAssertDom`。失败抛错 | 总是 | **否** | — |
| **screenshot** | 是 | 总是 | 否 | — |
| **wait** 仅 `ms` | 是 | `setTimeout`（上限 120s） | 否 | — |
| **wait** `for` | — | URL 句或可见/消失白名单；`ms` = timeout | 否则 / timeout | 不新增 `waitUrl` |
| **assert** | — | §4.3 引号可见/消失/URL | 其它语义或 DOM miss | 不新增 `expectVisible` |
| **input** | — | 短 target + unique label/role/placeholder；空串先 DOM clear | locate 失败 / 非 fillable | 不新增 `fill` |
| **act** | — | **仅** §4.2 整句「点击「ref」」且 unique | 其它一切 | 不新增 `click` |
| **scroll** | — | **仅** `playwright_first` **且** 有 `until`：§5 | 无 until 的 `singleAction` **直接**今日 `aiScroll`；until 耗尽再 VL | 不新增 `scrollUntil` |
| **query** | — | v1 不尝试 | **总是** `aiString` | 不新增 `extract` |

`midscene_only`：上表「先 Playwright」列除 assertDom / screenshot / wait.ms 外 **全部跳过**，入口不得调用 `runScrollUntil` / `incrementScroll`。

#### 4.5 路由流程图

```mermaid
flowchart TD
  Start["verifyCase.runStep"] --> Policy{"ui_exec_policy"}
  Policy -->|"midscene_only"| Mid["Midscene 原路径"]
  Policy -->|"playwright_first"| Kind{"step 类型"}
  Kind -->|"assertDom / screenshot / wait.ms"| PWOnly["仅 Playwright<br/>失败即抛错"]
  Kind -->|"query"| Mid
  Kind -->|"scroll + until + playwright_first"| Scroll["scroll-until 算法 §5"]
  Kind -->|"scroll 其它"| Mid
  Kind -->|"act / input / assert / wait.for"| Simple{"启发式：足够简单？"}
  Simple -->|"否"| Mid
  Simple -->|"是"| TryPW["Playwright locate + 动作"]
  TryPW -->|"唯一命中且成功"| DonePW["backend=playwright"]
  TryPW -->|"0 命中或歧义或抛错"| Mid
  Scroll -->|"until 已可见或滚入"| DonePW
  Scroll -->|"需 VL"| Mid
  Mid --> DoneMid["backend=midscene<br/>或 playwright_then_midscene"]
```

### 5. 滚动重设计（P0）

#### 5.1 作者语义（默认）

```yaml
- scroll:
    target: 弹窗表单区域   # 可选容器提示；不是必须
    until: 合同编号         # 必须成为可见的目标（推荐）
    direction: down         # 默认 down；增量方向
```

高级/兼容（表单折叠进「高级」）：

```yaml
- scroll:
    target: 弹窗表单区域
    direction: down
    scrollType: singleAction   # 无 until 时的旧语义
    distance: 400              # 无 until 时的旧语义
```

**规则：**

- 有 `until` 且 `playwright_first` → **忽略** `scrollType` / `distance` 作为成功条件（仍可用 `direction`）。这是 **唯一**故意改变的滚动语义。
- 无 `until` + `scrollType: singleAction`（`newScrollStep` / `formToCaseYaml` 今日默认）→ **Midscene-first**，与今日完全相同（`aiScroll`，有 until 才 `aiWaitFor`）。**不要**先猜容器再 dummy `0.8*clientHeight`。
- 无 `until` + `scrollToBottom/Top/Left/Right` 或显式 `distance` → 见 §5.5（仍可 PW 极值/定点，失败再 `aiScroll`）。

`formToCaseYaml`：有 `scrollUntil` 时 **不要**再强制写 `scrollType: singleAction`。无 until 时保持现有字段，保证旧资产 round-trip。

#### 5.2 Driver 入口：按 policy 拆开（禁止混写）

入口分派见 §3.1：public `scroll()` 的 `finally` **只**写 `this.lastExec = exec`。子路径 **只 return `UiStepExecMeta`**，禁止 `this.lastExec` / `ctx.setExec`。

Midscene-only 体与今日相同（`ensureAgent` + `aiScroll` + 可选 `aiWaitFor`），只是把赋值提前到每次 VL 调用之前并 **return exec**。

**合同测试（PR2 必写）：**

- `execPolicy=midscene_only` + 带 `until` **不得**调用 `incrementScroll` / `resolveScrollContainer` / `findUntilCheap`。
- until 已在容器视口 → 持久化 `_exec.strategy === "already-visible"`（`modelCalls: 0`），**不是** `aiScroll`。

`scrollPlaywrightFirst` **必须 return** 子函数的 meta（示意）：

```ts
private async scrollPlaywrightFirst(
  params: ScrollParams, exec: UiStepExecMeta,
): Promise<UiStepExecMeta> {
  const until = params.until?.trim();
  const noDistance = !(params.distance && params.distance > 0);
  const single =
    !params.scrollType || params.scrollType === "singleAction";
  if (!until && single && noDistance) {
    return this.scrollMidsceneOnly(params, exec); // 真兼容
  }
  if (!until) {
    return this.runLegacyScroll(params, exec);
  }
  return this.runScrollUntil(this.requirePage(), params, exec);
}
```

- 无 `until` 且 `singleAction` 且无正数 `distance` → **直接** `scrollMidsceneOnly`（不先增量）。
- 无 `until` 但 `scrollToBottom/Top/…` 或 `distance > 0` → `runLegacyScroll`，同样 **return** meta（§5.5）。
- 有 `until` → `return runScrollUntil(...)`。**禁止**在耗尽后因 `policy===midscene_only` throw。耗尽时仅当 `ensureAgent` 不可用才 throw。

#### 5.2.1 `runScrollUntil`（仅 playwright_first + until）

**删除 `ctx.setExec`。** 函数签名返回 `UiStepExecMeta`；成功/回退都 `return`，由 `scrollPlaywrightFirst` → public `scroll()` 的 `finally` 落盘。

```ts
const MAX_INCREMENTS = 20;
const RATIO = 0.8;
const STEP_TIMEOUT_MS = 15_000;

async function yieldFrame(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
  await page.waitForTimeout(50);
}

async function runScrollUntil(
  page: Page,
  params: ScrollParams,
  exec: UiStepExecMeta,
): Promise<UiStepExecMeta> {
  const started = Date.now();
  const container = await resolveScrollContainer(page, params.target);
  const until = params.until!.trim();
  const dir = params.direction ?? "down";

  const tryShow = async (): Promise<boolean> => {
    const found = await findUntilCheap(container, until);
    if (!found) return false;
    await scrollTargetWithinContainer(found, container, dir);
    return isVisibleInContainer(found, container, dir);
  };

  if (await tryShow()) {
    return { backend: "playwright", modelCalls: 0, strategy: "already-visible" };
  }

  for (let i = 0; i < MAX_INCREMENTS; i++) {
    if (Date.now() - started > STEP_TIMEOUT_MS) break;
    const moved = await incrementScroll(container, dir, RATIO);
    await yieldFrame(page);
    if (await tryShow()) {
      return { backend: "playwright", modelCalls: 0, strategy: "incremental" };
    }
    if (!moved) break;
  }

  const errDetail = await harvestLabelsForError(container); // 仅失败时全量收集
  if (!this.canEnsureAgent()) {
    throw new Error(scrollFailMessage(params, container, "exhausted", errDetail));
  }
  exec = await this.scrollMidsceneOnly(params, exec);
  return {
    ...exec,
    backend: "playwright_then_midscene",
    strategy: "aiScroll+aiWaitFor",
    fallbackReason: "until-not-in-dom-or-not-visible",
  };
}
```

`scrollMidsceneOnly` 若在 `aiScroll`/`aiWaitFor` 中 throw，已先把 `exec` 更新为本步；异常穿过 `runScrollUntil` → `scrollPlaywrightFirst` → public `finally`，`lastExec` 仍是该 VL 步，不会被初始 `{ strategy: "aiScroll" }` 或一次成功的 `setExec` 覆盖。`modelCalls` 以 `scrollMidsceneOnly` 返回值为准（1 或 2），不要另搞 `ctx.takeModelCalls()`。

**热循环禁止**调用 `collectVisibleFormLabels`。`findUntilCheap` 最多：

1. `ref = extractUntilRef(until)`（剥可见/字段后缀；允许无引号）
2. `scope.getByLabel(ref, { exact: true })`，`visibleCount` 为 0 则下一步；`>1` 当 miss
3. `scope.getByRole("textbox", { name: ref, exact: true })` 同理
4. `scope.getByText(ref, { exact: true })` 同理

label→control：**优先 `getByLabel`**。只有 label、没有 control 时，**滚 label 自己**。不要猜 `.ant-form-item-control input`。全量 harvest **只**用于耗尽后的 `error_message`。

`incrementScroll`：对 **已解析容器** `evaluate` 读写 `scrollTop/Left`；`delta = round(RATIO * clientSize)`；`moved = newOffset !== oldOffset`。不可滚再对容器中心 `mouse.wheel`。

`scrollTargetWithinContainer`（**禁止**在 dialog/drawer 容器上对 until 调用裸 `locator.scrollIntoViewIfNeeded()`——会滚页面背后的 overflow 祖先）：

```ts
async function scrollTargetWithinContainer(
  target: Locator, container: Locator, dir: ScrollDirection,
) {
  const handle = await target.elementHandle();
  if (!handle) return;
  const axis = dir === "left" || dir === "right" ? "x" : "y";
  // evaluate 不捕获 TS 闭包：第二个参数传入 handle + axis
  await container.evaluate((c, state) => {
    const el = state.el as HTMLElement | null;
    if (!el) return;
    const er = el.getBoundingClientRect();
    const cr = (c as HTMLElement).getBoundingClientRect();
    if (state.axis === "y") (c as HTMLElement).scrollTop += er.top - cr.top - 8;
    else (c as HTMLElement).scrollLeft += er.left - cr.left - 8;
  }, { el: handle, axis });
}
```

不要用 `querySelector` 重找节点。仅当容器是 **page/body/scrollingElement**（明确不是 overlay）时，才允许 `target.scrollIntoViewIfNeeded()`。

`isVisibleInContainer`：`locator.isVisible()`；两 box 相交；**沿滚动轴**（垂直用相交高度，水平用相交宽度）≥ `min(24px, boxAxis * 0.4)`。

#### 5.2.2 until ref 规范化

`extractUntilRef`：引号优先，否则整段；去掉可重复后缀 `可见|出现|显示|能看到|字段|表单项|输入框`。旧 placeholder「合同编号字段可见」→ `合同编号`。仍对不上的需作者改一行（§5.6）。

#### 5.3 解析「弹窗表单区域」而不先 VL

新函数 `resolveScrollContainer(page, hint)`（可与 `resolveDomScope` 共用选壳，但 **滚动容器** 另算）。

**多壳冲突：取第一个可见，与 `resolveDomScope` 一致**（`dom-assert.ts` 88–92）。**不**实现 z-index 排序。上一稿「最上层 / z-index」作废。

| 优先级 | 条件 | 取谁当壳 |
|--------|------|----------|
| 0 | `hint` 空 | 第一个可见 overlay 壳（下表）；否则 `scrollingElement`/`body` |
| 1 | hint 含 `弹窗\|对话框\|modal\|dialog\|抽屉\|drawer` | 可见 overlay 壳 |
| 2 | hint 含 `表单\|form` | 先 overlay 壳，再壳内 `form` / `.ant-form`（滚的是 overflow 祖先，不是 form 自己） |
| 3 | 停用词后仍有 key | `resolveDomScope` 的 `hasText` 过滤 |
| 4 | 多个可见壳 | **第一个可见**（assertDom 同序） |
| 5 | 都没有 | `body` / `scrollingElement` |
| 6 | 极少：hint 有意义但壳为 body，且将 fallback VL | **不要**在 PW 循环里 `aiLocate` 容器。耗尽后整步 `scrollMidsceneOnly` |

**Overlay 壳选择器（dialog + drawer）：**

```text
getByRole("dialog")           /* 第一个 visible */
.ant-modal-wrap:not([style*="display: none"]) .ant-modal
.ant-modal
.el-dialog
.el-overlay-dialog .el-dialog
.ant-drawer.ant-drawer-open
.ant-drawer-content
.el-drawer
[role="dialog"]
```

停用词增加 `抽屉|drawer`。`hint="弹窗表单区域"` 剥完 key 为空 → 第一个可见 overlay，**不要** `getByText("弹窗表单区域")`。

**从壳到真正可滚节点**（overflow **祖先 + 后代**，antd 常在 **`.ant-modal-wrap`** 上滚，不在 `.ant-modal-body`）：

1. 候选列表：壳自身；`.ant-modal-body` / `.el-dialog__body` / `.ant-drawer-body` / `.el-drawer__body`；壳的 **祖先**直到 `documentElement`（显式包含 `.ant-modal-wrap`、`.ant-drawer-wrap`、`.el-overlay`）；壳子树内至多 30 个元素。
2. `isScrollable(el)`：`overflow-x/y` 为 `auto|scroll`，或对应轴 `scrollSize > clientSize + 4`。
3. 在可滚候选里取 **client 面积最大** 者；平手优先 wrap/body 类名。
4. 有可见 overlay 时 **禁止**把 `document.scrollingElement` 当容器（除非候选里只有它）。

`isScrollable` 与 `incrementScroll` 必须用 **同一节点**。

#### 5.4 时序

```mermaid
sequenceDiagram
  participant VC as verifyCase
  participant D as MidsceneUiDriver
  participant PW as Playwright Page
  participant M as PlaywrightAgent
  VC->>D: scroll({target, until})
  D->>PW: resolveScrollContainer(target)
  D->>PW: findUntilCheap + 容器内 scrollTop
  D->>PW: increment + rAF/50ms + findUntilCheap
  Note over D,PW: 成功则不创建 Agent
  D-->>VC: lastExec backend=playwright
```

（仅当循环耗尽才调用 Agent；不要在同一 `sequenceDiagram` 再套一层 `alt`。失败路径见 §5.2 伪代码。）

#### 5.5 旧 YAML 兼容

| 资产形状 | `playwright_first` 行为 |
|----------|-------------------------|
| 仅 `scrollType: singleAction`，无 `until`（今日表单默认） | **与今日相同**：`aiScroll`，不先 PW 增量。这是真兼容。 |
| `scrollType: scrollToBottom/Top/Left/Right`，无 until | Playwright 对 **高置信容器**（可见 overlay 的 wrap/body，或 hint 解析到的 overlay）`evaluate` 置极值；容器是瞎猜的 body 则直接 `aiScroll`；失败再 `aiScroll` |
| 有 `distance` 无 `until` | 仅高置信容器时 PW `scrollBy(distance)` 一次，否则 `aiScroll` |
| 有 `until` 且有 `distance` | **until 优先**，忽略 distance |
| generate/import 已写出的 `until: 合同编号` | `runScrollUntil`，目标 0 VL |
| Jira 导入未 promote 的「向下滚动直到…」仍是 `act:` | PR3 在 `normalizedToForm` 后调 `promoteScrollSteps` |

`midscene_only` 下行 **全部** 走今日 `aiScroll` + 可选 `aiWaitFor`（Alternative D 的 until 循环 **不是** rollback 行为，列为 P1，见 PR 计划）。

**禁止**为兼容而改写用户磁盘上的 YAML（无批量 migration）。`schema_version` 保持 1。注释更新 `CaseStepSchema` 即可。

#### 5.6 表单 UX（AssetsPage）

现状（`apps/web/src/pages/AssetsPage.tsx` `newScrollStep` + 滚动块）：区域 → 方向/方式/距离 px → 「滚到可见（可选，滚完后等待）」。

目标：

1. `newScrollStep()`：`scrollUntil: ""` 放最前；`scrollType` 默认省略或 `"singleAction"` 但不展示为成功条件；`scrollDistance: ""`；`scrollTarget` 仍默认「弹窗表单区域」。
2. 主字段顺序：**滚到可见（until）** → **滚动区域** → 方向。until placeholder：**`合同编号`**（不要再用 `合同编号字段可见`，剥完会变成 `合同编号字段`，`labelMatchesField` 配不上 `合同编号`）。label：`滚到可见（推荐）`。hint：`填字段名或「可见文案」，不必写「可见/字段」后缀，无需像素。` 旧资产里的 `合同编号字段可见` 由 `extractUntilRef` 剥离后缀兼容；更怪的文案需作者改一行。
3. 「方式 / 距离 px」放 `<details>高级（无目标时才需要）</details>`。
4. 步骤区说明从「弹窗长表单可加滚动」改为「弹窗长表单：写要看到的字段，不要写滚动距离」。

#### 5.7 Import / Generate 偏见

保持 `parseScrollHint` 对「直到「x」可见 / 滚到 x 可见」的提取（`plain-case.test.ts` 已覆盖）。改动：

- `parseScrollHint`：仅当原文 **明确** `\d+px|像素` 时才填 `scrollDistance`；「步骤 2」里的数字不要当 px（已有 `n >= 50`，保持）。
- `generate-case.ts` SYSTEM_PROMPT 第 4 条改为：滚动 **必须** `kind=scroll` + `until`；`distance` **恒为 null**；不要输出 `scrollType` 除非用户写了滚到底/顶。
- `coerceScrollStep`：LLM 若仍给 distance，可保留进高级字段，但不在 warning 里鼓励。
- `packages/sources/src/jira/normalize.ts` `normalizedToForm`：组完 steps 后 `promoteScrollSteps(form, warnings)`（今天只 `formToCaseYaml`，滚动句会变成 `act`）。

---

## API / Interface Changes

### Ports（`ui-driver.ts`）

```ts
export interface ScrollParams {
  target?: string;
  direction?: "up" | "down" | "left" | "right";
  scrollType?:
    | "singleAction"
    | "scrollToBottom"
    | "scrollToTop"
    | "scrollToRight"
    | "scrollToLeft";
  distance?: number;
  /** 滚动终止条件：该文本/字段必须在容器视口内可见。优先于 distance/scrollType。 */
  until?: string;
}

export interface UiDriver {
  // 方法签名保持 Promise<void>
  getLastExec?(): UiStepExecMeta | null;
}
```

### Schema settings

`UpdateSettingsSchema` 增加：

```ts
ui_exec_policy: z.union([
  z.enum(["playwright_first", "midscene_only"]),
  z.literal(""), // unset → follow stageDefault
]).optional(),
clear_ui_exec_policy: z.boolean().optional(),
```

`getSettingsPublic` 回传生效值 + `ui_exec_policy_set` + 可选 `ui_exec_policy_stored`。GET 无需脱敏。空串必须当 unset 写入，不能当成「忽略该字段」。

### Skill 事件

```ts
export interface VerifyCaseStepEvent {
  position: number;
  stepType: string;
  payload: Record<string, unknown>;
  status: "running" | "passed" | "failed";
  errorMessage?: string;
  durationMs?: number;
  exec?: UiStepExecMeta;
}
```

`verifyCase` **仅**在 pass/fail 读 `ui.getLastExec?.()` 写入 `event.exec`；running **不读**。query 的 `modelCalls` 在 exec 上，query value 逻辑不变。Pipeline **只**把 `event.exec` 写进 payload，截图后禁止再 `getLastExec()`。

### RunRepo

`updateRunStep` 的 fields 增加 `stepPayloadJson?: string`（`packages/ports/src/run-repo.ts` + `sqlite/run-repo.ts` UPDATE）。**不加列。**

### HTTP 投影（无 breaking）

`getRun` 每步增加可选：

```ts
backend?: UiExecBackend;
modelCalls?: number;
strategy?: string;
```

从 `payload._exec` 读。旧 run 无该字段则 UI 不显示徽章。

`summary_json` 增加（pipeline finalize）：

```ts
execPolicy: "playwright_first" | "midscene_only";
vlCalls: number;           // sum(modelCalls)
stepBackendCounts: { playwright: n, midscene: n, playwright_then_midscene: n };
```

Workbench `latestRun` 透传 `vlCalls` / `stepBackendCounts`（可选字段）。

### 不改的 API

- `POST /api/runs` body、Job 状态机、CDP connect、Case YAML 主字段
- `ui_driver_mode` 枚举
- Midscene 报告路径约定（有则挂，无则 `run.json`）

---

## Data Model Changes

**无新表、无 migration。**

`run_steps.step_payload_json` 在 **步骤结束** 时写回：

```json
{
  "scroll": { "target": "弹窗表单区域", "until": "合同编号" },
  "_exec": {
    "backend": "playwright",
    "modelCalls": 0,
    "strategy": "already-visible"
  }
}
```

`stepPayloadOf` 仍返回纯 step；`_exec` 由 pipeline 按 §3.1 **仅从 `event.exec`** 合并。截图不得覆盖。

历史 run 缺 `_exec`：UI 视为未知，不回填、不假装 `midscene`。

`cases.schema_version` 不升：YAML 向后兼容。

---

## Alternatives Considered

### A. 用 Playwright Test 替换 BAA runner — **拒绝**

把 daemon/JobWorker/`verifyCase` 换成 `npx playwright test` + spec 目录（`vc-08-test-platform` 形态）。

| 利 | 弊 |
|----|----|
| 生态成熟、trace、codegen | 丢掉 YAML 资产、SQLite 真相、工作台 FailureCard、Jira/LLM 生成、session_ready、单 execute 互斥 |
| CI 友好 | 产品身份从「验收 Agent」变成「测试控制台」；与 SPEC §1.3 / §3 拍板冲突 |

**拒绝。** 两套产品不要合并 runner。

### B. YAML 编译成临时 spec 再 spawn Playwright Test — **拒绝 / 后置**

Execute 时把 case 写成 `spec.ts`，子进程跑 Test runner，再解析 JSON report 写回 `run_steps`。

| 利 | 弊 |
|----|----|
| 少写 driver | 双执行栈、定位映射脆弱、CDP attach 与 Test 的 browser fixture 难共用 |
| 看起来「用了 Playwright」 | Midscene 混排更丑；失败要两套证据；违反「daemon 单权威」 |
| | spawn 与「不要静默 noop」可做，但 ROI 低于在 driver 内调 Page |

P0 **不做**。若未来要 CI 复跑，优先 **daemon HTTP**（已有 `POST /api/runs`），而不是 spec 编译。

### C. 现有 UiDriver 内 Playwright-first — **采纳**

保持 playbook / YAML / CDP / Midscene 作为 VL 后端。

| 利 | 弊 |
|----|----|
| 与 `assertDom` 同模式；改动集中 `@baa/drivers` + 少量 skill/pipeline | 启发式可能漏杀/误杀 |
| 回滚只需 `ui_exec_policy=midscene_only` | 需认真测容器启发式 |
| 成本/稳定性和作者语义立刻改善 | Midscene cache 命中率可能下降（见风险） |

### D. 仍全部 Midscene，只加 until 循环（反复 `aiScroll` + `aiWaitFor`）— **不采纳为默认**

| 利 | 弊 |
|----|----|
| 改动面小 | 每步 2+ 次 VL；until 轮询更贵；仍猜不准滚多少 |
| 不写 DOM 启发式 | 达不到 ≥50% 降本；弹窗 vs 页面问题仍在 |

可作为 `midscene_only` 下 until 的 **P1 增强**（有 until 时短超时循环 `aiScroll`+`aiWaitFor`），**不在 P0/rollback 范围**。Rollback 保持今日「滚一次再 wait」——已知更差，但行为可预测。勿在 PR2 偷偷加上。

---

## Security & Privacy Considerations

| 项 | 说明 |
|----|------|
| 密钥 | 不新增 key 类型；Midscene/生成 key 仍 GET 脱敏，不进 YAML / `_exec` / 报告正文 |
| DOM 读取 | Playwright `innerText` / label 收集仅在本机已附着的业务页；与 assertDom 相同威胁面 |
| 截图 | 失败截图逻辑不变；纯 PW 成功步默认不截图（保持现 pipeline：只在 failed 时 `ui.screenshot`） |
| 本机绑定 | 仍 127.0.0.1 daemon；不因 Playwright-first 对外暴露 CDP |
| 模型外传 | 目标是 **减少** 截图进视觉模型；fallback 时行为与今日相同 |
| Prompt 注入 | 启发式是本地正则，不把页面 HTML 送给生成模型来「判断是否简单」 |

威胁：错误 locator 点到错误业务按钮（写操作）。缓解：歧义不点；act 白名单极窄；默认仍可 `midscene_only` 回滚。

---

## Observability

### 每步 backend

来源：`run_steps.step_payload_json._exec`（见上）。

`stepSummaryText`（`services.ts`）对 scroll 今日常显示成泛化「滚动」（payload 包在 `scroll` 键下）。PR5 一并修：`payload.scroll.until` → `滚动直到「合同编号」`。

### 日志

保持现有 `[baa] execute run=… driver=midscene`，追加（**PR1 即写**，不靠 PR5 的 `summary_json`）：

```text
[baa] exec policy=midscene_only
[baa] step case=0 pos=3 type=scroll backend=midscene modelCalls=2 strategy=aiScroll
```

数据源是 `event.exec`，不是事后 `getLastExec()`。`vlCalls` 聚合可在 PR1 已写入 summary，徽章 UI 仍放 PR5。

`modelCalls` 在 driver 内对 `aiAct` / `aiInput` / `aiAssert` / `aiWaitFor` / `aiScroll` / `aiLocate` / `aiString` / `aiClearInput` 递增；计数器放 `midscene-ui-driver.ts`，**不要**塞进会读 SettingsRepo 的模块。`exec-policy.ts` 只保留纯 `parseUiExecPolicy`。

### 指标（本机，无独立 TSDB）

写入 `runs.summary_json` + `run.json`：

- `vlCalls`、`stepBackendCounts`
- 目标：表单密集 8–15 步 case，`vlCalls / stepCount ≤ 0.5`（相对改造前「几乎每步 1+」）

工作台 / Runs 页展示：`VL 3 · PW 8 · 混合 1`。FailureCard 失败步若有 `_exec`，Reason v1 尾部加 `（本步 Playwright / Midscene / 先 PW 后 VL）`。

### 告警

P0 不做 pager。实现后用一次真实弹窗 case 手工对照：until 步 `modelCalls` 应为 0。若滚动步持续 `playwright_then_midscene`，先查容器启发式而非加 distance。

---

## Rollout Plan

1. **PR1**：元数据 + settings 接线 + **不 seed**。`stageDefault = midscene_only`。行为与现网一致。日志已能打 `event.exec`。
2. **PR2**：`playwright_first` 下手选后，**有 until** 的 scroll 走新算法。Fixture 测 + `midscene_only` 合同测。**不**改 `stageDefault`。Settings 文案写「滚动步骤优先 Playwright」。≥50% VL **不是**本 PR 退出标准。
3. **PR2.1（可与 PR4 合并）：** 真实 antd 弹窗（或录制）case 证明 until 步 `modelCalls=0` 后，把 `stageDefault` 改为 `playwright_first`。只改解析默认 + DATA/SPEC/README 一句。未设置 key 的安装随默认翻；用户曾保存 `midscene_only` 的不受影响。
4. **PR3**：表单/导入/生成偏向 until。
5. **PR4**：assert/wait/input/引号 click。语料表单测。
6. **PR5**：徽章与 VL 计数 UI。

**回滚：** 用户在 Settings 写入 `midscene_only`（或 env）。无需回滚 DB/YAML。Rollback **不**含 Alternative D 的 until 循环（P1）。

**不要静默 noop：** `ui_driver_mode` 默认仍 `midscene`；`resolveUi` 未配模型即失败。

分阶段默认（**unset → stageDefault**，库中无行）：

| 阶段 | stageDefault | scroll-until（需手选或默认已翻） | assert/wait/input |
|------|--------------|----------------------------------|-------------------|
| PR1 | `midscene_only` | 旧 | 旧 |
| PR2 fixture 绿 | 仍 `midscene_only` | 手选 `playwright_first` 后启用 | 旧 |
| PR2.1 或 PR4 门禁 | `playwright_first` | 新（仅有 until） | PR4 后新 |

---

## Open Questions

1. ~~简单 act 的激进程度~~ **已关闭：** v1 仅「点击「引号」」整句（§4.2 语料）。无引号「点击保存」→ PR4.1。
2. **纯 PW 成功的 Midscene 报告为空：** 建议 PR5 标明「本轮无视觉报告（未调用 VL）」。不阻塞实现。
3. **`query` 是否用 DOM 抽单号：** v1 否。
4. **Midscene 规划 cache：** 保持官方默认；只文档说明命中率可能下降。
5. **CI：** 后置。若做，调 daemon HTTP，不编译 spec。

---

## Risks

| 风险 | 严重度 | 缓解 |
|------|--------|------|
| 点错/断言错：`「项目」` 匹配到 `生成任务的项目` | **高** | 复用 `labelMatchesField` 精确匹配；`getByText({ exact: true })`；歧义 `count!==1` 回退 VL |
| 滚了 page 而不是 dialog | **高** | hint 含弹窗或页面已有可见 dialog 时 **强制** dialog body；禁止对 `body` 在「已有 visible dialog」时默滚 |
| 虚拟列表 until 不在 DOM | **中** | 增量 20 次；耗尽再 VL；错误信息写清「DOM 未出现，已回退视觉滚动」 |
| Midscene cache 与 PW 混用导致规划过期 | **中** | 每步独立；PW 成功不写 cache；VL 回退仍走官方 Agent。不跨步复用 locate 坐标 |
| 启发式过宽，复合 act 被拆成一次 click | **中** | v1 整句引号正则 + 冻结否决词；下拉长 act 必 VL |
| 启发式过窄，降本达不到 50% | **低** | 50% 是 PR4 后目标；PR2 只要求 until 步 0 VL（手工门禁） |
| 延迟 `ensureAgent` 后首步 VL 变慢 | **低** | 与今日首步同样要建 Agent；密钥仍在 resolveUi 检查 |
| `_exec` 被当成 YAML 写回 / 被截图覆盖 / throw 丢 meta | **中** | 只写 `run_steps`；公开方法局部 `exec`+`finally`；screenshot restore；pipeline 只用 `event.exec` |
| policy 默认 ON 导致回归 | **中** | **不 seed**；PR2 不翻默认；门禁后只改 unset 的 stageDefault |
| 无 until 的 singleAction 被先滚错容器 | **高** | `playwright_first` 下无 until 仍 Midscene-first |
| iframe / closed shadow 内表单 | **低** | PW locator 在 Page 根上 miss → VL，与今日 assertDom 相同；P0 不做 frame 穿越 |
| 虚拟列表紧循环 miss | **中** | 每步 rAF + 50ms；热路径只用 cheap locator |

---

## References

- `docs/SPEC.md` — 产品身份、CDP、执行不自由规划
- `docs/DATA.md` — settings KV、`run_steps.step_payload_json`
- `docs/LAYOUT.md` — driver 只在 `@baa/drivers`
- `docs/WORKBENCH-MIDSCENE-CHANGEPLAN.md` — Midscene 默认路径、FailureCard
- `docs/JIRA-IMPORT.design.md` — 导入后应走同一 form 提升
- `packages/drivers/src/ui/dom-assert.ts` — 本设计样板
- `packages/drivers/src/ui/midscene-ui-driver.ts` — 现实现
- `packages/schema/src/plain-case.ts` — scroll 识别
- Midscene `PlaywrightAgent`（`@midscene/web` ^1.10.5）：`aiAct` / `aiInput` / `aiScroll` / `aiWaitFor` / `aiLocate`

---

## Key Decisions

1. **产品不换成 Playwright Test。** BAA 仍是验收 Agent；Playwright 是 driver 内的确定性后端。
2. **Playwright-first + Midscene fallback，而不是双 runner。** 路由关在 `MidsceneUiDriver`，skill/YAML 稳定。
3. **有 `until` 才改变滚动语义。** 无 `until` 的 `singleAction` 在任何 policy 下都是今日 `aiScroll`（真兼容）。
4. **不新增一等 step 类型。** 用更聪明的 driver + 现有 `assertDom` / `scroll` / `input` / `wait`。
5. **「是否简单」用冻结启发式，不用第二套 LLM。** v1 act = 整句「点击「引号」」；歧义不猜。OQ1 关闭。**后续补丁：** `parseDropdownAct`——能抽出字段 + **精确选项名（可多个）** 才开下拉点唯一项；「第一个可见 / 不写名的多选 / 复合填写」仍 VL。
6. **`assertDom` / screenshot / wait.ms 永不打模型。** `query` v1 总是模型。有 `for` 时 `ms` 只当 timeout。
7. **观测走 `payload_json._exec`，不加列。** 唯一写路径：`verifyCase` pass/fail → `event.exec` → pipeline 写回。screenshot save/restore。
8. **回滚 key = `ui_exec_policy`，与 `ui_driver_mode` 正交。** **不 seed**。unset = `stageDefault`。Settings 三态 `follow_default` **必须** PUT `""` / `clear_ui_exec_policy`（禁止 omit），否则清不掉已存选择。禁止用 noop 冒充验收。
9. **可见 overlay 时滚 wrap/body，不滚页面。** 祖先含 `.ant-modal-wrap`；含 drawer。禁止对 dialog 内 until 裸 `scrollIntoViewIfNeeded`。多壳 = 第一个可见（与 assertDom 一致）。
10. **精确 label 匹配沿用 assertDom。** 「项目」≠「生成任务的项目」。until 剥 `字段|可见` 等后缀。
11. **Jira 导入补 `promoteScrollSteps`。**
12. **`resolveUi` 仍要 Midscene 密钥；只延迟 `ensureAgent`。** 方法开头禁止无条件 `ensureAgent`。无 HTML ≠ 无密钥可跑。
13. **元数据用 `lastExec` + `getLastExec`，不改 `Promise<void>`。** 每个公开方法用局部 `exec` + **本方法** `finally` 赋值。子路径（含 `runScrollUntil`）**只 return** `UiStepExecMeta`，禁止 `ctx.setExec` / 写 `this.lastExec`。
14. **`stageDefault` 在 PR2 fixture 之后仍为 `midscene_only`。** 翻成 `playwright_first` 只在真实弹窗 until 步 `modelCalls=0`（**PR2.1 仍未做**）。业务组件前缀按安装可以是 `susar-`（与 `ant-` / `el-` 并列）。

---

## PR Plan

增量、可独立合并。后一个 PR 依赖前一个的类型/settings，但不依赖未合并的行为开关。

### PR1 — step 执行元数据 + `ui_exec_policy` 接线 + 测试 — **已落地**

- **标题：** `feat(exec): record step backend meta and add ui_exec_policy rollback flag`
- **依赖：** 无
- **影响文件：**
  - `packages/ports/src/ui-driver.ts`、`run-repo.ts`、`index.ts`
  - `packages/data/src/sqlite/run-repo.ts`（`updateRunStep` 可写 `step_payload_json`）
  - `packages/data/src/sqlite/run-repo.test.ts` 或现有 repo 测（写回 payload）
  - `packages/tools/src/ui.ts`（`getLastExec`）
  - `packages/drivers/src/ui/midscene-ui-driver.ts`（`lastExec` + screenshot save/restore；现路径标 `midscene`；assertDom/wait.ms 标 `playwright`）
  - `packages/drivers/src/ui/noop-ui-driver.ts`、`stub-ui-driver.ts`
  - `packages/drivers/src/ui/exec-policy.ts`（**纯** `parseUiExecPolicy`，不读 SettingsRepo）
  - `packages/drivers/src/ui/exec-policy.test.ts`
  - `packages/skills/src/verify-case.ts` + `verify-case.test.ts`（仅 pass/fail 读 lastExec）
  - `packages/core/src/execute-pipeline.ts`（只合并 `event.exec`；log `[baa] step … backend=`）
  - `packages/core/src/execute-pipeline.test.ts`（**新**：失败步 + screenshot 后 `_exec` 仍是业务步；今日仓内无此测）
  - `packages/schema/src/api.ts`（`ui_exec_policy` 允许 `""`；`clear_ui_exec_policy`）
  - `packages/core/src/services.ts`：`getSettingsPublic` 回传生效值 + `ui_exec_policy_set` + `ui_exec_policy_stored`；`hasAny` 含 `ui_exec_policy` **与** `clear_ui_exec_policy`；`""` / `clear_*=true` **写入空串**
  - `apps/daemon/src/composition.ts`（parse 后注入；**不** `seedDefaults` 该 key）
  - `apps/web/src/pages/SettingsPage.tsx`（三态 `follow_default`；select=`follow_default` 时 **每次** PUT `""` 或 `clear_ui_exec_policy: true`，禁止 omit）
  - `docs/DATA.md` §4.2、`docs/SPEC.md` §7.1
- **说明：** 行为与现网一致（unset → `midscene_only`）。screenshot save/restore。单测：parse 优先级；follow_default 总是清空 key；已存 `playwright_first` → 改回 follow_default → key 空 → `STAGE_DEFAULT` 生效；`aiScroll` throw 后 `_exec` 是本步 scroll；再 screenshot 仍是该 scroll；assertDom backend=`playwright`。

### PR2 — scroll-until Playwright（driver + browser fixture） — **已落地**

- **标题：** `feat(ui): scroll until visible via Playwright before Midscene`
- **依赖：** PR1
- **影响文件：**
  - `packages/drivers/src/ui/locators.ts` + `locators.test.ts`（**本 PR 落地** `extractQuotedName` / `extractUntilRef` / `visibleCount` / `VIS_SUFFIX`；until 剥离与 `点击「显示」` 不剥离的单测）
  - `packages/drivers/src/ui/scroll-into-view.ts`（新；import 上述 helper，禁止再抄一份）
  - `packages/drivers/src/ui/scroll-into-view.test.ts`（新）
  - `packages/drivers/src/ui/dom-assert.ts`（抽出 scrollable / overlay 探测，assertDom 行为不变）
  - `packages/drivers/src/ui/dom-assert.test.ts`
  - `packages/drivers/src/ui/midscene-ui-driver.ts`：`scroll()` 按 §3.1 局部 `exec` + `finally`；拆 `scrollMidsceneOnly` / `scrollPlaywrightFirst`；**去掉**方法开头的无条件 `ensureAgent`
- **测试基建（仓内现无 browser 测）：**
  - 用 `playwright-core` 的 `chromium.launch()` + `page.setContent(html)`，**不要** `@playwright/test` 的 `test()` 当执行权威（package.json 里已有该依赖，仅给 Midscene）。
  - CI / 本地：`npx playwright install chromium`（或文档说明）；vitest `testTimeout` ≥ 30s；无浏览器时 `describe.skipIf(!process.env.BAA_PW_BROWSER && !canLaunch)`。
- **测例：** until 已在容器视口 → `_exec.strategy === "already-visible"` 且 `modelCalls === 0`（不是 `aiScroll`）；需容器内 `scrollTop`；rAF 后虚拟行挂载；dialog 不滚 page；wrap 为 scroller；drawer 壳；`midscene_only` **零** `incrementScroll`；无 until 的 singleAction **不**先增量。`runScrollUntil` / `scrollPlaywrightFirst` **return** meta，无 `setExec` / 无写 `lastExec`。
- **说明：** **不**改 `stageDefault`。Settings 文案限「滚动步骤」。≥50% VL 不是退出标准。Alternative D 的 midscene until 循环 **不做**（P1 另开）。

### PR2.1 — 翻 stageDefault（门禁后，可并进 PR4） — **已做**（2026-08-19；门禁 run `01M0BZFB0WABFXC4YWRFNE3DWE`）

- **标题：** `chore(exec): default ui_exec_policy to playwright_first after dialog gate`
- **依赖：** PR2 + 手工/录制「antd 弹窗 until `modelCalls=0`」
- **影响：** `STAGE_DEFAULT` 常量、Settings 默认选中态、`docs/DATA.md`、`docs/SPEC.md`、README 一句
- **说明：** 仍不 seed。只影响 unset。

### PR3 — Assets 表单 + import/generate 偏向 until — **已落地**

- **标题：** `feat(assets): author scroll-until first; stop encouraging distance`
- **依赖：** PR2（避免表单教 until 而 runner 仍事后 `aiWaitFor`——在 `midscene_only` 默认下手选 policy 才能吃到新语义）
- **影响文件：**
  - `apps/web/src/pages/AssetsPage.tsx`（字段顺序、placeholder=`合同编号`、高级折叠）
  - `apps/web/src/styles.css`（如需）
  - `packages/schema/src/plain-case.ts`（有 until 省略无意义 `scrollType`；`parseScrollHint` **必须**见 `px|像素` 才填 distance）
  - `packages/schema/src/plain-case.test.ts`
  - `packages/skills/src/generate-case.ts` SYSTEM_PROMPT + 测试
  - `packages/sources/src/jira/normalize.ts` + `normalize.test.ts`（`promoteScrollSteps`；粘贴路径已有，仅 Jira 缺）
- **说明：** 不改 runner。旧表单 round-trip。

### PR4 — assert / wait / input / 引号 click — **已落地**（下拉精确选项见后补 PR6）

- **标题：** `feat(ui): Playwright-first assert, wait, input, and quoted click`
- **依赖：** PR1；**必须在 PR2 之后**（复用已落地的 `extractQuotedName` / `extractUntilRef` / `visibleCount`）
- **影响文件：**
  - `packages/drivers/src/ui/locators.ts` + `locators.test.ts`（**只加** act/assert 路由与 §4.2/4.3 语料，含第 18–19 行；不把 helper 挪走或再实现一遍）
  - `packages/drivers/src/ui/midscene-ui-driver.ts`（`act`/`input`/`assert`/`wait` 同样局部 `exec`+`finally`；去掉开头 `ensureAgent`；`input("")` 先 DOM）
- **说明：** 复合/下拉/无引号 click 不尝试 DOM。`query` 不动。`midscene_only` 跳过 PW。可与 PR2.1 同 PR 翻默认（若弹窗门禁已过）。

### PR5 — 工作台 / 运行记录展示 backend 与 VL 次数 — **已落地**

- **标题：** `feat(workbench): show step backend and per-run VL call counts`
- **依赖：** PR1 数据；数字在 PR2/PR4 后才有意义
- **影响文件：**
  - `packages/core/src/execute-pipeline.ts`（若 PR1 未写 `summary_json.vlCalls` 则补）
  - `packages/core/src/services.ts`（`getRun.backend`；`stepSummaryText` 展开 `payload.scroll.until`）
  - `packages/core/src/workbench.ts`
  - `packages/api-client/src/index.ts`
  - `apps/web/src/pages/RunsPage.tsx`、`WorkbenchPage.tsx`
- **说明：** 无迁移。旧 run 无徽章。无 Midscene HTML：「无视觉报告（本轮未调用 VL）」。PR1 日志已独立可用。

### PR6 — 编写期改写 + assertDom.fields + 精确下拉（文档后补，已在 `feat/authoring-compile-preview`）

- **标题：** `feat(authoring): compile field-state / preview backends; exact dropdown via Playwright`
- **依赖：** PR4
- **已含：** `field-state.ts`、`dropdown-act.ts`、`assertDom.fields`、susar 选择器、Assets 预览徽章、精确多选 `options[]`
- **说明：** 原 PR4「下拉不尝试 DOM」被精确选项路径打破；「第一个可见」与不写名的多选仍 VL。

### 刻意不做（P1，避免遗忘）

- Alternative D：`midscene_only` 下 until 短循环 `aiScroll`+`aiWaitFor`
- 无引号「点击保存」作运行期白名单（保存时 `promoteQuotedClicks` 已补引号）
- iframe / shadow 穿越
- CI 调 daemon
- 「第一个可见 / 任意一个 / 不写名的多选」下拉的 Playwright（禁止 `.first()`）

---

*文档版本：v5 · 2026-08-18 · v4 评审修订保留；补落地状态、PR6 后补、PR2.1 仍待门禁。*

