import type { Locator, Page } from "playwright-core";
import type { ScrollParams, UiStepExecMeta } from "@baa/ports";
import { collectVisibleFormLabels, firstVisibleLocator } from "./dom-assert.js";
import { extractUntilRef, visibleCount } from "./locators.js";

export const MAX_INCREMENTS = 20;
export const SCROLL_RATIO = 0.8;
export const STEP_TIMEOUT_MS = 15_000;

export type ScrollDirection = NonNullable<ScrollParams["direction"]>;

export interface RunScrollUntilDeps {
  fallbackMidscene: (exec: UiStepExecMeta) => Promise<UiStepExecMeta>;
  canEnsureAgent: () => boolean;
}

const OVERLAY_HINT = /弹窗|对话框|modal|dialog|抽屉|drawer/i;
const FORM_HINT = /表单|form/i;
const HINT_STOP = /弹窗|对话框|表单区域|区域|modal|dialog|抽屉|drawer|表单|form/gi;

const OVERLAY_SELECTORS = [
  ".ant-modal-wrap:not([style*='display: none']) .ant-modal",
  ".susar-modal-wrap:not([style*='display: none']) .susar-modal",
  ".ant-modal",
  ".susar-modal",
  ".el-dialog",
  ".el-overlay-dialog .el-dialog",
  ".ant-drawer.ant-drawer-open",
  ".susar-drawer.susar-drawer-open",
  ".ant-drawer-content",
  ".susar-drawer-content",
  ".el-drawer",
  "[role='dialog']",
];

const OVERLAY_CLOSEST =
  '[role="dialog"], .ant-modal, .ant-modal-wrap, .susar-modal, .susar-modal-wrap, .ant-drawer, .ant-drawer-wrap, .ant-drawer-content, .susar-drawer, .susar-drawer-wrap, .susar-drawer-content, .el-dialog, .el-drawer, .el-overlay, .el-overlay-dialog';

export async function yieldFrame(page: Page): Promise<void> {
  await page.evaluate(() => {
    const raf = (
      globalThis as unknown as { requestAnimationFrame: (cb: () => void) => number }
    ).requestAnimationFrame;
    return new Promise<void>((r) => raf(() => r()));
  });
  await new Promise((r) => setTimeout(r, 50));
}

async function firstVisibleMatching(
  loc: Locator,
  key?: string,
): Promise<Locator | null> {
  if (key) {
    const hit = await firstVisibleLocator(loc.filter({ hasText: key }));
    if (hit) return hit;
  }
  return firstVisibleLocator(loc);
}

export async function firstVisibleOverlayShell(
  page: Page,
  key?: string,
): Promise<Locator | null> {
  const fromRole = await firstVisibleMatching(page.getByRole("dialog"), key);
  if (fromRole) return fromRole;
  for (const sel of OVERLAY_SELECTORS) {
    const hit = await firstVisibleMatching(page.locator(sel), key);
    if (hit) return hit;
  }
  return null;
}

async function markScrollContainer(
  page: Page,
  shell: Locator | null,
  hasOverlay: boolean,
): Promise<Locator> {
  const token = `baa-sc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  if (!shell) {
    await page.evaluate((mark) => {
      const document = (globalThis as unknown as { document: {
        scrollingElement: { setAttribute: (k: string, v: string) => void } | null;
        documentElement: { setAttribute: (k: string, v: string) => void };
      } }).document;
      const se = document.scrollingElement || document.documentElement;
      se.setAttribute("data-baa-scroll-container", mark);
    }, token);
    return page.locator(`[data-baa-scroll-container="${token}"]`);
  }

  await shell.evaluate((shellEl: any, state: { token: string; hasOverlay: boolean }) => {
    const document = (globalThis as unknown as { document: any }).document;

    function overflows(el: any, axis: "x" | "y"): boolean {
      const scrollSize = axis === "y" ? el.scrollHeight : el.scrollWidth;
      const clientSize = axis === "y" ? el.clientHeight : el.clientWidth;
      return scrollSize > clientSize + 4;
    }

    // overflow:auto alone is not enough — default antd wrap is auto but does not move.
    function isScrollable(el: any): boolean {
      return overflows(el, "y") || overflows(el, "x");
    }

    function preferWrapBody(el: any): number {
      const c = typeof el.className === "string" ? el.className : "";
      return /modal-wrap|drawer-wrap|modal-body|drawer-body|el-dialog__body|el-drawer__body|el-overlay/i.test(
        c,
      )
        ? 1
        : 0;
    }

    const cands: any[] = [];
    const seen = new Set<any>();
    const add = (el: any) => {
      if (!el || seen.has(el)) return;
      seen.add(el);
      cands.push(el);
    };

    add(shellEl);
    shellEl
      .querySelectorAll(
        ".ant-modal-body, .susar-modal-body, .el-dialog__body, .ant-drawer-body, .susar-drawer-body, .el-drawer__body",
      )
      .forEach(add);

    let ancestor = shellEl.parentElement;
    while (ancestor) {
      add(ancestor);
      if (ancestor === document.documentElement) break;
      ancestor = ancestor.parentElement;
    }

    document
      .querySelectorAll(
        ".ant-modal-wrap, .susar-modal-wrap, .ant-drawer-wrap, .susar-drawer-wrap, .el-overlay",
      )
      .forEach((w: any) => {
        if (w.contains(shellEl) || shellEl.contains(w)) add(w);
      });

    const subtree = shellEl.querySelectorAll("*");
    const limit = Math.min(subtree.length, 30);
    for (let i = 0; i < limit; i++) add(subtree[i]);

    const banned = new Set<any>(
      state.hasOverlay
        ? [document.scrollingElement, document.documentElement, document.body]
        : [],
    );
    const moving = cands.filter(isScrollable);
    const notBanned = (list: any[]) =>
      state.hasOverlay ? list.filter((el) => !banned.has(el)) : list;
    const pool = notBanned(moving.length ? moving : cands);
    const use = pool.length ? pool : [shellEl];
    use.sort((a, b) => {
      const d = b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight;
      if (d !== 0) return d;
      return preferWrapBody(b) - preferWrapBody(a);
    });
    const best = use[0] ?? shellEl;
    best.setAttribute("data-baa-scroll-container", state.token);
  }, { token, hasOverlay });

  return page.locator(`[data-baa-scroll-container="${token}"]`);
}

export async function resolveScrollContainer(
  page: Page,
  hint?: string,
): Promise<Locator> {
  const raw = (hint ?? "").trim();
  const overlayHint = OVERLAY_HINT.test(raw);
  const formHint = FORM_HINT.test(raw);
  const key = raw.replace(HINT_STOP, " ").replace(/\s+/g, " ").trim();

  if (!raw || overlayHint) {
    const shell = await firstVisibleOverlayShell(page);
    return markScrollContainer(page, shell, Boolean(shell));
  }

  const keyed = key ? await firstVisibleOverlayShell(page, key) : null;
  if (keyed) return markScrollContainer(page, keyed, true);

  if (formHint) {
    const overlay = await firstVisibleOverlayShell(page);
    if (overlay) return markScrollContainer(page, overlay, true);
    const formHit = await firstVisibleLocator(
      page.locator("form, .ant-form, .susar-form"),
    );
    if (formHit) return markScrollContainer(page, formHit, false);
  }

  return markScrollContainer(page, null, false);
}

/** Visible overlay wrap/body only — never a guessed page scroller. */
export async function resolveHighConfidenceScrollContainer(
  page: Page,
  hint?: string,
): Promise<Locator | null> {
  const raw = (hint ?? "").trim();
  const key = raw.replace(HINT_STOP, " ").replace(/\s+/g, " ").trim();
  const shell = key
    ? ((await firstVisibleOverlayShell(page, key)) ??
      (await firstVisibleOverlayShell(page)))
    : await firstVisibleOverlayShell(page);
  if (!shell) return null;
  return markScrollContainer(page, shell, true);
}

export async function findUntilCheap(
  scope: Locator,
  until: string,
): Promise<Locator | null> {
  const ref = extractUntilRef(until);
  if (!ref) return null;
  const tries = [
    scope.getByLabel(ref, { exact: true }),
    scope.getByRole("textbox", { name: ref, exact: true }),
    scope.getByText(ref, { exact: true }),
  ];
  for (const loc of tries) {
    const n = await visibleCount(loc);
    if (n === 1) return loc.filter({ visible: true });
    if (n > 1) return null;
  }
  return null;
}

export async function isVisibleInContainer(
  target: Locator,
  container: Locator,
  dir: ScrollDirection,
): Promise<boolean> {
  if (!(await target.isVisible().catch(() => false))) return false;
  const tBox = await target.boundingBox();
  const cBox = await container.boundingBox();
  if (!tBox || !cBox) return false;
  const overlapW =
    Math.min(tBox.x + tBox.width, cBox.x + cBox.width) -
    Math.max(tBox.x, cBox.x);
  const overlapH =
    Math.min(tBox.y + tBox.height, cBox.y + cBox.height) -
    Math.max(tBox.y, cBox.y);
  if (overlapW <= 0 || overlapH <= 0) return false;
  const vertical = dir === "up" || dir === "down";
  const axisOverlap = vertical ? overlapH : overlapW;
  const boxAxis = vertical ? tBox.height : tBox.width;
  return axisOverlap >= Math.min(24, boxAxis * 0.4);
}

async function isPageLikeScroller(container: Locator): Promise<boolean> {
  return container.evaluate((el: any) => {
    const document = (globalThis as unknown as { document: any }).document;
    const se = document.scrollingElement;
    return el === document.body || el === document.documentElement || el === se;
  });
}

async function isInsideOverlay(container: Locator): Promise<boolean> {
  return container.evaluate(
    (el: any, sel: string) => Boolean(el.closest(sel)),
    OVERLAY_CLOSEST,
  );
}

export async function scrollTargetWithinContainer(
  target: Locator,
  container: Locator,
  dir: ScrollDirection,
): Promise<void> {
  const page = container.page();
  const overlayOpen = Boolean(await firstVisibleOverlayShell(page));
  const targetInOverlay = await isInsideOverlay(target).catch(() => false);
  const pageLike = await isPageLikeScroller(container);
  // Never scrollIntoViewIfNeeded while a dialog/drawer is open — it moves the page behind.
  if (pageLike && !overlayOpen && !targetInOverlay) {
    await target.scrollIntoViewIfNeeded().catch(() => undefined);
    return;
  }
  const handle = await target.elementHandle().catch(() => null);
  if (!handle) return;
  const axis = dir === "left" || dir === "right" ? "x" : "y";
  await container.evaluate((c: any, state: { el: any; axis: string }) => {
    const el = state.el;
    if (!el) return;
    const er = el.getBoundingClientRect();
    const cr = c.getBoundingClientRect();
    if (state.axis === "y") c.scrollTop += er.top - cr.top - 8;
    else c.scrollLeft += er.left - cr.left - 8;
  }, { el: handle, axis });
  await handle.dispose().catch(() => undefined);
}

async function readOffset(
  container: Locator,
  dir: ScrollDirection,
): Promise<number> {
  return container.evaluate((el: any, vertical: boolean) => {
    return vertical ? el.scrollTop : el.scrollLeft;
  }, dir === "up" || dir === "down");
}

export async function incrementScroll(
  container: Locator,
  dir: ScrollDirection,
  ratio = SCROLL_RATIO,
): Promise<boolean> {
  const moved = await container.evaluate((el: any, state: { dir: string; ratio: number }) => {
    const vertical = state.dir === "up" || state.dir === "down";
    const clientSize = vertical ? el.clientHeight : el.clientWidth;
    const sign = state.dir === "up" || state.dir === "left" ? -1 : 1;
    const delta = Math.round(state.ratio * clientSize) * sign;
    if (vertical) {
      const old = el.scrollTop;
      el.scrollTop = old + delta;
      return el.scrollTop !== old;
    }
    const old = el.scrollLeft;
    el.scrollLeft = old + delta;
    return el.scrollLeft !== old;
  }, { dir, ratio });
  if (moved) return true;

  const box = await container.boundingBox();
  if (!box) return false;
  const page = container.page();
  const clientSize = await container.evaluate((el: any, vertical: boolean) => {
    return vertical ? el.clientHeight : el.clientWidth;
  }, dir === "up" || dir === "down");
  const sign = dir === "up" || dir === "left" ? -1 : 1;
  const delta = Math.round(ratio * clientSize) * sign;
  const pageBefore = await page.evaluate(() => {
    const document = (globalThis as unknown as { document: any }).document;
    const se = document.scrollingElement || document.documentElement;
    return { x: se.scrollLeft, y: se.scrollTop };
  });
  const offsetBefore = await readOffset(container, dir);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  if (dir === "left" || dir === "right") await page.mouse.wheel(delta, 0);
  else await page.mouse.wheel(0, delta);
  if ((await readOffset(container, dir)) !== offsetBefore) return true;
  // Wheel bubbled to the page; put it back so overlay scroll never moves the page.
  await page.evaluate((pos: { x: number; y: number }) => {
    const document = (globalThis as unknown as { document: any }).document;
    const se = document.scrollingElement || document.documentElement;
    se.scrollLeft = pos.x;
    se.scrollTop = pos.y;
  }, pageBefore);
  return false;
}

export async function harvestLabelsForError(container: Locator): Promise<string> {
  const labels = await collectVisibleFormLabels(container);
  return labels.slice(0, 40).join("、") || "(未收集到表单项 label)";
}

export function scrollFailMessage(params: ScrollParams, detail: string): string {
  const until = params.until?.trim() || "?";
  const target = params.target?.trim() || "auto";
  return (
    `滚动未找到可见目标「${until}」（容器：${target}，exhausted）。` +
    `DOM 未出现，已回退视觉滚动。可见 label：${detail}`
  );
}

export async function scrollToExtreme(
  container: Locator,
  type: Exclude<NonNullable<ScrollParams["scrollType"]>, "singleAction">,
): Promise<void> {
  await container.evaluate((el: any, kind: string) => {
    if (kind === "scrollToBottom") el.scrollTop = el.scrollHeight;
    else if (kind === "scrollToTop") el.scrollTop = 0;
    else if (kind === "scrollToRight") el.scrollLeft = el.scrollWidth;
    else el.scrollLeft = 0;
  }, type);
}

export async function scrollByDistance(
  container: Locator,
  dir: ScrollDirection,
  distance: number,
): Promise<void> {
  await container.evaluate((el: any, state: { dir: string; distance: number }) => {
    const sign = state.dir === "down" || state.dir === "right" ? 1 : -1;
    if (state.dir === "up" || state.dir === "down") {
      el.scrollTop += sign * state.distance;
    } else {
      el.scrollLeft += sign * state.distance;
    }
  }, { dir, distance });
}

export async function runScrollUntil(
  page: Page,
  params: ScrollParams,
  exec: UiStepExecMeta,
  deps: RunScrollUntilDeps,
): Promise<UiStepExecMeta> {
  const started = Date.now();
  const container = await resolveScrollContainer(page, params.target);
  const until = (params.until ?? "").trim();
  const dir: ScrollDirection = params.direction ?? "down";

  const tryShow = async (): Promise<boolean> => {
    try {
      const found = await findUntilCheap(container, until);
      if (!found) return false;
      await scrollTargetWithinContainer(found, container, dir);
      return isVisibleInContainer(found, container, dir);
    } catch {
      return false;
    }
  };

  if (await tryShow()) {
    return { backend: "playwright", modelCalls: 0, strategy: "already-visible" };
  }

  for (let i = 0; i < MAX_INCREMENTS; i++) {
    if (Date.now() - started > STEP_TIMEOUT_MS) break;
    const moved = await incrementScroll(container, dir, SCROLL_RATIO);
    await yieldFrame(page);
    if (await tryShow()) {
      return { backend: "playwright", modelCalls: 0, strategy: "incremental" };
    }
    if (!moved) break;
  }

  const errDetail = await harvestLabelsForError(container);
  if (!deps.canEnsureAgent()) {
    throw new Error(scrollFailMessage(params, errDetail));
  }
  const vl = await deps.fallbackMidscene(exec);
  return {
    ...vl,
    backend: "playwright_then_midscene",
    strategy: "aiScroll+aiWaitFor",
    fallbackReason: "until-not-in-dom-or-not-visible",
  };
}
