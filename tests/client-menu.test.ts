import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Browser modules run directly without a compilation step.
import { conversationMenu, left, spot, unread } from "../client/menu.js";
// @ts-expect-error Browser modules run directly without a compilation step.
import { delegationSwitch } from "../client/delegation.js";

const run = {
  id: "r",
  subject: "s",
  attempt: "a",
  status: "running",
  text: "Go on",
};
const notice = (id: string, change = {}) => ({
  id,
  source: "r",
  subject: "s",
  kind: "unread",
  text: "Done",
  ...change,
});
function daemon(change = {}): any {
  return {
    throughSeq: 1,
    profiles: [],
    entries: [],
    inputs: [],
    exchanges: [],
    runs: [],
    inbox: [],
    archived: [],
    features: {
      subjects: ["configure", "rename", "archive", "restore", "delete"],
    },
    delegationAvailable: true,
    subjects: [
      { id: "s", title: "Parser", adapter: "claude", cwd: "/work/parser" },
      { id: "t", title: "Other", adapter: "claude", cwd: "/work/other" },
    ],
    ...change,
  };
}
const menu = (state: any, id = "s", online = true) =>
  conversationMenu(state, id, delegationSwitch(id).describe(state, online));
const rows = (state: any, id?: string, online?: boolean) =>
  menu(state, id, online).groups.map((group: any) =>
    group.rows.map((row: any) => row.key),
  );

test("the menu has the same order and only what is possible now", () => {
  assert.deepEqual(rows(daemon()), [
    ["open", "rename", "delegation", "configure"],
    ["new"],
    ["archive", "delete"],
  ]);
  const busy = daemon({
    runs: [run],
    inbox: [notice("n"), notice("other", { subject: "t" })],
  });
  assert.deepEqual(rows(busy), [
    ["open", "rename", "delegation", "configure", "read", "stop"],
    ["new"],
    ["archive", "delete"],
  ]);
  assert.deepEqual(rows(busy, "t"), [
    ["open", "rename", "delegation", "configure", "read"],
    ["new"],
    ["archive", "delete"],
  ]);
  const { title, directory, groups } = menu(busy);
  assert.deepEqual([title, directory], ["Parser", "/work/parser"]);
  assert.deepEqual(
    groups.flatMap((g: any) => g.rows.filter((r: any) => r.danger)),
    [{ key: "delete", label: "Delete", icon: "trash", danger: true }],
  );
  assert.equal(menu(busy, "main"), undefined);
  assert.equal(menu(busy, "gone"), undefined);
});

test("an older daemon and a turn that already stops offer less", () => {
  assert.deepEqual(rows(daemon({ features: {} })), [["open"], ["new"]]);
  assert.deepEqual(rows(daemon({ delegationAvailable: false })), [
    ["open", "rename", "configure"],
    ["new"],
    ["archive", "delete"],
  ]);
  // General takes another one only from a daemon that knows it.
  const general = { id: "s", title: "Notes", cwd: "/g/1", general: true };
  const offers = (projects?: string[]) =>
    rows(daemon({ features: { projects }, subjects: [general] }));
  assert.deepEqual(offers(), [["open"]]);
  assert.deepEqual(offers(["general"]), [["open"], ["new"]]);
  for (const change of [{ cancel: true }, { status: "uncertain" }])
    assert.equal(
      rows(daemon({ runs: [{ ...run, ...change }] }))
        .flat()
        .includes("stop"),
      false,
    );
});

test("what needs a decision and what is ignored is not marked as read", () => {
  const state = daemon({
    inbox: [
      notice("q", { kind: "question", needs: true }),
      notice("m", { muted: true }),
      notice("a"),
      notice("other", { subject: "t" }),
      notice("b"),
    ],
  });
  assert.deepEqual(
    unread(state, "s").map((item: any) => item.id),
    ["a", "b"],
  );
  state.inbox.splice(2);
  assert.equal(rows(state).flat().includes("read"), false);
});

test("the switch in the menu shows its value, a change on its way and a failure", () => {
  const state = daemon();
  const change = delegationSwitch("s");
  const row = (online = true) => {
    const { groups } = conversationMenu(
      state,
      "s",
      change.describe(state, online),
    );
    const { value, detail, disabled } = groups[0].rows[2];
    return [value, detail, disabled];
  };
  assert.deepEqual(row(), ["On", undefined, false]);
  assert.equal(change.busy(), false);
  change.begin(state, true, () => "id");
  assert.equal(change.busy(), true);
  assert.deepEqual(row(), ["Saving…", undefined, true]);
  // The answer is there, the snapshot is not.
  change.accept(state, { throughSeq: 2 });
  assert.equal(change.busy(), true);
  assert.deepEqual(row(), ["Saving…", undefined, true]);
  state.subjects[0].delegation = "off";
  state.throughSeq = 2;
  change.observe(state);
  assert.equal(change.busy(), false);
  assert.deepEqual(row(), ["Off", undefined, false]);
  change.begin(state, true, () => "id");
  change.fail(state, "The daemon refused it");
  assert.deepEqual(row(), ["Off", "The daemon refused it", false]);
  assert.equal(row(false)[2], true);
});

test("a menu whose conversation is gone says where it is", () => {
  const state = daemon({ archived: [{ id: "x", title: "Old", at: 1 }] });
  assert.equal(left(state, "x"), "Archived · Old");
  assert.equal(left(state, "y"), "This conversation is deleted.");
});

test("a menu opens beside its row and stays inside the window", () => {
  const size = { width: 300, height: 200 };
  const window = { width: 1000, height: 800 };
  const at = (x: number, y: number, width?: number, height?: number) =>
    spot({ x, y, width, height }, size, window);
  assert.deepEqual(at(100, 90), { top: 90, left: 100, from: "top left" });
  assert.deepEqual(at(40, 90, 28, 28), {
    top: 118,
    left: 40,
    from: "top left",
  });
  // Its right side is in line with a button at the right edge.
  assert.deepEqual(at(950, 90, 28, 28), {
    top: 118,
    left: 678,
    from: "top right",
  });
  assert.deepEqual(at(990, 90), { top: 90, left: 690, from: "top right" });
  assert.deepEqual(at(40, 700, 28, 28), {
    top: 500,
    left: 40,
    from: "bottom left",
  });
  assert.deepEqual(at(999, 799), {
    top: 599,
    left: 692,
    from: "bottom right",
  });
  assert.deepEqual(at(0, 0), { top: 8, left: 8, from: "top left" });
  // No room on either side: as near as the edges allow.
  assert.deepEqual(spot({ x: 10, y: 150 }, size, { width: 320, height: 300 }), {
    top: 92,
    left: 10,
    from: "top left",
  });
  assert.deepEqual(spot({ x: 5, y: 90 }, size, { width: 280, height: 160 }), {
    top: 8,
    left: 8,
    from: "top left",
  });
});
