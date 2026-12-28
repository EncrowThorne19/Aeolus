import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deletionFixture, git, safe, secret } from "./deletion-fixture.ts";
import type { Subject } from "../src/core/db.ts";
const { home, parseConfig, workspace } = await import("../src/core/config.ts");
const { generalDirectory, generalNotes, place, unchanged } =
  await import("../src/core/general.ts");
const { attach } = await import("../src/modules/sessions/external.ts");
const { inspect } = await import("../src/modules/worktrees/index.ts");
const { finish } = await import("../src/modules/sessions/index.ts");
const { archive } = await import("../src/core/archive.ts");
const { journal } = await import("../src/core/cleanup.ts");
const root = home + "-general";
const outside = dirname(home);
const uuid = () => crypto.randomUUID();
const folders = () => (existsSync(root) ? readdirSync(root).sort() : []);

function fixture(...options: Parameters<typeof deletionFixture>) {
  const [t] = options;
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const d = deletionFixture(...options);
  // How the console sends a request to a new conversation.
  const dispatch = (body: object) => {
    const { subjectId } = d.f.dispatcher.action(
      "/v1/subjects",
      { text: "Compare two printers", ...body },
      true,
    );
    return d.f.db.subject(subjectId!);
  };
  // Settle the turn, because nothing starts here.
  const quiet = (s: Subject) => {
    const r = d.f.db.active().find((r) => r.subject === s.id)!;
    finish(d.f.db, r, "completed", "Done");
    return s;
  };
  return { ...d, dispatch, quiet };
}

test("the directory is absolute, outside of private data and below the home directory", (t) => {
  const settings = join(outside, "elsewhere");
  const read = (general: unknown) => parseConfig({ general }, settings);
  assert.equal(parseConfig({}, settings).general, undefined);
  assert.equal(generalDirectory({}), root);
  assert.equal(generalNotes({}), join(root, "NOTES.md"));
  const chosen = join(outside, "talks");
  assert.deepEqual(read({ directory: chosen }).general, { directory: chosen });
  assert.equal(generalDirectory({ general: { directory: chosen } }), chosen);

  const link = join(outside, "alias");
  symlinkSync(home, link);
  t.after(() => rmSync(link));
  mkdirSync(home, { recursive: true });
  t.after(() => rmSync(home, { recursive: true, force: true }));
  for (const [problem, ...values] of [
    [/Invalid general/, null, [], "x", {}, { directory: 1 }],
    [/Invalid general/, { directory: chosen, name: "x" }],
    [/absolute/, { directory: "talks" }, { directory: "~/talks" }],
    [
      /state or configuration/,
      ...[
        home,
        home + "/talks",
        link + "/not/there/yet",
        settings,
        settings + "/talks",
        dirname(process.env.AEOLUS_CONFIG!) + "/talks",
        join(homedir(), ".config/aeolus/talks"),
      ].map((directory) => ({ directory })),
    ],
    [
      /home directory/,
      ...[homedir(), homedir() + "/", dirname(homedir()), "/"].map(
        (directory) => ({ directory }),
      ),
    ],
  ] as [RegExp, ...unknown[]][])
    for (const value of values)
      assert.throws(() => read(value), problem, JSON.stringify(value));
  assert.deepEqual(folders(), []);
});

test("the daemon's own directory follows from its state directory", (t) => {
  const state = process.env.AEOLUS_HOME;
  delete process.env.AEOLUS_HOME;
  t.after(() => (process.env.AEOLUS_HOME = state));
  assert.equal(
    generalDirectory({}),
    join(homedir(), ".local/share/aeolus/general"),
  );
});

test("a directory below General belongs to its first folder, also in Git", (t) => {
  const repository = join(outside, "notebook");
  const directory = join(repository, "talks");
  const cfg = { general: { directory } };
  const cwd = join(directory, "printers", "drivers");
  mkdirSync(cwd, { recursive: true });
  t.after(() => rmSync(repository, { recursive: true }));
  git(repository, "init", "-q");
  git(cwd, "init", "-q");
  const key = join(directory, "printers");
  const found = place(cfg, cwd);
  assert.deepEqual(found, { cwd, key, general: true });
  assert.deepEqual(place(cfg, key), { cwd: key, key, general: true });
  assert(unchanged(found));
  assert.equal(inspect(found).state, "plain");
  // The same directory without the setting is an ordinary project.
  assert.deepEqual(place({}, cwd), workspace(cwd));
  assert.deepEqual(place(cfg, repository), workspace(repository));
  assert(!unchanged({ ...found, general: undefined }));

  // A link that takes its place leads to another project.
  rmSync(key, { recursive: true });
  mkdirSync(join(outside, "notebook", "other", "drivers"), {
    recursive: true,
  });
  symlinkSync(join(repository, "other"), key);
  assert(!unchanged(found));
  assert.throws(() => inspect(found), /Workspace changed/);
});

test("a refused request leaves no folder and a repeated one makes no second", (t) => {
  const { f, dispatch } = fixture(t);
  const { db } = f;
  const request = () => dispatch({ general: true }).id;
  assert.throws(
    () =>
      db.once("one", "input", () => {
        request();
        assert.equal(folders().length, 1);
        throw Error("Refused later");
      }),
    /Refused later/,
  );
  assert.deepEqual(folders(), []);
  assert.equal(db.all("subjects").length, 0);

  // Only the inner step fails. The outer one keeps its own folder.
  const kept = db.tx(() => {
    const id = request();
    assert.throws(() =>
      db.tx(() => {
        request();
        assert.equal(folders().length, 2);
        throw Error("Inner");
      }),
    );
    return id;
  });
  assert.deepEqual(folders(), [basename(db.subject(kept).cwd)]);
  // An earlier success is out of reach of a later failure.
  assert.throws(() =>
    db.tx(() => {
      throw Error("Another request");
    }),
  );
  assert.equal(folders().length, 1);

  const twice = [1, 2].map(() => db.once("one", "input", request));
  assert.equal(twice[0], twice[1]);
  assert.equal(folders().length, 2);
  f.restart();
  assert.equal(f.db.once("one", "input", request), twice[0]);
  assert.equal(folders().length, 2);

  // The console can only choose for a new conversation.
  for (const body of [
    { general: true, cwd: outside },
    { general: false },
    { general: 1 },
  ])
    assert.throws(() => dispatch(body), /either a directory or General/);
  assert.throws(
    () =>
      f.dispatcher.action(
        `/v1/subjects/${kept}/send`,
        { text: "Go on", general: true },
        true,
      ),
    /cannot be overridden/,
  );
  assert.equal(folders().length, 2);
});

test("an existing folder of that name is never shared", (t) => {
  const { f, dispatch } = fixture(t);
  const id = uuid();
  const { cwd } = dispatch({ general: true });
  const name = basename(cwd).slice(0, 11) + id.slice(0, 8);
  mkdirSync(join(root, name));
  const random = t.mock.method(crypto, "randomUUID", () => id);
  assert.throws(() => dispatch({ general: true }), /General .*EEXIST/);
  random.mock.restore();
  assert(existsSync(join(root, name)));
  assert.equal(f.db.all("subjects").length, 1);
});

test("two General conversations never share a claim", (t) => {
  const { f, dispatch } = fixture(t);
  const [a, b] = [1, 2].map(() => dispatch({ general: true }));
  assert.equal(statSync(a.cwd).mode & 0o777, 0o700);
  const run = f.db.active().find((r) => r.subject === a.id)!;
  f.db.put("runs", { ...run, status: "uncertain" });
  const view = f.db.snapshot();
  const waiting = view.runs.find((r) => r.subject === b.id)!;
  assert.deepEqual((waiting as { blockedBy?: string[] }).blockedBy, []);
  // Two conversations in one ordinary directory do.
  f.db.put("subjects", { ...a, key: outside });
  f.db.put("subjects", { ...b, key: outside });
  const blocked = f.db.snapshot().runs.find((r) => r.subject === b.id)!;
  assert.deepEqual((blocked as { blockedBy?: string[] }).blockedBy, [run.id]);
});

test("a session that is adopted in General belongs to it", (t) => {
  const { f, profile, dispatch } = fixture(t);
  const { cwd } = dispatch({ general: true });
  const s = attach(f.db, f.cfg, {
    candidate: {
      ...place(f.cfg, cwd),
      adapter: "claude",
      id: uuid(),
      title: "Printers",
      profile,
      revision: "1",
      updatedAt: 1,
    },
    messages: [{ role: "user", text: "Compare" }],
  });
  assert.deepEqual([s.cwd, s.key, s.general], [cwd, cwd, true]);
});

test("a snapshot names the project of every conversation", (t) => {
  const { f, create, newProject, dispatch, quiet } = fixture(t);
  const cwd = newProject("parser");
  const plain = create("Parser", cwd);
  const general = quiet(dispatch({ general: true }));
  const damaged = create("Damaged", cwd, { general: "no" as never });
  let view = f.db.snapshot();
  const shown = (list: { id: string; key: string; general?: true }[]) =>
    list.map(({ id, key, general }) => [id, key, general]);
  const expected = [
    [plain.id, cwd, undefined],
    [general.id, general.cwd, true],
    [damaged.id, cwd, undefined],
  ];
  assert.deepEqual(shown(view.subjects), expected);
  f.db.tx(() => {
    for (const s of f.db.all<Subject>("subjects")) archive(f.db, s, "user");
  });
  view = f.db.snapshot();
  assert.deepEqual(shown(view.archived).sort(), expected.toSorted());
  assert(!("general" in view.archived.find((s) => s.id === plain.id)!));
});

test("deleting a conversation removes only its own empty folder", async (t) => {
  const d = fixture(t);
  const { f, dispatch, quiet } = d;
  const remove = async (s: Subject) => {
    const { stamp } = await d.preview(s);
    const { status, body } = await d.remove(s, { stamp });
    assert.equal(status, 202, body.error);
  };
  const empty = quiet(dispatch({ general: true }));
  const used = quiet(dispatch({ general: true }));
  const shared = quiet(dispatch({ general: true }));
  const guest = quiet(dispatch({ cwd: shared.cwd }));
  assert.equal(guest.key, shared.key);
  writeFileSync(join(used.cwd, ".hidden"), safe);
  writeFileSync(generalNotes({}), safe);
  const project = await d.seed("Parser", safe);

  // The client still needs the directory to delete its session.
  d.native.add(empty, empty.cwd);
  f.db.put("subjects", { ...empty, profile: d.profile, resume: true });
  const seen: boolean[] = [];
  d.native.remove = (id) =>
    id === empty.session && seen.push(existsSync(empty.cwd));
  for (const s of [empty, used, shared, project.s]) await remove(s);
  assert(existsSync(empty.cwd), "not before the rest is gone");
  await d.settle();
  assert.deepEqual(seen, [true]);
  assert.deepEqual(d.native.removals.slice(0, 1), [empty.session]);
  assert.deepEqual(
    folders(),
    [basename(used.cwd), basename(shared.cwd), "NOTES.md"].sort(),
  );
  assert(existsSync(join(project.s.cwd, "file")));

  // Its guest did not create it.
  await remove(guest);
  await d.settle();
  assert(existsSync(shared.cwd));
  assert.deepEqual(d.unfinished(), []);
});

test("a deletion in the console and a restart remove the folder as well", async (t) => {
  const d = fixture(t);
  const { f, dispatch, quiet } = d;
  const s = quiet(dispatch({ general: true, title: "Printers" }));
  f.db.put("subjects", { ...f.db.subject(s.id), naming: "manual" });
  const x = await d.confirm(f.db.subject(s.id));
  assert.match(x.answer!, /^Deleted/);
  assert.equal(d.unfinished().length, 1);
  f.restart();
  await d.settle();
  assert.deepEqual(folders(), []);
  assert(existsSync(root));

  // Somebody else was faster. That is no problem to report.
  const notices = d.notices();
  const gone = quiet(dispatch({ general: true }));
  const { stamp } = await d.preview(gone);
  await d.remove(gone, { stamp });
  rmSync(gone.cwd, { recursive: true });
  await d.settle();
  assert.deepEqual(d.notices(), notices);
  assert(!JSON.stringify(d.rows()).includes(secret));
});

// The released daemon reads and writes a copy of the state.
const earlier = "v0.1.8";
const checkout = fileURLToPath(new URL("..", import.meta.url));
const tagged =
  spawnSync("git", ["cat-file", "-e", earlier + "^{commit}"], {
    cwd: checkout,
  }).status === 0;
test(
  "an older daemon opens the same state and keeps the new fields",
  { skip: tagged ? false : "git tag " + earlier + " is not available" },
  (t) => {
    const { f, dispatch, quiet } = fixture(t);
    const version = () => f.db.db.prepare("PRAGMA user_version").get();
    const original = version();
    const s = quiet(dispatch({ general: true }));
    // A deletion that has not finished.
    const left = join(root, "left");
    journal(f.db, "folder", left, uuid(), {});
    assert.deepEqual(version(), original);
    const dir = mkdtempSync(join(tmpdir(), "aeolus-general-old-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    execFileSync("sh", [
      "-c",
      'git -C "$1" archive "$2" src | tar -x -C "$3"',
      "sh",
      checkout,
      earlier,
      dir,
    ]);
    symlinkSync(join(checkout, "node_modules"), join(dir, "node_modules"));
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
      const { workspace, parseConfig } = await import(older + "/src/core/config.ts");
      const o = new old.Store();
      const before = o.snapshot();
      const s = o.subject(id);
      const same = workspace(s.cwd).key === s.key;
      let refused;
      try { parseConfig({ general: { directory: "/srv/talks" } }, older); }
      catch (error) { refused = error.message; }
      o.put("subjects", { ...s, title: "Renamed" });
      const r = o.all("runs")[0];
      o.put("runs", { ...r, progress: "x" });
      o.enqueue(o.subject(id), "From the older one");
      o.db.exec("DELETE FROM owner"); o.db.close();
      const { Store } = await import(current + "/src/core/db.ts");
      const { journaled } = await import(current + "/src/core/cleanup.ts");
      const db = new Store();
      const now = db.snapshot();
      const folders = journaled(db, "folder").map((x) => x.id);
      console.log(JSON.stringify({ before, same, refused, now, folders }));
      db.db.close();
    `;
    const { before, same, refused, now, folders } = JSON.parse(
      execFileSync(
        process.execPath,
        ["--input-type=module", "-e", script, checkout, dir, s.id],
        { env: { ...process.env, AEOLUS_HOME: state }, encoding: "utf8" },
      ),
    );
    assert(!before.features.projects);
    assert.equal(before.subjects[0].cwd, s.cwd);
    assert(same, "it can start a turn in the folder");
    assert.match(refused, /Unsupported configuration field/);
    const [subject] = now.subjects;
    assert.equal(subject.title, "Renamed");
    assert.deepEqual([subject.key, subject.general], [s.cwd, true]);
    assert.equal(subject.last.text, "Done");
    assert.equal(subject.last.at, now.entries.at(-1).at);
    assert.deepEqual(folders, [left]);
  },
);
