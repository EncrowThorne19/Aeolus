// The live cases against a scripted model, so that a paid run cannot fail on
// their own data. No request leaves this process.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Exchange, Subject } from "../src/core/db.ts";
import type { Inference, ModelRequest } from "../src/contracts/model.ts";
import type { RunScenario } from "./live/topics.ts";

const root = mkdtempSync(join(tmpdir(), "aeolus-places-"));
after(() => rmSync(root, { recursive: true, force: true }));
process.env.HOME = root;
process.env.AEOLUS_HOME = join(root, "state");
process.env.AEOLUS_CONFIG = join(root, "config", "config.json");
const { home } = await import("../src/core/config.ts");
assert.equal(home, process.env.AEOLUS_HOME);
const { Store } = await import("../src/core/db.ts");
const { loadModels } = await import("../src/core/models.ts");
const { ModelService } = await import("../src/modules/models/index.ts");
const { MainStage } = await import("../src/modules/mainstage/queue.ts");
const { checkPlaces, placeCases, placeCalls } =
  await import("./live/places.ts");

type Reply = (request: ModelRequest, exchangeId: string) => Inference;
function runner(reply: Reply) {
  const calls: string[] = [];
  const run: RunScenario = async (name, check) => {
    mkdirSync(home);
    const db = new Store();
    const models = new ModelService(
      new Map([
        [
          "openai-compatible",
          async () => ({
            async infer({ model }, req) {
              calls.push(name);
              const id = /exchangeId=([\w-]+)/.exec(req.system)?.[1] ?? "";
              return { model, output: reply(req, id) };
            },
          }),
        ],
      ]),
    );
    const stage = new MainStage(
      db,
      {
        dir: root,
        architect: { adapter: "claude" },
        executors: {},
        models: loadModels(root, {
          fast: { model: "fixture", baseUrl: "http://127.0.0.1:1/v1" },
        }),
      },
      () => assert.fail("The cases must stop before dispatch"),
      models,
    );
    const subject: Subject = {
      id: randomUUID(),
      session: randomUUID(),
      title: "Sample",
      cwd: root,
      key: root,
      adapter: "fixture",
      turns: 0,
      resume: false,
    };
    try {
      await check({
        db,
        stage,
        subject,
        models,
        async ask(text) {
          const { exchangeId } = stage.accept(text);
          const x = db.get<Exchange>("exchanges", exchangeId);
          return { x, plan: await stage.branch(x) };
        },
      });
    } finally {
      stage.stop();
      models.stop();
      db.db.close();
      rmSync(home, { recursive: true, force: true });
    }
  };
  return { run, calls };
}

// The first accepted result of each case, as a good model would ask for it.
const good: Reply = ({ text, history, tools }, exchangeId) => {
  const call = (name: string, args: object = {}): Inference => ({
    call: { name, arguments: args },
  });
  if (tools.length === 1)
    return text === "中文回复"
      ? { text: "还有四条意见" }
      : call("send_to_conversation");
  const view = JSON.parse(history.split("\n").at(-1)!);
  const offered: { subjectId: string; title: string }[] = [
    ...view.candidates,
    ...view.recent,
  ];
  assert.equal(offered.length, 6);
  assert.deepEqual(view.projects, ["atlas", "harbor", "lumen"]);
  const [wanted] = placeCases.find((c) => c.text === text)!.accept;
  const [, kind, name] = /^(sent to|new in|answered from) (\w+)$/.exec(
    wanted,
  ) ?? ["", wanted, ""];
  const id = () =>
    offered.find((c) =>
      c.title.startsWith(
        {
          G1: "ssh lab-box",
          H1: "Introduce",
          H2: "Upload",
          L1: "调研 lumen",
          L2: "滚动",
          A1: "Relation",
        }[name]!,
      ),
    )!.subjectId;
  const place = (newTopic: object, more: object = {}) =>
    call("dispatch_to_subject", {
      exchangeId,
      newTopic: { title: "New", ...newTopic },
      ...more,
    });
  switch (kind) {
    case "sent to":
      if (!text.includes("9 µs"))
        return call("dispatch_to_subject", { exchangeId, subjectId: id() });
    case "answered from":
      assert.equal(view.latestReplySubjectId, id());
      return call("read_report", { exchangeId, subjectId: id() });
    case "new in":
      if (name === "home")
        return place(
          { cwd: "~" },
          { replyTo: view.clarification.id, directoryAnswer: true },
        );
      return place(name === "General" ? { general: true } : { project: name });
    case "listed all projects":
      return call("subject_list");
    case "asked for a place with choices":
      return call("clarify_target", { exchangeId, field: "project" });
    default:
      assert.equal(kind, "answered directly");
      return { text: "An answer" };
  }
};

test("each live case accepts the result that it describes", async () => {
  const { run, calls } = runner(good);
  const lines: string[] = [];
  await checkPlaces(run, undefined, (line) => lines.push(line));
  assert.equal(lines.length, placeCases.length + 1);
  assert.equal(placeCases.length, 23);
  for (const line of lines.slice(0, -1)) assert.match(line, /^ok \d+ · /);
  assert.equal(lines.at(-1), "23 of 23 as expected");
  assert.equal(calls.length, 25);
  assert(calls.length <= placeCalls);
  assert(!lines.join().includes(root));
});

test("a difference does not stop the live cases and a filter repeats it", async () => {
  const lines: string[] = [];
  const { run, calls } = runner((request, id) =>
    request.text.includes("byte-01")
      ? { text: "I cannot look at machines" }
      : good(request, id),
  );
  await assert.rejects(
    checkPlaces(run, [1, 4, 21], (line) => lines.push(line)),
    /Cases with another result/,
  );
  assert.deepEqual(calls, ["case 1", "case 4", "case 21"]);
  assert.match(
    lines[0],
    /^DIFFERS 1 .*\n  expected new in General\n  actual   answered directly\n  model    I cannot/,
  );
  assert.match(lines[1], /^ok 4 .*\n  sent to G1\n.*"subjectId":"G1"/);
  assert.equal(lines.at(-1), "1 of 3 as expected · again with 1,21");
});

test("a provider failure ends the live run without another call", async () => {
  const lines: string[] = [];
  const { run, calls } = runner(() => {
    throw Error("Unauthorized");
  });
  await assert.rejects(checkPlaces(run, [1, 2, 3], (line) => lines.push(line)));
  assert.equal(calls.length, 1);
  assert.match(lines[2], /actual   not run · .*Unauthorized/);
});
