// What the fast model learns about the conversations and projects.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { consoleFixture, project } from "./console-fixture.ts";
import type { Exchange, Run, Store, Subject } from "../src/core/db.ts";
import type { ModelRequest } from "../src/contracts/model.ts";

const { Router } = await import("../src/modules/mainstage/router.ts");
const { estimate } = await import("../src/modules/mainstage/context.ts");
const { overhead } = await import("../src/modules/mainstage/inference.ts");
const { age } = await import("../src/modules/mainstage/overview.ts");

type Fixture = ReturnType<typeof consoleFixture>;
type Told = {
  subjectId: string;
  title: string;
  project?: string;
  general?: true;
  state: string;
  age?: string;
  recent?: number;
  last?: string;
};
const hints = (input: ModelRequest | string) =>
  JSON.parse(
    (typeof input === "string" ? input : input.history).split("\n").at(-1)!,
  ) as {
    focus?: string;
    latestReplySubjectId?: string;
    latestReply?: Told;
    candidates: Told[];
    recent: Told[];
    projects?: string[];
  };
const minute = 60 * 1000;
function create(
  db: Store,
  title: string,
  cwd = project,
  { ago = 0, general }: { ago?: number; general?: true } = {},
) {
  const s: Subject = {
    id: randomUUID(),
    session: randomUUID(),
    cwd,
    key: cwd,
    adapter: "claude",
    title,
    turns: 1,
    resume: true,
    general,
  };
  db.create(s);
  db.entry(s.id, { role: "You", at: Date.now() - ago }, "Start " + title);
  return s;
}
function routed(f: Fixture, subject: Subject, text: string) {
  const { exchangeId } = f.stage.accept(text);
  f.stage.save(f.db.get<Exchange>("exchanges", exchangeId), {
    kind: "dispatch",
    subject: subject.id,
  });
}
function run(db: Store, s: Subject, fields: Partial<Run>) {
  db.put("runs", {
    id: randomUUID(),
    subject: s.id,
    text: "Work on " + s.title,
    turn: 1,
    status: "queued",
    ...fields,
  } as Run);
}

test("every offered conversation comes with its project, state, age and last conclusion", async (t) => {
  const f = consoleFixture(t, () => ({ text: "ok" }));
  const pump = create(f.db, "Pump controller", project, {
    ago: 3 * 60 * minute,
  });
  const old = "earlier conclusion that is out of date";
  run(f.db, pump, { status: "completed", ended: 1, conclusion: old });
  const said =
    "See /srv/private/plan.md or https://internal.example/x, api_key=example-only, " +
    pump.session +
    " and the limit is 70 watts";
  run(f.db, pump, { status: "completed", ended: 2, result: said });
  const notes = create(
    f.db,
    "Weekly notes",
    dirname(project) + "/2026-01-02-ab",
    {
      ago: 49 * 60 * minute,
      general: true,
    },
  );
  run(f.db, notes, { status: "waiting", question: "Which week?" });
  const fan = create(f.db, "Fan belt", "/usr/fan", { ago: 5 * minute });
  run(f.db, fan, { status: "running" });
  const review = create(f.db, "Review", "/usr/fan", { ago: 6 * minute });
  run(f.db, review, { status: "uncertain" });
  for (const s of [review, notes, fan]) routed(f, s, "Look at " + s.title);
  const x = await f.ask("Why does the pump controller stop?");
  assert.equal(x.kind, "direct", x.answer);
  const [request] = f.requests;
  const view = hints(request);
  const offered = (
    s: Subject,
    { terms, topicMatch, ...told }: Record<string, unknown>,
  ) => {
    assert.equal(told.subjectId, s.id);
    assert.equal(told.title, s.title);
    const { subjectId, title, ...rest } = told;
    return rest;
  };
  assert.equal(view.candidates.length, 1);
  assert.deepEqual(offered(pump, view.candidates[0]), {
    project: "project",
    state: "idle",
    age: "3h",
    last: "See or and the limit is 70 watts",
  });
  assert.equal(view.focus, fan.id);
  assert.deepEqual(
    [fan, notes, review].map((s, i) => offered(s, view.recent[i])),
    [
      { project: "fan", state: "running", age: "5m", recent: 1 },
      { general: true, state: "waiting", age: "2d", recent: 2 },
      { project: "fan", state: "waiting", age: "6m", recent: 3 },
    ],
  );
  assert.equal(view.recent.length, 3);
  assert.deepEqual(view.projects, ["fan", "project"]);
  const sent = JSON.stringify(request);
  for (const s of [pump, notes, fan, review])
    for (const secret of [s.session, dirname(s.cwd) + "/"])
      assert(!sent.includes(secret), secret);
  assert.doesNotMatch(
    sent,
    /private|internal\.example|example-only|2026-01-02|out of date/,
  );
  // Nothing of it is kept.
  const stored = JSON.stringify([
    f.db.all("exchanges"),
    f.db
      .all<{ subject: string }>("entries")
      .filter((e) => e.subject === "main"),
    f.stage.history.current(),
  ]);
  assert.doesNotMatch(stored, /70 watts/);
});

test("project names tell equal folders apart and never show where they are", async (t) => {
  const f = consoleFixture(t, () => ({ text: "ok" }));
  const home = process.env.HOME;
  process.env.HOME = join(dirname(project), "example-user");
  t.after(() => {
    if (home === undefined) delete process.env.HOME;
    else process.env.HOME = home;
  });
  const at = (path: string) => join(process.env.HOME!, path);
  const names = [
    "",
    "demo",
    "work/demo",
    "other/Demo",
    "a/same/demo",
    "b/same/demo",
    "with space",
  ];
  names.forEach((path, i) =>
    create(f.db, "Topic " + i, at(path), { ago: i * minute }),
  );
  // Neither a name nor its place would remain of these.
  create(f.db, "Unnamed", at("x".repeat(48)));
  await f.ask("Hello");
  assert.deepEqual(hints(f.requests[0]).projects, [
    "~",
    "~/demo",
    "work/demo",
    "other/Demo",
    "same/demo",
    "with space",
  ]);
  assert.doesNotMatch(JSON.stringify(f.requests), /example-user|xxxx/);
  for (let i = 0; i < 14; i++)
    create(f.db, "More " + i, at("p" + i), { ago: (i - 60) * minute });
  await f.ask("Hello again");
  assert.deepEqual(
    hints(f.requests[1]).projects,
    Array.from({ length: 12 }, (_, i) => "p" + i),
  );
});

test("a reply in a conversation outside the lists is described with it", async (t) => {
  const f = consoleFixture(t, () => ({ text: "ok" }));
  const others = Array.from({ length: 7 }, (_, i) =>
    create(f.db, "Topic " + i, "/usr/p" + i),
  );
  for (const s of others) routed(f, s, "Look at it");
  const direct = create(f.db, "Interface documents", "/usr/atlas");
  run(f.db, direct, {
    status: "completed",
    ended: 1,
    result: "Four comments are open",
  });
  f.db.entry(direct.id, "Architect", "Four comments are open");
  await f.ask("Can you go on?");
  const view = hints(f.requests[0]);
  assert.equal(view.latestReplySubjectId, direct.id);
  assert.deepEqual(view.latestReply, {
    subjectId: direct.id,
    title: "Interface documents",
    project: "atlas",
    state: "idle",
    age: "0m",
    last: "Four comments are open",
  });
  const listed = [...view.candidates, ...view.recent];
  assert.equal(listed.length, 6);
  assert(!listed.some((c) => c.subjectId === direct.id));
  // It can be read. Sending something there still needs another reason.
  const router = new Router(
    f.db,
    f.db.get("exchanges", f.stage.accept("Go on").exchangeId),
  );
  router.hints();
  const plan = router.resolve({
    name: "dispatch_to_subject",
    exchangeId: router.x.id,
    subjectId: direct.id,
  });
  assert.equal(plan.clarify, "subject");
});

test("descriptions give way before conversations do", async (t) => {
  const f = consoleFixture(t, () => ({ text: "ok" }));
  const all = Array.from({ length: 6 }, (_, i) => {
    const s = create(f.db, "Topic " + i, "/usr/p" + i);
    run(f.db, s, {
      status: "completed",
      ended: 1,
      conclusion: i + " said ".repeat(30),
    });
    return s;
  });
  for (const s of all) routed(f, s, "Look at it");
  const x = f.db.get<Exchange>("exchanges", f.stage.accept("Go on").exchangeId);
  const router = new Router(f.db, x);
  const hits = [{ subjectId: all[0].id, terms: ["valve"], topical: true }];
  const view = (room?: number, spare?: number) => {
    const text = router.hints(hits, room, spare);
    const { candidates, recent, projects } = hints(text);
    return {
      size: estimate(text),
      candidates: candidates.map((c) =>
        all.findIndex((s) => s.id === c.subjectId),
      ),
      recent: recent.map((c) => all.findIndex((s) => s.id === c.subjectId)),
      told: [...candidates, ...recent]
        .filter((c) => c.last)
        .map((c) => +c.last![0]),
      projects: projects?.length ?? 0,
    };
  };
  const full = view();
  assert.deepEqual(full.candidates, [0]);
  assert.deepEqual(full.recent, [5, 4, 3, 2, 1]);
  assert.deepEqual(full.told, [0, 5, 4, 3, 2, 1]);
  assert.equal(full.projects, 6);
  // The oldest conversation loses its line first, the current one last.
  const less = view(full.size - 1);
  assert.deepEqual(less, { ...full, size: less.size, told: [0, 5, 4, 3, 2] });
  let room = less.size;
  const orders = [];
  for (let next = less; next.told.length; next = view(--room))
    orders.push(next.told.join(""));
  assert.deepEqual([...new Set(orders)], ["05432", "0543", "054", "05", "5"]);
  // Then older conversations, then names. The match goes last.
  for (; ; room--) {
    const { recent, projects, candidates } = view(room);
    if (projects < 6) assert.deepEqual(recent, [5]);
    if (candidates.length) continue;
    assert.deepEqual([recent, projects], [[5], 0]);
    break;
  }
});

test("a small window keeps the descriptions without another summary request", async (t) => {
  const f = consoleFixture(t, ({ kind }) => ({
    text: kind === "summary" ? "Earlier talk" : "ok",
  }));
  const fast = f.cfg.models!.fast!;
  assert.equal(fast.contextWindow, 16384);
  for (let i = 0; i < 6; i++) {
    const s = create(f.db, "Topic " + i, "/usr/p" + i);
    run(f.db, s, {
      status: "completed",
      ended: 1,
      conclusion: "结论" + "说明".repeat(70) + i,
    });
    routed(f, s, "Look at it");
  }
  // Fill the history until the hints would just cause a summary.
  const next = () =>
    new Router(f.db, f.db.get("exchanges", f.stage.accept("Go on").exchangeId));
  const wanted = estimate(next().hints()) - 100;
  f.db.db.exec("DELETE FROM exchanges WHERE body LIKE '%Go on%'");
  for (;;) {
    const rows = f.stage.history.snapshot(
      { seq: Infinity } as Exchange,
      f.db.all("exchanges"),
      f.stage.history.current(),
    );
    const left =
      fast.threshold -
      overhead(fast) -
      rows.reduce((n, r) => n + estimate(r.line) + 1, 0);
    if (left < wanted + 60) break;
    const { exchangeId } = f.stage.accept(
      "x".repeat(Math.max(1, Math.min(600, 3 * (left - wanted - 60)))),
    );
    f.stage.save(f.db.get<Exchange>("exchanges", exchangeId), {
      kind: "direct",
      answer: "Fine.",
    });
  }
  await f.ask("Go on");
  assert.deepEqual(
    f.requests.map((r) => r.kind),
    ["turn"],
  );
  const view = hints(f.requests[0]);
  assert.equal(view.recent.length, 6);
  const told = view.recent.filter((c) => c.last).length;
  assert(told > 0 && told < 6, String(told));
  assert(view.recent[0].last);
  assert.deepEqual(view.projects?.length, 6);
  // With no space left at all the most useful lines still get a share.
  const share = hints(next().hints([], 12000, -500)).recent;
  assert.equal(share.length, 6);
  assert(share[0].last && share[1].last && !share[5].last);
});

test("an age is coarse", () => {
  const now = Date.now();
  assert.deepEqual(
    [-5, 0, 59, 60, 23 * 60 + 59, 24 * 60, 40 * 24 * 60].map((n) =>
      age(now - n * minute, now),
    ),
    ["0m", "0m", "59m", "1h", "23h", "1d", "40d"],
  );
});

test("hidden conversations and their projects leave the hints", async (t) => {
  const f = consoleFixture(t, () => ({ text: "ok" }));
  const kept = create(f.db, "Kept", "/usr/kept");
  const gone = create(f.db, "Quartz oscillator", "/usr/gone");
  run(f.db, gone, {
    status: "completed",
    ended: 1,
    conclusion: "Oscillator is stable",
  });
  for (const s of [kept, gone]) routed(f, s, "Look at it");
  for (const change of [{ detached: true }, { removing: "delete" }]) {
    f.db.put("subjects", { ...gone, ...change });
    await f.ask("Is the quartz oscillator stable?");
    const view = hints(f.requests.at(-1)!);
    assert.deepEqual(view.projects, ["kept"]);
    assert.doesNotMatch(
      f.requests.at(-1)!.history.split("\n").at(-1)!,
      /scillator|gone/,
    );
    assert.equal(view.focus, kept.id);
  }
});
