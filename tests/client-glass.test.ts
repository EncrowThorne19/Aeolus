import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const module = "app/modules/aeolus-glass/";
const read = (path: string) => readFileSync(path, "utf8");
const names = (text: string, pattern: RegExp) =>
  [...text.matchAll(pattern)].map(([, name]) => name).sort();

// Expo builds what the configuration names. The generated project's folder
// has the same name as the module's, and Git must ignore only the first.
test("the Android glass is part of the repository and of the build", () => {
  const { android, platforms } = JSON.parse(
    read(module + "expo-module.config.json"),
  );
  assert.deepEqual(platforms, ["android"]);
  assert.equal(android.modules.length, 1);
  const tracked = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", module],
    { encoding: "utf8" },
  ).split("\n");
  const source =
    module +
    "android/src/main/kotlin/" +
    android.modules[0].replaceAll(".", "/") +
    ".kt";
  for (const file of [source, module + "android/build.gradle"])
    assert(tracked.includes(file), file);
  assert.equal(
    execFileSync("git", ["check-ignore", "app/android/build.gradle"], {
      encoding: "utf8",
    }).trim(),
    "app/android/build.gradle",
  );
});

// React Native finds a view by its name at run time only, and a release build
// renames the classes.
test("every native view and property of the glass has the name that the app uses", () => {
  const app = read("app/src/ui/Glass.android.tsx");
  const kotlin = read(
    module +
      "android/src/main/kotlin/io/github/troymitchell/aeolus/glass/GlassModule.kt",
  );
  const used = names(app, /"AeolusGlass",\s*"(\w+)"/g);
  assert.deepEqual(used, ["Pane", "Source", "Tabs"]);
  assert.deepEqual(
    names(kotlin, /\bName\("(\w+)"\)/g),
    ["AeolusGlass", ...used].sort(),
  );
  assert.equal(names(kotlin, /\b(View)\(\w+::class\)/g).length, used.length);
  for (const name of [
    ...names(kotlin, /\bProp\("(\w+)"\)/g),
    ...names(kotlin, /\bEvents\("(\w+)"\)/g),
  ])
    assert.match(app, new RegExp(`\\b${name}\\b`), name);
});
