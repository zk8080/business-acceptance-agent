import { describe, expect, it } from "vitest";
import {
  canonicalizeFormBody,
  deriveCompileStatus,
  formBodyFromYaml,
} from "./compile-source.js";
import { caseYamlToForm } from "./plain-case.js";
import { parseCaseYaml } from "./parse-case.js";

const BASE = `id: demo
name: demo
source:
  type: jira_test_case
  key: EIMAGE-1
  url: https://jira.example/browse/EIMAGE-1
preconditions:
  - session.ready
steps:
  - act: 点击「保存」
  - assert: 「保存」消失
`;

describe("canonicalizeFormBody / formBodyFromYaml", () => {
  it("ignores name / source key / source url", () => {
    const a = formBodyFromYaml(BASE);
    const b = formBodyFromYaml(
      BASE.replace("name: demo", "name: other").replace("EIMAGE-1", "EIMAGE-9"),
    );
    expect(a).toBeTruthy();
    expect(a).toBe(b);
  });

  it("assert 大白话 and assertDom of the same field state share a fingerprint", () => {
    const plain = formBodyFromYaml(`id: a
name: a
steps:
  - assert: 「生成任务类型」为「汇总分发」且不可改
`);
    const dom = formBodyFromYaml(`id: a
name: a
steps:
  - assertDom:
      fields:
        - name: 生成任务类型
          value: 汇总分发
          disabled: true
`);
    expect(plain).toBeTruthy();
    expect(plain).toBe(dom);
  });

  it("changing an action changes the canonical body", () => {
    const a = formBodyFromYaml(BASE);
    const b = formBodyFromYaml(BASE.replace("点击「保存」", "点击「取消」"));
    expect(a).not.toBe(b);
  });

  it("does not include CaseFormStep.key", () => {
    const parsed = parseCaseYaml(BASE);
    if (!parsed.ok) throw new Error(parsed.error);
    const form = caseYamlToForm(parsed.data);
    form.steps[0]!.key = "aaa";
    const left = canonicalizeFormBody(form);
    form.steps[0]!.key = "bbb";
    expect(canonicalizeFormBody(form)).toBe(left);
  });
});

describe("deriveCompileStatus", () => {
  it("derives from fingerprints only", () => {
    expect(
      deriveCompileStatus({
        compiledFromFingerprint: null,
        sourceFingerprint: "aa",
      }),
    ).toBe("uncompiled");
    expect(
      deriveCompileStatus({
        compiledFromFingerprint: "aa",
        sourceFingerprint: "aa",
      }),
    ).toBe("compiled");
    expect(
      deriveCompileStatus({
        compiledFromFingerprint: "aa",
        sourceFingerprint: "bb",
      }),
    ).toBe("source_updated");
  });
});
