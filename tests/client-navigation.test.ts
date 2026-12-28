import { after, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error Shared modules run directly without a compilation step.
import * as web from "../client/navigation.js";
// @ts-expect-error Shared modules run directly without a compilation step.
import { date, language, translations } from "../client/text.js";

translations(JSON.parse(readFileSync("ui/zh-CN.json", "utf8")));
after(() => language("en"));

function snapshot(change: object = {}): any {
  return {
    quotaEnabled: true,
    features: { subjects: ["configure"] },
    subjects: ["one", "two", "three"].map((id) => ({
      id,
      title: "Project " + id,
      cwd: "/work/" + id,
      adapter: "claude",
    })),
    runs: [],
    inbox: [],
    entries: [],
    ...change,
  };
}
const run = (id: string, change: object = {}): any => ({
  id: "run-" + id,
  subject: id,
  status: "running",
  attempt: "a",
  ...change,
});
const notice = (id: string, change: object = {}): any => ({
  id: "note-" + id,
  subject: id,
  kind: "unread",
  text: "Done",
  ...change,
});
const current = (groups: any[]) =>
  groups.flatMap((g) =>
    g.rows.filter((r: any) => r.current).map((r: any) => r.key),
  );
const counters = ([inbox]: any[]) =>
  inbox.counts.map((c: any) => [c.key, c.count, c.opens]);

test("the drawer shows each project with what its conversations do", () => {
  const state = snapshot({
    runs: [
      run("one", { activity: { current: "Reading the parser" } }),
      run("two", { status: "waiting_quota" }),
    ],
    inbox: [notice("one"), notice("two", { muted: true })],
  });
  Object.assign(state.subjects[0], {
    key: "/work/shop",
    last: { at: 5, text: "The **check** passed" },
  });
  Object.assign(state.subjects[2], { key: "/work/shop", last: { at: 9 } });
  const groups = web.sidebar(state, "chat", "three");
  assert.deepEqual(
    groups.map((g: any) => [
      g.key,
      g.kind,
      g.label,
      g.count,
      g.rows.map((r: any) => r.key),
    ]),
    [
      ["inbox", "inbox", "Inbox", "1", ["notice-note-one"]],
      ["/work/shop", "project", "shop", "2", ["subject-one", "subject-three"]],
      ["/work/two", "project", "two", "1", ["subject-two"]],
    ],
  );
  const [, shop, two] = groups;
  const [one, three] = shop.rows;
  assert.deepEqual(
    [shop.hint, shop.current, shop.mark.key],
    ["/work/shop", true, "unread"],
  );
  assert.deepEqual([two.current, two.mark], [false, undefined]);
  assert.deepEqual(one.status, { label: "Running", waiting: false });
  assert.equal(one.at, 5);
  assert.deepEqual(
    [three.text, three.at, three.status],
    [undefined, 9, undefined],
  );
  // Why it waits stands in the row, not only in its label.
  assert.equal(two.rows[0].text, "Waiting for quota");
  assert.deepEqual(two.rows[0].status, {
    label: "Waiting for quota",
    waiting: true,
  });
  assert.equal(
    web.described(two.rows[0], "2h"),
    "Project two · Waiting for quota · Can delegate · 2h ago · /work/two",
  );
  assert.deepEqual(counters(groups), [
    ["needs", "0", false],
    ["unread", "1", true],
    ["running", "1", true],
  ]);
  const quiet = web.sidebar(snapshot({ subjects: [] }), "inbox", "main");
  assert.deepEqual(
    quiet.map((g: any) => [g.key, g.label, g.count, g.empty]),
    [
      ["inbox", "Inbox", "0", undefined],
      ["", "", "0", "No conversations yet"],
    ],
  );
  assert.deepEqual(counters(quiet), [
    ["needs", "0", false],
    ["unread", "0", false],
    ["running", "0", false],
  ]);
  // A client that waits for its quota has not stopped, but it does not work.
  const [, retry] = web.sidebar(
    snapshot({
      runs: [run("one", { nativeQuotaRetryAt: Date.now() + 60000 })],
    }),
    "chat",
    "main",
  );
  assert.equal(retry.rows[0].status.waiting, true);
  assert.match(retry.rows[0].text, /^Client retry at /);
});

test("the second line says what matters most now", () => {
  const last = { at: 1, text: "The **check** passed" };
  const line = (change: object, subject: object = { last }) => {
    const state = snapshot(change);
    Object.assign(state.subjects[0], subject);
    return web.sidebar(state, "chat", "main")[1].rows[0].text;
  };
  const working = { runs: [run("one")] };
  const asks = notice("one", { needs: true, questionId: "q", text: "Which?" });
  assert.equal(line({}), "The check passed");
  assert.equal(line(working), "Running");
  assert.equal(line({ ...working, inbox: [asks] }), "Which?");
  // The user ignores the question, so it is not what matters.
  assert.equal(line({ inbox: [{ ...asks, muted: true }] }), "The check passed");
  // A new message counts less than what its turn came to.
  assert.equal(line({ inbox: [notice("one")] }), "The check passed");
  assert.equal(line({ inbox: [notice("one")] }, {}), "Done");
  assert.equal(line({}, {}), undefined);
});

test("a folded project hides its rows and tells what is among them", () => {
  const state = snapshot({ runs: [run("three")] });
  for (const s of state.subjects) s.key = "/work/shop";
  const shown = (inbox: object[], folded = ["/work/shop"]) => {
    const groups = web.sidebar({ ...state, inbox }, "chat", "main");
    return web.withInbox(groups, "needs", folded);
  };
  const asks = notice("two", { needs: true, questionId: "q" });
  const [inbox, shop] = shown([notice("one"), asks]);
  assert.deepEqual([shop.folded, shop.data, shop.count], [true, [], "3"]);
  assert.deepEqual(shop.mark, { key: "question", label: "Needs you" });
  // Its decision stays within reach.
  assert.deepEqual(
    inbox.data.map((r: any) => r.key),
    ["peek-notice-note-two"],
  );
  const mark = (inbox: object[]) => shown(inbox)[1].mark.key;
  assert.equal(mark([notice("one")]), "unread");
  assert.equal(mark([]), "running");
  assert.equal(mark([notice("one", { needs: true })]), "alert");
  const [, open] = shown([], []);
  assert.deepEqual([open.folded, open.data.length], [false, 3]);
});

test("the headings where a conversation can begin offer one", () => {
  const starts = (projects?: string[]) => {
    const state = snapshot({ features: { projects } });
    state.subjects[0].general = true;
    delete state.subjects[1].cwd;
    return web
      .sidebar(state, "chat", "main")
      .filter((group: any) => group.starts)
      .map((group: any) => group.key);
  };
  const project = snapshot().subjects[2].cwd;
  assert.deepEqual(starts(["general"]), [project, "general"]);
  // An older daemon has no General, and nobody knows a missing directory.
  assert.deepEqual(starts(), [project]);
});

test("one row at most is current, and never outside the chat", () => {
  const state = snapshot({
    runs: [run("one")],
    inbox: [notice("one"), notice("two"), notice("main")],
  });
  const at = (page: string, id: string) =>
    current(web.sidebar(state, page, id));
  assert.deepEqual(at("chat", "one"), ["subject-one"]);
  assert.deepEqual(at("chat", "two"), ["subject-two"]);
  assert.deepEqual(at("chat", "three"), ["subject-three"]);
  assert.deepEqual(at("chat", "main"), []);
  assert.deepEqual(at("inbox", "one"), []);
  const links = (page: string, id: string, state = snapshot()) =>
    web.links(state, page, id).map((l: any) => [l.key, l.current]);
  assert.deepEqual(links("chat", "main"), [
    ["main", true],
    ["usage", false],
    ["settings", false],
  ]);
  assert.deepEqual(
    links("settings", "main", snapshot({ quotaEnabled: false })),
    [
      ["main", false],
      ["settings", true],
    ],
  );
});

test("a project keeps its place and a separate shortcut as its inbox changes", () => {
  const request = notice("one", { needs: true, questionId: "Q", id: "first" });
  const state = snapshot({
    inbox: [
      notice("one"),
      request,
      notice("two"),
      notice("gone", { muted: true }),
    ],
    runs: [run("one", { status: "waiting" })],
  });
  const [inbox, one, two, three] = web.sidebar(state, "chat", "one");
  assert.deepEqual(
    inbox.counts.map((c: any) => [c.key, c.count]),
    [
      ["needs", "1"],
      ["unread", "2"],
      ["running", "0"],
    ],
  );
  assert.deepEqual(one.rows[0].open, { id: "one" });
  assert.equal(one.rows[0].shortcut.question, request);
  assert.deepEqual(
    [two, three].map(({ rows: [r] }) => [r.open.id, r.shortcut?.key]),
    [
      ["two", "notice-note-two"],
      ["three", undefined],
    ],
  );
  state.inbox = [notice("one")];
  const [newInbox, same] = web.sidebar(state, "chat", "one");
  assert.equal(same.rows[0].key, one.rows[0].key);
  assert.equal(same.rows[0].shortcut.key, "notice-note-one");
  assert.equal(newInbox.counts[0].count, "0");
});

test("console decisions, further replies and removed projects have a direct inbox target", () => {
  const state = snapshot({
    inbox: [
      notice("one"),
      notice("gone"),
      notice("main", { needs: true }),
      notice("one", { id: "second" }),
    ],
  });
  const groups = web.sidebar(state, "chat", "main");
  const ids = (expanded?: string) =>
    web.withInbox(groups, expanded)[0].data.map((row: any) => row.key);
  assert.deepEqual(ids(), [
    "notice-note-main",
    "notice-note-gone",
    "notice-second",
  ]);
  assert.deepEqual(ids("unread"), [
    "notice-note-main",
    "peek-notice-note-one",
    "notice-note-gone",
    "notice-second",
  ]);
  assert.deepEqual(ids("needs"), ids());
  assert.deepEqual(counters(groups), [
    ["needs", "1", true],
    ["unread", "3", true],
    ["running", "0", false],
  ]);
});
test("equal titles are told apart where they meet", () => {
  const state = snapshot({ inbox: [notice("one"), notice("two")] });
  state.subjects[2].title = "Project one";
  const apart = () =>
    web
      .sidebar(state, "chat", "main")
      .map((g: any) => g.rows.map((r: any) => r.apart));
  // The heading says enough in the list. An item of the inbox has none.
  assert.deepEqual(apart(), [
    ["one", undefined],
    [undefined],
    [undefined],
    [undefined],
  ]);
  state.subjects[2].cwd = "/work/one";
  assert.deepEqual(apart(), [
    ["one", undefined],
    ["one", "three"],
    [undefined],
  ]);
  assert.match(
    web.described(web.sidebar(state, "chat", "main")[1].rows[1]),
    /^Project one · three · /,
  );
});

test("a notice opens its question or visits its entry", () => {
  const row = (change: object) =>
    web.sidebar(snapshot({ inbox: [notice("one", change)] }), "chat", "main")[0]
      .rows[0];
  const unread = row({ text: " All\n done " });
  assert.equal(
    web.described(unread),
    "Unread · Project one · All done · /work/one",
  );
  assert.equal(unread.question, undefined);
  assert.deepEqual(unread.open, { id: "one", entry: "note-one", visit: true });
  assert.deepEqual(unread.notice, { mark: "unread", label: "Unread" });
  assert.equal(unread.text, "All done");
  const asked = { needs: true, questionId: "q" };
  assert.match(web.described(row(asked)), /^Needs you · Project one · /);
  assert.equal(row(asked).notice.mark, "question");
  assert.equal(row(asked).question.questionId, "q");
  // A decision that needs more than an answer opens the conversation.
  assert.equal(row({ ...asked, requiresResolution: true }).question, undefined);
  const bare = row({ needs: true, text: undefined });
  assert.deepEqual(bare.notice, { mark: "alert", label: "Needs you" });
  assert.equal(bare.text, "Needs you");
  assert.equal(web.described(bare), "Needs you · Project one · /work/one");
  const [idle] = web.sidebar(snapshot(), "chat", "main").at(-1).rows;
  assert.deepEqual(idle.open, { id: "three" });
  const [gone] = web.sidebar(
    snapshot({ subjects: [], inbox: [notice("old")] }),
    "chat",
    "main",
  )[0].rows;
  assert.deepEqual([gone.title, gone.hint], ["Subject", undefined]);
});

test("a pressed question opens only while the same one waits", () => {
  const asked = notice("one", { needs: true, questionId: "q" });
  const pending = (change: object) =>
    web.pending(snapshot({ inbox: [{ ...asked, ...change }] }), asked);
  assert.equal(pending({ text: "Reworded" }).text, "Reworded");
  for (const change of [
    { questionId: "q2" },
    { muted: true },
    { requiresResolution: true },
    { subject: "two" },
    { id: "other" },
  ])
    assert.equal(pending(change), undefined);
});

test("the panel, its button and the window count the same things", (t) => {
  const question = { kind: "question", needs: true, questionId: "q" };
  const shown = (state: any, page = "chat", id = "one") => {
    const { count } = web.sidebar(state, page, id)[0];
    const { label, badge } = web.panelButton(state);
    const { title, waits } = web.windowTitle(state, page, id);
    return [count, label, badge, title, waits];
  };
  const quiet = [
    "0",
    "Projects",
    undefined,
    "Project one · Aeolus",
    false,
  ] as const;
  assert.deepEqual(shown(snapshot()), quiet);
  // What the user ignores is in no number. Neither is work, nor a reminder
  // that a turn has been quiet.
  assert.deepEqual(
    shown(
      snapshot({
        runs: [run("one", { status: "waiting" }), run("two")],
        inbox: [
          notice("one", { ...question, muted: true }),
          notice("two", { muted: true }),
        ],
      }),
    ),
    quiet,
  );
  const unread = snapshot({ inbox: [notice("one"), notice("two")] });
  assert.deepEqual(shown(unread), [
    "2",
    "Projects, 2 unread",
    { text: "2", urgent: false },
    "(2) Project one · Aeolus",
    true,
  ]);
  assert.equal(web.windowTitle(unread, "chat", "main").title, "(2) Aeolus");
  assert.equal(
    web.windowTitle(unread, "inbox", "one").title,
    "(2) Inbox · Aeolus",
  );
  const both = snapshot({
    // The same turn waits and has a question. That is one thing to do.
    runs: [run("one", { status: "waiting" })],
    inbox: [notice("two"), notice("one", question)],
  });
  const count = { text: "2", urgent: true };
  assert.deepEqual(shown(both).slice(0, 3), [
    "2",
    "Projects, 1 needs you, 1 unread",
    count,
  ]);
  // Inside a project the way back counts the same.
  assert.deepEqual(web.panelButton(both, true), {
    label: "Back, 1 needs you, 1 unread",
    badge: count,
  });
  const many = (needs: number, unread: number) =>
    snapshot({
      inbox: Array.from({ length: needs + unread }, (_, i) =>
        notice("main", { id: "n" + i, ...(i < needs && question) }),
      ),
    });
  assert.equal(shown(many(99, 0))[3], "(99) Project one · Aeolus");
  assert.deepEqual(shown(many(2, 118)), [
    "120",
    "Projects, 2 need you, 118 unread",
    { text: "99+", urgent: true },
    "(99+) Project one · Aeolus",
    true,
  ]);
  t.after(() => language("en"));
  language("zh-CN");
  assert.deepEqual(shown(both).slice(0, 3), [
    "2",
    "项目，1 项待处理，1 条未读",
    count,
  ]);
});

test("the header and the menu describe the open conversation", () => {
  const state = snapshot();
  assert.deepEqual(web.header(state, "chat", "two"), {
    title: "Project two",
    crumb: "two",
    peers: undefined,
    hint: "/work/two",
    configurable: true,
    working: false,
    turn: undefined,
  });
  state.subjects[1].workspacePeers = 2;
  assert.equal(
    web.header(state, "chat", "two").peers,
    "Other active sessions 2",
  );
  // The mark on the activity button. The console shows the work of all.
  const busy = snapshot({ runs: [run("one")] });
  const working = (page: string, id: string) =>
    web.header(busy, page, id).working;
  assert.deepEqual(
    ["one", "two", "main"].map((id) => working("chat", id)),
    [true, false, true],
  );
  assert.equal(working("inbox", "one"), false);
  // Beside its name a project shows its own turn, and the console none.
  const turn = (state: any, id: string) => web.header(state, "chat", id).turn;
  assert.deepEqual(turn(busy, "one"), { mark: "running", label: "Running" });
  assert.equal(turn(busy, "two"), undefined);
  assert.equal(turn(busy, "main"), undefined);
  const waits = snapshot({ runs: [run("one", { status: "waiting" })] });
  assert.equal(turn(waits, "one").mark, "waiting");
  for (const [page, id, title] of [
    ["chat", "main", "Console"],
    ["inbox", "two", "Inbox"],
    ["settings", "two", "Settings"],
  ])
    assert.deepEqual(web.header(state, page, id), {
      title,
      crumb: undefined,
      peers: undefined,
      hint: title,
      configurable: false,
      working: false,
      turn: undefined,
    });
  const keys = (state: any, page: string, id: string) =>
    web.menu(state, page, id).map((g: any) => g.rows.map((r: any) => r.key));
  const general = ["new", "search", "inbox", "history", "settings"];
  const without = (key: string) => general.filter((k) => k !== key);
  assert.deepEqual(keys(state, "chat", "main"), [general]);
  // Only the console has turns to fold, and an older daemon sends none.
  const turns = snapshot({ timeline: [{ entries: [] }] });
  assert.deepEqual(keys(turns, "chat", "main"), [["fold", "unfold"], general]);
  assert.deepEqual(keys(turns, "inbox", "main"), [without("inbox")]);
  assert.equal(keys(turns, "chat", "two")[0].includes("fold"), false);
  // A page does not lead to itself.
  assert.deepEqual(keys(state, "inbox", "two"), [without("inbox")]);
  assert.deepEqual(keys(state, "settings", "two"), [without("settings")]);
  assert.deepEqual(keys(state, "chat", "two"), [
    ["configure", "rotate", "history"],
    without("history"),
  ]);
  const { title, detail, hint } = web.menu(state, "chat", "two")[0];
  assert.deepEqual(
    [title, detail, hint],
    ["Project two", "two · Claude", "/work/two · Claude"],
  );
  assert.equal(web.menu(state, "chat", "main")[0].title, undefined);
  // What destroys the conversation stands apart at the very end.
  const newer = snapshot({ features: { subjects: ["configure", "delete"] } });
  assert.deepEqual(keys(newer, "chat", "two"), [
    ["configure", "rotate", "history"],
    without("history"),
    ["delete"],
  ]);
  assert.deepEqual(web.menu(newer, "chat", "two").at(-1).rows, [
    {
      key: "delete",
      label: "Delete conversation",
      icon: "trash",
      danger: true,
    },
  ]);
  for (const [page, id] of [
    ["chat", "main"],
    ["chat", "gone"],
    ["inbox", "two"],
  ])
    assert.equal(keys(newer, page, id).flat().includes("delete"), false);
  const older = snapshot({ features: undefined });
  assert.deepEqual(keys(older, "chat", "two")[0], ["rotate", "history"]);
  assert.equal(web.header(older, "chat", "two").configurable, false);
  assert.equal(web.configurable(older, "two"), false);
  assert.equal(web.configurable(state, "gone"), false);
  const rotate = web
    .menu(state, "chat", "two")[0]
    .rows.find((r: any) => r.request);
  assert.deepEqual(rotate.request, {
    path: "subjects/two/rotate",
    body: {},
    confirm: "Rotate this session at the next idle point?",
  });
  assert.deepEqual(
    web.facts(state, "two").rows.map((r: any) => r.text),
    ["/work/two", "Claude", "Default model"],
  );
});

test("conversation settings follow the level chosen for their current architect", () => {
  const state = snapshot({
    profiles: [
      { adapter: "claude", effort: "medium" },
      { adapter: "codex", effort: "low" },
    ],
  });
  const level = () =>
    web.facts(state, "one").rows.find((r: any) => r.key === "reasoning")?.text;
  assert.equal(level(), "medium");
  const [one] = state.subjects;
  one.effortPreference = { adapter: "claude", level: "high" };
  assert.equal(level(), "high");
  one.adapter = "codex";
  assert.equal(level(), "low");
  state.profiles = [];
  assert.equal(level(), undefined);
});

test("history holds one conversation or everything, the latest first", () => {
  const state = snapshot({
    runs: [
      run("one"),
      run("two"),
      run("one", { id: "late", member: { name: "docs" } }),
    ],
  });
  const keys = (id?: string) => web.history(state, id).map((r: any) => r.key);
  assert.deepEqual(keys("one"), ["late", "run-one"]);
  assert.deepEqual(keys(), ["late", "run-two", "run-one"]);
  const latest = web.history(state, undefined, 2);
  assert.deepEqual(
    latest.map((r: any) => [r.key, r.title]),
    [
      ["late", "Project one · docs"],
      ["run-two", "Project two"],
    ],
  );
});

test("history filters before paging and groups the matches by local date", () => {
  const at = new Date(2026, 3, 2, 8, 5).getTime();
  const prior = new Date(2026, 3, 1, 17, 0).getTime();
  const state = snapshot({
    runs: [
      run("one", { id: "yesterday", text: "Check calendar", ended: prior }),
      run("missing", { id: "old", started: NaN }),
      run("main", { id: "undated" }),
      run("two", { id: "early", started: at, executor: "atlas" }),
      run("one", { id: "late", started: at + 60000, architect: "claude" }),
    ],
  });
  const find = (q: string, limit = 20, id?: string) =>
    web.history(state, id, limit, q, at);
  const rows = find("");
  assert.deepEqual(
    rows.map((r: any) => [r.day, r.time]),
    [
      ["Today", "08:06"],
      ["", "08:05"],
      ["Date unknown", ""],
      ["", ""],
      ["Yesterday", "17:00"],
    ],
  );
  assert.equal(find(" CalENdar ", 1)[0].key, "yesterday");
  assert.equal(find("PROJECT TWO")[0].day, "Today");
  assert.equal(find("atlas")[0].key, "early");
  assert.equal(find("Claude")[0].key, "late");
  assert.equal(find("project one").length, 2);
  assert.deepEqual(find("calendar", 20, "two"), []);
  assert.deepEqual(find("no match"), []);
});

test("a card names its client, its clock and what the attempt does", () => {
  const now = 1000000;
  const card = (change: object, page = "chat", id = "one") =>
    web.cards(
      snapshot({ runs: [run("one", { started: 1000, ...change })] }),
      page,
      id,
      now,
    )[0];
  const plain = card({});
  assert.deepEqual(
    [plain.title, plain.label, plain.caption, plain.text],
    ["Project one", "Project one · Running", "Claude", "Running"],
  );
  assert.deepEqual([plain.since, plain.elapsed], [1000, undefined]);
  assert(card({}, "chat", "main"));
  assert.equal(card({}, "chat", "two"), undefined);
  for (const page of ["inbox", "settings", "usage"]) {
    assert.equal(card({}, page, "two").title, "Project one");
  }
  assert.equal(card({ started: undefined }).since, undefined);
  // A corrected command has a clock of its own, which stops at its answer.
  const interruptTimeline = {
    attempt: "a",
    segments: [{ id: "fix", started: 5000 }],
    answeredAt: 7000,
  };
  const answered = card({ interruptTimeline });
  assert.deepEqual([answered.since, answered.elapsed], [undefined, 2000]);

  assert.equal(card({ cancel: true }).text, "Cancelling");
  assert.equal(
    card({ inputClosed: true, architect: "codex" }).caption,
    "Input closed · Codex",
  );
  const activity = { current: { label: "Reading" }, backgroundCommands: 2 };
  assert.equal(
    card({ activity: { current: { label: "Reading" } } }).text,
    "Reading",
  );
  // The card draws the emphasis of an update. A row repeats its words.
  const latest = { at: 2000, kind: "progress", text: "**Next**: tests" };
  const updated = card({ activity: { latest } });
  assert.equal(updated.text, "Progress · Next: tests");
  assert.deepEqual(updated.nodes, [
    "Progress · ",
    { type: "strong", children: ["Next"] },
    ": tests",
  ]);
  assert.match(card({ activity }).text, / · Background commands 2$/);
  const wait = { attempt: "a", reason: "CI run", deadline: 90000 };
  assert.equal(
    card({ activity, externalWait: wait }).text,
    "CI run · " + date(90000, true),
  );
  // The wait of a replaced attempt no longer counts.
  assert.match(
    card({ activity, externalWait: { ...wait, attempt: "old" } }).text,
    /Background commands/,
  );
});

test("what waits follows what works and says why, but is not counted", () => {
  const state = snapshot({
    runs: [
      run("one"),
      run("two", { status: "waiting_quota" }),
      run("one", { id: "next", status: "queued", blockedReason: "session" }),
      run("three", { status: "queued", blockedBy: ["run-one"] }),
      run("three", { id: "done", status: "completed" }),
      run("one", { id: "job", status: "queued", parent: "run-one" }),
    ],
  });
  const list = (id: string) =>
    web
      .cards(state, "chat", id)
      .map(({ key, waiting, text }: any) => [key, waiting, text]);
  assert.deepEqual(list("main"), [
    ["run-one", false, "Running"],
    ["run-three", true, "Waiting for workspace · Project one"],
    ["next", true, "Waiting for session"],
    ["run-two", true, "Waiting for quota"],
  ]);
  assert.deepEqual(list("two"), [["run-two", true, "Waiting for quota"]]);
  // The mark in the header is about work.
  assert.equal(web.header(state, "chat", "two").working, false);
  assert.equal(web.sidebar(state, "chat", "main")[1].count, "1");
});

test("card lines avoid repeating names and expire with their captions", () => {
  const now = 1000000,
    at = now - 20000;
  const child = (slot: number, change: object) => ({
    slot,
    status: "running",
    step: "read",
    ...change,
  });
  const state = snapshot({
    runs: [
      run("one", {
        group: { jobs: ["j", "k"] },
        activity: {
          subagents: {
            items: [
              child(1, {
                title: "Tests",
                tokens: 12008,
                progress: { text: "Tests · retry", at },
              }),
              child(2, {
                summary: { text: "Comparing results", at: at - 1000 },
              }),
              child(3, { title: "Docs", status: "completed", tokens: -1 }),
              child(4, { status: "unknown", previousSession: true }),
            ],
          },
        },
      }),
      {
        ...run("one"),
        id: "j",
        parent: "run-one",
        member: { name: "writer" },
        executor: "Neon",
      },
      {
        ...run("one"),
        id: "k",
        parent: "run-one",
        status: "queued",
        category: "checks",
      },
    ],
  });
  const view = (time = now) => web.cards(state, "chat", "one", time)[0];
  const { children, workers, earlier, until } = view();
  assert.equal(children.label, "Subagents 3");
  assert.deepEqual(
    children.rows.map((r: any) => [r.title, r.text, r.tail, r.running]),
    [
      ["Tests", "retry", "12,008", true],
      ["Subagent #2", "Comparing results", "—", true],
      ["Docs", "Completed", "—", false],
    ],
  );
  assert.equal(
    children.rows[1].label,
    "Subagent #2 · Comparing results · — tokens",
  );
  assert.equal(earlier, "Previous session · 1 unfinished");
  // The earliest caption decides when to draw the card again.
  assert.equal(until, at - 1000 + 120000);
  assert.equal(view(until).children.rows[1].text, "Reading");
  assert.equal(view(until).until, at + 120000);
  assert.equal(view(until + 1000).until, undefined);
  assert.equal(view(until + 1000).children.rows[0].text, "Reading");
  assert.equal(workers.label, "Workers 2");
  assert.deepEqual(
    workers.rows.map((r: any) => [r.key, r.title, r.text, r.tail, r.running]),
    [
      ["j", "writer", "Running", "Neon", true],
      ["k", "checks", "Queued", "", false],
    ],
  );
  assert.equal(workers.rows[0].run.id, "j");
  assert.equal(children.rows[0].run.id, "run-one");
});
