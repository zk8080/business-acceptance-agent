import { describe, expect, it } from "vitest";
import { labelMatchesField, normalizeLabelText } from "./dom-assert.js";

describe("dom-assert labels", () => {
  it("normalizes trailing stars and colons", () => {
    expect(normalizeLabelText("项目 *")).toBe("项目");
    expect(normalizeLabelText("项目：")).toBe("项目");
  });

  it("exact match only — 项目 does not match 生成任务的项目", () => {
    expect(labelMatchesField("项目", "项目")).toBe(true);
    expect(labelMatchesField("项目*", "项目")).toBe(true);
    expect(labelMatchesField("生成任务的项目", "项目")).toBe(false);
    expect(labelMatchesField("生成任务的项目", "生成任务的项目")).toBe(true);
  });
});
