// Where new work from the console goes: a project by its name or General.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { inChinese } from "./client-language.ts";
import { call, consoleFixture, project } from "./console-fixture.ts";
import type { Exchange, Store, Subject } from "../src/core/db.ts";
import type { ModelRequest } from "../src/contracts/model.ts";
import type { ModelService } from "../src/modules/models/index.ts";
// @ts-expect-error Shared modules run directly without a compilation step.
import { choice, spoken } from "../client/archive.js";

const { infer, overhead } =
  await import("../src/modules/mainstage/inference.ts");
const { generalDirectory } = await import("../src/core/general.ts");
const root = dirname(project);
const general = generalDirectory({});
const hints = (input: ModelRequest) =>
  JSON.parse(input.history.split("\n").at(-1)!);

function folder(t: TestContext, name: string) {
  const path = join(root, name);
  mkdirSync(path, { recursive: true });
  t.after(() =>
    rmSync(join(root, name.split("/")[0]), { recursive: true, force: true }),
  );
  return path;
}
function create(
  db: Store,
  title: string,
  cwd: string,
  fields: Partial<Subject> = {},
  at = Date.now(),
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
    ...fields,
  };
  db.create(s);
  db.entry(s.id, { role: "You", at }, "Start " + title);
  return s;
}
type Place = {
  cwd?: string;
  project?: string;
  general?: boolean;
  sameProjectAs?: string;
};
const start = (exchangeId: string, place: Place, more: object = {}) =>
  call("dispatch_to_subject", {
    exchangeId,
    newTopic: { title: "New matter", ...place },
    ...more,
  });

test("a new matter starts in a known project by its name", async (t) => {
  const harbor = folder(t, "harbor");
  const f = consoleFixture(t, (_req, id) => start(id, { project: "Harbor" }));
  const old = create(f.db, "Upload limit", harbor);
  create(f.db, "Pairing", folder(t, "lumen"));
  const text = "Check whether the input/output format of harbor is consistent";
  const x = await f.ask(text);
  assert.equal(x.kind, "dispatch", x.answer);
  assert.notEqual(x.subject, old.id);
  const s = f.db.subject(x.subject!);
  assert.equal(s.cwd, harbor);
  assert.equal(s.title, "New matter");
  assert(!s.general);
  assert.equal(f.db.run(x.run!).text, text);
  assert.equal(f.requests.length, 1);
  assert.deepEqual(hints(f.requests[0]).projects.toSorted(), [
    "harbor",
    "lumen",
  ]);
  assert(!JSON.stringify(f.requests).includes(root));
});

test("work without a project starts in a folder of its own in General", async (t) => {
  let place: Place = { general: true };
  const f = consoleFixture(t, (_req, id) => start(id, place));
  create(f.db, "Pairing", folder(t, "lumen"));
  const texts = [
    "ssh 到 byte-01 看下 cpu/内存 是不是太慢",
    "Find out why the disk of byte-01 is full",
  ];
  const seen = new Set<string>();
  for (const text of texts) {
    const x = await f.ask(text);
    assert.equal(x.kind, "dispatch", x.answer);
    const s = f.db.subject(x.subject!);
    assert.equal(s.general, true);
    assert.equal(dirname(s.cwd), general);
    assert.equal(f.db.run(x.run!).text, text);
    seen.add(s.cwd);
  }
  // A separate task beside a conversation of General never shares its folder.
  const first = f.db.all<Subject>("subjects").find((s) => s.general)!;
  place = { sameProjectAs: first.id };
  const x = await f.ask("Do the same for the other machine separately");
  assert.equal(x.kind, "dispatch", x.answer);
  const s = f.db.subject(x.subject!);
  assert.equal(s.general, true);
  assert.equal(dirname(s.cwd), general);
  assert(!seen.has(s.cwd));
  assert.equal(f.requests.length, 3);
  const [view] = f.requests.slice(-1).map(hints);
  assert(
    [...view.candidates, ...view.recent].every(
      (c: any) => c.general === true && !("project" in c),
    ),
  );
  assert.deepEqual(view.projects, ["lumen"]);
  for (const cwd of seen)
    assert(!JSON.stringify(f.requests).includes(basename(cwd)));
});

test("the General directory itself is General, also before its first use", async (t) => {
  const f = consoleFixture(t, (_req, id) => start(id, { cwd: general }));
  rmSync(general, { recursive: true, force: true });
  const text = "Install the tool. Work in " + general;
  const x = await f.ask(text);
  assert.equal(x.kind, "dispatch", x.answer);
  const s = f.db.subject(x.subject!);
  assert.equal(s.general, true);
  assert.equal(dirname(s.cwd), general);
  assert.equal(f.db.run(x.run!).text, text);
});

test("a path that only occurs in the message does not contradict the place", async (t) => {
  const harbor = folder(t, "harbor");
  let place: Place = { project: "harbor" };
  const log = "/usr/share/app/server.log";
  const f = consoleFixture(t, (req, id) =>
    start(id, place, {
      pathReferences: req.text.includes(log) ? [log] : undefined,
    }),
  );
  create(f.db, "Upload limit", harbor);
  for (const [text, chosen, cwd] of [
    ["Why does harbor fail? See " + log, { project: "harbor" }, harbor],
    ["Start over in " + harbor, { project: "harbor" }, harbor],
    ["Why does this service write " + log + "?", { general: true }, undefined],
    ["Look at " + harbor, { general: false, cwd: harbor }, harbor],
  ] as const) {
    place = chosen;
    const x = await f.ask(text);
    assert.equal(x.kind, "dispatch", x.answer);
    const s = f.db.subject(x.subject!);
    if (cwd) assert.equal(s.cwd, cwd);
    else assert.equal(s.general, true);
    assert.equal(f.db.run(x.run!).text, text);
  }
});

test("a model cannot select a place that it was not offered or that contradicts the message", async (t) => {
  const harbor = folder(t, "harbor");
  let place: Place = {};
  let more: object = {};
  const f = consoleFixture(t, (_req, id) => start(id, place, more));
  const old = create(f.db, "Upload limit", harbor);
  for (const parent of ["a", "b"])
    create(f.db, "Copy " + parent, folder(t, parent + "/same/demo"));
  const gone = folder(t, "gone");
  create(f.db, "Older work", gone);
  rmSync(gone, { recursive: true });
  const hidden = create(f.db, "Hidden", folder(t, "secret"));
  f.db.put("subjects", { ...hidden, detached: true });
  const none = "Fix the upload";
  for (const [name, text, chosen, extra] of [
    ["unknown name", none, { project: "harbour" }],
    ["hidden project", none, { project: "secret" }],
    ["directory as a name", none, { project: harbor }],
    ["empty choice", none, {}],
    ["one of two with the same name", none, { project: "same/demo" }],
    ["missing directory", none, { project: "gone" }],
    ["invented directory", none, { cwd: harbor }],
    ["home without a question", "Work at home", { cwd: "~" }],
    ["two places", none, { project: "harbor", general: true }],
    [
      "a name and its neighbor",
      none,
      { project: "harbor", sameProjectAs: old.id },
    ],
    [
      "General and its neighbor",
      none,
      { general: true, sameProjectAs: old.id },
    ],
    [
      "a directory and a name",
      "In " + harbor,
      { cwd: harbor, project: "harbor" },
    ],
    ["a directory and General", "In " + harbor, { cwd: harbor, general: true }],
    ["a directory outside", "In " + harbor, { general: true }, { cwd: harbor }],
    ["another path", "Fix it in /usr/share", { project: "harbor" }],
    ["a path with General", "Fix it in " + harbor, { general: true }],
    [
      "a project as a reference",
      "Fix it in " + harbor,
      { general: true },
      { pathReferences: [harbor] },
    ],
  ] as [string, string, Place, object?][]) {
    place = chosen;
    more = extra ?? {};
    const x = await f.ask(text);
    assert.equal(x.clarify, "project", name + " · " + x.answer);
    if (name.startsWith("missing"))
      assert.match(x.answer!, /^The directory of gone is missing/);
    assert(!x.answer!.includes(root), name);
  }
  assert.equal(f.db.active().length, 0);
  assert.equal(f.db.all("subjects").length, 5);
});

test("a name beyond the listed projects needs a conversation that shows it", async (t) => {
  const f = consoleFixture(t, (_req, id) => start(id, { project: "p00" }));
  const far = folder(t, "p00");
  create(f.db, "Quartz oscillator", far, {}, Date.now() - 60000);
  for (let i = 1; i <= 12; i++)
    create(f.db, "Topic " + i, folder(t, "p" + String(i).padStart(2, "0")));
  const unknown = await f.ask("Plan the next steps");
  assert(!hints(f.requests[0]).projects.includes("p00"));
  assert.equal(unknown.clarify, "project", unknown.answer);
  const x = await f.ask("Compare the quartz oscillator with a new one");
  assert.equal(x.kind, "dispatch", x.answer);
  assert.equal(f.db.subject(x.subject!).cwd, far);
});

test("a project that moves before the dispatch is refused", async (t) => {
  const harbor = folder(t, "harbor");
  const other = folder(t, "elsewhere");
  const f = consoleFixture(t, (_req, id) => start(id, { project: "harbor" }));
  create(f.db, "Upload limit", harbor);
  const { exchangeId } = f.stage.accept("Fix the upload");
  const x = f.db.get<Exchange>("exchanges", exchangeId);
  f.db.put("exchanges", { ...x, status: "running" });
  const plan = await f.stage.branch(x);
  assert.equal(plan.cwd, harbor);
  renameSync(harbor, join(root, "moved"));
  t.after(() => rmSync(join(root, "moved"), { recursive: true, force: true }));
  symlinkSync(other, harbor);
  assert.throws(() => f.stage.merge(exchangeId, plan), /directory changed/);
  assert.equal(f.db.active().length, 0);
});

const task = "Add a check to the build";
const asks = (exchangeId: string) =>
  call("clarify_target", { exchangeId, field: "project" });
// Folders in a home directory of their own, the last one used last.
function known(
  t: TestContext,
  f: ReturnType<typeof consoleFixture>,
  names: string[],
) {
  const home = process.env.HOME;
  process.env.HOME = folder(t, "home");
  t.after(() => {
    if (home === undefined) delete process.env.HOME;
    else process.env.HOME = home;
  });
  return names.map((name, i) =>
    create(
      f.db,
      "Topic " + name,
      folder(t, "home/" + name),
      {},
      Date.now() - (names.length - i) * 60000,
    ),
  );
}

test("the question for a place offers fitting projects and General and takes one tap", async (t) => {
  const f = consoleFixture(t, (_req, id) => asks(id));
  known(t, f, [
    "quartz",
    "a/same/demo",
    "b/same/demo",
    "my notes",
    "harbor",
    "gone",
  ]);
  rmSync(join(root, "home/gone"), { recursive: true });
  const text = "Add a check for the quartz build";
  const expected = [
    ["~/quartz", "home/quartz"],
    ["~/harbor", "home/harbor"],
    ["~/my notes", "home/my notes"],
    ["~/b/same/demo", "home/b/same/demo"],
    ["General"],
  ];
  for (const [i, [label, path]] of expected.entries()) {
    const calls = f.requests.length;
    const asked = await f.ask(text);
    assert.equal(asked.kind, "clarify");
    assert.equal(asked.clarify, "project");
    assert.match(asked.answer!, /General for work without project files/);
    assert(!asked.answer!.includes("~/quartz"));
    const [item] = f.db.snapshot().inbox;
    if (!i)
      assert.deepEqual(item.form, {
        choices: expected.map(([label]) => label),
        custom: true,
      });
    const choices = [item.form!.choices.indexOf(label)];
    const x = await f.done(f.answer(item, { choices }).exchangeId!);
    assert.equal(x.kind, "dispatch", x.answer);
    const s = f.db.subject(x.subject!);
    if (path) assert.equal(s.cwd, join(root, path));
    else assert.equal(dirname(s.cwd), general);
    assert.equal(!!s.general, !path);
    assert.equal(s.title, text);
    assert.equal(f.db.run(x.run!).text, text);
    assert.deepEqual(x.sources, [asked.id]);
    assert.equal(f.requests.length, calls + 1);
    assert.equal(f.db.snapshot().inbox.length, 0);
    assert.throws(() => f.answer(item, { choices: [4] }));
    // The next question must find the same order again.
    f.db.put("subjects", { ...s, detached: true });
  }
  assert(!JSON.stringify(f.requests).includes(root));
});

test("one saved request starts only one conversation", async (t) => {
  const f = consoleFixture(t, (_req, id) => asks(id));
  const { id } = await f.ask(task);
  // Neither answer names the question, so nothing else tells them apart.
  const [first, second] = ["One", "Two"].map((text) => {
    const { exchangeId } = f.stage.accept(text);
    const x = f.db.get<Exchange>("exchanges", exchangeId);
    f.db.put("exchanges", { ...x, status: "running" });
    return exchangeId;
  });
  const plan = () =>
    ({ kind: "dispatch", general: true, title: "X", sources: [id] }) as const;
  f.stage.merge(first, { ...plan(), sources: [id] });
  assert.throws(
    () => f.stage.merge(second, { ...plan(), sources: [id] }),
    /already accepted/,
  );
  assert.equal(f.db.active().length, 1);
});

test("without a known project the question still offers General", async (t) => {
  const f = consoleFixture(t, (_req, id) => asks(id));
  await f.ask(task);
  const [item] = f.db.snapshot().inbox;
  assert.deepEqual(item.form, { choices: ["General"], custom: true });
  // The clients translate these fixed texts. Change them there as well, with
  // the case in tests/fixtures/archive.json.
  assert.match(
    inChinese(() => spoken(item.text)),
    /哪个项目/u,
  );
  assert.equal(
    inChinese(() => choice(item.text, "General")),
    "通用",
  );
});

test("a choice whose directory changed asks again and sends nothing", async (t) => {
  const f = consoleFixture(t, (_req, id) => asks(id));
  known(t, f, ["harbor"]);
  await f.ask(task);
  const [item] = f.db.snapshot().inbox;
  assert.equal(item.form!.choices[0], "~/harbor");
  const harbor = join(root, "home/harbor");
  rmSync(harbor, { recursive: true });
  const x = await f.done(f.answer(item, { choices: [0] }).exchangeId!);
  assert.equal(x.clarify, "project", x.answer);
  assert.match(x.answer!, /Cannot use directory ~\/harbor/);
  assert.equal(f.db.active().length, 0);
  const [again] = f.db.snapshot().inbox;
  assert.deepEqual(again.form!.choices, ["General"]);
  // The conversations of the project may be gone while its choice is open.
  mkdirSync(harbor);
  await f.ask("Start over");
  const [next] = f.db.snapshot().inbox.slice(-1);
  assert.equal(next.form!.choices[0], "~/harbor");
  for (const s of f.db.all<Subject>("subjects"))
    f.db.put("subjects", { ...s, detached: true });
  const late = await f.done(f.answer(next, { choices: [0] }).exchangeId!);
  assert.equal(late.kind, "dispatch", late.answer);
  assert.equal(f.db.subject(late.subject!).cwd, harbor);
});

for (const addressed of [true, false])
  test(`names and words answer ${addressed ? "the question in the inbox" : "an open question in the console"}`, async (t) => {
    let place: Place = {};
    const f = consoleFixture(t, ({ text, history }, id) => {
      if (text === task) return asks(id);
      const { clarification } = JSON.parse(history.split("\n").at(-1)!);
      return start(id, place, {
        replyTo: clarification.id,
        directoryAnswer: true,
      });
    });
    known(t, f, ["harbor", "my notes"]);
    const reply = async (text: string) => {
      if (!f.db.snapshot().inbox.length) await f.ask(task);
      const [item] = f.db.snapshot().inbox;
      return addressed
        ? f.done(f.answer(item, { text }).exchangeId!)
        : f.ask(text);
    };
    const harbor = join(root, "home/harbor");
    for (const [text, chosen, cwd, sent] of [
      ["Harbor", { project: "harbor" }, harbor, task],
      ["my notes", { project: "my notes" }, join(root, "home/my notes"), task],
      ["general", { general: true }, undefined, task],
      ["放到 harbor 里", { project: "harbor" }, harbor],
      ["不需要项目文件", { general: true }, undefined],
    ] as [string, Place, string?, string?][]) {
      place = chosen;
      const x = await reply(text);
      assert.equal(x.kind, "dispatch", x.answer);
      const s = f.db.subject(x.subject!);
      if (cwd) assert.equal(s.cwd, cwd);
      else assert.equal(s.general, true);
      assert.equal(f.db.run(x.run!).text, sent ?? task + "\n" + text);
      assert.equal(f.db.snapshot().inbox.length, 0);
    }
    const done = f.db.active().length;
    for (const [text, chosen] of [
      ["In the usual place", { project: "harbor" }],
      ["Is harbor the right one?", { project: "harbor" }],
      ["harbor or /usr/share", { project: "harbor" }],
      ["No project, but look at /usr/share", { general: true }],
      ["Does it need a project?", { general: true }],
      ["Wherever it was", { cwd: harbor }],
      ["In harbor", { project: "harbor", general: true }],
    ] as [string, Place][]) {
      place = chosen;
      const x = await reply(text);
      assert.equal(x.clarify, "project", text + " · " + x.answer);
      assert(f.db.snapshot().inbox.at(-1)!.form!.choices.includes("General"));
    }
    assert.equal(f.db.active().length, done);
  });

test("a bare name that a model does not link to the open question is corrected once", async (t) => {
  let linked = true;
  const f = consoleFixture(t, ({ text, system, history }, id) => {
    if (text === task) return asks(id);
    if (!system.includes("Correct the invalid"))
      return call("dispatch_to_subject", { exchangeId: id, subjectId: s.id });
    const { clarification } = JSON.parse(history.split("\n").at(-1)!);
    return linked
      ? start(
          id,
          { project: "harbor" },
          { replyTo: clarification.id, directoryAnswer: true },
        )
      : asks(id);
  });
  const [s] = known(t, f, ["harbor"]);
  await f.ask(task);
  const x = await f.ask("harbor");
  assert.equal(x.kind, "dispatch", x.answer);
  assert.notEqual(x.subject, s.id);
  assert.equal(f.db.run(x.run!).text, task);
  linked = false;
  const { id } = await f.ask(task);
  const again = await f.ask("harbor");
  assert.equal(again.clarify, "project");
  assert.deepEqual(again.sources, [id]);
  assert.equal(f.db.active().length, 1);
});

test("a question that belongs to a conversation offers no other place", async (t) => {
  const f = consoleFixture(t, ({ text }, id) =>
    call("dispatch_to_subject", {
      exchangeId: id,
      subjectId: s.id,
      cwd: "/usr/share",
      directoryAnswer: text.startsWith("Use"),
    }),
  );
  const [s] = known(t, f, ["harbor", "lumen"]);
  f.stage.save(
    f.db.get<Exchange>("exchanges", f.stage.accept("Look at it").exchangeId),
    { kind: "dispatch", subject: s.id },
  );
  const asked = await f.ask("Compare it with /usr/share and /usr/lib");
  assert.equal(asked.subject, s.id);
  const [item] = f.db.snapshot().inbox;
  assert.deepEqual(item.form, { choices: [s.cwd], custom: true });
  const x = await f.done(f.answer(item, { text: "Use the other" }).exchangeId!);
  assert.equal(x.clarify, "project", x.answer);
  assert.equal(x.subject, s.id);
  assert.match(x.answer!, /Give one directory/);
  assert(!f.db.snapshot().inbox[0].form);
  // Naming another place does not move the request.
  const [next] = f.db.snapshot().inbox;
  const y = await f.done(f.answer(next, { text: "General" }).exchangeId!);
  assert.equal(y.clarify, "project", y.answer);
  assert.equal(f.db.active().length, 0);
});

test("an open question of the previous version still takes a typed directory", async (t) => {
  const f = consoleFixture(t, (_req, id) => asks(id));
  const [s] = known(t, f, ["harbor"]);
  const { id } = await f.ask(task);
  const [item] = f.db.snapshot().inbox;
  // It had neither choices nor a word about them.
  const older = "Which project should receive this request? Give one directory";
  const { form, ...notice } = f.db.get<any>("inbox", item.id);
  f.db.db
    .prepare("UPDATE inbox SET body=? WHERE id=?")
    .run(JSON.stringify({ ...notice, text: older }), item.id);
  const x = f.db.get<Exchange>("exchanges", id);
  f.db.put("exchanges", { ...x, answer: older });
  f.restart();
  const [open] = f.db.snapshot().inbox;
  assert(!open.form);
  const other = folder(t, "home/other");
  const y = await f.done(f.answer(open, { text: "~/other" }).exchangeId!);
  assert.equal(y.kind, "dispatch", y.answer);
  assert.equal(f.db.subject(y.subject!).cwd, other);
  assert.equal(f.db.run(y.run!).text, task + "\n~/other");
  assert.notEqual(y.subject, s.id);
  assert.equal(f.requests.length, 1);
});

test("the tools and the prompt describe the order of decisions in a small window", async () => {
  const fast = { provider: "openai-compatible" } as Parameters<
    typeof overhead
  >[0];
  // A window of 16,384 tokens keeps most of its space for the history.
  assert(overhead(fast) <= 3695, String(overhead(fast)));
  assert(overhead(fast, true) <= 4065, String(overhead(fast, true)));
  const requests: Parameters<ModelService["infer"]>[1][] = [];
  await infer(
    {
      infer: async (_settings, request) => {
        requests.push(request);
        return { model: "fixture", text: "ok" };
      },
    },
    fast,
    "Hello",
    "turn-id",
  );
  const [{ system, tools }] = requests;
  let at = 0;
  for (const rule of [
    /1\. The user names a conversation, project or directory/,
    /2\. The message continues, corrects, approves or asks/,
    /3\. A new matter needs files or results of a known project/,
    /4\. Hands-on work needs no project's files/,
    /5\. Knowledge, wording or a translation/,
    /6\. .*Never ask only because no directory was given/,
  ]) {
    const next = system.search(rule);
    assert(next > at, String(rule));
    at = next;
  }
  const { parameters } = tools!.find((t) => t.name === "dispatch_to_subject")!;
  assert.deepEqual(
    Object.keys((parameters as any).properties.newTopic.properties),
    ["title", "cwd", "sameProjectAs", "project", "general"],
  );
});
