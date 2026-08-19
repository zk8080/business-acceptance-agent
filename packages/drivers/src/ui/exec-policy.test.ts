import { afterEach, describe, expect, it } from "vitest";
import { parseUiExecPolicy, STAGE_DEFAULT } from "./exec-policy.js";

describe("parseUiExecPolicy", () => {
  const prev = process.env.BAA_UI_EXEC_POLICY;

  afterEach(() => {
    if (prev === undefined) delete process.env.BAA_UI_EXEC_POLICY;
    else process.env.BAA_UI_EXEC_POLICY = prev;
  });

  it("stored wins over env and stage default", () => {
    expect(
      parseUiExecPolicy("playwright_first", {
        BAA_UI_EXEC_POLICY: "midscene_only",
      }),
    ).toBe("playwright_first");
    expect(
      parseUiExecPolicy("midscene_only", {
        BAA_UI_EXEC_POLICY: "playwright_first",
      }),
    ).toBe("midscene_only");
  });

  it("empty stored uses env", () => {
    expect(
      parseUiExecPolicy("", { BAA_UI_EXEC_POLICY: "playwright_first" }),
    ).toBe("playwright_first");
    expect(
      parseUiExecPolicy(null, { BAA_UI_EXEC_POLICY: "midscene_only" }),
    ).toBe("midscene_only");
  });

  it("empty stored and empty env uses stageDefault", () => {
    expect(STAGE_DEFAULT).toBe("playwright_first");
    expect(parseUiExecPolicy("", {})).toBe(STAGE_DEFAULT);
    expect(parseUiExecPolicy(undefined, {})).toBe("playwright_first");
  });

  it("whitespace stored is treated as empty", () => {
    expect(
      parseUiExecPolicy("   ", { BAA_UI_EXEC_POLICY: "playwright_first" }),
    ).toBe("playwright_first");
    expect(parseUiExecPolicy(" \t ", {})).toBe(STAGE_DEFAULT);
  });

  it("garbage stored/env falls through to stageDefault", () => {
    expect(parseUiExecPolicy("nope", { BAA_UI_EXEC_POLICY: "also-nope" })).toBe(
      STAGE_DEFAULT,
    );
    expect(parseUiExecPolicy("playwright", {})).toBe(STAGE_DEFAULT);
  });

  it("custom third-arg default is used when stored and env are empty", () => {
    expect(parseUiExecPolicy("", {}, "playwright_first")).toBe(
      "playwright_first",
    );
    expect(parseUiExecPolicy("garbage", {}, "playwright_first")).toBe(
      "playwright_first",
    );
  });
});
