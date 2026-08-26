/** Same cap as MidsceneUiDriver WAIT_MS_CAP. */
export const WAIT_SLEEP_MS_CAP = 120_000;

export interface WaitSleepAct {
  ms: number;
}

const SEC =
  /^(?:等待|等)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:秒|秒钟|s|sec|secs)?\s*$/i;
const MS = /^(?:等待|等)\s*[:：]?\s*(\d+)\s*(?:毫秒|ms)\s*$/i;

/**
 * Catalog: 等待 2 秒
 * Also 等待 500 毫秒 / 等待 2s. No number → not a wait (等待刷新 stays VL).
 */
export function parseWaitSleep(text: string): WaitSleepAct | null {
  const t = text.trim();
  if (!t) return null;
  const msHit = t.match(MS);
  if (msHit?.[1]) {
    const n = Number.parseInt(msHit[1], 10);
    if (!Number.isFinite(n) || n < 1) return null;
    return { ms: Math.min(n, WAIT_SLEEP_MS_CAP) };
  }
  const secHit = t.match(SEC);
  if (!secHit?.[1]) return null;
  const raw = Number.parseFloat(secHit[1]);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  const ms = Math.round(raw * 1000);
  if (ms < 1) return null;
  return { ms: Math.min(ms, WAIT_SLEEP_MS_CAP) };
}

export function formatWaitSleep(ms: number): string {
  const n = Math.max(0, Math.round(ms));
  if (n > 0 && n % 1000 === 0) return `等待 ${n / 1000} 秒`;
  return `等待 ${n} 毫秒`;
}
