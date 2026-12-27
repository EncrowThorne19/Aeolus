import { test } from "node:test";
import assert from "node:assert/strict";
import { inChinese } from "./client-language.ts";
// @ts-expect-error Shared modules run directly without a compilation step.
import { GENERAL } from "../client/grouping.js";
import {
  createProject,
  offered,
  OTHER,
  places,
  projectForm,
  projectValues,
  refusedProject,
  startable,
  // @ts-expect-error Shared modules run directly without a compilation step.
} from "../client/project.js";

const features = { environment: ["requiresConsole"] };

test("a new conversation offers each architect's own effort levels", () => {
  const profiles = [
    { adapter: "codex", model: null, levels: [] },
    {
      adapter: "claude",
      model: "sample",
      preferred: true,
      effort: "high",
      levels: ["low", "high"],
    },
  ];
  const form = projectForm({ profiles, mainstage: true });
  assert.equal(form.architect, "claude");
  assert.deepEqual(form.architects, [
    {
      value: "codex",
      label: "Codex",
      detail: "Default model",
      levels: [{ value: "", label: "Default" }],
    },
    {
      value: "claude",
      label: "Claude",
      detail: "sample",
      levels: [
        { value: "", label: "Default · high" },
        { value: "low", label: "low" },
        { value: "high", label: "high" },
      ],
    },
  ]);
  const closed = projectForm({ profiles, mainstage: false, features });
  assert.equal(closed.title, "Setup required");
  assert.equal(closed.notice, "Console disabled · Run aeolus setup console");
  // An older daemon starts conversations without a console.
  assert.equal(projectForm({ profiles, mainstage: false }).notice, undefined);
  assert.equal(
    inChinese(() => projectForm({ profiles }).title),
    "新建会话",
  );
});

test("a conversation needs a place and a message", () => {
  const values = {
    place: OTHER,
    cwd: " ~/shop ",
    title: "",
    text: " Fix it\n",
    architect: "claude",
    level: "",
  };
  const body = {
    text: " Fix it\n",
    title: "",
    profile: "claude",
    level: undefined,
  };
  for (const [change, place] of [
    [{}, { cwd: "~/shop" }],
    // What was typed before another choice stays out of the request.
    [{ place: "/work/api" }, { cwd: "/work/api" }],
    [{ place: GENERAL }, { general: true }],
  ])
    assert.deepEqual(createProject({ ...values, ...change }), {
      request: { path: "projects/create", body: { ...place, ...body } },
    });
  assert.equal(
    createProject({ ...values, level: "low" }).request.body.level,
    "low",
  );
  const place = "Choose a project or a folder";
  const cwd = "Enter a directory";
  const text = "Enter a message";
  for (const [change, missing] of [
    [{ cwd: " " }, { cwd }],
    [{ text: "\n" }, { text }],
    [
      { cwd: "", text: "" },
      { cwd, text },
    ],
    [{ place: "" }, { place }],
    [
      { place: "", text: "" },
      { place, text },
    ],
  ])
    assert.deepEqual(createProject({ ...values, ...change }), { missing });
});

const daemon = (count: number, ...offers: string[]) => ({
  features: { projects: offers },
  runs: [],
  inbox: [],
  subjects: [
    { id: "note", title: "Note", general: true, key: "/g/1", cwd: "/g/1" },
    ...Array.from({ length: count }, (_, i) => ({
      id: "p" + i,
      title: "Task " + i,
      key: "/work/p" + i,
      cwd: `/work/p${i}/src`,
      last: { at: i + 1 },
    })),
  ],
});

test("the form offers General, and the last projects", () => {
  const labels = (state: object, chosen = "", all = false) => {
    const { options, more } = offered(places(state), chosen, all);
    return [options.map((o: any) => o.label).join(" "), more];
  };
  const all = ["general", "directories"];
  assert.deepEqual(labels(daemon(2, ...all)), ["General p1 p0", undefined]);
  assert.deepEqual(labels(daemon(0, ...all)), ["General", undefined]);
  assert.deepEqual(labels(daemon(7, ...all)), ["General p6 p5 p4 p3 p2", 7]);
  // The one that is chosen is not hidden behind "Show all".
  assert.deepEqual(labels(daemon(7, ...all), "/work/p0"), [
    "General p6 p5 p4 p3 p2 p0",
    7,
  ]);
  assert.deepEqual(labels(daemon(7, ...all), "", true), [
    "General p6 p5 p4 p3 p2 p1 p0",
    undefined,
  ]);
  const { known, browses, general } = places(daemon(1, ...all));
  assert.deepEqual(known, [{ value: "/work/p0", label: "p0" }]);
  assert.deepEqual([browses, general], [true, true]);
});

test("an older daemon takes a known project or a typed directory", () => {
  const old = places(daemon(1));
  assert.deepEqual([old.browses, old.general], [false, false]);
  assert.deepEqual(
    offered(old, "", false).options.map((o: any) => o.value),
    ["/work/p0"],
  );
  // Without a project there is only the directory, and nothing to choose.
  const empty = places(daemon(0));
  assert.deepEqual(offered(empty, "", false).options, []);
  assert.equal(projectValues(projectForm({}), empty).place, OTHER);
  assert.equal(startable(daemon(0), GENERAL), false);
  assert.equal(startable(daemon(0, "general"), GENERAL), true);
  assert.equal(startable(daemon(0), "/work/p0"), true);
  // Nothing is known of its directory.
  assert.equal(startable(daemon(0, "general"), ""), false);
});

test("a kept place is still where it was", () => {
  const all = places(daemon(1, "general"));
  const place = (kept: object | null, offer = all) => {
    const values = projectValues(projectForm({}), offer, kept);
    return [values.place, values.cwd];
  };
  assert.deepEqual(place(null), ["", ""]);
  assert.deepEqual(place({ place: GENERAL, cwd: "~/a" }), [GENERAL, "~/a"]);
  assert.deepEqual(place({ place: "/work/p0" }), ["/work/p0", ""]);
  assert.deepEqual(place({ place: OTHER }), [OTHER, ""]);
  // Its last conversation is gone, and the directory is not.
  assert.deepEqual(place({ place: "/work/gone", cwd: "~/a" }), [
    OTHER,
    "/work/gone",
  ]);
  // An older app kept only a directory.
  assert.deepEqual(place({ cwd: "~/a" }), [OTHER, "~/a"]);
  const old = places(daemon(1));
  assert.deepEqual(place({ place: GENERAL }, old), ["", ""]);
  assert.deepEqual(place({ place: GENERAL, cwd: "~/a" }, old), [OTHER, "~/a"]);
});

test("a kept form returns with what is still offered", () => {
  const offer = (adapter: string, levels: string[], change = {}) => ({
    adapter,
    levels,
    ...change,
  });
  const form = (...profiles: object[]) => projectForm({ profiles });
  const both = form(
    offer("codex", ["low"]),
    offer("claude", ["low", "high"], { preferred: true }),
  );
  const nowhere = places(daemon(0, "general"));
  const kept = {
    place: OTHER,
    cwd: "~/shop",
    title: "Shop",
    text: "Fix it",
    architect: "codex",
    level: "low",
  };
  assert.deepEqual(projectValues(both, nowhere, kept), kept);
  assert.deepEqual(projectValues(both, nowhere), {
    place: "",
    cwd: "",
    title: "",
    text: "",
    architect: "claude",
    level: "",
  });
  // The typed text stays when the choice beside it is gone.
  assert.deepEqual(
    projectValues(form(offer("claude", ["high"])), nowhere, kept),
    {
      ...kept,
      architect: "claude",
      level: "",
    },
  );
  assert.equal(projectValues(form(), nowhere, kept).architect, "");
  assert.equal(projectValues(form(), nowhere, kept).text, "Fix it");
});

test("a refusal is explained at the directory if that is the reason", () => {
  for (const [note, cwd] of [
    [
      "Error: ENOENT: no such file or directory, lstat '/tmp/missing'",
      "This directory does not exist",
    ],
    ["Error: Invalid working directory", "This directory does not exist"],
    [
      "Error: EACCES: permission denied, lstat '/root/a'",
      "The daemon cannot open this directory",
    ],
    ["Error: Specify an absolute working directory", "Start with / or ~/"],
    [
      "Error: Cannot read this directory (EACCES)",
      "The daemon cannot open this directory",
    ],
    [
      "Error: Cannot run in an application data directory",
      "Aeolus keeps its own data in this directory",
    ],
  ])
    assert.deepEqual(refusedProject(note), { cwd });
  for (const note of ["Offline. Draft kept.", "Response not confirmed"])
    assert.deepEqual(refusedProject(note), { form: note });
});
