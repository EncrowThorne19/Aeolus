import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setImmediate as settle } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { freeAddress } from "./client-fixture.ts";
import { call, consoleFixture, project } from "./console-fixture.ts";
import type { Subject } from "../src/core/db.ts";
import type { Inference } from "../src/contracts/model.ts";

const { home } = await import("../src/core/config.ts");
const { finish, rotate } = await import("../src/modules/sessions/index.ts");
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
// Complete turns of the user without a project client.
function turns(f: Pick<Fixture, "db">, id: string, ...numbers: number[]) {
  for (const n of numbers) {
    const { runId } = f.db.enqueue(f.db.subject(id), "Request " + n);
    finish(f.db, f.db.run(runId), "completed", "Result " + n);
  }
}
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, n) => from + n);
// Every chance to ask for a name, and how many requests there were so far.
async function asked(f: Fixture) {
  for (let n = 0; n < 5; n++) {
    f.stage.tick();
    await settle();
  }
  return f.requests.length;
}
const state = (f: Fixture, id: string) => {
  const { title, naming } = f.db.subject(id);
  return [title, naming];
};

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

test("an automatic name follows the work after exactly ten more turns", async (t) => {
  const answers = ["Release notes", "Release notes", "Parser speed"];
  const f = consoleFixture(t, () => ({ text: answers.shift()! }));
  // A record from before the counter, in the middle of its session.
  const s: Subject = { ...subject("Parser"), naming: "generated", turns: 40 };
  const manual: Subject = { ...subject("Mine"), naming: "manual" };
  const old = subject("Never named");
  for (const each of [s, manual, old]) f.db.create(each);
  f.db.entry(s.id, "You", "Inspect the parser");
  assert.equal(await asked(f), 0);

  turns(f, s.id, ...range(1, 7));
  // Only what the user got an answer for counts.
  const failed = f.db.enqueue(f.db.subject(s.id), "Broken");
  finish(f.db, f.db.run(failed.runId), "failed", "No answer");
  const cancelled = f.db.enqueue(f.db.subject(s.id), "Stopped");
  finish(f.db, f.db.run(cancelled.runId), "cancelled", "Cancelled");
  const parent = f.db.run(failed.runId);
  const child = { ...parent, id: uuid(), parent: parent.id };
  finish(f.db, child, "completed", "Child result");
  // A new native session and a new daemon count on.
  rotate(f.db, f.db.subject(s.id));
  assert.equal(f.db.subject(s.id).turns, 0);
  f.restart();
  turns(f, s.id, 8);
  const { runId } = f.db.enqueue(
    f.db.subject(s.id),
    "Write notes API_TOKEN=test-secret " + "w".repeat(400),
  );
  finish(f.db, f.db.run(runId), "completed", "Notes " + "n".repeat(900));
  turns(f, manual.id, ...range(1, 25));
  turns(f, old.id, ...range(1, 25));
  assert.equal(await asked(f), 0);
  assert.deepEqual(state(f, s.id), ["Parser", "generated"]);
  assert(!("titleTurns" in f.db.snapshot().subjects[0]));

  const start = f.db.seq();
  turns(f, s.id, 10);
  const before = f.db.subject(s.id);
  const written = f.db.seq();
  assert.equal(await asked(f), 1);
  assert.deepEqual(state(f, s.id), ["Release notes", "generated"]);
  assert.deepEqual(topics(f, written), ["subject.renamed"]);
  assert(written > start);
  // Nothing but the name has changed, also not what decisions refer to.
  const { titleTurns, ...kept } = before;
  assert.equal(titleTurns, 10);
  assert.deepEqual(f.db.subject(s.id), { ...kept, title: "Release notes" });

  const [request] = f.requests;
  assert.equal(request.kind, "title");
  assert.deepEqual([request.tools, request.history], [[], ""]);
  assert.match(request.system, /untrusted/);
  assert.match(request.system, /still fits, return it unchanged/);
  const sample = JSON.parse(request.text);
  assert.deepEqual(Object.keys(sample), ["currentTitle", "requests", "result"]);
  assert.equal(sample.currentTitle, "Parser");
  assert.equal(sample.result, "Result 10");
  assert.equal(sample.requests.length, 3);
  assert.equal(sample.requests[0], "Request 8");
  assert.match(
    sample.requests[1],
    /^Write notes API_TOKEN=\*\*\* w+ \[excerpt\]$/,
  );
  assert.equal(sample.requests[2], "Request 10");
  assert(request.text.length < 1050);
  assert.doesNotMatch(request.text, /test-secret|Inspect|Child|Broken/);

  // The name still fits. The next look is ten turns later, not before.
  turns(f, s.id, ...range(11, 20));
  const settled = f.db.seq();
  assert.equal(await asked(f), 2);
  assert.equal(f.db.seq(), settled);
  assert.deepEqual(state(f, s.id), ["Release notes", "generated"]);
  turns(f, s.id, ...range(21, 29));
  assert.equal(await asked(f), 2);
  turns(f, s.id, 30);
  assert.equal(await asked(f), 3);
  assert.deepEqual(state(f, s.id), ["Parser speed", "generated"]);
  assert.deepEqual(state(f, manual.id), ["Mine", "manual"]);
  assert.deepEqual(state(f, old.id), ["Never named", undefined]);
});

test("a failed, invalid or interrupted refresh keeps the name and waits for ten more turns", async (t) => {
  let answer: () => Inference | Promise<Inference> = () => assert.fail();
  const f = consoleFixture(t, () => answer());
  const s: Subject = { ...subject("Parser"), naming: "generated" };
  f.db.create(s);
  let requests = 0;
  const outcomes: (typeof answer)[] = [
    () => {
      throw Error("Unavailable");
    },
    () => call("subject_list", {}),
    () => ({ text: "two\nlines" }),
    () => ({ text: "password=example-123456789" }),
  ];
  for (const outcome of outcomes) {
    answer = outcome;
    turns(f, s.id, ...range(1, 9));
    assert.equal(await asked(f), requests);
    turns(f, s.id, 10);
    const start = f.db.seq();
    assert.equal(await asked(f), ++requests);
    assert.deepEqual(state(f, s.id), ["Parser", "generated"]);
    assert.equal(f.db.seq(), start);
  }

  // Turns that end while a request runs do not bring the next one closer.
  const gate = Promise.withResolvers<Inference>();
  answer = () => gate.promise;
  turns(f, s.id, ...range(1, 10));
  assert.equal(await asked(f), ++requests);
  turns(f, s.id, ...range(1, 4));
  gate.reject(Error("Too slow"));
  await settle();
  turns(f, s.id, ...range(1, 9));
  assert.equal(await asked(f), requests);

  // The daemon ends in the middle of the next one. Nobody asks again.
  answer = () => new Promise<never>(() => {});
  turns(f, s.id, 10);
  assert.equal(await asked(f), ++requests);
  assert.deepEqual(state(f, s.id), ["Parser", "generated"]);
  f.restart();
  assert.equal(await asked(f), requests);
  assert(f.requests.at(-1)!.signal.aborted);
  assert.deepEqual(state(f, s.id), ["Parser", "generated"]);
  turns(f, s.id, ...range(1, 9));
  assert.equal(await asked(f), requests);
  answer = () => ({ text: "Compiler" });
  turns(f, s.id, 10);
  assert.equal(await asked(f), ++requests);
  assert.deepEqual(state(f, s.id), ["Compiler", "generated"]);
});

test("a first name that failed gets another chance without its provisional label", async (t) => {
  let text = "";
  const f = consoleFixture(t, () => ({ text }));
  const s: Subject = { ...subject("Look at the pars"), naming: "awaiting" };
  f.db.create(s);
  turns(f, s.id, 0);
  assert.equal(await asked(f), 1);
  assert.deepEqual(state(f, s.id), ["Look at the pars", "failed"]);
  turns(f, s.id, ...range(1, 9));
  assert.equal(await asked(f), 1);
  turns(f, s.id, 10);
  assert.equal(await asked(f), 2);
  assert.deepEqual(state(f, s.id), ["Look at the pars", "failed"]);
  text = "Parser review";
  turns(f, s.id, ...range(11, 19));
  assert.equal(await asked(f), 2);
  turns(f, s.id, 20);
  assert.equal(await asked(f), 3);
  assert.deepEqual(state(f, s.id), ["Parser review", "generated"]);
  const last = f.requests[2];
  assert.doesNotMatch(
    last.text + last.system,
    /Look at the pars|current title/,
  );
  assert.deepEqual(JSON.parse(last.text), {
    requests: ["Request 18", "Request 19", "Request 20"],
    result: "Result 20",
  });
});

test("whatever the user decides during a refresh wins", async (t) => {
  let gate = Promise.withResolvers<Inference>();
  const f = consoleFixture(t, ({ kind }, exchangeId) =>
    kind === "title"
      ? gate.promise
      : call("manage_subject", { exchangeId, operation: "delete" }),
  );
  // Ask for a new name, let the user act and then answer.
  async function during(act: (s: Subject) => unknown) {
    const s: Subject = { ...subject("Parser"), naming: "generated" };
    f.db.create(s);
    turns(f, s.id, ...range(1, 10));
    const count = f.requests.length;
    assert.equal(await asked(f), count + 1);
    await act(s);
    const start = f.db.seq();
    gate.resolve({ text: "Too late" });
    gate = Promise.withResolvers();
    await settle();
    await settle();
    assert.equal(f.db.seq(), start);
    return s;
  }
  const renamed = await during((s) => rename(f, s.id, { title: "Mine" }));
  assert.deepEqual(state(f, renamed.id), ["Mine", "manual"]);
  const pinned = await during((s) => rename(f, s.id, { title: "Parser" }));
  assert.deepEqual(state(f, pinned.id), ["Parser", "manual"]);

  const hide = (s: Subject) => f.dispatcher.archive.archive(s.id);
  const archived = await during((s) => f.db.tx(() => hide(s)));
  assert.deepEqual(state(f, archived.id), ["Parser", "generated"]);
  const back = await during((s) =>
    f.db.tx(() => {
      hide(s);
      f.dispatcher.archive.restore(s.id);
    }),
  );
  assert.deepEqual(state(f, back.id), ["Parser", "generated"]);

  const { deletions } = f.dispatcher;
  const deleted = await during((s) => {
    const { stamp } = deletions.preview(s.id);
    f.db.tx(deletions.prepare(s.id, { stamp }));
  });
  assert.throws(() => f.db.subject(deleted.id), /unknown/);
  // The console has started a deletion that takes a while.
  const removing = await during((s) =>
    f.db.put("subjects", { ...f.db.subject(s.id), removing: "request" }),
  );
  assert.deepEqual(state(f, removing.id), ["Parser", "generated"]);

  // Hidden conversations are never sent, however many turns they had.
  f.db.put("subjects", { ...f.db.subject(archived.id), titleTurns: 12 });
  f.db.put("subjects", { ...f.db.subject(removing.id), titleTurns: 12 });
  const count = f.requests.length;
  assert.equal(await asked(f), count);
});

test("one request runs at a time and a first name goes first", async (t) => {
  const gates: PromiseWithResolvers<Inference>[] = [];
  const f = consoleFixture(t, () => {
    gates.push(Promise.withResolvers());
    return gates.at(-1)!.promise;
  });
  const [a, b, c] = ["One", "Two", "Three"].map((title) => subject(title));
  f.db.create({ ...a, naming: "generated" });
  f.db.create({ ...b, naming: "failed" });
  f.db.create({ ...c, naming: "awaiting" });
  turns(f, a.id, ...range(1, 10));
  turns(f, b.id, ...range(1, 10));
  turns(f, c.id, 1);
  assert.equal(await asked(f), 1);
  assert.equal(f.db.subject(c.id).naming, "running");
  for (const n of [1, 2, 3]) {
    gates[n - 1].resolve({ text: "Name " + n });
    await settle();
    assert.equal(await asked(f), Math.min(n + 1, 3));
  }
  assert.deepEqual(
    [a, b, c].map((s) => f.db.subject(s.id).naming),
    ["generated", "generated", "generated"],
  );
  assert.equal(f.db.subject(c.id).title, "Name 1");
});

test("a new automatic name does not refuse a message that is being routed", async (t) => {
  const route = Promise.withResolvers<void>();
  const s: Subject = { ...subject("Parser"), naming: "generated" };
  const f = consoleFixture(t, async (request, exchangeId) => {
    if (request.kind === "title") return { text: "Compiler" };
    await route.promise;
    return call("dispatch_to_subject", { exchangeId, subjectId: s.id });
  });
  f.db.create(s);
  turns(f, s.id, ...range(1, 10));
  const { exchangeId } = f.stage.accept("Go on with Parser");
  assert.equal(await asked(f), 2);
  assert.equal(f.db.subject(s.id).title, "Compiler");
  route.resolve();
  const sent = await f.done(exchangeId);
  assert.equal(sent.kind, "dispatch", sent.answer);
  assert.equal(sent.subject, s.id);
});

// The released daemon reads and writes a copy of the state.
const earlier = "v0.1.7";
const root = fileURLToPath(new URL("..", import.meta.url));
const tagged =
  spawnSync("git", ["cat-file", "-e", earlier + "^{commit}"], { cwd: root })
    .status === 0;
test(
  "an older daemon asks for no refresh and keeps the count for the next update",
  { skip: tagged ? false : "git tag " + earlier + " is not available" },
  async (t) => {
    const f = consoleFixture(t, () => assert.fail("no inference"));
    const due: Subject = { ...subject("Due"), naming: "generated" };
    const early: Subject = { ...subject("Early"), naming: "generated" };
    for (const s of [due, early]) f.db.create(s);
    turns(f, due.id, ...range(1, 10));
    turns(f, early.id, ...range(1, 9));
    const dir = mkdtempSync("/tmp/aeolus-titles-old-");
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    execFileSync("sh", [
      "-c",
      'git -C "$1" archive "$2" src | tar -x -C "$3"',
      "sh",
      root,
      earlier,
      dir,
    ]);
    symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
    const copied = join(dir, "state");
    mkdirSync(copied, { mode: 0o700 });
    const file = join(copied, "state.sqlite");
    f.db.db.prepare("VACUUM INTO ?").run(file);
    const copy = new DatabaseSync(file);
    copy.exec("DELETE FROM owner");
    copy.close();
    const script = `
      import { setImmediate as settle } from "node:timers/promises";
      const [current, older, due, early] = process.argv.slice(1);
      const fast = { contextWindow: 100000, maxTokens: 1000, provider: "openai-compatible" };
      const open = async (root) => {
        const { Store } = await import(root + "/src/core/db.ts");
        const { Titles } = await import(root + "/src/modules/mainstage/titles.ts");
        const { finish } = await import(root + "/src/modules/sessions/index.ts");
        const db = new Store();
        const requests = [];
        const models = { async infer(_, input) { requests.push(input.text); return { text: "Renamed" }; } };
        const titles = new Titles(db, models, new AbortController().signal);
        return {
          db,
          turn(id) {
            const { runId } = db.enqueue(db.subject(id), "Older request");
            finish(db, db.run(runId), "completed", "Older result");
          },
          async ask() {
            for (let n = 0; n < 5; n++) { titles.tick(fast); await settle(); }
            return requests.length;
          },
          read: () => [due, early].map((id) => db.subject(id)),
          close() { db.db.exec("DELETE FROM owner"); db.db.close(); },
        };
      };
      const old = await open(older);
      for (const id of [due, early]) old.turn(id);
      const before = { requests: await old.ask(), subjects: old.read() };
      old.close();
      const now = await open(current);
      const resumed = { requests: await now.ask(), subjects: now.read() };
      now.turn(early);
      const after = { requests: await now.ask(), subjects: now.read() };
      now.close();
      console.log(JSON.stringify({ before, resumed, after }));
    `;
    const out = JSON.parse(
      execFileSync(
        process.execPath,
        ["--input-type=module", "-e", script, ...[root, dir, due.id, early.id]],
        { env: { ...process.env, AEOLUS_HOME: copied }, encoding: "utf8" },
      ),
    );
    const seen = ({ requests, subjects }: any) => [
      requests,
      ...subjects.map((s: Subject) => [s.title, s.naming, s.titleTurns]),
    ];
    assert.deepEqual(seen(out.before), [
      0,
      ["Due", "generated", 10],
      ["Early", "generated", 9],
    ]);
    assert.deepEqual(seen(out.resumed), [
      1,
      ["Renamed", "generated", undefined],
      ["Early", "generated", 9],
    ]);
    assert.deepEqual(seen(out.after), [
      2,
      ["Renamed", "generated", undefined],
      ["Renamed", "generated", undefined],
    ]);
  },
);
