import type { Locator, Page } from "playwright-core";
import {
  parseFieldStateAssert,
  type FieldStateAssert,
} from "@baa/schema";
import { findFieldControl, normalizeLabelText } from "./dom-assert.js";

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

export async function tryQuotedClick(page: Page, ref: string): Promise<DomAttempt> {
  const roles = ["button", "link", "tab", "menuitem"] as const;
  const locs: Locator[] = [
    ...roles.map((role) => page.getByRole(role, { name: ref, exact: true })),
    page.getByLabel(ref, { exact: true }),
    page.getByText(ref, { exact: true }),
  ];
  const hit = await firstUnique(locs);
  if (hit === "miss" || hit === "ambiguous") return hit;
  await hit.click();
  return "ok";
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
  const wrap = control.locator(
    "xpath=ancestor-or-self::*[contains(@class,'-select')][1]",
  );
  if ((await wrap.count().catch(() => 0)) > 0) {
    const selector = wrap.locator("[class*='-select-selector']");
    if ((await selector.count().catch(() => 0)) > 0) {
      await selector.first().click();
      return;
    }
    await wrap.first().click();
    return;
  }
  await control.click();
}

async function pickUniqueOption(
  page: Page,
  option: string,
): Promise<DomAttempt> {
  const dropdowns = page.locator(
    "[class*='-select-dropdown']:not([class*='hidden']), [role='listbox']",
  );
  const visibleDd = dropdowns.filter({ visible: true });
  const ddCount = await visibleDd.count().catch(() => 0);
  const root = ddCount > 0 ? visibleDd : page;

  const locs: Locator[] = [
    root.getByRole("option", { name: option, exact: true }),
    root.getByText(option, { exact: true }),
    root.locator("[class*='-select-item']").filter({ hasText: option }),
  ];
  const hit = await firstUnique(locs);
  if (hit === "miss" || hit === "ambiguous") return hit;
  await hit.click();
  return "ok";
}

export async function tryDropdownSelect(
  page: Page,
  field: string,
  option: string,
): Promise<DomAttempt> {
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

  const shown = await control.inputValue().catch(async () => {
    const item = control.locator("[class*='-select-selection-item']");
    if ((await item.count().catch(() => 0)) > 0) {
      return item.first().innerText().catch(() => "");
    }
    return control.innerText().catch(() => "");
  });
  if (shown && shown.replace(/\s+/g, " ").trim() === option.trim()) {
    return "ok";
  }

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

  return pickUniqueOption(page, option);
}
