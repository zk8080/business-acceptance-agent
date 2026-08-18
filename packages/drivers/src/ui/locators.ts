import type { Locator, Page } from "playwright-core";
import {
  parseFieldStateAssert,
  type FieldStateAssert,
} from "@baa/schema";
import {
  findFieldControl,
  labelMatchesField,
  normalizeLabelText,
  readControlValue,
} from "./dom-assert.js";

/** Visibility / field suffixes stripped only by extractUntilRef — never by act quotes. */
export const VIS_SUFFIX = /(可见|出现|显示|能看到|字段|表单项|输入框)+$/;

const QUOTE = /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/;
const QUOTE_ALL = /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/g;

/** Whole-sentence v1 click: verb + one quoted name, nothing else. */
const ACT_CLICK =
  /^(点击|点开|单击|按下)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*$/;

const ACT_VETO_COMPOSE = /然后|接着|同时|之后|并且|打开并|搜索并选择/;
const ACT_VETO_PLAN = /如果|任意|大概|附近|看起来|应该是/;
const ACT_VETO_DROPDOWN = /下拉|字典|筛选/;

const QUOTED_VISIBLE =
  /^[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(可见|出现|显示|能看到)\s*$/;
const APPEAR_QUOTED =
  /^(出现|显示)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*$/;
const QUOTED_HIDDEN =
  /^[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(消失|不可见|不显示)\s*$/;

const URL_SENTENCE =
  /^(?:页面)?(?:地址|URL|url|路径)\s*(包含|为|是)\s*(\S+)\s*$/;
const BARE_PATH = /^\/[A-Za-z0-9_./?&=%-]+$/;

const INPUT_VETO = /然后|下拉/;

export type DomAttempt = "ok" | "miss" | "ambiguous";

export type ActRoute =
  | { tryDom: true; ref: string }
  | { tryDom: false; reason: string };

export type AssertRoute =
  | { tryDom: true; kind: "visible" | "hidden"; ref: string }
  | { tryDom: true; kind: "url"; pattern: string }
  | { tryDom: true; kind: "field-state"; field: FieldStateAssert }
  | { tryDom: false; reason: string };

export type InputRoute =
  | { tryDom: true; ref: string }
  | { tryDom: false; reason: string };

export type UrlWait = { pattern: string };

/** Act only: quoted text + normalize. Does not strip VIS_SUFFIX. */
export function extractQuotedName(text: string): string | null {
  const q = text.trim().match(QUOTE);
  if (!q?.[1]) return null;
  const raw = normalizeLabelText(q[1]);
  return raw.length >= 1 ? raw : null;
}

/**
 * until / assert / input.target: quoted text if present, else the whole string.
 * Strips VIS_SUFFIX. Never re-match quotes on an already-extracted capture.
 */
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

function quoteBlockCount(text: string): number {
  return [...text.matchAll(QUOTE_ALL)].length;
}

export function parseUrlSentence(text: string): UrlWait | null {
  const t = text.trim();
  const m = t.match(URL_SENTENCE);
  if (m) {
    const op = m[1];
    const path = m[2] ?? "";
    if (op === "包含") return { pattern: `**${path}**` };
    if (path.startsWith("/")) return { pattern: `**${path}` };
    return { pattern: path };
  }
  if (BARE_PATH.test(t)) return { pattern: `**${t}` };
  return null;
}

/** Whole-sentence quoted click → try DOM; anything else is VL. */
export function routeAct(instruction: string): ActRoute {
  const t = instruction.trim();
  if (ACT_VETO_COMPOSE.test(t) || ACT_VETO_PLAN.test(t) || ACT_VETO_DROPDOWN.test(t)) {
    return { tryDom: false, reason: "veto" };
  }
  if (/展开/.test(t) && /选|选择/.test(t)) {
    return { tryDom: false, reason: "veto-expand-select" };
  }
  if (quoteBlockCount(t) >= 2) {
    return { tryDom: false, reason: "multi-quote" };
  }
  if (!ACT_CLICK.test(t)) {
    return { tryDom: false, reason: "not-quoted-click" };
  }
  const ref = extractQuotedName(t);
  if (!ref) return { tryDom: false, reason: "no-ref" };
  return { tryDom: true, ref };
}

/** Quoted visibility / URL only. Unquoted 合同编号可见 is VL. */
export function routeAssert(instruction: string): AssertRoute {
  const t = instruction.trim();
  const field = parseFieldStateAssert(t);
  if (field?.name) {
    return { tryDom: true, kind: "field-state", field };
  }
  const url = parseUrlSentence(t);
  if (url) return { tryDom: true, kind: "url", pattern: url.pattern };
  if (QUOTED_VISIBLE.test(t) || APPEAR_QUOTED.test(t)) {
    const ref = extractUntilRef(t);
    if (!ref) return { tryDom: false, reason: "no-ref" };
    return { tryDom: true, kind: "visible", ref };
  }
  if (QUOTED_HIDDEN.test(t)) {
    const ref = extractUntilRef(t);
    if (!ref) return { tryDom: false, reason: "no-ref" };
    return { tryDom: true, kind: "hidden", ref };
  }
  return { tryDom: false, reason: "not-visibility-or-url" };
}

/** wait.for uses visibility / URL only — field-state is an assert, not a wait. */
export function routeWaitFor(text: string): AssertRoute {
  const routed = routeAssert(text);
  if (routed.tryDom && routed.kind === "field-state") {
    return { tryDom: false, reason: "field-state-not-wait" };
  }
  return routed;
}

export function routeInputTarget(target: string): InputRoute {
  const t = target.trim();
  if (INPUT_VETO.test(t) || t.length > 40) {
    return { tryDom: false, reason: "veto" };
  }
  const ref = extractUntilRef(t);
  if (!ref) return { tryDom: false, reason: "no-ref" };
  return { tryDom: true, ref };
}

async function uniqueVisible(loc: Locator): Promise<Locator | "miss" | "ambiguous"> {
  const n = await visibleCount(loc);
  if (n === 1) return loc.filter({ visible: true });
  if (n > 1) return "ambiguous";
  return "miss";
}

/**
 * Walk locators in order. visibleCount > 1 aborts immediately (no later roles, no .first()).
 */
async function firstUnique(
  locs: Locator[],
): Promise<Locator | "miss" | "ambiguous"> {
  for (const loc of locs) {
    const hit = await uniqueVisible(loc);
    if (hit === "ambiguous") return "ambiguous";
    if (hit !== "miss") return hit;
  }
  return "miss";
}

/** antd zh buttons often insert a space: 「保 存」 / 「取 消」 / 「确 定」. */
export function looseNameRe(ref: string): RegExp {
  const chars = [...ref.replace(/\s+/g, "")];
  if (chars.length === 0) return /$^/;
  const escaped = chars.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^\\s*${escaped.join("\\s*")}\\s*$`);
}

export function literalClickInstruction(ref: string): string {
  return (
    `只点击当前可见的「${ref}」按钮一次（文案中间可能有空格，如「保 存」）。` +
    `这是单击，不是把表单保存成功。不要滚动、不要填表、不要展开下拉。` +
    `点击后无论弹窗是否关闭、是否出现「必填」红框，都立即结束，不要重试。`
  );
}

const OVERLAY_SEL =
  "[class*='modal-mask'], [class*='modal-wrap'], [class*='drawer-mask'], [class*='drawer-wrap']";

/** Wait until antd/susar modal mask & dialog are gone. Does not throw. */
export async function waitModalOverlayGone(
  page: Page,
  timeoutMs = 8_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const overlays = await page
      .locator(OVERLAY_SEL)
      .filter({ visible: true })
      .count()
      .catch(() => 0);
    const dialogs = await page
      .getByRole("dialog")
      .filter({ visible: true })
      .count()
      .catch(() => 0);
    if (overlays === 0 && dialogs === 0) return;
    await new Promise((r) => setTimeout(r, 50));
  }
}

export function isDismissControlRef(ref: string): boolean {
  return /^(保存|确定|确认|取消|关闭|提交)$/.test(ref.replace(/\s+/g, ""));
}

async function preferredClickRoots(page: Page): Promise<Locator[]> {
  const roots: Locator[] = [];
  const dialogs = page.getByRole("dialog").filter({ visible: true });
  if ((await dialogs.count().catch(() => 0)) > 0) {
    const dialog = dialogs.first();
    const footer = dialog.locator(
      "[class*='modal-footer'], [class*='drawer-footer']",
    );
    if ((await footer.filter({ visible: true }).count().catch(() => 0)) > 0) {
      roots.push(footer.filter({ visible: true }).first());
    }
    roots.push(dialog);
  } else {
    const modal = page
      .locator("[class$='-modal'], [class*='-modal ']")
      .filter({ visible: true });
    if ((await modal.count().catch(() => 0)) > 0) {
      const first = modal.first();
      const footer = first.locator("[class*='modal-footer']");
      if ((await footer.filter({ visible: true }).count().catch(() => 0)) > 0) {
        roots.push(footer.filter({ visible: true }).first());
      }
      roots.push(first);
    }
  }
  // Always fall back to the page: toolbar 「生成任务」 is outside the dialog,
  // and a closing dialog titled 生成任务 must not swallow the click.
  roots.push(page.locator("body"));
  return roots;
}

function quotedClickLocators(root: Locator, ref: string): Locator[] {
  const loose = looseNameRe(ref);
  const roles = ["button", "link", "tab", "menuitem"] as const;
  return [
    ...roles.map((role) => root.getByRole(role, { name: loose })),
    ...roles.map((role) => root.getByRole(role, { name: ref, exact: true })),
    root.locator("button, [role='button'], [class*='-btn']").filter({
      hasText: loose,
    }),
  ];
}

async function clickLocated(hit: Locator, allowForce: boolean): Promise<void> {
  try {
    await hit.click({ timeout: 5_000 });
  } catch (err) {
    if (!allowForce) throw err;
    await hit.click({ timeout: 3_000, force: true });
  }
}

async function formItemLabelTextFast(item: Locator): Promise<string> {
  const label = item.locator(
    "[class$='-form-item-label'], [class*='-form-item-label '], [class*='form-item__label']",
  );
  if ((await label.count().catch(() => 0)) === 0) return "";
  return (
    await label
      .first()
      .innerText({ timeout: 400 })
      .catch(() => "")
  ).trim();
}

/** antd/susar Checkbox.Group item: <label class="susar-checkbox-wrapper"> */
const CHECKBOX_WRAPPER_SEL = [
  "label.susar-checkbox-wrapper",
  "label.ant-checkbox-wrapper",
  "label[class$='-checkbox-wrapper']",
  "label[class*='-checkbox-wrapper ']",
].join(", ");

async function checkboxInScope(
  scope: Locator,
  option: string,
  want: boolean,
): Promise<DomAttempt> {
  const loose = looseNameRe(option);
  const locs = [
    scope.locator(CHECKBOX_WRAPPER_SEL).filter({ hasText: loose }),
    scope.getByRole("checkbox", { name: loose }),
    scope.getByRole("checkbox", { name: option, exact: true }),
  ];
  const hit = await firstUnique(locs);
  if (hit === "miss" || hit === "ambiguous") return hit;

  const input = hit.locator("input[type='checkbox']");
  const hasInput = (await input.count().catch(() => 0)) > 0;
  const now = hasInput
    ? await input.first().isChecked().catch(() => false)
    : /checked/.test((await hit.getAttribute("class")) ?? "");
  if (Boolean(now) === want) return "ok";
  try {
    await hit.click({ timeout: 3_000 });
  } catch {
    await hit.click({ timeout: 2_000, force: true });
  }
  return "ok";
}

export async function tryCheckboxCheck(
  page: Page,
  option: string,
  opts?: { group?: string; checked?: boolean },
): Promise<DomAttempt> {
  const want = opts?.checked !== false;
  const dialogs = page.getByRole("dialog").filter({ visible: true });
  const root: Locator =
    (await dialogs.count().catch(() => 0)) > 0
      ? dialogs.first()
      : page.locator("body");

  if (opts?.group) {
    const items = root.locator("[class$='-form-item'], [class*='-form-item ']");
    const n = Math.min(await items.count().catch(() => 0), 80);
    const matched: Locator[] = [];
    for (let i = 0; i < n; i++) {
      const item = items.nth(i);
      const text = await formItemLabelTextFast(item);
      if (labelMatchesField(text, opts.group)) matched.push(item);
    }
    if (matched.length > 1) return "ambiguous";
    if (matched.length === 1) {
      const scoped = await checkboxInScope(matched[0]!, option, want);
      if (scoped !== "miss") return scoped;
    }
  }

  return checkboxInScope(root, option, want);
}

export async function tryQuotedClick(page: Page, ref: string): Promise<DomAttempt> {
  const roots = await preferredClickRoots(page);
  const pageRootIndex = roots.length - 1;
  let sawAmbiguous = false;
  for (let i = 0; i < roots.length; i++) {
    const root = roots[i]!;
    const onPageFallback = i === pageRootIndex && roots.length > 1;
    // Dialog is open: try checkbox inside it before clicking a same-named
    // page link (「邮件」).
    if (onPageFallback) {
      const box = await tryCheckboxCheck(page, ref, { checked: true });
      if (box === "ok") return "ok";
      if (box === "ambiguous") sawAmbiguous = true;
      await waitModalOverlayGone(page);
    }
    const hit = await firstUnique(quotedClickLocators(root, ref));
    if (hit === "ambiguous") {
      sawAmbiguous = true;
      continue;
    }
    if (hit === "miss") continue;
    const inDialogOrFooter = !onPageFallback;
    await clickLocated(hit, inDialogOrFooter || onPageFallback);
    return "ok";
  }
  const box = await tryCheckboxCheck(page, ref, { checked: true });
  if (box === "ok") return "ok";
  if (box === "ambiguous") return "ambiguous";
  return sawAmbiguous ? "ambiguous" : "miss";
}

function visibilityLocators(page: Page, ref: string): Locator[] {
  return [
    page.getByLabel(ref, { exact: true }),
    page.getByRole("textbox", { name: ref, exact: true }),
    page.getByRole("button", { name: ref, exact: true }),
    page.getByRole("heading", { name: ref, exact: true }),
    page.getByText(ref, { exact: true }),
  ];
}

/**
 * Wait uses Playwright's timeout: do not require a currently-visible unique hit.
 * visibleCount > 1 is still an immediate miss (no later roles).
 */
export async function tryVisibilityWait(
  page: Page,
  ref: string,
  state: "visible" | "hidden",
  timeoutMs: number,
): Promise<DomAttempt> {
  const locs = visibilityLocators(page, ref);
  if (state === "hidden") return waitHidden(locs, timeoutMs);
  return waitVisible(locs, timeoutMs);
}

async function waitVisible(
  locs: Locator[],
  timeoutMs: number,
): Promise<DomAttempt> {
  let allEmpty = true;
  for (const loc of locs) {
    const vis = await visibleCount(loc);
    if (vis > 1) return "ambiguous";
    if (vis === 1) {
      await loc.filter({ visible: true }).waitFor({
        state: "visible",
        timeout: timeoutMs,
      });
      return "ok";
    }
    const n = await loc.count();
    if (n !== 0) allEmpty = false;
    // Hidden unique: wait on this locator. Empty first roles (getByLabel on a
    // bare button) must continue — waiting there burns the full timeout.
    if (n === 1) {
      await loc.waitFor({ state: "visible", timeout: timeoutMs });
      return "ok";
    }
  }
  if (allEmpty) {
    const last = locs[locs.length - 1];
    if (!last) return "miss";
    await last.waitFor({ state: "visible", timeout: timeoutMs });
    return "ok";
  }
  return "miss";
}

async function waitHidden(
  locs: Locator[],
  timeoutMs: number,
): Promise<DomAttempt> {
  for (const loc of locs) {
    const vis = await visibleCount(loc);
    if (vis > 1) return "ambiguous";
    if (vis === 1) {
      await loc.filter({ visible: true }).waitFor({
        state: "hidden",
        timeout: timeoutMs,
      });
      return "ok";
    }
  }
  // Nothing uniquely visible now — already gone / detached satisfies hidden.
  const first = locs[0];
  if (!first) return "miss";
  await first.waitFor({ state: "hidden", timeout: timeoutMs });
  return "ok";
}

export async function tryUrlWait(
  page: Page,
  pattern: string,
  timeoutMs: number,
): Promise<void> {
  await page.waitForURL(pattern, { timeout: timeoutMs });
}

export async function tryFillTarget(
  page: Page,
  ref: string,
  text: string,
): Promise<DomAttempt> {
  const roles = ["textbox", "searchbox", "spinbutton"] as const;
  const locs: Locator[] = [
    page.getByLabel(ref, { exact: true }),
    ...roles.map((role) => page.getByRole(role, { name: ref, exact: true })),
    page.getByPlaceholder(ref, { exact: true }),
  ];
  const hit = await firstUnique(locs);
  if (hit === "miss" || hit === "ambiguous") return hit;
  try {
    await hit.fill(text);
    return "ok";
  } catch {
    if (text !== "") return "miss";
    try {
      await hit.clear();
      return "ok";
    } catch {
      return "miss";
    }
  }
}

const DROPDOWN_OPEN_MS = 3_000;

async function clickSelectTrigger(control: Locator): Promise<void> {
  type ClickNode = {
    classList: Iterable<string>;
    parentElement: ClickNode | null;
    querySelector: (s: string) => ClickNode | null;
  };
  const handle = await control.evaluateHandle((el: ClickNode) => {
    const isSelectRoot = (node: ClickNode): boolean => {
      for (const c of node.classList) {
        if (/(^|-)select$/.test(c)) return true;
      }
      return false;
    };
    let root: ClickNode | null = el;
    while (root && !isSelectRoot(root)) {
      root = root.parentElement;
    }
    if (!root) return el;
    return root.querySelector("[class*='-select-selector']") ?? root;
  });
  try {
    const node = handle.asElement();
    if (node) {
      await node.click({ timeout: 5_000 });
      return;
    }
  } finally {
    await handle.dispose().catch(() => undefined);
  }
  await control.click({ timeout: 5_000 });
}

const SELECT_DROPDOWN_OPEN_SEL =
  "[class*='-select-dropdown']:not([class*='hidden']), [role='listbox']";

function normSelectValue(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

async function selectedSelectValues(control: Locator): Promise<string[]> {
  const shown = await readControlValue(control);
  if (!shown) return [];
  return shown
    .split("、")
    .map((part) => normSelectValue(part))
    .filter(Boolean);
}

function isAlreadySelected(selected: string[], option: string): boolean {
  const want = normSelectValue(option);
  return selected.some((value) => value === want);
}

async function visibleSelectDropdownCount(page: Page): Promise<number> {
  return page
    .locator(SELECT_DROPDOWN_OPEN_SEL)
    .filter({ visible: true })
    .count()
    .catch(() => 0);
}

async function collapseSelectDropdown(
  page: Page,
  control: Locator,
): Promise<void> {
  // Never Escape: antd/susar Modal also handles Esc. After a single-select
  // pick the list is already closing; Esc then dismisses the whole dialog.
  const open = page
    .locator(SELECT_DROPDOWN_OPEN_SEL)
    .filter({ visible: true });
  await open
    .first()
    .waitFor({ state: "hidden", timeout: 400 })
    .catch(() => undefined);
  if ((await visibleSelectDropdownCount(page)) === 0) return;
  await clickSelectTrigger(control).catch(() => undefined);
}

const SELECT_SEARCH_SEL = [
  "input.susar-select-selection-search-input",
  "input.ant-select-selection-search-input",
  "input[class*='select-selection-search-input']",
  "input[type='search']",
].join(", ");

const EMPTY_OPTION = /^(请选择|暂无数据|无数据|没有匹配|无匹配项)?$/;

function optionTextMatches(text: string, option: string): boolean {
  const t = normSelectValue(text);
  const o = normSelectValue(option);
  if (!t || !o) return false;
  if (t === o) return true;
  if (t.startsWith(o) && /[\s\-_|/（(]/.test(t[o.length] ?? "")) return true;
  return t.split(/[\s\-_|/,，、]+/).includes(o);
}

async function uniqueOrSingle(loc: Locator): Promise<Locator | null> {
  const vis = await uniqueVisible(loc);
  if (vis !== "miss" && vis !== "ambiguous") return vis;
  if ((await loc.count().catch(() => 0)) === 1) return loc;
  return null;
}

async function findSelectSearchInput(
  page: Page,
  control: Locator,
): Promise<Locator | null> {
  const self = await control
    .evaluate((el: { matches?: (s: string) => boolean }) =>
      Boolean(el.matches?.("input")),
    )
    .catch(() => false);
  if (self) return control;

  const inControl = await uniqueOrSingle(control.locator(SELECT_SEARCH_SEL));
  if (inControl) return inControl;

  const dd = page.locator(SELECT_DROPDOWN_OPEN_SEL).filter({ visible: true });
  return uniqueOrSingle(
    dd.locator(`${SELECT_SEARCH_SEL}, input:not([type='hidden'])`),
  );
}

async function typeSelectFilter(
  page: Page,
  control: Locator,
  option: string,
): Promise<boolean> {
  const input = await findSelectSearchInput(page, control);
  if (!input) return false;
  await input.click({ timeout: 1_000 }).catch(() => undefined);
  try {
    await input.fill(option, { timeout: 2_000 });
  } catch {
    try {
      await input.fill(option, { force: true, timeout: 1_000 });
    } catch {
      await input
        .evaluate((el: { value: string; dispatchEvent: (e: Event) => void }, val: string) => {
          el.value = val;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        }, option)
        .catch(() => undefined);
    }
  }
  return true;
}

async function waitFilteredOption(page: Page, option: string): Promise<void> {
  const root = page.locator(SELECT_DROPDOWN_OPEN_SEL).filter({ visible: true });
  const loose = looseNameRe(option);
  const locs = [
    root.getByRole("option", { name: loose }),
    root.getByRole("option", { name: option }),
    root.locator("[class*='-select-item']").filter({ hasText: option }),
  ];
  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline) {
    for (const loc of locs) {
      if ((await loc.filter({ visible: true }).count().catch(() => 0)) > 0) {
        return;
      }
    }
    await new Promise((r) => setTimeout(r, 40));
  }
}

async function clickOption(hit: Locator): Promise<void> {
  try {
    await hit.click({ timeout: 3_000 });
  } catch {
    await hit.click({ timeout: 2_000, force: true });
  }
}

async function pickUniqueOption(
  page: Page,
  option: string,
): Promise<DomAttempt> {
  const dropdowns = page.locator(SELECT_DROPDOWN_OPEN_SEL);
  const visibleDd = dropdowns.filter({ visible: true });
  const ddCount = await visibleDd.count().catch(() => 0);
  const root = ddCount > 0 ? visibleDd : page;
  const loose = looseNameRe(option);

  const locs: Locator[] = [
    root.getByRole("option", { name: loose }),
    root.getByRole("option", { name: option, exact: true }),
    root.getByText(option, { exact: true }),
    root.locator("[class*='-select-item']").filter({ hasText: loose }),
  ];
  const hit = await firstUnique(locs);
  if (hit !== "miss" && hit !== "ambiguous") {
    await clickOption(hit);
    return "ok";
  }
  if (hit === "ambiguous") return "ambiguous";
  return pickOptionContaining(page, option);
}

/** After filter: click the one visible option whose text carries the typed name. */
async function pickOptionContaining(
  page: Page,
  option: string,
): Promise<DomAttempt> {
  const root = page.locator(SELECT_DROPDOWN_OPEN_SEL).filter({ visible: true });
  if ((await root.count().catch(() => 0)) === 0) return "miss";
  const items = root
    .locator("[role='option'], [class*='-select-item']")
    .filter({ visible: true });
  const n = Math.min(await items.count().catch(() => 0), 30);
  const hits: Locator[] = [];
  for (let i = 0; i < n; i++) {
    const el = items.nth(i);
    const text = normSelectValue(
      await el
        .evaluate((node: { innerText?: string; textContent?: string | null }) =>
          String(node.innerText || node.textContent || "").trim(),
        )
        .catch(() => ""),
    );
    if (!text || EMPTY_OPTION.test(text)) continue;
    if (optionTextMatches(text, option)) hits.push(el);
  }
  if (hits.length === 1) {
    await clickOption(hits[0]!);
    return "ok";
  }
  if (hits.length > 1) return "ambiguous";
  return "miss";
}

export async function tryDropdownSelect(
  page: Page,
  field: string,
  options: string[],
): Promise<DomAttempt> {
  const wanted = options.map((o) => o.trim()).filter(Boolean);
  if (wanted.length === 0) return "miss";

  const scope = page.getByRole("dialog").first();
  const root =
    (await scope.count().catch(() => 0)) > 0 &&
    (await scope.isVisible().catch(() => false))
      ? scope
      : page.locator("body");
  let control: Locator;
  try {
    control = await findFieldControl(root, field);
  } catch {
    return "miss";
  }

  const already = await selectedSelectValues(control);
  const pending = wanted.filter((option) => !isAlreadySelected(already, option));
  if (pending.length === 0) return "ok";

  try {
    await clickSelectTrigger(control);
  } catch {
    return "miss";
  }

  const dropdown = page.locator(
    "[class*='-select-dropdown']:not([class*='hidden'])",
  );
  await dropdown
    .filter({ visible: true })
    .first()
    .waitFor({ state: "visible", timeout: DROPDOWN_OPEN_MS })
    .catch(() => undefined);

  let last: DomAttempt = "ok";
  for (const option of pending) {
    const selected = await selectedSelectValues(control);
    if (isAlreadySelected(selected, option)) continue;
    last = await pickUniqueOption(page, option);
    // Search only when the option is not mounted (virtual list).
    // antd/susar always has a hidden type=search input; filling it on a
    // non-filter Select (类型) empties the list and used to fail this step.
    if (last === "miss") {
      const filtered = await typeSelectFilter(page, control, option);
      if (filtered) {
        await waitFilteredOption(page, option);
        last = await pickUniqueOption(page, option);
      }
    }
    if (last !== "ok") {
      await collapseSelectDropdown(page, control);
      return last;
    }
  }

  await collapseSelectDropdown(page, control);
  return "ok";
}
