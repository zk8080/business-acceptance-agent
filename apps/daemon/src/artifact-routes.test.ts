import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveRunArtifact } from "./artifact-routes.js";

describe("resolveRunArtifact", () => {
  it("resolves files under run dir and blocks traversal", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "baa-art-"));
    const runId = "01TEST";
    const file = path.join(root, "runs", runId, "midscene", "a.png");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "x");

    expect(resolveRunArtifact(root, runId, "midscene/a.png")).toBe(file);
    expect(resolveRunArtifact(root, runId, "../etc/passwd")).toBeNull();
    expect(resolveRunArtifact(root, "../x", "a.png")).toBeNull();
    expect(resolveRunArtifact(root, runId, "missing.png")).toBeNull();
  });
});
