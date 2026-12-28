// Choosing a project directory from a client: the folders in one directory
// and one new folder.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freeAddress } from "./client-fixture.ts";
import { setup } from "./fixture.ts";
const root = realpathSync(mkdtempSync(join(tmpdir(), "aeolus-directories-")));
process.env.AEOLUS_HOME = join(root, "state");
process.env.AEOLUS_CONFIG = join(root, "settings", "config.json");
const { createDirectory, listDirectories } =
  await import("../src/core/directories.ts");
const { Store } = await import("../src/core/db.ts");
const { after } = await import("node:test");
after(() => rmSync(root, { recursive: true, force: true }));
const uuid = () => crypto.randomUUID();
let count = 0;
function directory(...names: string[]) {
  const path = join(root, "case-" + ++count);
  mkdirSync(path);
  for (const name of names) mkdirSync(join(path, name));
  return path;
}

test("only visible folders are listed, in a natural order, with links to folders", async () => {
  const path = directory("part 10", "part 2", "Archive", ".hidden", "über");
  writeFileSync(join(path, "file"), "");
  symlinkSync(join(path, "part 2"), join(path, "link"));
  symlinkSync(join(path, "file"), join(path, "link to a file"));
  symlinkSync(join(path, "nowhere"), join(path, "broken"));
  symlinkSync(join(path, "loop"), join(path, "loop"));
  assert.deepEqual(await listDirectories(path), {
    path,
    parent: root,
    folders: ["Archive", "link", "part 2", "part 10", "über"],
  });
  // A link leads to the directory that a conversation would get.
  assert.deepEqual(await listDirectories(join(path, "link")), {
    path: join(path, "part 2"),
    parent: path,
    folders: [],
  });
  const top = await listDirectories("/");
  assert.equal(top.path, "/");
  assert(!("parent" in top));
  assert(top.folders.length);
});

test("private, missing and unreadable directories are refused with a reason", async (t) => {
  for (const name of ["state", "settings"])
    mkdirSync(join(root, name, "inside"), { recursive: true });
  const path = directory("open", "closed");
  symlinkSync(join(root, "state"), join(path, "link"));
  writeFileSync(join(path, "file"), "");
  chmodSync(join(path, "closed"), 0);
  t.after(() => chmodSync(join(path, "closed"), 0o700));
  for (const [name, reason] of [
    [join(root, "state"), /application data/],
    [join(root, "state", "inside"), /application data/],
    [join(root, "settings"), /application data/],
    [join(path, "link"), /application data/],
    [join(path, "missing"), /does not exist/],
    [join(path, "file", "below"), /does not exist/],
    [join(path, "file"), /Invalid working directory/],
    ["open", /absolute/],
    ["", /absolute/],
  ] as const)
    await assert.rejects(listDirectories(name), reason, name);
  if (process.getuid!() !== 0)
    await assert.rejects(
      listDirectories(join(path, "closed")),
      /Cannot read this directory \(EACCES\)/,
    );
  // Neither offered by its own name nor by a link.
  assert.deepEqual((await listDirectories(path)).folders, ["closed", "open"]);
  const { folders } = await listDirectories(root);
  assert(!folders.includes("state") && !folders.includes("settings"));
});

test("a huge directory ends after 500 folders and after a limited search", async () => {
  const names = Array.from({ length: 500 }, (_, i) => "f" + i);
  const path = directory(...names);
  const all = await listDirectories(path);
  assert.deepEqual(all.folders, names);
  assert(!("truncated" in all));
  mkdirSync(join(path, "a first one"));
  const cut = await listDirectories(path);
  assert.equal(cut.truncated, true);
  assert.deepEqual(cut.folders, ["a first one", ...names.slice(0, 499)]);
  const short = await listDirectories(path, { entries: 20 });
  assert.equal(short.truncated, true);
  assert.equal(short.folders.length, 20);
  const exact = await listDirectories(path, { entries: 501, folders: 501 });
  assert(!exact.truncated);
});

async function start(t: TestContext) {
  const listen = await freeAddress();
  const f = await setup({ web: { enabled: true, listen } });
  t.after(f.close);
  const token = readFileSync(f.dir + "/state/web.token", "utf8").trim();
  const origin = "http://" + listen;
  const web = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(origin + "/v1/" + path, {
      ...init,
      headers: { authorization: "Bearer " + token, origin, ...init.headers },
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : {} };
  };
  const post = (path: string, body: object, headers = {}) =>
    web(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  return { ...f, origin, web, post };
}

test("both interfaces list and create folders, a browser only after its sign-in", async (t) => {
  const f = await start(t);
  const list = (path: string) =>
    f.web("directories?path=" + encodeURIComponent(path));
  const anonymous = { authorization: "" };
  assert.equal(
    (await f.web("directories", { headers: anonymous })).status,
    401,
  );
  const wrong = { origin: "http://elsewhere.invalid" };
  assert.equal((await f.web("directories", { headers: wrong })).status, 403);
  const request = { requestId: uuid(), parent: f.dir, name: "new project" };
  const path = "projects/directory";
  assert.equal((await f.post(path, request, anonymous)).status, 401);
  assert.equal((await f.post(path, request, wrong)).status, 403);
  assert(!existsSync(f.dir + "/new project"));

  // Without a path this is the home directory, here the one of the test.
  const home = await f.web("directories");
  assert.equal(home.status, 200);
  assert.equal(home.body.path, f.dir);
  assert(home.body.folders.includes("project"), String(home.body.folders));
  assert(!home.body.folders.includes("state"));
  assert(!home.body.folders.includes("config"));
  assert.deepEqual(await f.api("directories"), home.body);
  for (const same of ["~", "~/", f.dir, f.dir + "/project/.."])
    assert.deepEqual((await list(same)).body, home.body, same);
  const refused = await list("~/state");
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /application data/);
  for (const query of ["?folder=/", "?path=/&path=/tmp", "?path=/&all=1"])
    assert.equal((await f.web("directories" + query)).status, 400, query);
  assert.equal((await f.web("directories/etc")).status, 404);

  const [first, again] = await Promise.all([
    f.post(path, request),
    f.post(path, request),
  ]);
  const created = f.dir + "/new project";
  assert.deepEqual(first, { status: 202, body: { path: created } });
  assert.deepEqual(again, first);
  assert(existsSync(created));
  assert((await list(f.dir)).body.folders.includes("new project"));
  // The receipt answers, also after the folder is gone and after a restart.
  rmSync(created, { recursive: true });
  await f.restart();
  assert.deepEqual(await f.post(path, request), first);
  assert(!existsSync(created));

  // The result is an ordinary project directory.
  const { path: cwd } = await f.api(path, { parent: "~", name: "字 & +1" });
  assert.equal(cwd, f.dir + "/字 & +1");
  assert.deepEqual((await list(cwd)).body, {
    path: cwd,
    parent: f.dir,
    folders: [],
  });
  const { subjectId } = await f.api("projects/create", { cwd, text: "hello" });
  const { subjects } = await f.api();
  assert.equal(subjects.find((s: any) => s.id === subjectId).key, cwd);
});

test("a folder needs a plain name and an allowed parent", async (t) => {
  const f = await start(t);
  const before = readdirSync(f.dir).sort();
  const create = (body: object) =>
    f.post("projects/directory", {
      requestId: uuid(),
      parent: f.dir,
      name: "new",
      ...body,
    });
  for (const [body, reason] of [
    ...[
      "",
      " ",
      ".",
      "..",
      ".hidden",
      "a/b",
      "/etc",
      "a\nb",
      "a\0b",
      "a\u007fb",
      "x".repeat(101),
      7,
      undefined,
    ].map((name) => [{ name }, /folder name of 1 to 100/] as const),
    [{ name: "project" }, /exists already/],
    [{ name: "claude" }, /exists already/],
    [{ parent: f.dir + "/state" }, /application data/],
    [{ parent: f.dir + "/config" }, /application data/],
    [{ parent: f.dir + "/missing" }, /does not exist/],
    [{ parent: f.dir + "/claude" }, /Invalid working directory/],
    [{ parent: "project" }, /absolute/],
    [{ parent: undefined }, /parent directory/],
    [{ name: "字".repeat(100) }, /Cannot create this folder \(ENAMETOOLONG\)/],
    [{ mode: 0o777 }, /Unknown field/],
  ] as const) {
    const { status, body: answer } = await create(body);
    assert.equal(status, 409, JSON.stringify(body));
    assert.match(answer.error, reason, JSON.stringify(body));
  }
  assert.deepEqual(readdirSync(f.dir).sort(), before);
  // A name can have as many characters as promised.
  const { status, body } = await create({ name: "x".repeat(100) });
  assert.equal(status, 202, body.error);

  // A refusal leaves no receipt, so the same request can still succeed.
  const request = { requestId: uuid(), name: "taken" };
  mkdirSync(f.dir + "/taken");
  assert.equal((await create(request)).status, 409);
  rmSync(f.dir + "/taken", { recursive: true });
  assert.equal((await create(request)).status, 202);
  assert.equal((await create({ ...request, name: "other" })).status, 409);
  assert(!existsSync(f.dir + "/other"));
});

test("a new folder goes with the transaction that could not record it", (t) => {
  const state = process.env.AEOLUS_HOME!;
  mkdirSync(state, { recursive: true, mode: 0o700 });
  const db = new Store();
  t.after(() => db.db.close());
  const parent = directory("kept");
  const create = (name: string) => createDirectory(db, { parent, name });
  assert.throws(
    () =>
      db.tx(() => {
        assert.equal(create("new"), join(parent, "new"));
        assert(existsSync(join(parent, "new")));
        throw Error("No receipt");
      }),
    /No receipt/,
  );
  assert.deepEqual(readdirSync(parent), ["kept"]);
  db.tx(() => create("new"));
  assert.deepEqual(readdirSync(parent).sort(), ["kept", "new"]);
});
