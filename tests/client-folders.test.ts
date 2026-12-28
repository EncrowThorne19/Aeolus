// The folder browser of a new conversation, against answers in any order.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error Browser modules run directly without a compilation step.
import { folderBrowser } from "../client/folders.js";

const tree: Record<string, string[]> = {
  "/": ["home"],
  "/home": ["lea"],
  "/home/lea": ["notes", "work"],
  "/home/lea/notes": [],
  "/home/lea/work": ["api", "shop"],
};
const refused = (message: string) =>
  Object.assign(Error(message), { rejected: true });

/** A daemon with this `tree`. Its answers wait while there is a `gate`. */
function browser(change: object = {}) {
  const asked: string[] = [];
  const sent: object[] = [];
  let drawn = 0;
  const host = {
    gate: undefined as Promise<void> | undefined,
    down: false,
    async api(path: string) {
      const url = new URL(path, "http://daemon.test");
      const at = url.searchParams.get("path") ?? "/home/lea";
      asked.push(url.searchParams.get("path") ?? "~");
      const { gate, down } = host;
      await gate;
      if (down) throw Error("Failed to fetch");
      const folders = tree[at];
      if (!folders) throw refused("Error: This directory does not exist");
      return { path: at, folders };
    },
    async settle(_: string, body: any): Promise<object> {
      sent.push(body);
      return { result: { path: body.parent + "/" + body.name } };
    },
    changed: () => drawn++,
    ...change,
  };
  const own = folderBrowser(host);
  const labels = (key: "crumbs" | "folders") =>
    own.view()[key].map((f: any) => f.label);
  return { ...own, host, asked, sent, labels, drawn: () => drawn };
}

test("it begins at home, and every folder and every step above it opens", async () => {
  const b = browser();
  assert.equal(b.view().path, undefined);
  const opening = b.open();
  assert.equal(b.view().busy, true);
  await opening;
  assert.equal(b.view().path, "/home/lea");
  assert.equal(b.view().busy, false);
  assert.deepEqual(b.labels("crumbs"), ["/", "home", "lea"]);
  assert.deepEqual(b.view().folders, [
    { path: "/home/lea/notes", label: "notes" },
    { path: "/home/lea/work", label: "work" },
  ]);
  await b.open(b.view().folders[0].path);
  assert.equal(b.view().empty, "No folders here");
  await b.open(b.view().crumbs[0].path);
  assert.deepEqual(b.view().folders, [{ path: "/home", label: "home" }]);
  assert.deepEqual(b.asked, ["~", "/home/lea/notes", "/"]);
});

test("a path that is not there leads home and says so", async () => {
  const b = browser();
  await b.open("~/gone & lost");
  assert.deepEqual(b.asked, ["~/gone & lost", "~"]);
  assert.equal(b.view().path, "/home/lea");
  assert.equal(b.view().note, "This directory does not exist");
  await b.open("/home");
  assert.equal(b.view().note, undefined);
  // Later the listing that was there stays.
  await b.open("/home/gone");
  assert.equal(b.view().path, "/home");
  assert.equal(b.view().note, "This directory does not exist");
  assert.equal(b.asked.at(-1), "/home/gone");
});

test("a lost answer keeps the folder that is open", async () => {
  const b = browser();
  b.host.down = true;
  await b.open("/home");
  assert.equal(b.view().path, undefined);
  assert.equal(b.view().busy, false);
  assert.equal(b.view().note, "Could not read the folders.");
  // The daemon may be there, so nothing else is asked for.
  assert.equal(b.asked.length, 1);
  b.host.down = false;
  await b.open("/home");
  b.host.down = true;
  await b.open("/");
  assert.equal(b.view().path, "/home");
  assert.equal(b.view().note, "Could not read the folders.");
});

test("only the folder that was pressed last opens", async () => {
  const b = browser();
  await b.open();
  const slow = Promise.withResolvers<void>();
  b.host.gate = slow.promise;
  const first = b.open("/home/lea/work");
  b.host.gate = undefined;
  await b.open("/home");
  assert.equal(b.view().path, "/home");
  slow.resolve();
  await first;
  assert.equal(b.view().path, "/home");
  // Nor does one draw a browser that is closed.
  const late = Promise.withResolvers<void>();
  b.host.gate = late.promise;
  const last = b.open("/");
  const drawn = b.drawn();
  b.close();
  late.resolve();
  await last;
  assert.equal(b.drawn(), drawn);
});

test("a new folder opens, and a refusal has its reason", async () => {
  const b = browser();
  await b.open("/home/lea");
  tree["/home/lea/draft"] = [];
  assert.equal(await b.create(" draft "), undefined);
  assert.deepEqual(b.sent, [{ parent: "/home/lea", name: "draft" }]);
  assert.equal(b.view().path, "/home/lea/draft");
  const chinese = JSON.parse(readFileSync("ui/zh-CN.json", "utf8"));
  for (const [outcome, reason] of [
    [
      {
        refused: true,
        note: "Error: A file or folder with this name exists already",
      },
      "A file or folder with this name exists already",
    ],
    [
      { refused: true, note: "Error: Cannot create this folder (EACCES)" },
      "The daemon cannot create a folder here",
    ],
    [
      { note: "Response not confirmed" },
      "Not confirmed. Press again to send the same request.",
    ],
  ] as const) {
    const refusing = browser({ settle: async () => outcome });
    await refusing.open("/home");
    assert.equal(await refusing.create("a"), reason);
    assert.equal(refusing.view().path, "/home");
    assert(chinese[reason], reason);
  }
});

test("a long listing says that there is more", async () => {
  const b = browser({
    api: async () => ({ path: "/data", folders: ["a"], truncated: true }),
  });
  await b.open("/data");
  assert.match(b.view().more, /^Not all folders are listed\./);
  assert.equal(b.view().empty, undefined);
});
