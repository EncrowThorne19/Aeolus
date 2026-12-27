import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { calls, setup } from "./fixture.ts";
test("explicit project creation pins an enabled profile and keeps its effort through restart", async (t) => {
  const { api, cwd, close, restart, until } = await setup({
    architect: { adapter: "claude", enabled: ["claude"], model: "fixture" },
  });
  t.after(close);
  assert.equal((await api()).profiles[0].model, "fixture");
  const path = "projects/create",
    data = {
      cwd,
      text: "first",
      profile: "claude",
      level: "high",
      requestId: crypto.randomUUID(),
    };
  for (const invalid of [
    { profile: "unknown" },
    { level: "bogus" },
    { model: "override" },
    { cwd: "relative" },
    { cwd: undefined },
    { general: true },
    { general: false },
    { cwd: undefined, general: "yes" },
  ])
    await assert.rejects(api(path, { ...data, ...invalid }));
  const before = await api();
  const out = await api(path, data);
  assert(out.throughSeq > before.throughSeq);
  const created = await api();
  assert(created.throughSeq >= out.throughSeq);
  assert.equal(created.subjects[0].id, out.subjectId);
  assert.equal(created.runs[0].id, out.runId);
  assert.deepEqual(await api(path, data), out);
  await assert.rejects(api(path, { ...data, text: "another" }));
  await until((s) => s.runs[0]?.status === "completed");
  await restart();
  const s = await api();
  assert(s.throughSeq > out.throughSeq);
  assert.deepEqual(await api(path, data), out);
  assert.equal(s.subjects.length, 1);
  assert.equal(s.subjects[0].model, "fixture");
  assert.deepEqual(s.subjects[0].effortPreference, {
    adapter: "claude",
    level: "high",
  });
  await assert.rejects(
    api("subjects/" + out.subjectId + "/send", {
      text: "x",
      profile: "claude",
    }),
  );
});

test("a conversation is renamed during a turn, without the console and across restarts", async (t) => {
  const f = await setup();
  t.after(f.close);
  const file = f.dir + "/config/config.json";
  const settings = readFileSync(file, "utf8");
  const modules = { mainstage: { enabled: false } };
  const created = await f.api("projects/create", {
    cwd: f.cwd,
    text: "hold the parser",
  });
  const path = `subjects/${created.subjectId}/rename`;
  await f.until((s) => s.runs[0]?.status === "running");
  const command = { requestId: crypto.randomUUID(), title: "Parser work" };
  const receipt = await f.api(path, command);
  assert.equal(receipt.subjectId, created.subjectId);
  const during = await f.api();
  assert.equal(during.runs[0].status, "running");
  assert.equal(during.subjects[0].title, "Parser work");
  await f.restart(() =>
    writeFileSync(file, JSON.stringify({ ...JSON.parse(settings), modules })),
  );
  assert.deepEqual(await f.api(path, command), receipt);
  writeFileSync(f.dir + "/release-hold", "");
  const done = await f.until((s) => s.runs[0]?.status === "completed");
  assert.equal(done.mainstage, false);
  assert.equal(done.subjects[0].naming, "manual");
  assert.equal(calls(f.cwd).length, 1);

  await f.api(path, { title: "Parser notes" });
  await f.api(path, { automatic: true });
  // Nobody answers it without the console. The name stays as it is.
  await new Promise((resolve) => setTimeout(resolve, 500));
  const [waiting] = (await f.api()).subjects;
  assert.deepEqual([waiting.title, waiting.naming], ["Parser notes", "ready"]);
  // The console takes it up when it is back. This one has no model to ask.
  await f.restart(() => writeFileSync(file, settings));
  const { subjects } = await f.until((s) => s.subjects[0].naming === "failed");
  assert.equal(subjects[0].title, "Parser notes");
});
