import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTitle, validTitle } from "../src/core/title.ts";
// @ts-expect-error Browser modules run directly without a compilation step.
import * as web from "../client/rename.js";
// @ts-expect-error Browser modules run directly without a compilation step.
import { problem } from "../client/commands.js";

const daemon = (change = {}): any => ({
  features: { subjects: ["rename"] },
  subjects: [{ id: "s", title: "Parser", naming: "generated", ...change }],
});

test("the field follows the title until the user types", () => {
  assert.deepEqual(web.renaming(daemon(), "s"), {
    title: "Parser",
    automatic: false,
    missing: undefined,
  });
  assert.equal(web.renaming(daemon({ title: "New" }), "s").title, "New");
  assert.equal(
    web.renaming(daemon({ title: "New" }), "s", "Mine").title,
    "Mine",
  );
  assert.equal(web.renaming(daemon(), "s", "").title, "");
});

test("only a name that the user gave can become an automatic one", () => {
  for (const naming of ["generated", "deferred", undefined])
    assert.equal(web.renaming(daemon({ naming }), "s").automatic, false);
  const manual = daemon({ naming: "manual" });
  assert.equal(web.renaming(manual, "s").automatic, true);
  assert.equal(web.renaming(daemon(), "s", "  ").missing, "Type a name.");
  assert.equal(
    web.renaming(manual, "s", " ").missing,
    "Type a name or choose an automatic one.",
  );
});

test("an older daemon and a conversation that is gone have no form", () => {
  assert.equal(web.renaming({ ...daemon(), features: {} }, "s"), undefined);
  assert.equal(web.renaming(daemon(), "gone"), undefined);
  assert.equal(web.renaming(daemon(), "main"), undefined);
  assert.equal(web.renamable({ subjects: [] }, "s"), false);
});

test("a request has either a name without blanks around it or the wish for one", () => {
  assert.deepEqual(web.rename("s", "  Notes "), {
    request: { path: "subjects/s/rename", body: { title: "Notes" } },
    done: "Renamed · Notes",
  });
  assert.deepEqual(web.rename("s"), {
    request: { path: "subjects/s/rename", body: { automatic: true } },
    done: "Aeolus names this conversation again.",
  });
});

test("the reason of the daemon has a translation, and a lost answer says what a press does", () => {
  const chinese = JSON.parse(readFileSync("ui/zh-CN.json", "utf8"));
  assert.throws(
    () => setTitle({} as any, {} as any, "x".repeat(web.LONGEST + 1), "manual"),
    (error: Error) => {
      assert.equal(
        problem({ note: String(error), refused: true }),
        error.message,
      );
      return !!chinese[error.message];
    },
  );
  assert.equal(validTitle("x".repeat(web.LONGEST)), true);
  assert.match(problem({ note: "Response not confirmed" }), /^Not confirmed/);
  assert.equal(problem({ result: {} }), undefined);
});
