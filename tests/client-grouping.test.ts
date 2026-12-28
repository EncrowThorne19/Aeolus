import { test } from "node:test";
import assert from "node:assert/strict";
import { inChinese } from "./client-language.ts";
// @ts-expect-error Shared modules run directly without a compilation step.
import { brief } from "../client/archive.js";
// @ts-expect-error Shared modules run directly without a compilation step.
import { inbox } from "../client/decision.js";
// @ts-expect-error Shared modules run directly without a compilation step.
import { labels } from "../client/delegation.js";
import {
  folding,
  foldedKey,
  home,
  names,
  projects,
  twins,
  // @ts-expect-error Shared modules run directly without a compilation step.
} from "../client/grouping.js";
// @ts-expect-error Shared modules run directly without a compilation step.
import { conversationMenu } from "../client/menu.js";
// @ts-expect-error Shared modules run directly without a compilation step.
import { since } from "../client/model.js";
// @ts-expect-error Shared modules run directly without a compilation step.
import { header, menu } from "../client/navigation.js";
// @ts-expect-error Shared modules run directly without a compilation step.
import { search } from "../client/search.js";
// @ts-expect-error Shared modules run directly without a compilation step.
import { transcript } from "../client/transcript.js";

type Change = Record<string, unknown>;
const subject = (id: string, key?: string, at?: number, change?: Change) => ({
  id,
  title: "Title " + id,
  adapter: "claude",
  ...(key && { key, cwd: key }),
  ...(at && { last: { at } }),
  ...change,
});
const state = (subjects: object[], change: Change = {}) => ({
  subjects,
  runs: [],
  inbox: [],
  entries: [],
  ...change,
});
const order = (state: object) =>
  projects(state).map((p: any) => [
    p.label,
    ...p.subjects.map((s: any) => s.id),
  ]);

test("projects follow the user's last message, and General comes after them", () => {
  const general = { general: true, key: "/data/general/2026-03-12-aaaaaaaa" };
  const all = state([
    subject("a", "/work/shop", 10),
    subject("b", "/work/docs", 30),
    subject("c", undefined, 99, general),
    subject("d", "/work/shop", 40),
    subject("e", undefined, 5, { ...general, key: "/data/general/other" }),
    subject("f", "/work/lab"),
  ]);
  assert.deepEqual(order(all), [
    ["shop", "d", "a"],
    ["docs", "b"],
    ["lab", "f"],
    ["General", "c", "e"],
  ]);
  assert.equal(
    inChinese(() => order(all).at(-1)[0]),
    "通用",
  );
  // A folder inside a project belongs to it.
  const inner = subject("g", "/work/shop", 50, { cwd: "/work/shop/api" });
  assert.equal(home(inner), "/work/shop");
  assert.deepEqual(order(state([...all.subjects, inner]))[0], [
    "shop",
    "g",
    "d",
    "a",
  ]);
});

test("no line about a conversation in General shows the name of its folder", () => {
  const cwd = "/data/general/2026-03-12-aaaaaaaa";
  const talk = subject("talk", cwd, 10, { title: "A talk", general: true });
  const old = { ...talk, id: "old", title: "An old talk" };
  const all = state([talk], {
    inputs: [],
    profiles: [],
    features: { subjects: ["archive", "restore"] },
    archived: [old],
    exchanges: [],
    entries: [
      { id: "ask", subject: "talk", run: "r", role: "You", text: "Go", at: 1 },
    ],
    inbox: [
      { id: "n", source: "r", subject: "talk", kind: "unread", text: "Yes" },
    ],
    timeline: [{ target: 0, entries: [0] }],
  });
  const lines = () => [
    header(all, "chat", "talk").crumb,
    menu(all, "chat", "talk").find((g: any) => g.title).detail,
    conversationMenu(all, "talk", { enabled: true, label: "On" }).place,
    transcript().view(all, "main").rows[0].source.label,
    inbox(all)[0].rows[0].source.text,
    brief(old, 0),
    search(all, "").groups[0].rows[0].text.before,
    search(all, "old talk").groups[0].rows[0].text.before,
  ];
  assert.deepEqual(lines(), [
    "General",
    "General · Claude",
    "General",
    "General · A talk",
    "Claude · General",
    "General",
    "General",
    "General",
  ]);
  assert.equal(inChinese(lines)[0], "通用");
  // The directory itself stays at hand.
  assert.equal(header(all, "chat", "talk").hint, cwd);
  assert.equal(search(all, "03-12").groups[0].rows[0].text.match, "03-12");
});

test("what waits for the user comes first in its project, then other work", () => {
  const subjects = ["a", "b", "c", "d", "e", "f"].map((id, i) =>
    subject(id, "/work/shop", 100 - i),
  );
  const run = (id: string, status: string, change: Change = {}) => ({
    id: "run-" + id,
    subject: id,
    status,
    ...change,
  });
  const notice = (id: string, change: Change) => ({
    id: "note-" + id,
    subject: id,
    kind: "question",
    text: "?",
    ...change,
  });
  const runs = [
    run("c", "running"),
    run("e", "waiting"),
    run("d", "completed"),
    // A decision that the user ignores leaves the work in its place.
    run("f", "uncertain"),
  ];
  const inbox = [
    notice("b", { needs: true }),
    notice("d", {}),
    notice("f", { needs: true, muted: true }),
  ];
  const busy = state(subjects, { runs, inbox });
  assert.deepEqual(order(busy), [["shop", "b", "c", "e", "f", "a", "d"]]);
  // A model that writes moves nothing, neither here nor among the projects.
  const written = subjects.map((s, i) => ({
    ...s,
    last: { ...(s as any).last, text: "Answer " + i },
  }));
  assert.deepEqual(order({ ...busy, subjects: written }), order(busy));
  // The state itself keeps its order.
  assert.deepEqual(
    subjects.map((s) => s.id),
    ["a", "b", "c", "d", "e", "f"],
  );
});

test("an older daemon gives the directory and the order of its snapshot", () => {
  const old = (id: string, cwd?: string) => ({ id, title: id, cwd });
  assert.deepEqual(
    order(
      state([
        old("a", "/work/shop"),
        old("b", "/work/docs"),
        old("c"),
        old("d", "/work/shop"),
      ]),
    ),
    // One without a directory has no project to stand below.
    [
      ["", "c"],
      ["shop", "a", "d"],
      ["docs", "b"],
    ],
  );
  assert.deepEqual(order(state([])), []);
});

test("folders of the same name show what is above them", () => {
  const all = (...paths: string[]) => {
    const found = names(paths);
    return paths.map((path) => found.get(path));
  };
  assert.deepEqual(all("/work/shop", "/work/docs"), ["shop", "docs"]);
  assert.deepEqual(all("/a/api", "/b/docs", "/b/api"), [
    "a/api",
    "docs",
    "b/api",
  ]);
  // As many as it takes, and no more than there are.
  assert.deepEqual(all("/x/a/api", "/y/a/api"), ["x/a/api", "y/a/api"]);
  assert.deepEqual(all("/api", "/b/api", "/"), ["api", "b/api", "/"]);
});

test("equal titles show their day in General, or else a short ID", () => {
  const same = (id: string, change: Change = {}) => ({
    ...subject(id, "/work/shop"),
    title: "Fix it",
    ...change,
  });
  const marks = (...all: object[]) => [...twins(all)];
  assert.deepEqual(marks(same("12345678-a"), subject("other")), []);
  assert.deepEqual(marks(same("12345678-a"), same("87654321-b")), [
    ["12345678-a", "12345678"],
    ["87654321-b", "87654321"],
  ]);
  const born = (id: string, day: string) =>
    same(id, { general: true, cwd: `/data/general/${day}-${id}` });
  const [first, second] = [
    born("aaaaaaaa", "2026-03-12"),
    born("bbbbbbbb", "2026-04-02"),
  ];
  assert.deepEqual(marks(first, second), [
    ["aaaaaaaa", "03-12"],
    ["bbbbbbbb", "04-02"],
  ]);
  // A day that they share, or that one does not have, says nothing.
  for (const other of [
    born("cccccccc", "2026-03-12"),
    same("cccccccc", { general: true, cwd: "/data/elsewhere" }),
  ])
    assert.deepEqual(marks(first, other), [
      ["aaaaaaaa", "aaaaaaaa"],
      ["cccccccc", "cccccccc"],
    ]);
});

test("a row says whether its architect can delegate", () => {
  const off = { delegation: "off" };
  const all = state(
    [subject("a"), subject("b", "/b", 1, off), subject("c", "/c", 1, off)],
    {
      features: { subjects: ["configure"] },
      runs: [{ id: "r", subject: "c", status: "delegated" }],
    },
  );
  const said = (change: Change = {}) =>
    [...labels({ ...all, ...change })].map(([id, { key, label }]: any) => [
      id,
      key,
      label,
    ]);
  assert.deepEqual(said(), [
    ["a", "on", "Can delegate"],
    ["b", "off", "No delegation"],
    ["c", "finishing", "Finishing jobs"],
  ]);
  assert.deepEqual(
    inChinese(() => said().map(([, , label]: any) => label)),
    ["可委派", "不委派", "委派收尾中"],
  );
  assert.deepEqual(said({ delegationAvailable: false }), []);
  // Without the switch nothing can say that it is on.
  assert.deepEqual(
    said({ features: undefined }).map(([id]: any) => id),
    ["b", "c"],
  );
});

test("the folded projects are kept for this device until they are gone", () => {
  const values = new Map<string, string>();
  const store = {
    get: (key: string) => values.get(key) ?? null,
    set: (key: string, value: string) => void values.set(key, value),
    remove: (key: string) => void values.delete(key),
  };
  const both = state([subject("a", "/a"), subject("b", "/b")]);
  const first = folding(store);
  assert.deepEqual(first.follow(both), []);
  assert.deepEqual(first.fold("/a", true), ["/a"]);
  assert.deepEqual(first.fold("/b", true), ["/a", "/b"]);
  assert.deepEqual(first.fold("/b", true), ["/a", "/b"]);
  // After a restart, and with one conversation less.
  const second = folding(store);
  const seen = second.follow(both);
  assert.deepEqual(seen, ["/a", "/b"]);
  assert.equal(second.follow(both), seen);
  assert.deepEqual(second.follow(state([subject("a", "/a")])), ["/a"]);
  assert.deepEqual(folding(store).follow(both), ["/a"]);
  assert.deepEqual(second.fold("/a", false), []);
  assert.equal(values.has(foldedKey), false);
  for (const damaged of ["{", "7", '["/a", 3]', "null"]) {
    values.set(foldedKey, damaged);
    assert.deepEqual(
      folding(store).follow(both),
      damaged.startsWith("[") ? ["/a"] : [],
    );
  }
});

test("the time at the end of a row changes once a minute at most", () => {
  const minute = 60_000;
  assert.deepEqual(
    [-5, 0, minute - 1, minute, 59 * minute, 60 * minute, 50 * 60 * minute].map(
      since,
    ),
    ["<1m", "<1m", "<1m", "1m", "59m", "1h", "2d"],
  );
});
