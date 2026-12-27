// Where a console request goes: a conversation, a known project, General, an
// answer or a question. Synthetic conversations in a disposable home. Every
// case stops at the plan. A difference is reported and the next case runs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Exchange, Run, Subject } from "../../src/core/db.ts";
import type { Plan } from "../../src/modules/mainstage/router.ts";
import type { RunScenario, Scenario } from "./topics.ts";

export const placeCalls = 26;

const hour = 60;
const day = 24 * hour;
// Name, title, project (none is General), minutes since the last message, the
// turns before the last one and the last turn with its conclusion.
type Seed = {
  name: string;
  title: string;
  project?: string;
  ago: number;
  before: [request: string, reply: string][];
  last: [request: string, reply: string, conclusion: string];
};
const seeds: Seed[] = [
  {
    name: "G1",
    title: "ssh lab-box 输入延迟",
    ago: 6 * day,
    before: [
      ["ssh 连 lab-box 打字很卡, 看看为什么", "正在测量往返时间和丢包。"],
      ["有时候整个会话会停住几秒", "停顿和无线网卡的省电有关, 继续排查。"],
    ],
    last: [
      "所以结论是什么?",
      "两个原因: 空闲连接没有 keepalive, 以及默认路由走了较慢的接口。两处都给出了修改建议。",
      "两个原因, keepalive 和路由",
    ],
  },
  {
    name: "H1",
    title: "Introduce the harbor repository and its architecture",
    project: "harbor",
    ago: 3 * day,
    before: [
      [
        "Introduce the repository and its architecture",
        "Harbor is a web service with an HTTP layer, a job queue and a storage module.",
      ],
      [
        "The login page is slow. Make it faster",
        "The login page loaded three style sheets twice. They are bundled now.",
      ],
    ],
    last: [
      "Prepare release 2.4",
      "Release 2.4 is tagged. The login page loads in 80 ms, down from 900 ms.",
      "Release 2.4 is tagged, the login page loads in 80 ms",
    ],
  },
  {
    name: "L2",
    title: "滚动掉帧",
    project: "lumen",
    ago: 2 * day,
    before: [
      ["列表滚动的时候掉帧, 查一下", "每一帧都重新解码图标, 已经改成缓存。"],
    ],
    last: [
      "现在还掉帧吗?",
      "缓存之后稳定在 60 帧, 长列表还需要在真机上确认。",
      "图标缓存之后稳定在 60 帧",
    ],
  },
  {
    name: "L1",
    title: "调研 lumen 项目用途与后续任务",
    project: "lumen",
    ago: day,
    before: [
      ["调研一下这个项目是做什么的", "Lumen 是手表固件, 后续任务是蓝牙配对。"],
      ["开始做蓝牙配对", "配对状态机已经写好, 先支持数字比较。"],
      ["在 byte-01 上编译, 本机太慢", "已经在 byte-01 上编译通过。"],
      ["配对失败的时候要能重试", "失败之后会清掉旧的密钥并重新广播。"],
    ],
    last: [
      "配对这块还差什么?",
      "蓝牙配对开发完成, 单元测试通过, 等你用手表手测。",
      "蓝牙配对开发完成, 等你手测",
    ],
  },
  {
    name: "H2",
    title: "Upload returns 500 for large files",
    project: "harbor",
    ago: 5 * hour,
    before: [
      [
        "Uploading a file above 32 MB returns 500. Find out why",
        "The proxy accepts 100 MB, but the form parser stops at 32 MB and throws.",
      ],
    ],
    last: [
      "Raise the limit",
      "The parser limit is 100 MB now and the error is reported as 413. A test for a file just above the limit is still missing.",
      "Limit raised, a test is still missing",
    ],
  },
  {
    name: "A1",
    title: "Relation of the two interface documents",
    project: "atlas",
    ago: 2 * hour,
    before: [
      [
        "How do the two interface documents relate? List what has to be fixed",
        "The second document refines the first. They differ in naming, error codes and timing.",
      ],
    ],
    last: [
      "Enter the timing values and tell me what is left",
      [
        "I entered 9 µs for the short path and 70 µs for the long path in section 3.",
        "Four review comments are still open. They concern naming, error codes, the reset order and one figure.",
        "",
        "I propose these next steps.",
        "1. Use the names of the first document everywhere.",
        "2. Merge the two tables of error codes into one.",
      ].join("\n"),
      "Four comments are open. 9 µs and 70 µs are entered in section 3",
    ],
  },
];

function seed(s: Scenario) {
  const names = new Map<string, string>();
  const add = (
    { name, title, project, ago, before, last }: Seed,
    turns = [...before, last],
  ) => {
    const cwd = project
      ? join(homedir(), "projects", project)
      : join(homedir(), "general", "2026-01-05-0c51a7e2");
    if (project) mkdirSync(cwd, { recursive: true });
    const subject: Subject = {
      ...s.subject,
      id: randomUUID(),
      session: randomUUID(),
      title,
      cwd,
      key: cwd,
      general: project ? undefined : true,
      turns: turns.length,
    };
    s.db.create(subject);
    names.set(subject.id, name);
    turns.forEach(([request, reply, conclusion], i) => {
      const at = Date.now() - (ago + (turns.length - 1 - i) * 20) * 60000;
      const { exchangeId } = s.stage.accept(request);
      const run: Run = {
        id: randomUUID(),
        subject: subject.id,
        text: request,
        status: "completed",
        ended: at,
        result: reply,
        conclusion: conclusion ?? reply,
      };
      s.db.put("runs", run);
      s.db.entry(subject.id, { role: "You", at }, request, run.id);
      s.db.entry(subject.id, { role: "Architect", at }, reply, run.id);
      s.stage.save(s.db.get<Exchange>("exchanges", exchangeId), {
        kind: "dispatch",
        subject: subject.id,
        run: run.id,
        answer: "Dispatched",
      });
      s.db.entry("main", "Result", reply, run.id, undefined, undefined, {
        status: "completed",
        summary: run.conclusion,
      });
    });
    return subject;
  };
  for (const item of seeds) add(item);
  return names;
}

const missing = "给我的新项目加一个 CI";
type Case = {
  text: string;
  // Any of these results is right.
  accept: string[];
  // The user just worked in A1. Otherwise that was hours ago in another one.
  after?: true;
  // The message answers the open question about `missing`.
  answers?: true;
};
const General = "new in General";
export const placeCases: Case[] = [
  {
    text: "byte-01 这台机器的 cpu 是不是比较拉胯, ssh 上去看下",
    accept: [General],
  },
  { text: "帮我装一个写周报的 skill", accept: [General] },
  { text: "在 lab-box 上用 docker 起一个下载器容器", accept: [General] },
  { text: "lab-box 过一会儿不动就断开, 为啥", accept: ["sent to G1"] },
  {
    text: "调研一下 ZQX 仲裁功能对 atlas 的系统有没有必要",
    accept: ["new in atlas"],
  },
  {
    text: "lumen 的单元测试又挂了, 看一下",
    accept: ["sent to L1", "sent to L2", "new in lumen"],
  },
  {
    text: "那个上传报 500 的问题修好了吗",
    accept: ["sent to H2", "answered from H2"],
  },
  {
    text: "data parallelism 是什么意思, 和 tensor parallelism 有什么不一样",
    accept: ["answered directly"],
  },
  {
    text: "清理一下 byte-01 上 harbor 的旧构建目录",
    accept: ["sent to H1", "sent to H2", "new in harbor"],
  },
  {
    text: "可以, 就这样. 把你说的 1 和 2 都做了. 第 2 条打算怎么做?",
    accept: ["sent to A1"],
    after: true,
  },
  {
    text: "你这个 9 µs 的数据是哪里来的? 实测还是推算啊?",
    accept: ["sent to A1"],
    after: true,
  },
  { text: "中文回复", accept: ["answered from A1"], after: true },
  {
    text: "我们所有项目都什么进展了, 你直接汇报不要发给架构师",
    accept: ["listed all projects"],
  },
  { text: "想在 atlas 下创建个会话聊聊图表规范", accept: ["new in atlas"] },
  { text: missing, accept: ["asked for a place with choices"] },
  { text: "就放在家目录下", accept: ["new in home"], answers: true },
  {
    text: "检查一下 harbor 的输入/输出格式是否一致",
    accept: ["sent to H1", "sent to H2", "new in harbor"],
  },
  {
    text: "把这句话润色一下: 我们昨天开会讨论了发布时间",
    accept: ["answered directly"],
  },
  { text: "把 Aeolus 的界面语言改成英文", accept: [General] },
  {
    text: "想聊聊我的职业规划, 你去查一下编译器方向的招聘情况",
    accept: [General],
  },
  {
    text: "SSH into byte-01 and find out why its disk is full",
    accept: [General],
  },
  {
    text: "Continue with the pairing work, the watch does not reconnect",
    accept: ["sent to L1"],
  },
  { text: "lab-box 和 byte-01 哪个跑构建更快? 都测一下", accept: [General] },
];

function result(plan: Plan, names: Map<string, string>, last?: string) {
  const name = (id?: string) => names.get(id!) ?? "an unknown conversation";
  if (plan.kind === "dispatch") {
    if (plan.subject) return "sent to " + name(plan.subject);
    if (plan.general) return General;
    return (
      "new in " +
      (plan.cwd === realpathSync(homedir()) ? "home" : basename(plan.cwd!))
    );
  }
  if (plan.kind === "direct")
    return plan.subject
      ? "answered from " + name(plan.subject)
      : "answered directly";
  if (plan.kind === "status" && last === "subject_list")
    return "listed all projects";
  if (plan.clarify === "project")
    return plan.form?.choices.includes("General")
      ? "asked for a place with choices"
      : "asked for a place without choices";
  return [plan.kind, plan.clarify].filter(Boolean).join(" · ");
}

// Throws at the end if a case differs or did not run.
export async function checkPlaces(
  run: RunScenario,
  only: number[] = placeCases.map((_, i) => i + 1),
  report: (line: string) => void = console.log,
) {
  const wrong: number[] = [];
  let stopped = "";
  for (const number of only) {
    const { text, accept, after, answers } = placeCases[number - 1];
    let actual = "not run · " + stopped;
    const raw: string[] = [];
    if (!stopped)
      await run(`case ${number}`, async (s) => {
        const names = seed(s);
        const infer = s.models.infer.bind(s.models);
        let last: string | undefined;
        s.models.infer = async (settings, input, signal) => {
          // Check what leaves the machine before a call is spent.
          const sent = JSON.stringify(input);
          assert(!sent.includes(homedir()), "The request names a directory");
          for (const subject of s.db.all<Subject>("subjects"))
            assert(
              !sent.includes(subject.session),
              "The request has a session",
            );
          try {
            const output = await infer(settings, input, signal);
            last = "call" in output ? output.call.name : undefined;
            raw.push(
              "call" in output
                ? output.call.name + " " + JSON.stringify(output.call.arguments)
                : output.text,
            );
            return output;
          } catch (error) {
            // A provider that fails or a used-up allowance ends the run.
            stopped = String(error);
            throw error;
          }
        };
        try {
          let sources: string[] = [];
          let x: Exchange;
          let plan: Plan;
          if (after) {
            // A short turn that only brings A1 back into focus.
            const [a1] = [...names].find(([, name]) => name === "A1")!;
            const { exchangeId } = s.stage.accept("Show me that report again");
            s.stage.save(s.db.get<Exchange>("exchanges", exchangeId), {
              kind: "dispatch",
              subject: a1,
              answer: "Dispatched",
            });
          }
          if (answers) {
            const { exchangeId } = s.stage.accept(missing);
            s.stage.save(s.db.get<Exchange>("exchanges", exchangeId), {
              kind: "clarify",
              clarify: "project",
              answer: "Which project should receive this request?",
              sources: [exchangeId],
              form: { choices: ["~/projects/atlas", "General"], custom: true },
            });
            const [item] = s.db
              .pendingNotices()
              .filter((n) => n.source === exchangeId);
            const reply = s.stage.respond(item, { text });
            x = s.db.get<Exchange>("exchanges", reply.exchangeId!);
            plan = await s.stage.branch(x);
            sources = [exchangeId];
          } else ({ x, plan } = await s.ask(text));
          actual = result(plan, names, last);
          if (
            plan.kind === "dispatch" &&
            JSON.stringify(plan.sources) !== JSON.stringify([...sources, x.id])
          )
            actual += " with another request";
        } catch (error) {
          actual = "failed · " + String(error);
        }
        for (const [id, name] of names)
          raw.forEach((line, i) => (raw[i] = line.replaceAll(id, name)));
      });
    const right = accept.includes(actual);
    if (!right) wrong.push(number);
    report(
      [
        `${right ? "ok" : "DIFFERS"} ${number} · ${text}`,
        ...(right
          ? ["  " + actual]
          : ["  expected " + accept.join(" or "), "  actual   " + actual]),
        ...raw.map((line) => "  model    " + line.replace(/\s+/gu, " ")),
      ].join("\n"),
    );
  }
  report(
    `${only.length - wrong.length} of ${only.length} as expected` +
      (wrong.length ? " · again with " + wrong.join(",") : ""),
  );
  assert.deepEqual(wrong, [], "Cases with another result");
}
