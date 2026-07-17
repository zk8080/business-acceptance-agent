import {
  chromium,
  type Browser,
  type Page,
} from "playwright-core";
import type {
  PageInfo,
  SelectPageCriteria,
  SelectPageOptions,
  SessionProvider,
  SessionStatusResult,
} from "@baa/ports";
import {
  findMatchingPages,
  formatCriteria,
  hasPageCriteria,
  pageMatches,
} from "./page-match.js";

/**
 * Attach to an existing Chromium via CDP. Does not launch a browser.
 * browser.close() disconnects only — user Chrome stays open.
 */
export class CdpAttachProvider implements SessionProvider {
  private browser: Browser | null = null;
  private cdpUrl: string | undefined;
  private activePage: Page | null = null;
  private lastCriteria: SelectPageCriteria | null = null;

  async attach(cdpUrl: string): Promise<void> {
    const normalized = normalizeCdpUrl(cdpUrl);
    if (this.browser && this.cdpUrl === normalized) {
      if (this.browser.isConnected()) {
        return;
      }
      await this.safeDisconnect();
    } else if (this.browser) {
      await this.safeDisconnect();
    }

    try {
      this.browser = await chromium.connectOverCDP(normalized, {
        timeout: 8_000,
      });
      this.cdpUrl = normalized;
      this.activePage = null;
    } catch (err) {
      this.browser = null;
      this.cdpUrl = undefined;
      this.activePage = null;
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(
        `无法通过 CDP 连接浏览器（${normalized}）。请使用独立用户目录启动带 --remote-debugging-port 的 Chrome，并确认端口可访问。详情: ${message}`,
      );
    }
  }

  async listPages(): Promise<PageInfo[]> {
    this.requireBrowser();
    return this.collectPages();
  }

  async selectPage(
    criteria: SelectPageCriteria,
    options: SelectPageOptions = {},
  ): Promise<PageInfo> {
    this.requireBrowser();
    this.lastCriteria = criteria;

    if (!hasPageCriteria(criteria)) {
      throw new Error(
        "select_page 需要至少配置 urlIncludes 或 titleIncludes 之一",
      );
    }

    const pairs = await this.collectPagePairs();
    const infos = pairs.map((p) => p.info);
    const matched = findMatchingPages(infos, criteria);
    if (matched.length === 0) {
      const preview = infos
        .slice(0, 8)
        .map((p) => `  [${p.index}] ${p.title || "(no title)"} — ${p.url}`)
        .join("\n");
      throw new Error(
        `未找到匹配业务页的标签。规则: ${formatCriteria(criteria)}\n当前页面:\n${preview || "  (无)"}`,
      );
    }

    const chosen = matched[0]!;
    const pair = pairs.find((p) => p.info.index === chosen.index);
    if (!pair) {
      throw new Error("Internal error: matched page missing");
    }

    this.activePage = pair.page;
    // Default: do NOT bringToFront — workbench polls session every few seconds
    // and must not steal OS focus. Only execute/connect pass bringToFront: true.
    if (options.bringToFront) {
      try {
        await this.activePage.bringToFront();
      } catch {
        /* some targets may not support bringToFront */
      }
    }

    return chosen;
  }

  async status(): Promise<SessionStatusResult> {
    if (!this.browser || !this.browser.isConnected()) {
      return {
        ready: false,
        connected: false,
        cdpUrl: this.cdpUrl,
        reason:
          "尚未连接到浏览器。请确认 Chrome 已开启远程调试端口，然后重试检测会话。",
        pages: [],
      };
    }

    const pairs = await this.collectPagePairs();
    const pages = pairs.map((p) => p.info);

    // Drop stale active page handle
    if (this.activePage) {
      const stillThere = pairs.some((p) => p.page === this.activePage);
      if (!stillThere) {
        this.activePage = null;
      }
    }

    const criteria = this.lastCriteria;
    if (criteria && hasPageCriteria(criteria)) {
      if (this.activePage) {
        const info = await pageToInfo(this.activePage, -1);
        if (pageMatches(info, criteria)) {
          return {
            ready: true,
            connected: true,
            cdpUrl: this.cdpUrl,
            url: info.url,
            title: info.title,
            pages,
          };
        }
      }

      const matched = findMatchingPages(pages, criteria);
      if (matched.length > 0) {
        const chosen = matched[0]!;
        const pair = pairs.find((p) => p.info.index === chosen.index);
        if (pair) {
          this.activePage = pair.page;
        }
        return {
          ready: true,
          connected: true,
          cdpUrl: this.cdpUrl,
          url: chosen.url,
          title: chosen.title,
          pages,
        };
      }

      return {
        ready: false,
        connected: true,
        cdpUrl: this.cdpUrl,
        reason: `已连接浏览器，但未匹配到业务页（${formatCriteria(criteria)}）。请先登录并打开目标业务系统标签页。`,
        pages,
      };
    }

    // Connected but no business-page rules yet
    const current =
      (this.activePage &&
        pairs.find((p) => p.page === this.activePage)?.info) ??
      pages.find((p) => isLikelyContentPage(p.url)) ??
      pages[0];

    return {
      ready: false,
      connected: true,
      cdpUrl: this.cdpUrl,
      url: current?.url,
      title: current?.title,
      reason:
        "已连接浏览器，但未配置业务页匹配规则（settings.business_page.urlIncludes / titleIncludes）。配置后才能判定 session.ready。",
      pages,
    };
  }

  async detach(): Promise<void> {
    await this.safeDisconnect();
  }

  /** Expose active page for future UiDriver binding */
  getActivePage(): Page | null {
    return this.activePage;
  }

  private requireBrowser(): Browser {
    if (!this.browser || !this.browser.isConnected()) {
      throw new Error("未附着浏览器：请先调用 browser.attach(cdpUrl)");
    }
    return this.browser;
  }

  private async safeDisconnect(): Promise<void> {
    const browser = this.browser;
    this.browser = null;
    this.activePage = null;
    // keep cdpUrl for status messages until next successful attach? clear it:
    // this.cdpUrl = undefined; — keep last url for diagnostics
    if (browser) {
      try {
        await browser.close();
      } catch {
        /* ignore disconnect errors */
      }
    }
  }

  private async collectPages(): Promise<PageInfo[]> {
    const pairs = await this.collectPagePairs();
    return pairs.map((p) => p.info);
  }

  private async collectPagePairs(): Promise<{ page: Page; info: PageInfo }[]> {
    const browser = this.requireBrowser();
    const pairs: { page: Page; info: PageInfo }[] = [];
    let index = 0;
    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        const info = await pageToInfo(page, index);
        pairs.push({ page, info });
        index += 1;
      }
    }
    return pairs;
  }
}

function normalizeCdpUrl(cdpUrl: string): string {
  const trimmed = cdpUrl.trim().replace(/\/$/, "");
  if (!/^https?:\/\//i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  return trimmed;
}

async function pageToInfo(page: Page, index: number): Promise<PageInfo> {
  let url = "";
  let title = "";
  try {
    url = page.url();
  } catch {
    url = "";
  }
  try {
    title = await page.title();
  } catch {
    title = "";
  }
  return { index, url, title };
}

function isLikelyContentPage(url: string): boolean {
  if (!url) return false;
  if (url.startsWith("devtools://")) return false;
  if (url.startsWith("chrome://")) return false;
  if (url.startsWith("chrome-extension://")) return false;
  return true;
}
