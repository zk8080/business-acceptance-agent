import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MidsceneUiDriver } from "./midscene-ui-driver.js";

function driver() {
  return new MidsceneUiDriver({
    getPage: () => null,
    model: {
      baseUrl: "https://example.com/v1",
      apiKey: "k",
      model: "m",
      family: "",
      source: "settings",
    },
    runDir: path.join(os.tmpdir(), "baa-midscene-last-exec"),
    execPolicy: "midscene_only",
  });
}

describe("MidsceneUiDriver lastExec", () => {
  it("screenshot save/restore leaves failed-scroll lastExec in place", async () => {
    const ui = driver();
    await expect(ui.scroll({ target: "弹窗", direction: "down" })).rejects.toThrow();
    const afterScroll = ui.getLastExec();
    expect(afterScroll?.backend).toBe("midscene");
    expect(afterScroll?.strategy).toContain("aiScroll");

    await expect(ui.screenshot("case0-step1-fail")).rejects.toThrow();
    expect(ui.getLastExec()).toEqual(afterScroll);
  });
});
