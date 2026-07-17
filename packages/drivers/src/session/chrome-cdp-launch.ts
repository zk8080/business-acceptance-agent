import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export interface LaunchChromeCdpOptions {
  /** e.g. http://127.0.0.1:9222 */
  cdpUrl: string;
  /** Isolated profile so normal Chrome isn't taken over */
  userDataDir?: string;
  /**
   * Prefer this port; if occupied by a non-DevTools process, try nearby free ports.
   * Default: parsed from cdpUrl.
   */
  preferredPort?: number;
}

export interface LaunchChromeCdpResult {
  /** Whether a new process was started */
  launched: boolean;
  /** CDP HTTP endpoint is reachable after this call */
  reachable: boolean;
  message: string;
  command?: string;
  port?: number;
  /** Effective CDP base URL to use for attach (may differ if port was remapped) */
  cdpUrl?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function parseCdpPort(cdpUrl: string): number {
  try {
    const u = new URL(
      /^https?:\/\//i.test(cdpUrl) ? cdpUrl : `http://${cdpUrl}`,
    );
    if (u.port) return Number(u.port);
    return u.protocol === "https:" ? 443 : 80;
  } catch {
    return 9222;
  }
}

export function normalizeCdpHttpUrl(cdpUrl: string): string {
  const trimmed = cdpUrl.trim().replace(/\/$/, "");
  if (!/^https?:\/\//i.test(trimmed)) return `http://${trimmed}`;
  return trimmed;
}

export function cdpUrlForPort(port: number): string {
  return `http://127.0.0.1:${port}`;
}

async function fetchJson(
  url: string,
  timeoutMs: number,
): Promise<{ ok: boolean; status: number; body: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const body = await res.text();
    return { ok: res.ok, status: res.status, body };
  } catch {
    return { ok: false, status: 0, body: "" };
  } finally {
    clearTimeout(timer);
  }
}

function looksLikeDevtoolsVersion(body: string): boolean {
  if (!body || body.length < 10) return false;
  try {
    const j = JSON.parse(body) as {
      webSocketDebuggerUrl?: string;
      Browser?: string;
    };
    return Boolean(j.webSocketDebuggerUrl || j.Browser);
  } catch {
    return false;
  }
}

/**
 * Probe DevTools HTTP JSON endpoint.
 * Important: something can LISTEN on the port and return 404 (not DevTools).
 */
export async function probeCdpReachable(
  cdpUrl: string,
  timeoutMs = 2000,
): Promise<boolean> {
  const base = normalizeCdpHttpUrl(cdpUrl);
  const { ok, body } = await fetchJson(`${base}/json/version`, timeoutMs);
  return ok && looksLikeDevtoolsVersion(body);
}

/** Diagnose why a CDP URL is not usable. */
export async function diagnoseCdp(
  cdpUrl: string,
): Promise<{ reachable: boolean; detail: string }> {
  const base = normalizeCdpHttpUrl(cdpUrl);
  const port = parseCdpPort(base);
  const { ok, status, body } = await fetchJson(`${base}/json/version`, 2000);
  if (ok && looksLikeDevtoolsVersion(body)) {
    return { reachable: true, detail: `DevTools 可用（${base}）` };
  }
  if (status === 404) {
    return {
      reachable: false,
      detail: `端口 ${port} 有进程在听，但不是 Chrome DevTools（/json/version 返回 404）。常见原因：日常 Chrome 占用了 9222。将改用其他端口启动独立 Chrome。`,
    };
  }
  if (status === 0) {
    return {
      reachable: false,
      detail: `端口 ${port} 无响应，将尝试启动带远程调试的 Chrome。`,
    };
  }
  return {
    reachable: false,
    detail: `端口 ${port} 响应异常 HTTP ${status}，将尝试换端口启动 Chrome。`,
  };
}

function isPortFree(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.listen(port, host, () => {
      server.close(() => resolve(true));
    });
  });
}

async function pickPort(preferred: number): Promise<number> {
  // Prefer preferred if free OR already real DevTools
  if (await probeCdpReachable(cdpUrlForPort(preferred), 800)) {
    return preferred;
  }
  if (await isPortFree(preferred)) {
    return preferred;
  }
  // 9222 often poisoned by non-devtools listeners — scan alternatives
  for (let p = preferred + 1; p < preferred + 30; p++) {
    if (p === 9222) continue;
    if (await probeCdpReachable(cdpUrlForPort(p), 400)) return p;
    if (await isPortFree(p)) return p;
  }
  // last resort
  return preferred + 100 + Math.floor(Math.random() * 200);
}

function resolveChromeBinary(): string | null {
  if (process.platform === "darwin") {
    const candidates = [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }
  if (process.platform === "linux") {
    return "google-chrome";
  }
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA ?? "";
    const candidates = [
      path.join(local, "Google", "Chrome", "Application", "chrome.exe"),
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    ];
    for (const p of candidates) {
      if (p && fs.existsSync(p)) return p;
    }
  }
  return null;
}

/**
 * If CDP is already a real DevTools endpoint, do nothing.
 * Otherwise spawn a dedicated Chrome with remote debugging on a free IPv4 port.
 */
export async function launchChromeWithCdp(
  options: LaunchChromeCdpOptions,
): Promise<LaunchChromeCdpResult> {
  const requestedUrl = normalizeCdpHttpUrl(options.cdpUrl);
  const preferred =
    options.preferredPort ?? parseCdpPort(requestedUrl) ?? 9222;

  if (await probeCdpReachable(requestedUrl)) {
    return {
      launched: false,
      reachable: true,
      message: `CDP 已可访问（${requestedUrl}），无需启动浏览器。`,
      port: preferred,
      cdpUrl: requestedUrl,
    };
  }

  // Also try localhost / preferred port in case URL form differs
  if (await probeCdpReachable(cdpUrlForPort(preferred))) {
    const url = cdpUrlForPort(preferred);
    return {
      launched: false,
      reachable: true,
      message: `CDP 已可访问（${url}）。`,
      port: preferred,
      cdpUrl: url,
    };
  }

  const diag = await diagnoseCdp(requestedUrl);
  const binary = resolveChromeBinary();
  if (!binary) {
    return {
      launched: false,
      reachable: false,
      message:
        "未找到 Chrome/Chromium。请安装 Google Chrome，或手动用 --remote-debugging-port 启动。",
      port: preferred,
      cdpUrl: requestedUrl,
    };
  }

  const port = await pickPort(preferred);
  const cdpUrl = cdpUrlForPort(port);
  const userDataDir =
    options.userDataDir ??
    path.join(os.tmpdir(), `baa-chrome-profile-${port}`);
  fs.mkdirSync(userDataDir, { recursive: true });

  // Force IPv4 so Playwright connectOverCDP(http://127.0.0.1:port) works.
  // Without this, Chrome may bind only [::1] while 127.0.0.1 is occupied by another process.
  const args = [
    `--remote-debugging-port=${port}`,
    `--remote-debugging-address=127.0.0.1`,
    `--user-data-dir=${userDataDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "about:blank",
  ];
  const command = `${JSON.stringify(binary)} ${args.map((a) => JSON.stringify(a)).join(" ")}`;

  let child: ChildProcess;
  try {
    child = spawn(binary, args, {
      detached: true,
      stdio: "ignore",
      env: process.env,
    });
    child.unref();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      launched: false,
      reachable: false,
      message: `启动 Chrome 失败: ${message}`,
      command,
      port,
      cdpUrl,
    };
  }

  for (let i = 0; i < 40; i++) {
    await sleep(250);
    if (await probeCdpReachable(cdpUrl, 800)) {
      const remapped = port !== preferred;
      return {
        launched: true,
        reachable: true,
        message: remapped
          ? `${diag.detail} 已在端口 ${port} 启动独立 Chrome（CDP ${cdpUrl}）。请在该窗口登录业务系统。`
          : `已启动带远程调试的 Chrome（${cdpUrl}，用户目录 ${userDataDir}）。请在该窗口登录业务系统。`,
        command,
        port,
        cdpUrl,
      };
    }
  }

  return {
    launched: true,
    reachable: false,
    message: `已尝试启动 Chrome（${cdpUrl}），但 DevTools 仍不可用。${diag.detail} 可手动执行: ${command}`,
    command,
    port,
    cdpUrl,
  };
}
