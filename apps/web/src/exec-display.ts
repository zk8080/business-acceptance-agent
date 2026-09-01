export type StepBackendCounts = {
  playwright: number;
  midscene: number;
  playwright_then_midscene: number;
};

export const NO_VL_REPORT = "无视觉报告（本轮未调用 VL）";

export function formatExecCounts(
  vlCalls?: number,
  counts?: Partial<StepBackendCounts> | null,
): string | null {
  const parts: string[] = [];
  if (typeof vlCalls === "number") parts.push(`VL ${vlCalls}`);
  if (counts && typeof counts.playwright === "number" && counts.playwright > 0) {
    parts.push(`PW ${counts.playwright}`);
  }
  if (
    counts &&
    typeof counts.playwright_then_midscene === "number" &&
    counts.playwright_then_midscene > 0
  ) {
    parts.push(`混合 ${counts.playwright_then_midscene}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export type VisualReport =
  | { kind: "link"; href: string; label: string }
  | { kind: "none"; text: string }
  | { kind: "hidden" };

type VisualReportOpts = { missingLabel?: string; hideWhenUnknown?: boolean };

/** Midscene HTML keeps the link. Exact VL sentence only when vlCalls === 0. */
export function visualReport(
  hasMidsceneReport: boolean,
  reportUrl: string | null,
  vlCalls?: number,
  opts?: { missingLabel?: string; hideWhenUnknown?: false },
): Exclude<VisualReport, { kind: "hidden" }>;
export function visualReport(
  hasMidsceneReport: boolean,
  reportUrl: string | null,
  vlCalls: number | undefined,
  opts: { missingLabel?: string; hideWhenUnknown: true },
): VisualReport;
export function visualReport(
  hasMidsceneReport: boolean,
  reportUrl: string | null,
  vlCalls?: number,
  opts?: VisualReportOpts,
): VisualReport {
  if (hasMidsceneReport && reportUrl) {
    return { kind: "link", href: reportUrl, label: "打开 Midscene 报告" };
  }
  if (vlCalls === 0) {
    return { kind: "none", text: NO_VL_REPORT };
  }
  if (opts?.hideWhenUnknown) return { kind: "hidden" };
  return { kind: "none", text: opts?.missingLabel ?? "本轮无报告文件" };
}
