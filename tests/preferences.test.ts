import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { freeAddress } from "./client-fixture.ts";
import { consoleFixture, project } from "./console-fixture.ts";
// @ts-expect-error Shared, uncompiled client module.
import { merge } from "../client/snapshot.js";
const { home } = await import("../src/core/config.ts");
const { startWeb } = await import("../src/server/web.ts");

test("a browser changes a preference once for each request, and only to a known value", async (t) => {
  const f = consoleFixture(t, () => assert.fail("no inference"));
  const listen = await freeAddress();
  const web = await startWeb(f.dispatcher, listen);
  t.after(() => web.close());
  const origin = "http://" + listen;
  const headers = {
    authorization:
      "Bearer " + readFileSync(join(home, "web.token"), "utf8").trim(),
    origin,
    "content-type": "application/json",
  };
  const read = async (since = "") =>
    (await (
      await fetch(origin + "/v1/snapshot" + since, { headers })
    ).json()) as any;
  async function post(body: object, init: object = {}, path = "") {
    const res = await fetch(origin + "/v1/preferences" + path, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      ...init,
    });
    const text = await res.text();
    return [res.status, text && JSON.parse(text)];
  }
  const initial = await read();
  assert.deepEqual(initial.state.features.preferences, ["usage"]);
  assert.deepEqual(initial.state.preferences, { usage: "overview" });

  const start = f.db.seq();
  const compact = { requestId: "one", usage: "compact" };
  const unsigned = { origin, "content-type": "application/json" };
  assert.equal((await post(compact, { headers: unsigned }))[0], 401);
  assert.equal((await post(compact, {}, "/usage"))[0], 404);
  assert.equal((await post({ usage: "compact" }))[0], 409);
  for (const body of [
    {},
    { usage: null },
    { usage: "grid" },
    { usage: "" },
    { usage: ["compact"] },
    { theme: "dark" },
    { usage: "compact", theme: "dark" },
    { usage: "compact", text: "extra" },
  ])
    assert.deepEqual(await post({ requestId: crypto.randomUUID(), ...body }), [
      409,
      { error: "Error: Unknown preference" },
    ]);
  assert.equal(f.db.seq(), start);
  assert.deepEqual((await read()).state.preferences, { usage: "overview" });

  const topics = () => f.db.events(start).map((event) => event.topic);
  const saved = [202, { throughSeq: start + 1 }];
  assert.deepEqual(await post(compact), saved);
  assert.deepEqual(topics(), ["preferences.changed"]);
  const delta = await read("?since=" + initial.revision);
  assert.equal(delta.base, initial.revision);
  assert.deepEqual(merge(initial, delta), await read());
  assert.deepEqual(delta.state.preferences, { usage: "compact" });
  // The terminal's snapshot carries it too.
  assert.deepEqual(f.db.snapshot().preferences, { usage: "compact" });

  // The same value from another client is no change.
  assert.deepEqual(await post({ ...compact, requestId: "two" }), saved);
  assert.equal(topics().length, 1);

  // A late repetition reports what it did then and changes nothing now.
  await post({ requestId: "three", usage: "overview" });
  assert.deepEqual(await post(compact), saved);
  assert.deepEqual((await read()).state.preferences, { usage: "overview" });
  assert.equal(topics().length, 2);
  const [status, { error }] = await post({ ...compact, usage: "overview" });
  assert.equal(status, 409);
  assert.match(error, /conflict/);
});

test("a preference survives a restart, and what a later version stored stays", (t) => {
  const f = consoleFixture(t, () => assert.fail("no inference"));
  const choose = (usage: string) =>
    f.dispatcher.action("/v1/preferences", { requestId: "x", usage });
  const rows = () =>
    f.db.db
      .prepare("SELECT id,body FROM preferences ORDER BY id")
      .all()
      .map(({ id, body }) => [id, body]);
  const version = () => f.db.db.prepare("PRAGMA user_version").get();
  const original = version();
  assert.deepEqual(rows(), []);
  choose("compact");
  f.restart();
  assert.deepEqual(f.db.snapshot().preferences, { usage: "compact" });
  assert.deepEqual(version(), original);

  f.db.db.exec(`UPDATE preferences SET body='"grid"'`);
  f.db.db.exec(`INSERT INTO preferences VALUES('inbox','{"group":true}')`);
  assert.deepEqual(f.db.snapshot().preferences, { usage: "overview" });
  choose("compact");
  assert.deepEqual(rows(), [
    ["inbox", '{"group":true}'],
    ["usage", '"compact"'],
  ]);
});

// The released daemon reads and writes a copy of the state.
const earlier = "v0.1.7";
const root = fileURLToPath(new URL("..", import.meta.url));
const tagged =
  spawnSync("git", ["cat-file", "-e", earlier + "^{commit}"], { cwd: root })
    .status === 0;
test(
  "an older daemon opens the same state and leaves a preference alone",
  { skip: tagged ? false : "git tag " + earlier + " is not available" },
  (t) => {
    const f = consoleFixture(t, () => assert.fail("no inference"));
    const s = {
      id: crypto.randomUUID(),
      title: "Parser",
      cwd: project,
      key: project,
      adapter: "claude",
      session: crypto.randomUUID(),
      resume: true,
      turns: 1,
    };
    f.db.create(s);
    f.dispatcher.action("/v1/preferences", { usage: "compact" });
    const dir = mkdtempSync("/tmp/aeolus-preferences-old-");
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
    const state = join(dir, "state");
    mkdirSync(state, { mode: 0o700 });
    const file = join(state, "state.sqlite");
    f.db.db.prepare("VACUUM INTO ?").run(file);
    const copy = new DatabaseSync(file);
    copy.exec("DELETE FROM owner");
    copy.close();
    const script = `
      const [current, older, id] = process.argv.slice(1);
      const old = await import(older + "/src/core/db.ts");
      const o = new old.Store();
      const before = o.snapshot();
      o.put("subjects", { ...o.subject(id), title: "Renamed" });
      o.db.exec("DELETE FROM owner"); o.db.close();
      const { Store } = await import(current + "/src/core/db.ts");
      const db = new Store();
      console.log(JSON.stringify({ before, now: db.snapshot() }));
      db.db.close();
    `;
    const { before, now } = JSON.parse(
      execFileSync(
        process.execPath,
        ["--input-type=module", "-e", script, root, dir, s.id],
        { env: { ...process.env, AEOLUS_HOME: state }, encoding: "utf8" },
      ),
    );
    assert.equal(before.subjects[0].title, "Parser");
    assert(!("preferences" in before) && !before.features.preferences);
    assert.equal(now.subjects[0].title, "Renamed");
    assert.deepEqual(now.preferences, { usage: "compact" });
  },
);
