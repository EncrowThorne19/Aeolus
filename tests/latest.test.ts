// What the list of conversations says about the last message and the last
// turn of each one.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { consoleFixture, project } from "./console-fixture.ts";
import type { NativeInput, Run, Subject } from "../src/core/db.ts";
const { conclusion } = await import("../src/core/latest.ts");
const { finish } = await import("../src/modules/sessions/index.ts");
const { attach } = await import("../src/modules/sessions/external.ts");
const { Architects } = await import("../src/modules/architects/index.ts");
const { workspace } = await import("../src/core/config.ts");
const { browserState } = await import("../src/server/browser-state.ts");
const uuid = () => crypto.randomUUID();
const token = "ghp_" + "a1B2c3D4e5F6".repeat(3);

function fixture(t: TestContext) {
  // Every record gets a time of its own.
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const f = consoleFixture(t, () => assert.fail("no inference"));
  const create = (title: string) => {
    const s: Subject = {
      id: uuid(),
      title,
      ...workspace(project),
      adapter: "claude",
      session: uuid(),
      resume: true,
      turns: 0,
    };
    f.db.create(s);
    return s;
  };
  const later = () => {
    t.mock.timers.tick(1000);
    return Date.now();
  };
  const last = (s: Subject) =>
    f.db.snapshot().subjects.find(({ id }) => id === s.id)!.last;
  const run = (s: Subject, text: string, fields: Partial<Run> = {}) => {
    const r = f.db.run(f.db.enqueue(s, text).runId);
    Object.assign(r, { started: Date.now(), ...fields });
    f.db.put("runs", r);
    return r;
  };
  return { ...f, f, create, later, last, run };
}

test("only a message of the user moves the time of a conversation", (t) => {
  const { f, create, later, last, run } = fixture(t);
  const s = create("Parser");
  const other = create("Lexer");
  assert.equal(last(s), undefined, "it has no record with a time");
  const asked = later();
  const r = run(s, "Fix the parser", { attempt: uuid(), status: "running" });
  assert.deepEqual(last(s), { at: asked, text: undefined });
  assert.equal(last(other), undefined);

  // Replies, jobs and status lines of the daemon do not count.
  later();
  f.db.entry(s.id, { role: "Architect", architect: "claude" }, "Working", r.id);
  f.db.entry(s.id, { role: "Aeolus", kind: "status" }, "Quota", r.id);
  const job: Run = { ...r, id: uuid(), parent: r.id, text: "Job" };
  finish(f.db, job, "completed", "Job done");
  assert.equal(last(s)!.at, asked);

  // A message into the running turn counts, also one that has to wait for
  // the end. The end releases it later.
  const steered = later();
  const send = (body: Record<string, unknown>) =>
    f.dispatcher.action(`/v1/subjects/${s.id}/send`, body);
  send({ text: "Keep the names" });
  assert.equal(last(s)!.at, steered);
  const waits = later();
  send({
    text: "Then the tests",
    mode: "queue",
    expectedRun: r.id,
    expectedAttempt: r.attempt,
  });
  assert.equal(last(s)!.at, waits);
  later();
  const settled = f.db.run(r.id);
  finish(f.db, settled, "completed", "Fixed the parser");
  assert.equal(f.db.active().find((x) => x.subject === s.id)?.status, "queued");
  assert.equal(
    f.db.snapshot().entries.at(-1)!.at,
    Date.now(),
    "the released message has the time of its release",
  );
  assert.deepEqual(last(s), { at: waits, text: "Fixed the parser" });
  f.restart();
  assert.deepEqual(last(s), { at: waits, text: "Fixed the parser" });
});

test("an answer counts when the user gives it, whatever becomes of it", (t) => {
  const { f, create, later, last, run } = fixture(t);
  const s = create("Parser");
  const r = run(s, "Fix the parser");
  Object.assign(r, { question: "Which one?", questionId: uuid() });
  later();
  finish(f.db, r, "waiting", r.question!);
  const answered = later();
  f.dispatcher.action(`/v1/runs/${r.id}/answer`, {
    text: "The second",
    questionId: r.questionId,
  });
  assert.equal(last(s)!.at, answered);
  later();
  const queued = f.db.run(r.id);
  f.dispatcher.rejectAnswer(queued, "The client refused it");
  assert.equal(
    f.db.snapshot().entries.some((e) => e.text === "The second"),
    true,
  );
  assert.equal(last(s)!.at, answered);
});

test("without a message the adoption counts", (t) => {
  const { f, later, last } = fixture(t);
  const adopted = later();
  const s = attach(f.db, f.cfg, {
    candidate: {
      ...workspace(project),
      adapter: "claude",
      id: uuid(),
      title: "Parser",
      profile: new Architects().get("claude").sessions!.profile(),
      revision: "1",
      updatedAt: 1,
    },
    messages: [{ role: "assistant", text: "Ready" }],
  });
  later();
  f.db.entry(s.id, { role: "Architect", architect: "claude" }, "More");
  assert.deepEqual(last(s), { at: adopted, text: undefined });
});

test("the text is the conclusion of the last completed turn", (t) => {
  const { f, create, later, last, run } = fixture(t);
  const s = create("Parser");
  const text = () => last(s)!.text;
  // The report of a turn that no console asked for.
  finish(
    f.db,
    run(s, "One"),
    "completed",
    "# Report\n\nA long story",
    undefined,
    "Both fixes\nare in place.",
  );
  assert.equal(text(), "Both fixes are in place.");
  assert.equal(f.db.all<Run>("runs")[0].conclusion, "Both fixes are in place.");
  later();
  finish(
    f.db,
    run(s, "Two"),
    "completed",
    "\n---\n## All **tests** pass\nMore",
  );
  assert.equal(text(), "All **tests** pass");
  for (const status of ["failed", "cancelled", "uncertain"] as const) {
    later();
    finish(f.db, run(s, status), status, "Stopped");
    assert.equal(text(), "All **tests** pass", status);
  }
  later();
  const parent = run(s, "Three");
  finish(
    f.db,
    { ...parent, id: uuid(), parent: parent.id },
    "completed",
    "Result of a job",
  );
  assert.equal(text(), "All **tests** pass");
  later();
  finish(f.db, parent, "completed", " ");
  assert.equal(text(), undefined, "its last turn said nothing");

  const view = f.db.snapshot();
  assert(view.runs.every((r) => !("conclusion" in r)));
});

test("a record of an older version gives the first line of its reply", (t) => {
  const { f, create, later, last, run } = fixture(t);
  const s = create("Parser");
  const r = run(s, "One");
  finish(f.db, r, "completed", "```\nmake check\n```");
  const stored = () => f.db.run(r.id);
  assert.equal(stored().conclusion, "make check");
  const { conclusion: _, ...older } = stored();
  f.db.put("runs", older);
  f.restart();
  assert.equal(last(s)!.text, "make check");
  assert(!("conclusion" in stored()), "reading writes nothing");
  // An input of an older version has no time. Its entry has one.
  const at = later();
  const input = { id: uuid(), subject: s.id, run: r.id, text: "Old" };
  f.db.put("inputs", { ...input, status: "completed" } as NativeInput);
  f.db.entry(s.id, "你", "Old", r.id, input.id);
  assert.equal(last(s)!.at, at);
});

test("one short line without credentials", () => {
  for (const [text, line] of [
    [undefined, undefined],
    ["", undefined],
    ["***\n…", undefined],
    ["\u001b[1mDone\u001b[0m\tnow\r\nand more", "Done now"],
    ["> - ## Nested *marks*", "Nested *marks*"],
    ["-5 degrees", "-5 degrees"],
    [`Use ${token} here`, "Use *** here"],
    ["password=hunter2-is-long next", "password=*** next"],
  ] as const)
    assert.equal(conclusion(text), line, text);
  const long = conclusion("字 ".repeat(5000))!;
  assert.equal(Array.from(long).length <= 160, true);
  assert(long.endsWith("…"));
  assert.equal(conclusion(long), long);
  // Nothing of a credential remains at the cut.
  for (let n = 120; n < 160; n++)
    assert(!conclusion("x".repeat(n) + " " + token)!.includes("ghp_"), `${n}`);
});

test("a browser and the fast model get the last message, the history does not", async (t) => {
  const { f, create, run } = fixture(t);
  const s = create("Parser");
  finish(f.db, run(s, "One"), "completed", "Long", undefined, "Zebrafish");
  const [row] = browserState(f.dispatcher)("").state.subjects as any[];
  assert.equal(row.key, project);
  assert.deepEqual(row.last, { at: Date.now(), text: "Zebrafish" });
  assert(!("general" in JSON.parse(JSON.stringify(row))));
  assert(!("session" in row), "the native binding stays private");
  await f.ask("What is going on?").catch(() => {});
  assert(f.requests.length);
  const [{ history, ...request }] = f.requests;
  assert(!JSON.stringify(request).includes("Zebrafish"));
  const lines = history.split("\n");
  assert.equal(JSON.parse(lines.pop()!).latestReply.last, "Zebrafish");
  assert(!lines.join().includes("Zebrafish"));
});
