import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { migrate, openDatabase } from "../db.js";
import { createSqliteJobRepo } from "./job-repo.js";
import { createSqliteRunRepo } from "./run-repo.js";

const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../db/migrations",
);

describe("createSqliteRunRepo.updateRunStep", () => {
  it("writes step_payload_json when provided", async () => {
    const db = openDatabase(":memory:");
    migrate(db, migrationsDir);
    const jobs = createSqliteJobRepo(db);
    const runs = createSqliteRunRepo(db);

    await jobs.create({
      id: "job-1",
      type: "execute",
      payloadJson: "{}",
    });
    await runs.create({
      id: "run-1",
      jobId: "job-1",
      trigger: "api",
      targetType: "case",
      targetId: "case-1",
      targetSnapshotJson: "{}",
      onCaseFail: "continue",
    });
    const rc = await runs.createRunCase({
      id: "rc-1",
      runId: "run-1",
      caseId: "case-1",
      caseSlug: "demo",
      caseName: "demo",
      caseYamlSnapshot: "id: demo\nname: demo\nsteps: []\n",
      position: 0,
      status: "running",
    });
    const step = await runs.createRunStep({
      id: "step-1",
      runCaseId: rc.id,
      position: 0,
      stepType: "scroll",
      stepPayloadJson: JSON.stringify({
        scroll: { target: "弹窗", until: "合同编号" },
      }),
      status: "running",
    });

    const payload = {
      scroll: { target: "弹窗", until: "合同编号" },
      _exec: { backend: "midscene", modelCalls: 1, strategy: "aiScroll" },
    };
    const updated = await runs.updateRunStep(step.id, {
      status: "failed",
      stepPayloadJson: JSON.stringify(payload),
    });

    expect(JSON.parse(updated.stepPayloadJson)).toEqual(payload);
    const listed = await runs.listRunSteps(rc.id);
    expect(JSON.parse(listed[0]!.stepPayloadJson)).toEqual(payload);
    db.close();
  });
});
