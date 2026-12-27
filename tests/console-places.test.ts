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
import { call, consoleFixture, project } from "./console-fixture.ts";
import type { Exchange, Store, Subject } from "../src/core/db.ts";
import type { ModelRequest } from "../src/contracts/model.ts";
import type { ModelService } from "../src/modules/models/index.ts";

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
