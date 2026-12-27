import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { setImmediate as settle } from "node:timers/promises";
import { freeAddress } from "./client-fixture.ts";
import { call, consoleFixture, project } from "./console-fixture.ts";
import type { Subject } from "../src/core/db.ts";
import type { Inference } from "../src/contracts/model.ts";

const { home } = await import("../src/core/config.ts");
const { finish } = await import("../src/modules/sessions/index.ts");
const { application } = await import("../src/server/http.ts");
const { startWeb } = await import("../src/server/web.ts");
const { validTitle } = await import("../src/core/title.ts");
const { readTitle } = await import("../src/modules/mainstage/titles.ts");
const { prompt } = await import("../src/modules/models/native/protocol.ts");

function subject(title = "Provisional"): Subject {
  return {
    id: crypto.randomUUID(),
    title,
    adapter: "claude",
    turns: 0,
    cwd: project,
    key: project,
    resume: true,
    session: crypto.randomUUID(),
  };
}

type Fixture = ReturnType<typeof consoleFixture>;
const uuid = () => crypto.randomUUID();
const rename = (f: Fixture, id: string, body: object) =>
  f.dispatcher.action(`/v1/subjects/${id}/rename`, { ...body });
const topics = (f: Fixture, since: number) =>
  f.db.events(since).map((event) => event.topic);

test("a title is read from plain text or from a JSON object", () => {
  assert.equal(readTitle(" Plain title\n"), "Plain title");
  for (const extra of [{}, { icon: "radio" }, { icon: "<svg/>", color: 1 }])
    assert.equal(
      readTitle(JSON.stringify({ title: "地图优化", ...extra })),
      "地图优化",
    );
  for (const title of [
    null,
    {},
    123,
    "",
    "a".repeat(81),
    "multi\nline",
    "token=unused-example-123456789",
    "\u202ehidden",
  ])
    assert.throws(() => readTitle(JSON.stringify({ title })));
  for (const input of [
    "{",
    "{}",
    '{"title":"cut',
    "{".repeat(1100),
    "line\nbreak",
  ])
    assert.throws(() => readTitle(input));
});

test("provisional titles cannot leak credentials or add lines to a confirmation", async (t) => {
  const f = consoleFixture(t, ({ text }, exchangeId) =>
    call("dispatch_to_subject", {
      exchangeId,
      newTopic: {
        title: text.startsWith("Start")
          ? "Review\npassword=sample\u202E end"
          : "\u202E",
        cwd: project,
      },
    }),
  );
  const first = await f.ask("Start in " + project);
  assert.equal(f.db.subject(first.subject!).title, "Review password=*** end");
  const empty = await f.ask("Open " + project);
  assert.equal(f.db.subject(empty.subject!).title, "New conversation");
});

test("automatic naming samples the requests and the result without blocking dispatch or repeating", async (t) => {
  const gate = Promise.withResolvers<Inference>();
  const f = consoleFixture(t, (request, exchangeId) => {
    if (request.kind === "title") return gate.promise;
    if (request.text === "General question") return { text: "Direct reply" };
    return call("dispatch_to_subject", {
      exchangeId,
      newTopic: { title: "Provisional", cwd: project },
    });
  });
  const first = await f.ask(
    "Inspect " + project + " API_TOKEN=test-secret " + "r".repeat(800),
  );
  const s = f.db.subject(first.subject!);
  assert.equal(s.naming, "awaiting");
  const run = f.db.run(first.run!);
  finish(f.db, run, "failed", "failed run");
  f.stage.tick();
  assert.equal(f.requests.length, 1);
  const child = { ...run, id: "child", parent: run.id };
  finish(f.db, child, "completed", "child result");
  f.stage.tick();
  assert.equal(f.requests.length, 1);
  const second = f.db.enqueue(s, "New task", true);
  const r = f.db.run(second.runId);
  finish(f.db, r, "completed", "Visible result " + "b".repeat(800));
  // Settlement can store an earlier reply after the final report.
  f.db.entry(s.id, { role: "Architect", at: 1 }, "Late reply", r.id);
  f.stage.tick();
  f.stage.tick();
  assert.equal((await f.ask("General question")).kind, "direct");
  const titles = f.requests.filter((req) => req.kind === "title");
  assert.equal(titles.length, 1);
  const [title] = titles;
  assert.deepEqual(title.tools, []);
  assert.equal(title.history, "");
  assert(title.text.length < 1050);
  assert.match(title.text, /Inspect/);
  assert.match(title.text, /Visible result/);
  assert.doesNotMatch(
    title.text,
    /test-secret|failed run|child result|General question|Late reply/,
  );
  assert.match(prompt(title).system, /title as a direct answer/);
  assert.equal(f.db.subject(s.id).naming, "running");
  const nextSession = crypto.randomUUID();
  f.db.put("subjects", { ...f.db.subject(s.id), session: nextSession });
  gate.resolve({ text: "Parser analysis" });
  await settle();
  const updated = f.db.subject(s.id);
  assert.equal(updated.title, "Parser analysis");
  assert.equal(updated.session, nextSession);
  assert.equal(updated.naming, "generated");
  assert.equal(
    f.db.snapshot().entries.find((e) => e.subject === "main" && e.run === r.id)!
      .role,
    updated.title,
  );
  f.restart();
  const next = f.db.enqueue(updated, "More");
  finish(f.db, f.db.run(next.runId), "completed", "Later report");
  f.stage.tick();
  assert.equal(f.requests.filter((r) => r.kind === "title").length, 1);
});

test("explicit title changes win over late automatic and requested suggestions", async (t) => {
  const gates = [
    Promise.withResolvers<Inference>(),
    Promise.withResolvers<Inference>(),
  ];
  const s = subject();
  s.naming = "ready";
  let n = 0;
  const f = consoleFixture(t, (request, exchangeId) => {
    if (request.kind === "title")
      return gates[n++]?.promise ?? { text: "New label" };
    const title = request.text.split(" to ")[1];
    return call("manage_subject", {
      exchangeId,
      subjectId: s.id,
      operation: title ? "rename" : "regenerate",
      title,
    });
  });
  f.db.create(s);
  f.db.entry(s.id, "You", "Title sample");
  f.stage.tick();
  await settle();
  assert.equal(n, 1);
  const regeneration = f.stage.accept("Regenerate the title for " + s.title);
  f.stage.tick();
  await settle();
  assert.equal(n, 2);
  const manual = await f.ask("Rename " + s.title + " to My work");
  assert.equal(manual.kind, "managed", manual.answer);
  assert.equal(manual.subject, s.id);
  gates[0].resolve({ text: "Automatic" });
  gates[1].resolve({ text: "Requested" });
  assert.equal((await f.done(regeneration.exchangeId)).kind, "failed");
  await settle();
  assert.equal(f.db.subject(s.id).title, "My work");
  assert.equal(f.db.subject(s.id).naming, "manual");
  f.restart();
  const accepted = await f.ask("Regenerate this title");
  assert.equal(accepted.kind, "managed", accepted.answer);
  assert.equal(f.db.subject(s.id).title, "New label");
  assert.equal(f.db.subject(s.id).session, s.session);
  assert.equal(
    f.db.snapshot().entries.filter((e) => e.subject === s.id).length,
    1,
  );
  assert.deepEqual(f.db.snapshot().runs, []);
});

test("ambiguous titles require the selected identity even if the model offers one", async (t) => {
  const a = subject("Shared"),
    b = subject("Shared");
  const f = consoleFixture(t, (req, exchangeId) =>
    call("manage_subject", {
      exchangeId,
      subjectId: req.text.includes("unknown") ? "unknown" : a.id,
      operation: "rename",
      title: "Notes",
    }),
  );
  f.db.create(a);
  f.db.create(b);
  const q = await f.ask("Rename Shared to Notes");
  assert.equal(q.kind, "choose", q.answer);
  const item = f.db.snapshot().inbox[0];
  assert.equal(item.form?.choices.length, 2);
  assert.throws(() => f.answer(item, { decision: "approve" }), /Select/);
  const receipt = f.answer(item, { choices: [1] });
  const selected = await f.done(receipt.exchangeId!);
  assert.equal(selected.subject, b.id);
  assert.equal(f.db.subject(a.id).title, "Shared");
  assert.equal(f.db.subject(b.id).title, "Notes");
  assert.equal(f.requests.length, 1);
  assert.equal((await f.ask("Rename " + a.id + " to Notes")).subject, a.id);
  assert.equal(
    (await f.ask("Rename an unknown subject to Notes")).kind,
    "failed",
  );
  assert.equal((await f.ask("Rename this to a different name")).kind, "failed");
});

test("a failed or interrupted automatic title never starts a retry or a historical backfill", async (t) => {
  const f = consoleFixture(t, async (r) => {
    if (r.text.includes("Busy")) return new Promise<never>(() => {});
    if (r.text.includes("Invalid")) return call("subject_list", {});
    throw Error("Unavailable");
  });
  const historical = subject();
  f.db.create(historical);
  f.db.entry(historical.id, "You", "Old conversation");
  f.stage.tick();
  assert.equal(f.requests.length, 0);
  for (const goal of ["Invalid", "Unavailable", "Busy"]) {
    const s = subject();
    s.naming = "ready";
    f.db.create(s);
    f.db.entry(s.id, "You", goal);
    f.stage.tick();
    await settle();
    if (goal === "Busy") {
      assert.equal(f.db.subject(s.id).naming, "running");
      f.restart();
      await settle();
    }
    assert.equal(f.db.subject(s.id).naming, "failed");
    assert.equal(f.db.subject(s.id).title, s.title);
    f.stage.tick();
  }
  assert.equal(f.requests.length, 3);
  assert(f.requests.at(-1)!.signal.aborted);
  const empty = subject();
  f.db.create({ ...empty, naming: "ready" });
  f.stage.tick();
  await settle();
  assert.equal(f.db.subject(empty.id).naming, "failed");
  f.cfg.models!.fast!.contextWindow = 100;
  f.db.put("subjects", { ...historical, naming: "ready" });
  f.stage.tick();
  await settle();
  assert.equal(f.db.subject(historical.id).naming, "failed");
  assert.equal(f.requests.length, 3);
  for (const bad of [
    "",
    " title",
    "a".repeat(81),
    "two\nlines",
    "password=sample",
    "a\u202Eb",
  ])
    assert(!validTitle(bad));
});

test("rename and regenerate require an eligible target, a bounded choice list and valid fields", async (t) => {
  const f = consoleFixture(t, (req, exchangeId) =>
    call("manage_subject", {
      exchangeId,
      operation: req.text.includes("extra") ? "regenerate" : "rename",
      title: "Label",
    }),
  );
  assert.equal((await f.ask("Rename to Label")).kind, "status");
  for (let i = 0; i < 13; i++) f.db.create(subject());
  assert.match((await f.ask("Rename to Label")).answer!, /Narrow/);
  assert.match((await f.ask("Regenerate extra Label")).answer!, /exact/);
  const other = subject("Release");
  other.cwd = project + "/other";
  f.db.create(other);
  assert.equal(
    (await f.ask("Rename /unknown/project to Label")).kind,
    "failed",
  );
  assert.equal(
    (await f.ask("Rename Release in " + project + " to Label")).kind,
    "failed",
  );
  assert.equal(
    (await f.ask("Rename " + other.cwd + " to Label")).subject,
    other.id,
  );
});

test("an explicit home-relative directory scopes a title change without touching the checkout", async (t) => {
  const { homedir } = await import("node:os");
  const f = consoleFixture(t, (_, exchangeId) =>
    call("manage_subject", {
      exchangeId,
      operation: "rename",
      title: "Client",
    }),
  );
  const s = { ...subject(), cwd: homedir() + "/project" };
  f.db.create(s);
  f.db.create(subject());
  assert.equal(
    (await f.ask("Rename the subject in ~/project to Client")).subject,
    s.id,
  );
  assert.equal(f.db.subject(s.id).title, "Client");
});

// The terminal's local connection and a signed-in browser.
async function transports(t: TestContext, f: Fixture) {
  const local = createServer(application(f.dispatcher, true));
  local.listen(0, "127.0.0.1");
  await once(local, "listening");
  const listen = await freeAddress();
  const web = await startWeb(f.dispatcher, listen);
  t.after(() => {
    web.close();
    local.close();
    local.closeAllConnections();
  });
  const browser = "http://" + listen;
  const token = readFileSync(join(home, "web.token"), "utf8").trim();
  const post =
    (origin: string, headers = {}) =>
    async (id: string, body: object, extra = {}) => {
      const response = await fetch(`${origin}/v1/subjects/${id}/rename`, {
        method: "POST",
        headers: { ...headers, ...extra },
        body: JSON.stringify(body),
      });
      const text = await response.text();
      return { status: response.status, body: text && JSON.parse(text) };
    };
  const { port } = local.address() as AddressInfo;
  const headers = {
    authorization: "Bearer " + token,
    origin: browser,
    "content-type": "application/json",
  };
  return {
    local: post("http://127.0.0.1:" + port),
    browser: post(browser, headers),
    async snapshot() {
      const response = await fetch(browser + "/v1/snapshot", { headers });
      return ((await response.json()) as any).state;
    },
  };
}

test("a client names a conversation once for each request, over both connections", async (t) => {
  const f = consoleFixture(t, () => assert.fail("no inference"));
  const s = { ...subject(), naming: "generated" as const };
  const other = subject("Other");
  f.db.create(s);
  f.db.create(other);
  const http = await transports(t, f);
  assert(f.db.snapshot().features.subjects.includes("rename"));
  assert((await http.snapshot()).features.subjects.includes("rename"));

  const start = f.db.seq();
  const command = { requestId: uuid(), title: "  Parser  notes 解析 " };
  const [first, retry] = await Promise.all([
    http.browser(s.id, command),
    http.browser(s.id, command),
  ]);
  const receipt = { subjectId: s.id, throughSeq: start + 1 };
  assert.deepEqual(first, { status: 202, body: receipt });
  assert.deepEqual(retry, first);
  assert.deepEqual(topics(f, start), ["subject.renamed"]);
  const named = f.db.subject(s.id);
  const { titleRevision } = named;
  assert.match(titleRevision!, /^[\w-]{36}$/);
  assert.deepEqual(named, {
    ...s,
    title: "Parser  notes 解析",
    naming: "manual",
    titleRevision,
  });
  assert.equal((await http.snapshot()).subjects[0].title, named.title);

  const second = { requestId: uuid(), title: "Compiler" };
  assert.equal((await http.local(s.id, second)).status, 202);
  assert.equal(f.db.subject(s.id).title, "Compiler");
  assert.notEqual(f.db.subject(s.id).titleRevision, titleRevision);
  // A late repetition reports what it did then and changes nothing now.
  assert.deepEqual(await http.local(s.id, command), first);
  assert.equal(f.db.subject(s.id).title, "Compiler");
  const reused = await http.local(s.id, { ...command, title: "Another" });
  assert.equal(reused.status, 409);
  assert.match(reused.body.error, /conflict/);
  assert.equal(topics(f, start).length, 2);

  const back = { requestId: uuid(), automatic: true };
  const returned = await http.browser(s.id, back);
  assert.equal(returned.status, 202);
  assert.deepEqual(await http.local(s.id, back), returned);
  assert.equal(f.db.subject(s.id).naming, "awaiting");
  assert.equal(f.db.subject(s.id).title, "Compiler");
  assert.equal(returned.body.throughSeq, f.db.seq());
  assert.deepEqual(topics(f, start).slice(2), ["subject.configured"]);
  assert.deepEqual(f.db.subject(other.id), other);
  assert.equal(
    (await http.browser(s.id, second, { authorization: "" })).status,
    401,
  );
  assert.equal(
    (await http.browser(s.id, second, { origin: "http://elsewhere" })).status,
    403,
  );
});

test("a client cannot give an invalid name or name what is not in the list", async (t) => {
  const f = consoleFixture(t, () => assert.fail("no inference"));
  const s = subject();
  f.db.create(s);
  const http = await transports(t, f);
  const start = f.db.seq();
  const refuse = async (id: string, body: object, error: RegExp) => {
    for (const post of [http.local, http.browser]) {
      const answer = await post(id, { requestId: uuid(), ...body });
      assert.equal(answer.status, 409, JSON.stringify(body));
      assert.match(answer.body.error, error);
    }
  };
  for (const title of [
    "",
    " \n\t ",
    "a".repeat(81),
    "two\nlines",
    "bell\u0007",
    "hidden\u202Eorder",
    "password=example-123456789",
  ])
    await refuse(s.id, { title }, /1 to 80 characters/);
  for (const body of [
    {},
    { title: null },
    { title: 5 },
    { title: ["Notes"] },
    { automatic: false },
    { automatic: "true" },
    { title: "Notes", automatic: true },
    { title: "Notes", automatic: false },
    { title: "Notes", text: "extra" },
    { automatic: true, delegation: "off" },
  ])
    await refuse(s.id, body, /either a "title" or "automatic"/);
  assert.deepEqual(f.db.subject(s.id), s);

  const both = [{ title: "Notes" }, { automatic: true }];
  for (const body of both) {
    await refuse(uuid(), body, /Unknown conversation/);
    await refuse("main", body, /Unknown conversation/);
  }
  for (const [state, error] of [
    [{ removing: "request" }, /deletion is in progress/],
    [{ detached: true }, /Restore it first/],
    [
      { detached: true, archived: { at: 1, reason: "user" } },
      /is archived. Restore it first/,
    ],
  ] as const) {
    f.db.put("subjects", { ...s, ...state });
    for (const body of both) await refuse(s.id, body, error);
    assert.deepEqual(f.db.subject(s.id), { ...s, ...state });
  }
  f.db.put("subjects", s);
  assert.equal(f.db.seq(), start);
  const { stamp } = f.dispatcher.deletions.preview(s.id);
  f.db.tx(f.dispatcher.deletions.prepare(s.id, { stamp }));
  for (const body of both) await refuse(s.id, body, /is deleted/);

  // The longest name fits, and what only looks like a secret is no reason.
  const longest = subject();
  f.db.create(longest);
  for (const title of ["b".repeat(80), "Rotate the password form"]) {
    rename(f, longest.id, { title });
    assert.equal(f.db.subject(longest.id).title, title);
  }
});

test("a name from a client wins over a running request until it is given back", async (t) => {
  const gates = [0, 1].map(() => Promise.withResolvers<Inference>());
  let n = 0;
  const f = consoleFixture(t, () => gates[n++].promise);
  const s: Subject = { ...subject(), naming: "ready" };
  f.db.create(s);
  f.db.entry(s.id, "You", "Inspect the parser");
  f.db.entry(s.id, "Architect", "The parser is fine");
  f.stage.tick();
  await settle();
  assert.equal(f.db.subject(s.id).naming, "running");
  // It is on its way, so asking for it again costs nothing.
  const start = f.db.seq();
  rename(f, s.id, { automatic: true });
  assert.equal(f.db.subject(s.id).naming, "running");
  assert.equal(f.db.seq(), start);

  rename(f, s.id, { title: "Mine" });
  rename(f, s.id, { automatic: true });
  assert.equal(f.db.subject(s.id).naming, "ready");
  assert.equal(f.db.subject(s.id).title, "Mine");
  f.stage.tick();
  assert.equal(n, 1);
  gates[0].resolve({ text: "Too late" });
  await settle();
  assert.equal(f.db.subject(s.id).title, "Mine");
  assert.equal(f.db.subject(s.id).naming, "ready");
  f.stage.tick();
  await settle();
  assert.equal(n, 2);
  gates[1].resolve({ text: "Parser review" });
  await settle();
  assert.equal(f.db.subject(s.id).title, "Parser review");
  assert.equal(f.db.subject(s.id).naming, "generated");

  // Without an answer there is nothing to name yet.
  const fresh = { ...subject("Draft"), naming: "manual" as const };
  f.db.create(fresh);
  const { runId } = f.db.enqueue(fresh, "Start");
  rename(f, fresh.id, { automatic: true });
  assert.equal(f.db.subject(fresh.id).naming, "awaiting");
  finish(f.db, f.db.run(runId), "completed", "Started");
  assert.equal(f.db.subject(fresh.id).naming, "ready");
});

test("a new name comes from the latest messages and not from the first one", async (t) => {
  const s: Subject = { ...subject("Mine"), naming: "manual" };
  const f = consoleFixture(t, (request, exchangeId) =>
    request.kind === "title"
      ? { text: "Deploy checks" }
      : call("manage_subject", {
          exchangeId,
          subjectId: s.id,
          operation: "regenerate",
        }),
  );
  f.db.create(s);
  const areas = ["parser", "docs", "cache", "deploy"];
  for (let n = 0; n < 12; n++) {
    const area = `${areas[Math.floor(n / 3)]} step ${n}`;
    const { runId } = f.db.enqueue(f.db.subject(s.id), "Change " + area);
    finish(f.db, f.db.run(runId), "completed", "Finished " + area);
  }
  f.stage.tick();
  assert.equal(f.requests.length, 0);

  rename(f, s.id, { automatic: true });
  f.stage.tick();
  await settle();
  const [request] = f.requests;
  assert.equal(request.kind, "title");
  assert.deepEqual(JSON.parse(request.text), {
    requests: [9, 10, 11].map((n) => "Change deploy step " + n),
    result: "Finished deploy step 11",
  });
  // The name that the user gave up is no hint for the next one.
  assert.doesNotMatch(request.text + request.system, /Mine|current title/i);
  assert.equal(f.db.subject(s.id).title, "Deploy checks");

  // The console asks in the same way.
  assert.equal((await f.ask("Regenerate Deploy checks")).kind, "managed");
  const again = f.requests.filter((r) => r.kind === "title");
  assert.equal(again.length, 2);
  assert.equal(again[1].text, request.text);
  assert.equal(again[1].system, request.system);
});

test("several requests share the room that a single one has", async (t) => {
  const f = consoleFixture(t, () => ({ text: "Long requests" }));
  for (const [count, room] of [
    [1, 480],
    [2, 240],
    [3, 160],
    [4, 160],
  ]) {
    const s: Subject = { ...subject(), naming: "ready" };
    f.db.create(s);
    for (let n = 0; n < count; n++)
      f.db.entry(s.id, "You", String(n).repeat(900));
    f.db.entry(s.id, "Architect", "r".repeat(900));
    f.stage.tick();
    await settle();
    const { requests, result } = JSON.parse(f.requests.at(-1)!.text);
    const last = Array.from({ length: count }, (_, n) => String(n)).slice(-3);
    assert.deepEqual(
      requests,
      last.map((n) => n.repeat(room) + " [excerpt]"),
    );
    assert.equal(result, "r".repeat(480) + " [excerpt]");
  }
});
