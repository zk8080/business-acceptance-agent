import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveJiraConfig } from "./config.js";
import { unwrapFieldText } from "./field-unwrap.js";
import {
  normalizeJiraIssue,
  normalizedToForm,
  normalizedToYamlBody,
  suggestedSlugFromKey,
} from "./normalize.js";
import { parseJiraKeys } from "./parse-keys.js";
import type { JiraIssue, SynapseTestStep } from "./types.js";

const here = dirname(fileURLToPath(import.meta.url));
const issueSample = JSON.parse(
  readFileSync(join(here, "fixtures/issue-eimage-sample.json"), "utf8"),
) as JiraIssue;
const stepsSample = JSON.parse(
  readFileSync(join(here, "fixtures/steps-eimage-sample.json"), "utf8"),
) as SynapseTestStep[];

const cfg = resolveJiraConfig({
  baseUrl: "https://jira.taimei.com",
  username: "u",
  apiToken: "t",
})!;

describe("parseJiraKeys", () => {
  it("parses keys and browse urls, dedupes", () => {
    const keys = parseJiraKeys({
      text: `
        EIMAGE-40842
        https://jira.taimei.com/browse/EIMAGE-40841
        eimage-40842
      `,
      keys: ["FOO-1"],
    });
    expect(keys).toEqual(["FOO-1", "EIMAGE-40842", "EIMAGE-40841"]);
  });
});

describe("unwrapFieldText", () => {
  it("unwraps option objects and ADF-ish text", () => {
    expect(unwrapFieldText({ value: "P0" })).toBe("P0");
    expect(unwrapFieldText("  hi  ")).toBe("hi");
    expect(unwrapFieldText(null)).toBeNull();
  });
});

describe("normalizeJiraIssue", () => {
  it("maps fixture issue + steps", () => {
    const issue = issueSample as JiraIssue;
    const steps = stepsSample as SynapseTestStep[];
    const n = normalizeJiraIssue(issue, steps, cfg);
    expect(n.key).toBe("EIMAGE-40842");
    expect(n.priority).toBe("p0");
    expect(n.groupKey).toBe("AI生成/EIMAGE-40291");
    expect(n.preconditions.some((p) => p.includes("session.ready"))).toBe(
      true,
    );
    expect(n.preconditions.some((p) => p.includes("编辑权限"))).toBe(true);
    expect(n.steps.length).toBeGreaterThanOrEqual(2);
    expect(n.mappingSource).toBe("synapse_steps");

    const yaml = normalizedToYamlBody(n, suggestedSlugFromKey(n.key));
    expect(yaml).toContain("id: eimage-40842");
    expect(yaml).toContain("jira_test_case");
    expect(yaml).toContain("EIMAGE-40842");
  });

  it("rejects wrong issue type", () => {
    const issue = {
      ...(issueSample as JiraIssue),
      fields: {
        ...(issueSample as JiraIssue).fields,
        issuetype: { name: "Bug" },
      },
    };
    expect(() =>
      normalizeJiraIssue(issue, stepsSample as SynapseTestStep[], cfg),
    ).toThrow(/问题类型/);
  });

  it("rejects empty steps", () => {
    expect(() =>
      normalizeJiraIssue(issueSample as JiraIssue, [], cfg),
    ).toThrow(/无可用测试步骤/);
  });

  it("promotes 向下滚动直到… into kind=scroll", () => {
    const n = normalizeJiraIssue(
      issueSample as JiraIssue,
      [
        {
          ID: 1,
          step: "打开新建弹窗",
          expectedResult: "弹窗出现",
          sequenceNumber: 1,
        },
        {
          ID: 2,
          step: "在弹窗表单区域向下滚动直到合同编号可见",
          expectedResult: "",
          sequenceNumber: 2,
        },
      ],
      cfg,
    );
    const form = normalizedToForm(n, suggestedSlugFromKey(n.key));
    const scroll = form.steps.find((s) => s.kind === "scroll");
    expect(scroll).toBeTruthy();
    expect(scroll?.scrollUntil).toMatch(/合同编号/);
    expect(scroll?.scrollTarget).toMatch(/弹窗/);

    const yaml = normalizedToYamlBody(n, suggestedSlugFromKey(n.key));
    expect(yaml).toContain("scroll:");
    expect(yaml).toMatch(/until:\s*合同编号/);
    expect(yaml).not.toMatch(/act:.*滚动直到/);
    expect(n.warnings.some((w) => /已识别为滚动步骤/.test(w))).toBe(true);
    expect(n.warnings.some((w) => w.includes("没有期望结果"))).toBe(false);
  });
});
