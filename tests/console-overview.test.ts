// The overview of all projects, which the daemon writes without a model.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { call, consoleFixture, project } from "./console-fixture.ts";
import type { Run, Subject } from "../src/core/db.ts";

const minute = 60 * 1000;
function fixture(t: TestContext) {
  const home = process.env.HOME;
  process.env.HOME = join(dirname(project), "home");
  mkdirSync(process.env.HOME);
  t.after(() => {
    rmSync(process.env.HOME!, { recursive: true });
    if (home === undefined) delete process.env.HOME;
    else process.env.HOME = home;
  });
  const f = consoleFixture(t, ({ text }) =>
    text.startsWith("How") ? call("subject_list", {}) : { text: "ok" },
  );
  const create = (
    title: string,
    folder: string,
    ago: number,
    run: Partial<Run> = {},
    fields: Partial<Subject> = {},
  ) => {
    const cwd = join(process.env.HOME!, folder);
    const s: Subject = {
      id: randomUUID(),
      session: randomUUID(),
      cwd,
      key: cwd,
      adapter: "claude",
      title,
      turns: 1,
      resume: true,
      ...fields,
    };
    f.db.create(s);
    f.db.entry(s.id, { role: "You", at: Date.now() - ago * minute }, "Start");
    if (run.status)
      f.db.put("runs", {
        id: randomUUID(),
        subject: s.id,
        text: "Start",
        turn: 1,
        ...run,
      } as Run);
    return s;
  };
  return { f, create };
}
const done = (conclusion: string) =>
  ({ status: "completed", ended: 1, conclusion }) as const;

test("progress over all projects lists each conversation with its state, age and result", async (t) => {
  const { f, create } = fixture(t);
  const questionId = randomUUID();
  create(
    "Upload limit",
    "harbor",
    125,
    done("Limit raised, a test is missing"),
  );
  const twins = [70, 71].map((ago) => create("Pairing", "lumen", ago));
  create("Review *draft*", "harbor", 5, {
    status: "waiting",
    questionId,
    question: "Which\nsection? " + "x".repeat(400),
  });
  create(
    "Printer",
    "general/2026-01-02-ab",
    0,
    { status: "running" },
    { general: true },
  );
  create("Hidden", "harbor", 0, done("Nobody sees this"), { detached: true });
  const x = await f.ask("How is everything going?");
  assert.equal(x.kind, "status", x.answer);
  const lines = x.answer!.split("\n");
  const question = lines.find((l) => l.includes(questionId))!;
  assert(question.length < 330);
  assert.deepEqual(
    lines.map((l) => (l === question ? l.slice(0, 90) : l)),
    [
      "**harbor** · `~/harbor`",
      `- Review \\*draft\\* · waiting · ${questionId} · Which section? xxxxxx`.slice(
        0,
        90,
      ),
      "- Upload limit · completed · 2h ago  ",
      "  Limit raised, a test is missing",
      "",
      "**lumen** · `~/lumen`",
      ...twins.map((s) => `- Pairing · ${s.id} · idle · 1h ago`),
      "",
      "**General**",
      "- Printer · running · 0m ago",
    ],
  );
  assert.match(question, /5m ago$/);
  assert.equal(f.requests.length, 1);
  assert.equal(f.db.all("runs").length, 4);
  // A later request does not repeat it.
  await f.ask("Thanks");
  assert(!f.requests[1].history.includes("section?"));
  assert(!JSON.stringify(f.db.snapshot().exchanges).includes("archived"));
});

test("a long overview is cut, but never where something runs or waits", async (t) => {
  const { f, create } = fixture(t);
  for (let i = 0; i < 9; i++)
    create("Topic " + i, "harbor", i, i === 8 ? { status: "running" } : {});
  for (let i = 0; i < 14; i++)
    create(
      "Other " + i,
      "p" + i,
      100 + i,
      i === 13 ? { status: "queued" } : {},
    );
  const { answer } = await f.ask("How is everything going?");
  const titles = [...answer!.matchAll(/^- (\w+ \d+)/gm)].map(
    ([, name]) => name,
  );
  assert.deepEqual(
    titles.slice(0, 6),
    [0, 1, 2, 3, 4, 8].map((i) => "Topic " + i),
  );
  assert.match(answer!, /^- 3 more$/m);
  assert.deepEqual(
    titles.slice(6),
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13].map((i) => "Other " + i),
  );
  assert.match(answer!, /\n\n2 more projects$/);
});

test("deleting a listed conversation removes the overview that quotes it", async (t) => {
  const { f, create } = fixture(t);
  const s = create("Upload limit", "harbor", 5, done("Secret figure 4711"));
  const kept = create("Pairing", "lumen", 6, done("Works"));
  const { id } = await f.ask("How is everything going?");
  const stored = () =>
    JSON.stringify([f.db.all("exchanges"), f.db.all("entries")]);
  assert.match(stored(), /Secret figure 4711/);
  const { conversations } = f.stage as any;
  const { stamp } = conversations.preview(s.id);
  f.db.tx(() => conversations.remove(s.id, stamp));
  assert.doesNotMatch(stored(), /Secret figure|Upload limit/);
  assert.match(f.db.get<any>("exchanges", id).answer, /^This overview showed/);
  const { answer } = await f.ask("How is the rest going?");
  assert(answer!.includes(kept.title));
  assert(!answer!.includes(s.title));
});
