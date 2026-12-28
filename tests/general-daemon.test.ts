// Conversations without a project, from a client's request to the folder on
// the disk and the instructions of the architect. Every client is a fixture.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { calls, setup } from "./fixture.ts";

const uuid = () => crypto.randomUUID();
const mode = (path: string) => statSync(path).mode & 0o777;
const completed = (id: string) => (s: any) =>
  s.runs.some((r: any) => r.subject === id && r.status === "completed");
function localDate(now = new Date()) {
  const two = (n: number) => String(n).padStart(2, "0");
  return [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join(
    "-",
  );
}

test("a General conversation gets a private folder of its own at the first use", async (t) => {
  const f = await setup();
  t.after(f.close);
  const root = f.dir + "/state-general";
  const { features } = await f.api();
  assert.deepEqual(features.projects, ["general", "directories"]);
  assert(!existsSync(root), "the start creates nothing");
  const create = (body: object) =>
    f.api("projects/create", { text: "Compare two printers", ...body });
  for (const refused of [
    {},
    { general: true, cwd: f.cwd },
    { general: false },
    { general: "yes", cwd: f.cwd },
    { general: true, profile: "unknown" },
    { general: true, text: " " },
  ])
    await assert.rejects(create(refused));
  assert(!existsSync(root), "a refused request creates nothing");
  assert.equal((await f.api()).subjects.length, 0);

  const days = [localDate()];
  const request = { general: true, requestId: uuid() };
  const [first, again] = await Promise.all([create(request), create(request)]);
  days.push(localDate());
  assert.deepEqual(first, again);
  const { subjects } = await f.until(completed(first.subjectId));
  assert.equal(subjects.length, 1);
  const [s] = subjects;
  assert.equal(s.general, true);
  assert.equal(s.key, s.cwd);
  assert.equal(dirname(s.cwd), root);
  assert(
    days.some((day) => basename(s.cwd) === `${day}-${s.id.slice(0, 8)}`),
    s.cwd,
  );
  assert.equal(mode(root), 0o700);
  assert.equal(mode(s.cwd), 0o700);
  assert.deepEqual(readdirSync(root), [basename(s.cwd)]);
  assert.equal(calls(s.cwd).length, 1);

  await f.restart();
  assert.deepEqual(await create(request), first);
  assert.deepEqual(readdirSync(root), [basename(s.cwd)]);

  // The directory itself, by any name, means a new conversation in it.
  const more = await Promise.all([
    create({ cwd: root }),
    create({ cwd: "~/state-general/" }),
    create({ general: true }),
  ]);
  const state = await f.until((v) =>
    more.every(({ subjectId }) => completed(subjectId)(v)),
  );
  assert.equal(state.subjects.length, 4);
  assert(state.subjects.every((x: any) => x.general && x.key === x.cwd));
  assert.equal(new Set(state.subjects.map((x: any) => x.key)).size, 4);
  assert.equal(readdirSync(root).length, 4);
  assert(state.subjects.every((x: any) => !x.workspacePeers));

  // An ordinary project stays one.
  const { subjectId } = await create({ cwd: f.cwd });
  const project = (await f.until(completed(subjectId))).subjects.at(-1);
  assert(!("general" in project));
  assert.equal(project.key, f.cwd);
});

test("only a General conversation learns the path of the shared notes", async (t) => {
  const f = await setup();
  t.after(f.close);
  const notes = f.dir + "/state-general/NOTES.md";
  const text = "hello";
  const { subjectId } = await f.api("projects/create", { text, general: true });
  const s = (await f.until(completed(subjectId))).subjects[0];
  const project = await f.api("projects/create", { text, cwd: f.cwd });
  await f.until(completed(project.subjectId));
  const [general] = calls(s.cwd);
  assert(general.system.includes(JSON.stringify(notes)), general.system);
  assert.match(general.system, /read it before you start/);
  assert.match(general.system, /Never write credentials there/);
  assert(!calls(f.cwd)[0].system.includes("NOTES.md"));
  assert(!existsSync(notes), "nobody creates it in advance");

  // Another fact changes neither the guidance nor its revision.
  const revision = () => {
    const db = new DatabaseSync(f.dir + "/state/state.sqlite");
    try {
      return db
        .prepare(
          "SELECT json_extract(body,'$.workRevision') AS r FROM subjects WHERE id=?",
        )
        .get(subjectId)!.r;
    } finally {
      db.close();
    }
  };
  const before = revision();
  assert(before);
  writeFileSync(notes, "The lamp is in the attic.");
  await f.api(`subjects/${subjectId}/send`, { text: "and now" });
  await f.until(
    (v) => v.runs.filter((r: any) => r.status === "completed").length === 3,
  );
  assert.equal(revision(), before);
  assert.equal(calls(s.cwd)[1].system, general.system);
  assert(!general.system.includes("attic"));
});

test("General inside a Git repository keeps its conversations apart", async (t) => {
  const f = await setup();
  t.after(f.close);
  const repository = f.dir + "/notebook";
  const root = repository + "/talks";
  mkdirSync(repository);
  execFileSync("git", ["init", "-q"], { cwd: repository });
  const file = f.dir + "/config/config.json";
  const settings = JSON.parse(readFileSync(file, "utf8"));
  await f.restart(() =>
    writeFileSync(
      file,
      JSON.stringify({ ...settings, general: { directory: root } }),
    ),
  );
  const create = (body: object) =>
    f.api("projects/create", { text: "hello", ...body });
  const a = await create({ general: true });
  const b = await create({ cwd: root });
  const both = await f.until(
    (v) => completed(a.subjectId)(v) && completed(b.subjectId)(v),
  );
  for (const s of both.subjects) {
    assert.equal(s.general, true);
    assert.equal(s.key, s.cwd);
    assert.equal(dirname(s.key), root);
  }

  // Nobody knows how a run of the first one ended.
  const { attempt } = both.runs.find((r: any) => r.id === a.runId);
  await f.restart(() => {
    rmSync(`${f.dir}/state/workers/${attempt}.done`);
    const db = new DatabaseSync(f.dir + "/state/state.sqlite");
    db.prepare(
      "UPDATE runs SET body=json_set(body,'$.status','uncertain','$.issue','worker_lost') WHERE id=?",
    ).run(a.runId);
    db.close();
  });
  const c = await create({ general: true });
  await f.api(`subjects/${b.subjectId}/send`, { text: "go on" });
  const state = await f.until(
    (v) =>
      completed(c.subjectId)(v) &&
      v.runs.filter(
        (r: any) => r.subject === b.subjectId && r.status === "completed",
      ).length === 2,
  );
  assert.equal(
    state.runs.find((r: any) => r.id === a.runId).status,
    "uncertain",
  );

  // Its setting can change later. The conversation stays where it is.
  await f.restart(() => writeFileSync(file, JSON.stringify(settings)));
  await f.api(`subjects/${b.subjectId}/send`, { text: "once more" });
  const moved = await f.until(
    (v) =>
      v.runs.filter(
        (r: any) => r.subject === b.subjectId && r.status === "completed",
      ).length === 3,
  );
  const kept = moved.subjects.find((s: any) => s.id === b.subjectId);
  assert.equal(kept.general, true);
  assert.equal(kept.key, both.subjects[1].key);
});

test("a folder that cannot be created refuses the request, which can be repeated", async (t) => {
  const f = await setup();
  t.after(f.close);
  const root = f.dir + "/state-general";
  writeFileSync(root, "in the way");
  const body = { text: "hello", general: true, requestId: uuid() };
  await assert.rejects(
    f.api("projects/create", body),
    /Cannot create a folder in the General directory .*general\.directory/,
  );
  const state = await f.api();
  assert.equal(state.subjects.length + state.runs.length, 0);
  rmSync(root);
  const { subjectId } = await f.api("projects/create", body);
  const { subjects } = await f.until(completed(subjectId));
  assert.deepEqual(readdirSync(root), [basename(subjects[0].cwd)]);
});

test("a settings file without the field stays as it is", async (t) => {
  const f = await setup();
  t.after(f.close);
  const file = join(f.dir, "config/config.json");
  const before = statSync(file).mtimeMs;
  const { subjectId } = await f.api("projects/create", {
    text: "hello",
    general: true,
  });
  await f.until(completed(subjectId));
  assert.equal(statSync(file).mtimeMs, before);
});
