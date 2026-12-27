// The list of conversations in the web export of the app: projects, their
// order and what a folded one shows. The daemon is played here with invented
// conversations, so that every state is there at once and nothing moves by
// itself. projects.mjs covers the same screens against a real daemon.
// Usage from the checkout root, with the daemon's dependencies installed:
//   (cd app && EXPO_PUBLIC_AEOLUS_ADDRESS=1 node_modules/.bin/expo export \
//     --platform web --output-dir DIR)
//   CHROME_BIN=/usr/bin/chromium \
//     node app/tests/list.mjs DIR SCREENSHOTS [case,…]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { encodeSaved } from "../../client/saved.js";
import {
  leave,
  openDrawer,
  overflowing,
  reload,
  simulate,
  until,
} from "../../tests/browser-client.mjs";
import { serveExport } from "./serve.mjs";

const [dir, screenshots, only] = process.argv.slice(2);
assert(dir && screenshots, "usage: list.mjs EXPORT SCREENSHOTS");
const chinese = JSON.parse(readFileSync("ui/zh-CN.json", "utf8"));
const served = await serveExport(dir);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN ?? "/usr/bin/chromium",
});
const problems = [];
const minute = 60_000;
const work = "/home/demo/projects/";
const general = "/home/demo/.local/share/aeolus/general/";

/** Four projects, two of them with one name, and General. */
function invented(change = {}) {
  const now = Date.now();
  const subject = (id, title, folder, ago, text, change = {}) => ({
    id,
    title,
    adapter: "claude",
    cwd: work + folder,
    key: work + folder,
    last: { at: now - ago * minute, text },
    ...change,
  });
  const free = (day, id, ...rest) => {
    const cwd = `${general}${day}-${id}`;
    const own = { cwd, key: cwd, general: true };
    return { ...subject(id, ...rest), ...own };
  };
  const run = (subject, status, change = {}) => ({
    id: "run-" + subject,
    subject,
    attempt: "one",
    architect: "claude",
    status,
    started: now - 4 * minute,
    text: "Go on",
    ...change,
  });
  return {
    throughSeq: 1,
    language: "en",
    mainstage: true,
    quotaEnabled: false,
    delegationAvailable: true,
    features: {
      subjects: ["configure", "rename", "archive", "restore", "delete"],
      projects: ["general", "directories"],
    },
    profiles: [
      { adapter: "claude", model: "opus", preferred: true, levels: ["low"] },
    ],
    subjects: [
      subject(
        "orders",
        "Duplicate orders after a double click",
        "shop/web",
        95,
        "A double click now creates **one** order",
      ),
      subject("cart", "Cart totals", "shop/web", 3, "All 128 tests pass", {
        delegation: "off",
      }),
      subject("pay", "Payment callbacks", "shop/web", 240, "Two are left"),
      subject("notes", "Release notes", "handbook", 2900, "Draft is ready"),
      subject("rank", "Search ranking", "lab/web", 26, "Ranker B wins"),
      subject("rank-2", "Search ranking", "lab/web", 27, "Ranker A wins"),
      free("2026-03-12", "aaaaaaaa", "Trip", "", 50, "Three trains fit"),
      free("2026-04-02", "bbbbbbbb", "Trip", "", 51, "Hotel is booked"),
      subject("night", "Flaky nightly tests", "pipeline", 1500, "", {
        delegation: "off",
      }),
    ],
    archived: [
      {
        id: "old",
        title: "Old parser",
        cwd: work + "parser",
        key: work + "parser",
        at: now - 9 * 24 * 60 * minute,
        reason: "user",
        lastActivity: now - 12 * 24 * 60 * minute,
      },
    ],
    entries: [],
    timeline: [],
    inputs: [],
    exchanges: [],
    runs: [
      run("pay", "running", {
        activity: {
          current: { tool: "Read", label: "Reading the callback handler" },
        },
      }),
      run("night", "delegated"),
    ],
    inbox: [
      {
        id: "ask",
        source: "run-orders",
        subject: "orders",
        kind: "question",
        needs: true,
        text: "Which orders should I check first?",
        questionId: "q",
        form: { choices: ["New ones", "All"] },
      },
      {
        id: "note",
        source: "run-notes",
        subject: "notes",
        kind: "unread",
        text: "Draft is ready",
      },
    ],
    ...change,
  };
}

/** A signed-in client. `state` is what the daemon has, `publish` announces it. */
async function open(name, options = {}) {
  const {
    width = 390,
    dark = false,
    locale = "en",
    state = invented(),
  } = options;
  const phone = width < 600;
  const context = await browser.newContext({
    viewport: { width, height: phone ? 844 : 900 },
    colorScheme: dark ? "dark" : "light",
    deviceScaleFactor: width < 800 ? 2 : 1,
    hasTouch: width < 800,
    isMobile: width < 800,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type()))
      problems.push(`${name}: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`${name}: ${error.stack}`));
  const [host, port] = served.listen.split(":");
  await page.addInitScript(
    ([token, saved, language]) => {
      sessionStorage.setItem("aeolus.token", token);
      sessionStorage.setItem("aeolus.connections", saved);
      localStorage.setItem("aeolus.language", language);
    },
    ["t", encodeSaved({ host, port: Number(port), token: "t" }), locale],
  );
  const posts = [];
  const ui = {
    page,
    context,
    state,
    posts,
    phone,
    item: (id) => page.getByTestId(id),
    list: page.getByTestId("project-list"),
    t: (key) => (locale === "en" ? key : chinese[key]),
    gone: (id) => page.getByTestId(id).waitFor({ state: "detached" }),
    /** Every heading and row of the list, from top to bottom. */
    rows: () =>
      ui.list.evaluate((list) =>
        [...list.querySelectorAll("button")]
          .map((node) => ({ id: node.dataset.testid, node }))
          .filter(({ id }) => /^(group|subject|archived)-/.test(id))
          .sort(
            (a, b) =>
              a.node.getBoundingClientRect().y -
              b.node.getBoundingClientRect().y,
          )
          .map(({ id }) => id),
      ),
    /** The list draws its last rows a moment later. */
    async stands(wanted) {
      const right = async () => String(await ui.rows()) === String(wanted);
      await until(right, "rows").catch(() => {});
      assert.deepEqual(await ui.rows(), wanted);
    },
    async shot(part) {
      assert.deepEqual(await overflowing(page), [], part);
      await page.screenshot({
        path: `${screenshots}/list-${name}-${part}.png`,
      });
    },
    async show() {
      if (width < 800) await openDrawer(page);
      await ui.list.waitFor();
    },
    end: () => context.close(),
  };
  ui.publish = await simulate(page, state, async (path, request) => {
    if (request.method() !== "POST") return {};
    posts.push({ path, body: request.postDataJSON() });
    return (await options.answer?.(path, request.postDataJSON())) ?? {};
  });
  await page.goto("http://" + served.listen);
  await ui.item("status").waitFor();
  await ui.show();
  return ui;
}

const web = "group-" + work + "shop/web";
const lab = "group-" + work + "lab/web";
const book = "group-" + work + "handbook";
const pipe = "group-" + work + "pipeline";
const order = [
  "group-inbox",
  web,
  "subject-orders",
  "subject-pay",
  "subject-cart",
  lab,
  "subject-rank",
  "subject-rank-2",
  pipe,
  "subject-night",
  book,
  "subject-notes",
  "group-general",
  "subject-aaaaaaaa",
  "subject-bbbbbbbb",
  "group-archived",
];

const cases = {
  /** Two lines for each conversation, in line with each other, at every size. */
  async rows() {
    for (const [width, dark, locale] of [
      [390, false, "en"],
      [390, true, "zh-CN"],
      [700, false, "zh-CN"],
      [1440, false, "en"],
      [1440, true, "zh-CN"],
      [820, false, "en"],
    ]) {
      const name = [width, dark ? "dark" : "light", locale].join("-");
      const ui = await open("rows-" + name, { width, dark, locale });
      const { item, t, list } = ui;
      await ui.stands(order);
      await ui.shot("top");
      const text = (id) => item(id).innerText();
      assert.equal(await text(web), "shop/web");
      assert.equal(await text(lab), "lab/web");
      assert.equal(await text("group-general"), t("General"));
      assert.deepEqual((await text("subject-cart")).split("\n"), [
        "Cart totals",
        "3m",
        "All 128 tests pass",
        t("No delegation"),
      ]);
      // A mark stands for the time while there is something to say.
      assert.deepEqual((await text("subject-orders")).split("\n"), [
        "Duplicate orders after a double click",
        "Which orders should I check first?",
        t("Can delegate"),
      ]);
      assert.deepEqual((await text("subject-pay")).split("\n"), [
        "Payment callbacks",
        "Reading the callback handler",
        t("Can delegate"),
      ]);
      assert.deepEqual(
        (await text("subject-night")).split("\n").at(-1),
        t("Finishing jobs"),
      );
      assert.match(await text("subject-rank"), /\brank\b/);
      assert.match(await text("subject-aaaaaaaa"), /03-12/);
      assert.match(
        await item("subject-cart").getAttribute("aria-label"),
        new RegExp(
          `^Cart totals · All 128 tests pass · ${t("No delegation")} · 3m ${t("ago")} · ${work}shop/web$`,
        ),
      );
      // Equal heights, one right edge, and nothing on top of something else.
      const found = await list.evaluate((list) =>
        [...list.querySelectorAll('[data-testid^="subject-"]')].map((row) => {
          const { height, right } = row.getBoundingClientRect();
          const leaves = [...row.querySelectorAll("div, span")].filter(
            (n) => !n.childElementCount && n.textContent,
          );
          const boxes = leaves.map((n) => n.getBoundingClientRect());
          const meets = boxes.some((a, i) =>
            boxes.some(
              (b, j) =>
                i < j &&
                a.left < b.right - 1 &&
                b.left < a.right - 1 &&
                a.top < b.bottom - 1 &&
                b.top < a.bottom - 1,
            ),
          );
          return {
            id: row.dataset.testid,
            height,
            meets,
            wraps: boxes.some((b) => b.height > 24),
            ends: Math.round(right - Math.max(...boxes.map((b) => b.right))),
          };
        }),
      );
      const [first] = found;
      for (const row of found) {
        const { id, ...shape } = row;
        assert.deepEqual(
          shape,
          {
            height: first.height,
            meets: false,
            wraps: false,
            ends: first.ends,
          },
          id,
        );
      }
      assert(first.height >= 44);
      await ui.end();
      console.log("ok rows " + name);
    }
  },

  /** What a model writes moves no row. What waits for the user does. */
  async order() {
    const ui = await open("order", { width: 1440 });
    const { state, publish, item } = ui;
    const find = (id) => state.subjects.find((s) => s.id === id);
    find("notes").last.text = "Another line from the model";
    state.runs[0].activity.current.label = "Writing a test";
    await publish();
    await item("subject-pay").getByText("Writing a test").waitFor();
    await item("subject-notes").getByText("Another line").waitFor();
    await ui.stands(order);
    // The user writes to a project far below, and then something is asked.
    find("notes").last.at = Date.now();
    await publish();
    await until(async () => (await ui.rows())[1] === book, "the last project");
    state.inbox.push({
      ...state.inbox[0],
      id: "ask-2",
      subject: "rank-2",
      questionId: "q2",
    });
    await publish();
    const under = async (heading) => {
      const rows = await ui.rows();
      return rows[rows.indexOf(heading) + 1];
    };
    await until(
      async () => (await under(lab)) === "subject-rank-2",
      "a question",
    );
    await ui.end();
    console.log("ok order");
  },

  /** A folded project keeps to its heading, on this device and until it ends. */
  async fold() {
    for (const width of [390, 1440]) {
      const ui = await open("fold-" + width, { width });
      const { page, item, state, publish } = ui;
      const expanded = (id) => item(id).getAttribute("aria-expanded");
      const without = (...ids) => order.filter((id) => !ids.includes(id));
      const inside = ["subject-orders", "subject-pay", "subject-cart"];
      await ui.stands(order);
      await item(web).click();
      await ui.stands(without(...inside));
      assert.equal(await expanded(web), "false");
      // The question in it matters more than the work.
      assert.equal(await item(web).innerText(), "shop/web\n3");
      const label = () => item(web).getAttribute("aria-label");
      assert.equal(await label(), "shop/web 3 · Needs you");
      await item(book).click();
      await ui.shot("folded");
      // Its question is still one press away.
      await item("summary-needs").click();
      await item("peek-notice-ask").waitFor();
      await item("summary-needs").click();
      await ui.gone("peek-notice-ask");
      state.inbox = [];
      await publish();
      await until(
        async () => (await label()) === "shop/web 3 · Running",
        "the work in it",
      );
      // The heading stands for the conversation that is open below it.
      if (width > 800) {
        await item(web).click();
        await item("subject-cart").click();
        await item("expand").click();
        await ui.gone("float");
        await item(web).click();
        assert.equal(await item(web).getAttribute("aria-current"), "page");
        await item("main-link").click();
      }
      await reload(page);
      await item("status").waitFor();
      await ui.show();
      await ui.stands(without(...inside, "subject-notes"));
      // The project ends and begins again.
      const [notes] = state.subjects.splice(
        state.subjects.findIndex((s) => s.id === "notes"),
        1,
      );
      await publish();
      await ui.gone(book);
      state.subjects.push(notes);
      await publish();
      await ui.stands(without(...inside));
      await item(web).click();
      // Nobody asks any more, so the user's last message counts.
      await ui.stands([
        ...order.slice(0, 2),
        "subject-pay",
        "subject-cart",
        "subject-orders",
        ...order.slice(5),
      ]);
      await ui.end();
      console.log("ok fold " + width);
    }
  },

  /** The number of what works leads to the activity, wherever that is. */
  async running() {
    for (const width of [390, 700, 820, 1440]) {
      const ui = await open("running-" + width, { width });
      const { item, state, publish } = ui;
      const count = item("summary-running");
      assert.equal(await count.getAttribute("aria-label"), "Running 2");
      const pressed = () => count.evaluate((node) => node.matches("button"));
      const { height } = await count.boundingBox();
      if (width === 1440) {
        // It stands beside the list.
        assert.equal(await pressed(), false);
        await item("hide-activity").click();
        await until(pressed, "a way to it");
      }
      await count.click();
      await item("activity-run-pay").waitFor();
      if (width === 1440) await until(async () => !(await pressed()), "beside");
      else if (width < 600) await item("projects").click();
      else {
        await ui.page.keyboard.press("Escape");
        await ui.item("panel-right").waitFor({ state: "hidden" });
      }
      await ui.show();
      state.runs = [];
      await publish();
      await until(
        async () => (await count.getAttribute("aria-label")) === "Running 0",
        "nothing left",
      );
      assert.equal(await pressed(), false);
      assert.equal((await count.boundingBox()).height, height);
      await ui.end();
      console.log("ok running " + width);
    }
  },

  /** A row or a project that moves takes nothing in sight along. */
  async moving() {
    const now = Date.now();
    const state = invented({ runs: [], inbox: [], archived: [] });
    state.subjects = Array.from({ length: 60 }, (_, i) => ({
      id: "many-" + i,
      title: "Conversation " + i,
      adapter: "claude",
      cwd: work + (i < 50 ? "long" : "last"),
      last: { at: now - i * minute, text: "Line " + i },
    }));
    const ui = await open("moving", { state, width: 1440 });
    const { item, list, page, publish } = ui;
    const first = () =>
      list.evaluate((list) => {
        const { top } = list.getBoundingClientRect();
        const row = [
          ...list.querySelectorAll('[data-testid^="subject-"]'),
        ].find((node) => node.getBoundingClientRect().top >= top);
        return [row.dataset.testid, row.getBoundingClientRect().top - top];
      });
    const top = async (id, at) => {
      await until(async () => (await ui.rows())[at] === id, id + " on top");
      await page.waitForTimeout(200);
    };
    for (let i = 0; i < 6; i++) {
      await list.evaluate((node) => node.scrollBy(0, 300));
      await page.waitForTimeout(100);
    }
    const [row, y] = await first();
    const below = "many-" + (Number(row.slice("subject-many-".length)) + 5);
    await item("subject-" + below).focus();
    const run = { id: "run", subject: below, attempt: "a", status: "running" };
    state.runs.push({ ...run, architect: "claude", started: now });
    await publish();
    await top("subject-" + below, 2);
    assert.deepEqual(await first(), [row, y]);
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.testid),
      "subject-" + below,
    );
    state.subjects[55].last.at = now + minute;
    await publish();
    await top("group-" + work + "last", 1);
    assert.deepEqual(await first(), [row, y]);
    await ui.end();
    console.log("ok moving");
  },

  /** A long list draws what is near, and an older daemon sends less. */
  async many() {
    const now = Date.now();
    const state = invented({ runs: [], inbox: [], archived: [] });
    state.subjects = Array.from({ length: 200 }, (_, i) => ({
      id: "many-" + i,
      title: "Conversation " + i,
      adapter: "claude",
      cwd: work + "p" + (i % 20),
      last: { at: now - i * minute, text: "Line " + i },
    }));
    const ui = await open("many", { state });
    const { item, list } = ui;
    const drawn = () => list.getByTestId(/^subject-/).count();
    await item("subject-many-0").waitFor();
    await ui.page.waitForTimeout(500);
    const count = await drawn();
    assert(count < 130, count + " rows for one screen");
    await list.evaluate((node) => (node.scrollTop = node.scrollHeight));
    await until(async () => {
      await list.evaluate((node) => (node.scrollTop = node.scrollHeight));
      return (await item("subject-many-199").count()) === 1;
    }, "the last row");
    await ui.end();

    const old = invented({ features: {}, delegationAvailable: undefined });
    old.subjects = old.subjects.map(
      ({ key, general, last, delegation, ...subject }) => subject,
    );
    const older = await open("older", { state: old, width: 1440 });
    await older.stands([
      "group-inbox",
      web,
      "subject-orders",
      "subject-pay",
      "subject-cart",
      "group-" + work + "handbook",
      "subject-notes",
      lab,
      "subject-rank",
      "subject-rank-2",
      ...["2026-03-12-aaaaaaaa", "2026-04-02-bbbbbbbb"].flatMap((name) => [
        "group-" + general + name,
        "subject-" + name.slice(-8),
      ]),
      pipe,
      "subject-night",
    ]);
    assert.equal(await older.item("subject-cart").innerText(), "Cart totals");
    await older.shot("top");
    await older.end();
    console.log("ok many");
  },
};

const wanted = only?.split(",") ?? Object.keys(cases);
assert(
  wanted.length && wanted.every((name) => cases[name]),
  "no such case: " + only,
);
try {
  for (const name of wanted) await cases[name]();
  assert.deepEqual(problems, []);
} catch (error) {
  for (const context of browser.contexts())
    for (const page of context.pages())
      await page.screenshot({ path: `${screenshots}/failure.png` });
  if (problems.length) console.error(problems);
  throw error;
} finally {
  await leave(browser);
  served.close();
}
