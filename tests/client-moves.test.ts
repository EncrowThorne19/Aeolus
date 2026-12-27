import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Shared modules run directly without a compilation step.
import { groupMoves, moves } from "../client/moves.js";

test("only a row that moved by itself gets another key", () => {
  const keys = moves();
  assert.deepEqual(keys(["a", "b", "c", "d"]), ["a", "b", "c", "d"]);
  // From the end to the top. A second drawing of it changes nothing.
  const top = ["d#1", "a", "b", "c"];
  assert.deepEqual(keys(["d", "a", "b", "c"]), top);
  assert.deepEqual(keys(["d", "a", "b", "c"]), top);
  // From the top to the end, while one row goes and another one comes.
  assert.deepEqual(keys(["a", "x", "c", "d"]), ["a", "x", "c", "d#2"]);
  // One that comes back begins again.
  assert.deepEqual(keys(["a", "c"]), ["a", "c"]);
  assert.deepEqual(keys(["d", "a", "c"]), ["d", "a", "c"]);
  assert.deepEqual(keys([]), []);
});

test("as few rows as possible get another key", () => {
  const ids = Array.from({ length: 200 }, (_, i) => "row" + i);
  const keys = moves();
  keys(ids);
  const moved = [150, 3, 80];
  const next = [
    ...moved.map((i) => ids[i]),
    ...ids.filter((_, i) => !moved.includes(i)),
  ];
  const changed = keys(next).filter((key: string) => key.includes("#"));
  assert(changed.length <= moved.length, changed.join());
  assert.equal(new Set(keys(next)).size, ids.length);
});

test("a group that moves leaves the rows of the others alone", () => {
  const keys = groupMoves();
  const group = (key: string, ...rows: string[]) => ({
    key,
    data: rows.map((key) => ({ key })),
  });
  const named = (...groups: object[]) => {
    const { sections, rows } = keys(groups);
    return [sections, [...rows.values()]];
  };
  const [shop, docs] = [group("shop", "a", "b"), group("docs", "c")];
  assert.deepEqual(named(shop, docs), [
    ["shop", "docs"],
    ["a", "b", "c"],
  ]);
  assert.deepEqual(named(docs, shop), [
    ["docs#1", "shop"],
    ["c", "a", "b"],
  ]);
  assert.deepEqual(named(docs, group("shop", "b", "a")), [
    ["docs#1", "shop"],
    ["c", "b#1", "a"],
  ]);
  // A folded one has no rows, and they begin again.
  assert.deepEqual(named(docs, group("shop")), [["docs#1", "shop"], ["c"]]);
  assert.deepEqual(named(docs, shop)[1], ["c", "a", "b"]);
});
