import type { Locator, Page } from "playwright-core";
import {
  parseFieldStateAssert,
  type FieldStateAssert,
} from "@baa/schema";
import {
  findFieldControl,
  labelMatchesField,
  normalizeLabelText,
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

/**
 * Visible antd/susar dropdown *panel*. Do not union `[role=listbox]`:
 * the panel already wraps a listbox, and a 2-match parent makes
 * `getByRole('option')` count the same row twice (「212358」假重名).
 */
const SELECT_DROPDOWN_PANEL_SEL =
  "[class*='-select-dropdown']:not([class*='hidden'])";

/**
 * Option *row* only. `[class*='-select-item']` also hits
 * `*-select-item-option-content` (and group/empty), so one visible
 * option becomes two hits.
 */
const SELECT_OPTION_SEL = [
  "[role='option']",
  "[class$='-select-item']",
  "[class*='-select-item ']",
  "[class$='-select-item-option']",
  "[class*='-select-item-option ']",
].join(", ");

function normSelectValue(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Option row / already-selected tag: 「219606」 matches 「219606 项目A」, not 「2196060」. */
function optionTextMatches(text: string, option: string): boolean {
  const t = normSelectValue(text);
  const o = normSelectValue(option);
  if (!t || !o) return false;
  if (t === o) return true;
  if (t.startsWith(o) && /[\s\-_|/（(]/.test(t[o.length] ?? "")) return true;
  return t.split(/[\s\-_|/,，、]+/).includes(o);
}

function isAlreadySelected(selected: string[], option: string): boolean {
  return selected.some((value) => optionTextMatches(value, option));
}

const BAA_OPEN_ATTR = "data-baa-select-open";
const BAA_SEARCH_ATTR = "data-baa-select-search";

async function waitFilteredOption(page: Page, option: string): Promise<void> {
  const root = visibleDropdownPanels(page);
  const loose = looseNameRe(option);
  const locs = [
    root.getByRole("option", { name: loose }),
    root.getByRole("option", { name: option, exact: true }),
    root.locator(SELECT_OPTION_SEL).filter({ hasText: loose }),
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

type OptionPickResult = "ok" | "miss" | "ambiguous";

/** Click the one visible option row. Avoid Playwright actionability (virtual list never "stable"). */
async function clickUniqueOptionInPanel(
  root: Locator,
  option: string,
): Promise<OptionPickResult> {
  type OptEl = {
    classList: Iterable<string>;
    getAttribute: (name: string) => string | null;
    textContent: string | null;
    click: () => void;
    dispatchEvent: (e: unknown) => boolean;
    getBoundingClientRect: () => { width: number; height: number };
  };
  const result = await root
    .evaluate((panel: { querySelectorAll: (s: string) => Iterable<OptEl> }, opt: string) => {
      const styleOf = (el: object) =>
        (
          globalThis as unknown as {
            getComputedStyle: (e: object) => {
              display: string;
              visibility: string;
              opacity: string;
            };
          }
        ).getComputedStyle(el);
      const vis = (el: OptEl): boolean => {
        const s = styleOf(el);
        const r = el.getBoundingClientRect();
        return (
          s.display !== "none" &&
          s.visibility !== "hidden" &&
          Number(s.opacity) !== 0 &&
          r.width > 0 &&
          r.height > 0
        );
      };
      const isContent = (el: OptEl): boolean => {
        for (const c of el.classList) {
          if (/(^|-)select-item-option-content$/.test(c)) return true;
        }
        return false;
      };
      const isRow = (el: OptEl): boolean => {
        if (isContent(el)) return false;
        if (el.getAttribute("role") === "option") return true;
        for (const c of el.classList) {
          if (/(^|-)select-item-option$/.test(c)) return true;
          if (/(^|-)select-item$/.test(c)) return true;
        }
        return false;
      };
      const norm = (t: string): string => t.replace(/\s+/g, " ").trim();
      const matches = (el: OptEl): boolean => {
        const o = norm(opt);
        if (!o) return false;
        const title = norm(el.getAttribute("title") || "");
        const text = norm(el.textContent || "");
        if (title === o || text === o) return true;
        if (title.startsWith(o) && /[\s\-_|/（(]/.test(title[o.length] ?? "")) {
          return true;
        }
        if (text.startsWith(o) && /[\s\-_|/（(]/.test(text[o.length] ?? "")) {
          return true;
        }
        if (title.split(/[\s\-_|/,，、]+/).includes(o)) return true;
        if (text.split(/[\s\-_|/,，、]+/).includes(o)) return true;
        return false;
      };
      const rows = [...panel.querySelectorAll("*")].filter(isRow).filter(vis);
      const hits = rows.filter(matches);
      if (hits.length > 1) return "ambiguous";
      if (hits.length === 0) return "miss";
      // Dispatch on the row itself. page.mouse at this box can hit another
      // still-open Select (类型 overlaying 项目).
      const ME = (
        globalThis as unknown as {
          MouseEvent: new (t: string, i?: Record<string, unknown>) => Event;
          window: unknown;
        }
      );
      const opts = {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: ME.window,
        buttons: 1,
      };
      const row = hits[0]!;
      for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
        row.dispatchEvent(new ME.MouseEvent(t, opts));
      }
      return "ok";
    }, option, { timeout: 2_000 })
    .catch(() => "miss" as const);
  return result === "ok" || result === "ambiguous" ? result : "miss";
}

function visibleDropdownPanels(page: Page): Locator {
  return page.locator(SELECT_DROPDOWN_PANEL_SEL).filter({ visible: true });
}

async function pickUniqueOption(
  page: Page,
  option: string,
): Promise<DomAttempt> {
  const panels = visibleDropdownPanels(page);
  const n = await panels.count().catch(() => 0);
  // Never fall back to the whole page: table cells reuse the same numbers.
  if (n === 0) return "miss";

  let sawAmbiguous = false;
  // Newest panel first: antd appends the just-opened list; an older
  // 「类型」dropdown may still be in DOM over 「项目」.
  for (let i = n - 1; i >= 0; i--) {
    const clicked = await clickUniqueOptionInPanel(panels.nth(i), option);
    if (clicked === "ok") return "ok";
    if (clicked === "ambiguous") sawAmbiguous = true;
  }
  return sawAmbiguous ? "ambiguous" : "miss";
}

type WalkEl = {
  classList: Iterable<string>;
  textContent: string | null;
  getBoundingClientRect: () => { width: number; height: number };
  querySelectorAll: (s: string) => Iterable<WalkEl>;
  querySelector: (s: string) => WalkEl | null;
  click: () => void;
  dispatchEvent: (e: unknown) => boolean;
  focus?: () => void;
  getAttribute: (n: string) => string | null;
  setAttribute: (n: string, v: string) => void;
  removeAttribute: (n: string) => void;
};

type DocLike = {
  querySelectorAll: (s: string) => Iterable<WalkEl>;
  querySelector: (s: string) => WalkEl | null;
  body: WalkEl | null;
};

async function dialogOrBody(page: Page): Promise<Locator> {
  const scope = page.getByRole("dialog").first();
  if (
    (await scope.count().catch(() => 0)) > 0 &&
    (await scope.isVisible().catch(() => false))
  ) {
    return scope;
  }
  return page.locator("body");
}

/**
 * Mark the Select shell by form label. Open path: mute leftover
 * dropdowns, then Playwright click the mark (antd wants mousedown).
 * Bare coordinate click hits whatever overlay sits on the box
 * (类型 list covering 项目 → 按化合物).
 */
async function markSelectByLabel(
  page: Page,
  field: string,
  attr: string,
): Promise<boolean> {
  return page
    .evaluate(
      (args: { want: string; attr: string }) => {
        const doc = (
          globalThis as unknown as { document: DocLike }
        ).document;
        for (const n of doc.querySelectorAll(`[${args.attr}]`)) {
          n.removeAttribute(args.attr);
        }
        const vis = (node: WalkEl) => {
          const r = node.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const dialogs = [...doc.querySelectorAll("[role='dialog']")].filter(vis);
        const root = dialogs[0] ?? doc.body;
        if (!root) return false;
        const norm = (t: string) =>
          t
            .replace(/\s+/g, "")
            .replace(/[*:：:：]+$/g, "")
            .replace(/[*:：:]/g, "")
            .trim();
        const wantN = norm(args.want);
        const isItemRoot = (node: WalkEl) => {
          for (const c of node.classList) {
            if (/(^|-)form-item$/.test(c)) return true;
          }
          return false;
        };
        for (const item of [...root.querySelectorAll("*")].filter(isItemRoot)) {
          if (!vis(item)) continue;
          let label = "";
          for (const n of item.querySelectorAll("label")) {
            label += n.textContent || "";
          }
          if (norm(label) !== wantN) continue;
          const selector =
            item.querySelector("[class*='-select-selector']") || item;
          selector.setAttribute(args.attr, "1");
          return true;
        }
        return false;
      },
      { want: field, attr },
    )
    .catch(() => false);
}

async function muteSelectDropdowns(page: Page): Promise<void> {
  await page
    .evaluate(() => {
      const doc = (
        globalThis as unknown as { document: DocLike }
      ).document;
      for (const el of doc.querySelectorAll("[class*='-select-dropdown']")) {
        const style = (
          el as WalkEl & { style: { pointerEvents: string } }
        ).style;
        if (!el.getAttribute("data-baa-pe")) {
          el.setAttribute("data-baa-pe", style.pointerEvents);
        }
        style.pointerEvents = "none";
      }
    })
    .catch(() => undefined);
}

async function unmuteSelectDropdowns(page: Page): Promise<void> {
  await page
    .evaluate(() => {
      const doc = (
        globalThis as unknown as { document: DocLike }
      ).document;
      for (const el of doc.querySelectorAll("[data-baa-pe]")) {
        const style = (
          el as WalkEl & { style: { pointerEvents: string } }
        ).style;
        style.pointerEvents = el.getAttribute("data-baa-pe") || "";
        el.removeAttribute("data-baa-pe");
      }
    })
    .catch(() => undefined);
}

async function openSelectByLabel(page: Page, field: string): Promise<boolean> {
  const marked = await markSelectByLabel(page, field, BAA_OPEN_ATTR);
  if (!marked) return false;
  const loc = page.locator(`[${BAA_OPEN_ATTR}="1"]`);
  // Leftover 「类型」list often covers 「项目」. Mute it so a trusted
  // Playwright click cannot select 「按化合物」.
  await muteSelectDropdowns(page);
  let opened = await loc
    .click({ force: true, timeout: 2_000 })
    .then(() => true)
    .catch(() => false);
  if (!opened) {
    opened = await loc
      .evaluate(
        (el: WalkEl) => {
          const ME = (
            globalThis as unknown as {
              MouseEvent: new (t: string, i?: Record<string, unknown>) => Event;
              window: unknown;
            }
          );
          const opts = {
            bubbles: true,
            cancelable: true,
            composed: true,
            view: ME.window,
            buttons: 1,
          };
          for (const t of [
            "pointerdown",
            "mousedown",
            "pointerup",
            "mouseup",
            "click",
          ]) {
            el.dispatchEvent(new ME.MouseEvent(t, opts));
          }
          el.focus?.();
          return true;
        },
        undefined,
        { timeout: 2_000 },
      )
      .catch(() => false);
  }
  await unmuteSelectDropdowns(page);
  await loc
    .evaluate((el: WalkEl, attr: string) => {
      el.removeAttribute(attr);
    }, BAA_OPEN_ATTR)
    .catch(() => undefined);
  return opened;
}

async function selectedTitlesByLabel(
  page: Page,
  field: string,
): Promise<string[]> {
  const root = await dialogOrBody(page);
  return root
    .evaluate(
      (el: WalkEl, want: string) => {
        const norm = (t: string) =>
          t
            .replace(/\s+/g, "")
            .replace(/[*:：:：]+$/g, "")
            .replace(/[*:：:]/g, "")
            .trim();
        const wantN = norm(want);
        const vis = (node: WalkEl) => {
          const r = node.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const isItemRoot = (node: WalkEl) => {
          for (const c of node.classList) {
            if (/(^|-)form-item$/.test(c)) return true;
          }
          return false;
        };
        for (const item of [...el.querySelectorAll("*")].filter(isItemRoot)) {
          if (!vis(item)) continue;
          let label = "";
          for (const n of item.querySelectorAll("label")) {
            label += n.textContent || "";
          }
          if (norm(label) !== wantN) continue;
          const titles: string[] = [];
          for (const n of item.querySelectorAll("[class*='select-selection-item']")) {
            const t = (n.getAttribute("title") || n.textContent || "").replace(
              /\s+/g,
              " ",
            ).trim();
            if (t) titles.push(t);
          }
          return titles;
        }
        return [];
      },
      field,
      { timeout: 800 },
    )
    .catch(() => [] as string[]);
}

const SELECT_SEARCH_IN_ITEM =
  "input[type='search'], input[class*='select-selection-search-input']";

async function markSelectSearch(
  page: Page,
  field: string,
): Promise<boolean> {
  return page
    .evaluate(
      (args: { want: string; attr: string; searchSel: string }) => {
        const doc = (
          globalThis as unknown as { document: DocLike }
        ).document;
        for (const n of doc.querySelectorAll(`[${args.attr}]`)) {
          n.removeAttribute(args.attr);
        }
        const vis = (node: WalkEl) => {
          const r = node.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const dialogs = [...doc.querySelectorAll("[role='dialog']")].filter(vis);
        const root = dialogs[0] ?? doc.body;
        const norm = (t: string) =>
          t
            .replace(/\s+/g, "")
            .replace(/[*:：:：]+$/g, "")
            .replace(/[*:：:]/g, "")
            .trim();
        const wantN = norm(args.want);
        const isItemRoot = (node: WalkEl) => {
          for (const c of node.classList) {
            if (/(^|-)form-item$/.test(c)) return true;
          }
          return false;
        };
        let input: WalkEl | null = null;
        if (root) {
          for (const item of [...root.querySelectorAll("*")].filter(isItemRoot)) {
            if (!vis(item)) continue;
            let label = "";
            for (const n of item.querySelectorAll("label")) {
              label += n.textContent || "";
            }
            if (norm(label) !== wantN) continue;
            input = item.querySelector(args.searchSel);
            break;
          }
        }
        if (!input) {
          for (const panel of [...doc.querySelectorAll("[class*='-select-dropdown']")]) {
            let hidden = false;
            for (const c of panel.classList) {
              if (c.includes("hidden")) hidden = true;
            }
            if (hidden || !vis(panel)) continue;
            input = panel.querySelector(args.searchSel);
            if (input) break;
          }
        }
        if (!input) return false;
        input.setAttribute(args.attr, "1");
        return true;
      },
      { want: field, attr: BAA_SEARCH_ATTR, searchSel: SELECT_SEARCH_IN_ITEM },
    )
    .catch(() => false);
}

async function typeOpenSelectFilter(
  page: Page,
  field: string,
  option: string,
): Promise<boolean> {
  const marked = await markSelectSearch(page, field);
  if (!marked) return false;
  const input = page.locator(`[${BAA_SEARCH_ATTR}="1"]`);
  const clearMark = async () => {
    await input
      .evaluate((el: WalkEl, attr: string) => {
        el.removeAttribute(attr);
      }, BAA_SEARCH_ATTR)
      .catch(() => undefined);
  };
  try {
    await input.fill(option, { force: true, timeout: 2_000 });
    await clearMark();
    return true;
  } catch {
    const typed = await input
      .evaluate(
        (el: { value: string; dispatchEvent: (e: unknown) => void }, val: string) => {
          const proto = (
            globalThis as unknown as {
              HTMLInputElement: { prototype: object };
              Object: {
                getOwnPropertyDescriptor: (
                  o: object,
                  p: string,
                ) => { set?: (v: string) => void } | undefined;
              };
              InputEvent: new (
                type: string,
                init?: { bubbles?: boolean; inputType?: string; data?: string },
              ) => unknown;
              Event: new (type: string, init?: { bubbles?: boolean }) => unknown;
            }
          );
          const setter = proto.Object.getOwnPropertyDescriptor(
            proto.HTMLInputElement.prototype,
            "value",
          )?.set;
          if (setter) setter.call(el, val);
          else el.value = val;
          el.dispatchEvent(
            new proto.InputEvent("input", {
              bubbles: true,
              inputType: "insertText",
              data: val,
            }),
          );
          el.dispatchEvent(new proto.Event("change", { bubbles: true }));
          return true;
        },
        option,
      )
      .catch(() => false);
    await clearMark();
    return typed;
  }
}

async function closeSelectByLabel(page: Page, field: string): Promise<void> {
  const open = visibleDropdownPanels(page);
  if ((await open.count().catch(() => 0)) === 0) return;
  await open
    .first()
    .waitFor({ state: "hidden", timeout: 400 })
    .catch(() => undefined);
  if ((await visibleDropdownPanels(page).count().catch(() => 0)) === 0) return;
  await openSelectByLabel(page, field).catch(() => false);
}

export async function tryDropdownSelect(
  page: Page,
  field: string,
  options: string[],
): Promise<DomAttempt> {
  const wanted = options.map((o) => o.trim()).filter(Boolean);
  if (wanted.length === 0) return "miss";

  const already = await selectedTitlesByLabel(page, field);
  const pending = wanted.filter((option) => !isAlreadySelected(already, option));
  if (pending.length === 0) return "ok";

  const opened = await openSelectByLabel(page, field);
  if (!opened) return "miss";

  const panelOpen = await visibleDropdownPanels(page)
    .first()
    .waitFor({ state: "visible", timeout: DROPDOWN_OPEN_MS })
    .then(() => true)
    .catch(() => false);
  // Closed list + typing into the hidden search looks like the value
  // was chosen (「219606」 in the box) but nothing was picked.
  if (!panelOpen) return "miss";

  let last: DomAttempt = "ok";
  for (const option of pending) {
    const selected = await selectedTitlesByLabel(page, field);
    if (isAlreadySelected(selected, option)) continue;
    last = await pickUniqueOption(page, option);
    if (last === "miss") {
      const filtered = await typeOpenSelectFilter(page, field, option);
      if (filtered) {
        await waitFilteredOption(page, option);
        last = await pickUniqueOption(page, option);
      }
    }
    if (last !== "ok") {
      await closeSelectByLabel(page, field);
      return last;
    }
  }

  await closeSelectByLabel(page, field);
  return "ok";
}

const PICKER_DROPDOWN_SEL =
  "[class*='-picker-dropdown']:not([class*='hidden'])";
const PICKER_OPEN_MS = 3_000;

function visiblePickerDropdowns(page: Page): Locator {
  return page.locator(PICKER_DROPDOWN_SEL).filter({ visible: true });
}

async function tokenEndsPicker(
  loc: Locator,
): Promise<boolean> {
  return loc
    .evaluate((el: { classList: Iterable<string> }) => {
      for (const c of el.classList) {
        if (/(^|-)picker$/.test(c)) return true;
      }
      return false;
    })
    .catch(() => false);
}

async function pickerShellOf(control: Locator): Promise<Locator> {
  if (await tokenEndsPicker(control)) return control;
  let cur = control;
  for (let i = 0; i < 8; i++) {
    cur = cur.locator("xpath=..");
    if (await tokenEndsPicker(cur)) return cur;
  }
  return control;
}

async function pickerInputs(shell: Locator): Promise<Locator[]> {
  const inputs = shell.locator("input:not([type='hidden'])");
  const n = await inputs.count().catch(() => 0);
  const out: Locator[] = [];
  for (let i = 0; i < n; i++) {
    const inp = inputs.nth(i);
    if (await inp.isVisible().catch(() => false)) out.push(inp);
  }
  return out;
}

async function inViewCell(
  panel: Locator,
  iso: string,
): Promise<Locator | "miss" | "ambiguous"> {
  return uniqueVisible(
    panel.locator(`[class*='-picker-cell-in-view'][title='${iso}']`),
  );
}

async function inViewTitles(panel: Locator): Promise<string[]> {
  return panel
    .locator("[class*='-picker-cell-in-view'][title]")
    .evaluateAll((els) =>
      els
        .map((el) => el.getAttribute("title") || "")
        .filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t)),
    )
    .catch(() => []);
}

async function clickPickerNav(
  panel: Locator,
  kind: "prev-year" | "prev-month" | "next-month" | "next-year",
): Promise<boolean> {
  const sel =
    kind === "prev-year"
      ? "[class*='-picker-header-super-prev-btn']"
      : kind === "next-year"
        ? "[class*='-picker-header-super-next-btn']"
        : kind === "prev-month"
          ? "[class$='-picker-header-prev-btn'], [class*='-picker-header-prev-btn ']"
          : "[class$='-picker-header-next-btn'], [class*='-picker-header-next-btn ']";
  const btn = panel.locator(sel).filter({ visible: true });
  if ((await btn.count().catch(() => 0)) === 0) return false;
  await btn.first().click({ timeout: 2_000 }).catch(() => undefined);
  return true;
}

async function gotoPickerMonth(
  panel: Locator,
  iso: string,
): Promise<DomAttempt> {
  for (let i = 0; i < 36; i++) {
    const hit = await inViewCell(panel, iso);
    if (hit !== "miss") return hit === "ambiguous" ? "ambiguous" : "ok";
    const titles = await inViewTitles(panel);
    if (titles.length === 0) return "miss";
    const min = titles.reduce((a, b) => (a < b ? a : b));
    const max = titles.reduce((a, b) => (a > b ? a : b));
    if (iso < min) {
      const yearGap = Number(min.slice(0, 4)) - Number(iso.slice(0, 4));
      const moved = await clickPickerNav(
        panel,
        yearGap > 0 ? "prev-year" : "prev-month",
      );
      if (!moved) return "miss";
    } else if (iso > max) {
      const yearGap = Number(iso.slice(0, 4)) - Number(max.slice(0, 4));
      const moved = await clickPickerNav(
        panel,
        yearGap > 0 ? "next-year" : "next-month",
      );
      if (!moved) return "miss";
    } else {
      return "miss";
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  return "miss";
}

async function pickIsoDate(
  page: Page,
  input: Locator,
  iso: string,
): Promise<DomAttempt> {
  const already = await input.inputValue().catch(() => "");
  if (already.replace(/\//g, "-").slice(0, 10) === iso) return "ok";

  await input.click({ timeout: 3_000 });
  await visiblePickerDropdowns(page)
    .first()
    .waitFor({ state: "visible", timeout: PICKER_OPEN_MS })
    .catch(() => undefined);

  const panels = visiblePickerDropdowns(page);
  const n = await panels.count().catch(() => 0);
  if (n === 0) return "miss";

  let sawAmbiguous = false;
  for (let i = 0; i < n; i++) {
    const panel = panels.nth(i);
    const nav = await gotoPickerMonth(panel, iso);
    if (nav === "ambiguous") {
      sawAmbiguous = true;
      continue;
    }
    if (nav !== "ok") continue;
    const cell = await inViewCell(panel, iso);
    if (cell === "ambiguous") {
      sawAmbiguous = true;
      continue;
    }
    if (cell === "miss") continue;
    await cell.click({ timeout: 3_000 });
    return "ok";
  }
  return sawAmbiguous ? "ambiguous" : "miss";
}

async function collapsePicker(page: Page, shell: Locator): Promise<void> {
  const open = visiblePickerDropdowns(page);
  await open
    .first()
    .waitFor({ state: "hidden", timeout: 400 })
    .catch(() => undefined);
  if ((await open.count().catch(() => 0)) === 0) return;
  await shell.click({ timeout: 2_000, position: { x: 4, y: 4 } }).catch(
    () => undefined,
  );
}

async function resolvePicker(
  page: Page,
  field: string,
): Promise<{ shell: Locator; inputs: Locator[] } | "miss"> {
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
  const shell = await pickerShellOf(control);
  const inputs = await pickerInputs(shell);
  if (inputs.length === 0) return "miss";
  return { shell, inputs };
}

/** Single DatePicker: one ISO date, one visible input. */
export async function tryDateFill(
  page: Page,
  field: string,
  date: string,
): Promise<DomAttempt> {
  const found = await resolvePicker(page, field);
  if (found === "miss") return "miss";
  // A range widget (开始/结束) is not a single DatePicker.
  if (found.inputs.length !== 1) return "miss";
  const attempt = await pickIsoDate(page, found.inputs[0]!, date);
  await collapsePicker(page, found.shell);
  return attempt;
}

/** RangePicker: start + end ISO dates, two visible inputs. */
export async function tryDateRangeFill(
  page: Page,
  field: string,
  start: string,
  end: string,
): Promise<DomAttempt> {
  const found = await resolvePicker(page, field);
  if (found === "miss") return "miss";
  if (found.inputs.length < 2) return "miss";
  const first = await pickIsoDate(page, found.inputs[0]!, start);
  if (first !== "ok") {
    await collapsePicker(page, found.shell);
    return first;
  }
  const second = await pickIsoDate(page, found.inputs[1]!, end);
  await collapsePicker(page, found.shell);
  return second;
}
