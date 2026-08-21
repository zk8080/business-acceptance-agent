import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { migrate, openDatabase } from "../db.js";
import { createSqliteCaseRepo } from "./case-repo.js";

const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../db/migrations",
);

const YAML = `id: demo
name: demo
steps: []
`;

function openRepo() {
  const db = openDatabase(":memory:");
  const applied = migrate(db, migrationsDir);
  const cases = createSqliteCaseRepo(db);
  return { db, applied, cases };
}

describe("migration 005_cases_source_plain_text", () => {
  it("adds source_plain_text", () => {
    const { db, applied } = openRepo();
    expect(applied).toContain("005_cases_source_plain_text");
    const cols = (
      db.prepare(`PRAGMA table_info(cases)`).all() as { name: string }[]
    ).map((c) => c.name);
    expect(cols).toContain("source_plain_text");
    db.close();
  });
});

describe("migration 004_cases_compile_source", () => {
  it("adds the three nullable compile columns", () => {
    const { db, applied } = openRepo();
    expect(applied).toContain("004_cases_compile_source");
    const cols = (
      db.prepare(`PRAGMA table_info(cases)`).all() as { name: string }[]
    ).map((c) => c.name);
    expect(cols).toEqual(
      expect.arrayContaining([
        "source_yaml_body",
        "source_fingerprint",
        "compiled_from_fingerprint",
      ]),
    );
    db.close();
  });
});

describe("createSqliteCaseRepo compile columns", () => {
  it("maps legacy rows as three nulls (uncompiled)", async () => {
    const { db, cases } = openRepo();
    const created = await cases.create({
      id: "c1",
      slug: "demo-1",
      name: "demo",
      yamlBody: YAML,
    });
    expect(created.sourceYamlBody).toBeNull();
    expect(created.sourcePlainText).toBeNull();
    expect(created.sourceFingerprint).toBeNull();
    expect(created.compiledFromFingerprint).toBeNull();
    const got = await cases.get("c1");
    expect(got?.sourceYamlBody).toBeNull();
    expect(got?.sourceFingerprint).toBeNull();
    expect(got?.compiledFromFingerprint).toBeNull();
    db.close();
  });

  it("persists source_plain_text independently of yaml", async () => {
    const { db, cases } = openRepo();
    const created = await cases.create({
      id: "c-plain",
      slug: "plain-1",
      name: "demo",
      yamlBody: YAML,
      sourcePlainText: "入口：导出管理\n步骤1: 点击新增",
    });
    expect(created.sourcePlainText).toContain("点击新增");
    const got = await cases.get("c-plain");
    expect(got?.sourcePlainText).toBe("入口：导出管理\n步骤1: 点击新增");
    await cases.update("c-plain", { sourcePlainText: "步骤1: 保存" });
    expect((await cases.get("c-plain"))?.sourcePlainText).toBe("步骤1: 保存");
    db.close();
  });

  it("create can persist the three columns in one insert", async () => {
    const { db, cases } = openRepo();
    const created = await cases.create({
      id: "c2",
      slug: "demo-2",
      name: "demo",
      yamlBody: YAML,
      sourceYamlBody: YAML,
      sourceFingerprint: "a".repeat(64),
      compiledFromFingerprint: "a".repeat(64),
    });
    expect(created.sourceYamlBody).toBe(YAML);
    expect(created.sourceFingerprint).toBe("a".repeat(64));
    expect(created.compiledFromFingerprint).toBe("a".repeat(64));
    db.close();
  });

  it("omitting yamlBody on update leaves execution unchanged", async () => {
    const { db, cases } = openRepo();
    await cases.create({
      id: "c3",
      slug: "demo-3",
      name: "demo",
      yamlBody: YAML,
    });
    const updated = await cases.update("c3", { name: "renamed" });
    expect(updated.name).toBe("renamed");
    expect(updated.yamlBody).toBe(YAML);
    db.close();
  });

  it("omitting compile columns on update leaves them unchanged", async () => {
    const { db, cases } = openRepo();
    await cases.create({
      id: "c4",
      slug: "demo-4",
      name: "demo",
      yamlBody: YAML,
      sourceYamlBody: "source:\n  kept\n",
      sourceFingerprint: "src-fp",
      compiledFromFingerprint: "cmp-fp",
    });
    const updated = await cases.update("c4", { yamlBody: "id: x\nsteps: []\n" });
    expect(updated.yamlBody).toBe("id: x\nsteps: []\n");
    expect(updated.sourceYamlBody).toBe("source:\n  kept\n");
    expect(updated.sourceFingerprint).toBe("src-fp");
    expect(updated.compiledFromFingerprint).toBe("cmp-fp");
    db.close();
  });

  it("compiledFromFingerprint null clears the stored fingerprint", async () => {
    const { db, cases } = openRepo();
    await cases.create({
      id: "c5",
      slug: "demo-5",
      name: "demo",
      yamlBody: YAML,
      sourceYamlBody: YAML,
      sourceFingerprint: "src-fp",
      compiledFromFingerprint: "cmp-fp",
    });
    const updated = await cases.update("c5", {
      compiledFromFingerprint: null,
    });
    expect(updated.compiledFromFingerprint).toBeNull();
    expect(updated.sourceYamlBody).toBe(YAML);
    expect(updated.sourceFingerprint).toBe("src-fp");
    const got = await cases.get("c5");
    expect(got?.compiledFromFingerprint).toBeNull();
    db.close();
  });

  it("sourceYamlBody / sourceFingerprint null clears those columns", async () => {
    const { db, cases } = openRepo();
    await cases.create({
      id: "c6",
      slug: "demo-6",
      name: "demo",
      yamlBody: YAML,
      sourceYamlBody: YAML,
      sourceFingerprint: "src-fp",
      compiledFromFingerprint: "cmp-fp",
    });
    const updated = await cases.update("c6", {
      sourceYamlBody: null,
      sourceFingerprint: null,
    });
    expect(updated.sourceYamlBody).toBeNull();
    expect(updated.sourceFingerprint).toBeNull();
    expect(updated.compiledFromFingerprint).toBe("cmp-fp");
    db.close();
  });

  it("list and getBySourceRef return the three mapped columns", async () => {
    const { db, cases } = openRepo();
    await cases.create({
      id: "c7",
      slug: "demo-7",
      name: "demo",
      yamlBody: YAML,
      sourceType: "jira_test_case",
      sourceRef: "EIMAGE-1",
      sourceYamlBody: YAML,
      sourceFingerprint: "src-fp",
      compiledFromFingerprint: "cmp-fp",
    });
    const listed = await cases.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.compiledFromFingerprint).toBe("cmp-fp");
    expect(listed[0]?.sourceFingerprint).toBe("src-fp");
    const byRef = await cases.getBySourceRef("jira_test_case", "EIMAGE-1");
    expect(byRef?.sourceYamlBody).toBe(YAML);
    expect(byRef?.compiledFromFingerprint).toBe("cmp-fp");
    db.close();
  });
});
