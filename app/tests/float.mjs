// A project that floats above the console, in the web export of the app
// against a real fixture daemon: every press that opens one, every way to
// close it, the way into the full conversation, and what stands still below.
// Usage from the checkout root, with the daemon's dependencies installed:
//   CHROME_BIN=/usr/bin/chromium \
//     node app/tests/float.mjs EXPORT SCREENSHOTS [case,…]
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import {
  leave,
  settled as shown,
  swipe,
  until,
  wheel,
} from "../../tests/browser-client.mjs";
import { freeAddress } from "../../tests/client-fixture.ts";
import { setup } from "../../tests/fixture.ts";
import { router } from "../../tests/router-fixture.ts";
import { database, long, reply, turn } from "./conversation-data.mjs";
import { actions } from "./device.mjs";
import { serveExport } from "./serve.mjs";

const [dir, screenshots, only] = process.argv.slice(2);
assert(dir && screenshots, "usage: float.mjs EXPORT SCREENSHOTS");
const listen = await freeAddress();
const fast = await router();
const f = await setup({
  models: fast.models,
  web: { enabled: true, listen },
  architect: { adapter: "claude", enabled: ["claude"] },
});
const data = database(f);
long(data, "notes", 60, [57, 58, 59]);
long(data, "other", 40);
data.subject("other", "Release checks");
const token = readFileSync(f.dir + "/state/web.token", "utf8").trim();
const served = await serveExport(dir, listen);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN ?? "/usr/bin/chromium",
});
const problems = [];
const ok = (text) => console.log("ok " + text);
let count = 0;
const fresh = (name) => name + "-" + ++count;

/** A signed-in client at the console. */
async function client(name, options = {}) {
  const { width = 390, motion = false, theme = "light" } = options;
  const phone = width < 800;
  const height = options.height ?? (phone ? 844 : 852);
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: theme,
    deviceScaleFactor: phone ? 2 : 1,
    hasTouch: phone,
    reducedMotion: motion ? "no-preference" : "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type()))
      problems.push(`${name}: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`${name}: ${error.stack}`));
  const posts = [];
  const live = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname.slice("/v1/".length);
    if (path === "live") live.push(path);
    if (request.method() === "POST")
      posts.push({ path, body: request.postDataJSON() });
  });
  await page.addInitScript(() => {
    if (location.protocol !== "about:")
      localStorage.setItem("aeolus.language", "en");
  });
  await page.goto("about:blank");
  await page.goto("http://" + served.listen);
  const item = (id) => page.getByTestId(id);
  const [host, port] = served.listen.split(":");
  await item("host").fill(host);
  await item("port").fill(port);
  await item("token").fill(token);
  await item("connect").click();
  await item("draft").waitFor();
  const float = item("float");
  const ui = {
    page,
    context,
    item,
    phone,
    width,
    posts,
    live,
    float,
    /** Something in what floats. */
    of: (id) => float.getByTestId(id),
    gone: (id) => item(id).waitFor({ state: "detached" }),
    title: (text) =>
      page.waitForFunction(
        (text) =>
          document.querySelector("[data-testid=title]")?.textContent === text,
        text,
      ),
    /** One project floats, in place, and the console is still below it. */
    async floats(title) {
      await float.waitFor();
      await page.waitForFunction(
        (title) =>
          document.querySelector("[data-testid=float-title]")?.textContent ===
          title,
        title,
      );
      await ui.of("entries").waitFor();
      await ui.of("draft").waitFor();
      await until(
        () =>
          ui.of("entries").evaluate((list) => {
            for (let n = list; n; n = n.parentElement)
              if (getComputedStyle(n).opacity !== "1") return false;
            return true;
          }),
        "the text of " + title,
      );
      assert.equal(await float.count(), 1);
      assert.equal(await item("title").textContent(), "Console");
      assert.equal(await page.evaluate(() => location.hash), "");
    },
    /** A phone shows the console again. */
    async console() {
      if (width < 600) await item("to-console").click();
    },
    async landed() {
      await ui.gone("float");
      await ui.title("Console");
      assert.equal(await page.evaluate(() => location.hash), "");
    },
    /** Find a project. The list calls it by what it has to say. */
    async search(text, id) {
      if (phone) {
        await ui.console();
        await item("more").click();
        await item("action-search").click();
      } else await item("search-projects").click();
      await item("search").fill(text);
      await item("result-subject-" + id).click();
    },
    async close() {
      await item("close").last().click();
      await ui.landed();
    },
    async projects() {
      if (phone) await item("projects").click();
      await item("panel-left").waitFor();
    },
    async activity() {
      if (width < 1080) await item("activity").click();
      await item("panel-right").waitFor();
    },
    /** Choose a project in the list and show it in full. */
    async enter(id, title) {
      await ui.projects();
      await item("subject-" + id).click();
      await ui.floats(title);
      await item("expand").click();
      await ui.title(title);
      await ui.gone("float");
      await shown(page);
    },
    /** The first row on the screen of a list, and where it is. */
    place: (list) =>
      list.evaluate((list) => {
        const { top } = list.getBoundingClientRect();
        const row = [...list.querySelectorAll("[data-testid^=entry-]")].find(
          (row) => row.getBoundingClientRect().bottom > top + 1,
        );
        const box = row.getBoundingClientRect();
        return {
          row: row.dataset.testid,
          top: Math.round(box.top - top),
          part: (top - box.top) / box.height,
          scroll: list.scrollTop,
        };
      }),
    focused: () =>
      page.evaluate(() => {
        const at = document.activeElement;
        return at?.closest("[data-testid]")?.dataset.testid;
      }),
    /** What the screens call, for a moment that no press can meet. */
    actions: () => actions(page),
    async knows(id) {
      const actions = await ui.actions();
      const known = () =>
        actions.evaluate((actions, id) => {
          const { subjects, entries, runs } = actions.state();
          return [...subjects, ...entries, ...runs].some((x) => x.id === id);
        }, id);
      await until(known, id);
    },
    rest: (time) => page.waitForTimeout(time),
    /** With the wheel, because a list takes only a hand for its reader. */
    scroll: (list, by) => wheel(page, list, by),
    /** Give the page only a part of the machine from now on. */
    async slow(rate) {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    },
    shot: (part) =>
      page.screenshot({ path: `${screenshots}/float-${name}-${part}.png` }),
    async end() {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    },
  };
  await shown(page);
  return ui;
}
/** Each has a directory of its own, so that none waits for another one. */
async function project(title, text = "Check the parser") {
  const cwd = f.dir + "/" + fresh("project");
  mkdirSync(cwd);
  return (await f.api("projects/create", { cwd, title, text })).subjectId;
}
const over = (subject) =>
  f.until((s) => {
    const runs = s.runs.filter((r) => r.subject === subject);
    return runs.length && runs.every((r) => r.status === "completed");
  });
/** Give a project a turn that ends when it is stopped. */
async function busy(id) {
  await f.api(`subjects/${id}/send`, { text: "block" });
  const { runs } = await f.until((s) =>
    s.runs.some((r) => r.subject === id && r.status === "running"),
  );
  return runs.find((r) => r.subject === id && r.status === "running");
}
/** The architect of the fixture gives each project this name. */
const named = "Inspect project";
/** A project whose first turn has ended. */
async function idle() {
  const id = await project("Working");
  await over(id);
  const { inbox } = await f.until(
    (s) => s.subjects.find((x) => x.id === id).title === named,
  );
  // The list shows a project with an unread reply as a notice.
  for (const { id: notice } of inbox.filter((i) => i.subject === id))
    await f.api(`inbox/${notice}/read`, {});
  await f.until((s) => !s.inbox.some((i) => i.subject === id));
  return id;
}
const running = async (id) =>
  (await f.api()).runs.find((r) => r.id === id && r.status === "running");
const stop = async ({ id }) => {
  const { attempt } = await running(id);
  await f.api(`runs/${id}/cancel`, {
    expectedAttempt: attempt,
    expectedStatus: "running",
  });
  await until(async () => !(await running(id)), "stopped");
};
const widths = [390, 800, 1024, 1440];

const cases = {
  /** Whatever opens a project on the console floats it above the console. */
  async presses() {
    const run = await busy(await idle());
    for (const width of widths) {
      const ui = await client("presses-" + width, { width });
      const { page, item, of } = ui;
      const list = item("entries").first();
      const before = await list.evaluate((n) => n.scrollTop);
      const back = async (focus) => {
        await page.keyboard.press("Escape");
        await ui.landed();
        if (focus) assert.equal(await ui.focused(), focus);
        assert.equal(await list.evaluate((n) => n.scrollTop), before);
      };

      await item("open-" + run.id).click();
      await ui.floats(named);
      // Its own card opens the details of the turn, above what floats.
      await of("open-" + run.id).click();
      await item("attempt").waitFor();
      // They stand in that conversation, so nothing leads there again.
      assert.equal(await item("open-conversation").count(), 0);
      await page.keyboard.press("Escape");
      await ui.gone("attempt");
      await ui.floats(named);
      await back("open-" + run.id);

      // Both lines of a folded turn lead to its reply.
      await item("open-ask-notes58").click();
      await ui.floats("Field notes");
      await of("highlight").waitFor();
      await of("entry-reply-notes58").waitFor();
      await back("open-ask-notes58");
      const line = "open-reply-notes58";
      await item(line).click();
      await ui.floats("Field notes");
      await of("highlight").waitFor();
      // The heading begins with the title. Only a slim line points out the
      // target, leaving selection and links available.
      const heading = await of("float-title").boundingBox();
      const left = heading.x - (await ui.float.boundingBox()).x;
      assert(left < 24, "the title begins at " + left);
      const lineStyle = await of("highlight").evaluate((node) => {
        const { width, pointerEvents, backgroundColor } =
          getComputedStyle(node);
        return [parseFloat(width), pointerEvents, backgroundColor];
      });
      assert(lineStyle[0] > 0 && lineStyle[0] <= 4);
      assert.equal(lineStyle[1], "none");
      assert.notEqual(lineStyle[2], "rgba(0, 0, 0, 0)");
      const top = async (id) => (await of(id).boundingBox()).y;
      const down = (await top("entry-reply-notes58")) - (await top("entries"));
      assert(down >= 0 && down < 500, "at the beginning of the reply: " + down);
      await ui.shot("reply");
      await back(line);

      // The name of the project on a turn that is unfolded.
      await item("open-ask-notes58").focus();
      await page.keyboard.press("z");
      const source = item("entry-ask-notes58").getByRole("link");
      await source.first().click();
      await ui.floats("Field notes");
      await of("entry-ask-notes58").waitFor();
      await page.keyboard.press("Escape");
      await ui.landed();
      await item("fold-ask-notes58").click();

      await ui.activity();
      await item("work")
        .getByTestId(/^activity-/)
        .first()
        .click();
      await ui.floats(named);
      await page.keyboard.press("Escape");
      await ui.landed();
      const beside = width < 600 || width >= 1080;
      assert.equal(await item("panel-right").isVisible(), beside);

      await ui.projects();
      await item("subject-notes").click();
      await ui.floats("Field notes");
      // Without a message it continues where the reader was.
      assert.equal(await of("highlight").count(), 0);
      await page.keyboard.press("Escape");
      await ui.landed();
      if (!ui.phone) assert.equal(await ui.focused(), "subject-notes");

      await ui.projects();
      await item("search-projects").click();
      await item("search").fill("release");
      await item("result-subject-other").click();
      await ui.floats("Release checks");
      assert.equal(await item("search").count(), 0);
      await page.keyboard.press("Escape");
      await ui.landed();

      // The details of an old turn, from the history.
      await ui.console();
      await item("more").click();
      await page
        .getByText("Activity history")
        .filter({ visible: true })
        .click();
      await item("run-notes58").getByRole("button").first().click();
      await item("open-conversation").click();
      await ui.floats("Field notes");
      assert.equal(await item("attempt").count(), 0);
      await page.keyboard.press("Escape");
      await ui.landed();

      // Unfolded, the work has a card. All of it opens the project, also the
      // room below its last line.
      await item("open-" + run.id).focus();
      await page.keyboard.press("z");
      await item("run-" + run.id)
        .getByRole("button")
        .waitFor();
      await ui.scroll(item("entries"), 1e5);
      const card = await item("run-" + run.id).boundingBox();
      await page.mouse.click(card.x + 40, card.y + card.height - 3);
      await ui.floats(named);
      await page.keyboard.press("Escape");
      await ui.landed();
      assert.equal(await ui.focused(), "open-" + run.id);
      await ui.end();
      ok(width + ": every press on the console floats the project");
    }
    await stop(run);

    // A new project too, with the turn that it starts with.
    for (const width of [390, 1440]) {
      const ui = await client("new-" + width, { width });
      const { item } = ui;
      await ui.projects();
      await item("new-project").click();
      // Leave the folder browser and type the directory.
      await item("place-other").click();
      await item("folder-use").waitFor();
      await ui.page.keyboard.press("Escape");
      await item("project-cwd").fill(f.cwd);
      await item("project-text").fill("Check the parser");
      await item("create").click();
      await ui.float.waitFor();
      await ui.of("draft").waitFor();
      await ui.title("Console");
      assert.equal(await item("create").count(), 0);
      // Finish the turn before another client measures the console. A reply
      // that arrives after it leaves adds a line for what is new on return.
      await ui
        .of("entries")
        .getByText("ok Check the parser", { exact: true })
        .waitFor();
      await ui.end();
    }
    ok("a new project floats, too");
  },

  /** Inside a project the list and the search change the project. */
  async inside() {
    for (const width of [700, 800, 1440]) {
      const ui = await client("inside-" + width, { width });
      const { page, item } = ui;
      await ui.enter("notes", "Field notes");
      assert.equal(await page.evaluate(() => location.hash), "#project/notes");
      const wide = width >= 800;
      assert.equal(await item("back").count(), wide ? 0 : 1);
      assert.equal(await item("projects").count(), 0);
      await ui.search("release", "other");
      await ui.title("Release checks");
      assert.equal(await ui.float.count(), 0);
      if (wide) await item("subject-notes").click();
      else await ui.search("field", "notes");
      await ui.title("Field notes");
      assert.equal(await ui.float.count(), 0);
      await ui.end();
    }
    ok("inside a project a press changes the project");
  },

  /** Every way out ends at the row that led in, and leaves no step behind. */
  async closing() {
    for (const width of widths) {
      const ui = await client("closing-" + width, { width });
      const { page, item, of, phone } = ui;
      const list = item("entries").first();
      const line = "open-reply-notes57";
      const wide = width >= 800;
      // Earlier cases can add enough turns to leave this one offscreen.
      // Record the reader's position after bringing the link into view.
      const pane = await list.boundingBox();
      const link = item(line);
      const offset = (await link.boundingBox()).y - pane.y;
      await ui.scroll(list, offset - pane.height / 3);
      const hit = await link.boundingBox();
      assert(hit.y >= pane.y && hit.y + hit.height <= pane.y + pane.height);
      const before = await ui.place(list);
      const ways = {
        close: () => item("close").click(),
        escape: () => page.keyboard.press("Escape"),
        // Beside it, or above it on a phone.
        beside: () =>
          wide ? page.mouse.click(20, 500) : page.touchscreen.tap(200, 20),
        back: () => page.evaluate(() => history.back()),
        ...(phone && {
          async drag() {
            const { x, y } = await of("float-title").boundingBox();
            await swipe(page, [x + 40, y + 5], [0, 260]);
          },
        }),
      };
      for (const [way, leave] of Object.entries(ways)) {
        await item(line).click();
        await ui.floats("Field notes");
        const box = await ui.float.boundingBox();
        const { height } = page.viewportSize();
        if (wide) {
          // In the middle, with the console all around it.
          const size = [Math.min(760, width - 48), Math.min(860, height - 110)];
          assert.deepEqual([box.width, box.height], size);
          assert.deepEqual(
            [box.x * 2 + box.width, box.y * 2 + box.height],
            [width, height],
          );
        } else {
          assert.equal(box.width, width);
          assert(box.y > 30 && box.y < 70, "below the header: " + box.y);
          assert.equal(Math.round(box.y + box.height), height);
        }
        await leave();
        await ui.landed();
        assert.deepEqual(await ui.place(list), before, way);
        assert.equal(await ui.focused(), line, way);
      }
      // One press on back for what floats, and the next one leaves the page.
      await item(line).click();
      await ui.floats("Field notes");
      await page.waitForFunction(() => history.state?.cover);
      await page.evaluate(() => history.back());
      await ui.landed();
      await page.evaluate(() => history.back()).catch(() => {});
      await page.waitForURL("about:blank");
      await page.goForward();
      await ui.title("Console");
      assert.equal(await ui.float.count(), 0);

      // A page that is loaded again shows the console, as after any sheet.
      await item(line).click();
      await ui.floats("Field notes");
      await page.waitForFunction(() => history.state?.cover);
      await page.reload();
      await ui.title("Console");
      await item("draft").waitFor({ state: "attached" });
      assert.equal(await ui.float.count(), 0);
      await ui.end();
      ok(width + ": every way out leads to the console as it was");
    }
  },

  /** A project that floats pages back below a finger and with the wheel. */
  async paging() {
    for (const width of [390, 1440]) {
      const ui = await client("paging-" + width, { width });
      const { page, of, phone } = ui;
      const below = await ui.place(ui.item("entries").first());
      await ui.projects();
      await ui.item("subject-notes").click();
      await ui.floats("Field notes");
      const list = of("entries");
      const first = () =>
        list
          .getByTestId(/^entry-/)
          .first()
          .getAttribute("data-testid");
      // Three turns have a line of their own in the page.
      assert.equal(await first(), "entry-reply-notes43");
      const { height, top } = await list.evaluate((n) => ({
        height: n.clientHeight,
        top: n.scrollTop,
      }));
      await ui.scroll(list, 1.2 * height - top);
      assert.equal(await first(), "entry-reply-notes43");
      const { row } = await ui.place(list);
      // Where the text is in each painted frame.
      await of(row).evaluate((row) => {
        const tops = (window.tops = []);
        const observer = new IntersectionObserver(([{ boundingClientRect }]) =>
          tops.push(boundingClientRect.top),
        );
        (function next() {
          observer.disconnect();
          if (window.tops !== tops) return;
          observer.observe(row);
          requestAnimationFrame(next);
        })();
      });
      const by = Math.round(height / 2);
      if (phone) {
        // It rests before it leaves the glass. How far a fling goes depends on
        // how fast this computer draws.
        const { x, y } = await list.boundingBox();
        await swipe(page, [x + 200, y + 60], [0, by], 300);
      } else await ui.scroll(list, -by);
      await until(
        async () => (await first()) === "entry-reply-notes25",
        "an older page",
      );
      await ui.rest(500);
      const tops = await page.evaluate(() => {
        const { tops } = window;
        window.tops = undefined;
        return tops.map(Math.round);
      });
      assert(
        tops.every((y, i) => !i || y >= tops[i - 1] - 1),
        `${width}: the text went back: ${tops}`,
      );
      // A browser keeps the first points of a finger and goes on after it.
      const far = tops.at(-1) - tops[0];
      const least = phone ? by - 30 : by - 1;
      assert(far >= least && far <= by + 1, `${width}: ${far} of ${by}`);
      assert.equal(await first(), "entry-reply-notes25");
      assert.deepEqual(await ui.place(ui.item("entries").first()), below);
      await ui.end();
      ok(`${width}: a floating project pages back above the text`);
    }
  },

  /** The full conversation goes on where the floating one was. */
  async entering() {
    for (const [width, motion] of [
      [700, false],
      [700, true],
      [800, false],
      [1440, false],
      [1440, true],
    ]) {
      const name = `entering-${width}${motion ? "-motion" : ""}`;
      const ui = await client(name, { width, motion });
      const { page, item, of, phone } = ui;
      const list = item("entries").first();
      const text = "The first line\nand another one";
      const before = await ui.place(list);
      await ui.projects();
      await item("subject-notes").click();
      await ui.floats("Field notes");
      const top = (list) =>
        list
          .getByTestId(/^entry-/)
          .first()
          .getAttribute("data-testid");
      // To the first row in one step. An older page goes above it, without
      // taking the reader to either end.
      const first = await of("entries").evaluate((list) => {
        list.scrollTop = 0;
        const row = list.querySelector("[data-testid^=entry-]");
        const { top } = row.getBoundingClientRect();
        return {
          row: row.dataset.testid,
          top: top - list.getBoundingClientRect().top,
        };
      });
      await until(
        async () => (await top(of("entries"))) !== first.row,
        "an earlier page",
      );
      const stays = await of(first.row).evaluate(
        (row) =>
          row.getBoundingClientRect().top -
          row.closest("[data-testid=entries]").getBoundingClientRect().top,
      );
      assert(
        Math.abs(stays - first.top) <= 1,
        `earlier messages moved ${first.row} from ${first.top} to ${stays}`,
      );
      await ui.scroll(of("entries"), -1700);
      await of("draft").fill(text);
      await of("draft").evaluate((field) => field.setSelectionRange(6, 9));
      const place = await ui.place(of("entries"));
      const oldest = await top(of("entries"));
      if (!motion) await ui.shot("draft");
      // The full one needs several frames to find its place. Make them slow.
      await page.evaluate(() => {
        const { requestAnimationFrame: next, clearTimeout: stop } = window;
        const timers = new Map();
        let last = 1e6;
        window.painted = (run) => next(run);
        window.requestAnimationFrame = (run) => {
          timers.set(
            ++last,
            setTimeout(() => next(run), 100),
          );
          return last;
        };
        window.cancelAnimationFrame = (id) => stop(timers.get(id));
      });
      // What each painted frame shows, from the press on.
      await page.evaluate(() => {
        window.frames_ = [];
        const visible = (node) => {
          let opacity = 1;
          for (let n = node; n; n = n.parentElement)
            opacity *= Number(getComputedStyle(n).opacity);
          return opacity;
        };
        (function next() {
          const float = document.querySelector("[data-testid=float]");
          const full = [
            ...document.querySelectorAll("[data-testid=entries]"),
          ].find((list) => !float?.contains(list));
          window.frames_.push({
            float: float ? visible(float) : 0,
            console: !!full?.querySelector("[data-testid^=open-reply-]"),
            full: full ? visible(full) : 0,
          });
          window.painted(next);
        })();
      });
      await item("expand").click();
      await ui.title("Field notes");
      await ui.gone("float");
      const frames = await page.evaluate(() => window.frames_);
      assert(frames.length > 1);
      for (const frame of frames)
        assert(
          frame.float > 0.99 || (!frame.console && frame.full > 0.99),
          "something else was seen: " + JSON.stringify(frame),
        );
      assert.equal(await page.evaluate(() => location.hash), "#project/notes");
      const now = await ui.place(item("entries"));
      assert.equal(now.row, place.row);
      const same = phone
        ? Math.abs(now.top - place.top) <= 1
        : Math.abs(now.part - place.part) < 0.03;
      assert(same, "another line: " + JSON.stringify([place, now]));
      assert.equal(await item("draft").inputValue(), text);
      assert.deepEqual(
        await item("draft").evaluate((field) => [
          field === document.activeElement,
          field.selectionStart,
          field.selectionEnd,
        ]),
        [true, 6, 9],
      );
      if (!motion) await ui.shot("full");
      // The page above is still there, and nothing jumps afterwards.
      assert.equal(await top(item("entries")), oldest);
      await ui.rest(700);
      assert.deepEqual(await ui.place(item("entries")), now);

      if (phone) {
        const back = await item("back").boundingBox();
        assert(back.x < 12 && back.width >= 44 && back.height >= 44);
        await item("back").click();
      } else await page.evaluate(() => history.back());
      await ui.title("Console");
      await shown(page);
      const after = await ui.place(list);
      assert.equal(after.row, before.row);
      const moved = after.top - before.top;
      assert(Math.abs(moved) <= 1, "the console moved by " + moved);
      assert.equal(await item("draft").inputValue(), "", "its own draft");
      await ui.projects();
      await item("subject-notes").click();
      await ui.floats("Field notes");
      assert.equal(await of("draft").inputValue(), text);
      assert.equal((await ui.place(of("entries"))).row, place.row);
      await of("draft").fill("");
      await ui.end();
      ok(name + ": place, draft and cursor stay, and nothing else is seen");
    }
  },

  /** What floats is read there. The console below it reads nothing. */
  async receipts() {
    const text = (blocks) =>
      data.text("reply-notes59", reply("notes59", blocks));
    // One that fits on the screen, so that it counts without scrolling.
    text(1);
    for (const width of [390, 1440]) {
      const id = "mail" + width;
      long(data, id, 3);
      data.subject(id, "Mail");
      const ui = await client("receipts-" + width, { width });
      const { item, posts, page } = ui;
      await ui.knows(id);
      const reads = () =>
        posts.flatMap(({ path }) => /inbox\/(.+)\/read/.exec(path)?.[1] ?? []);
      await item("open-ask-notes59").focus();
      await page.keyboard.press("z");
      await item("entry-reply-notes59").waitFor();
      // All of this reply is on the screen of the console, also with the
      // button that an unread one has. The project floats in the moment it
      // arrives, before it counts as read.
      await ui.rest(200);
      const { y: row } = await item("entry-reply-notes59").boundingBox();
      const { y: edge } = await item("entries").boundingBox();
      await ui.scroll(item("entries"), row - edge - 100);
      const actions = await ui.actions();
      const opened = actions.evaluate(async (actions, id) => {
        const arrived = ({ id }) => id === "reply-notes59";
        while (!actions.state().inbox.some(arrived))
          await new Promise(requestAnimationFrame);
        // The console has drawn it and waits for the reader.
        while (!document.querySelector("[data-testid=action-read]"))
          await new Promise(requestAnimationFrame);
        actions.peek(id);
      }, id);
      data.notice("reply-notes59", "notes", "notes59");
      await opened;
      await ui.floats("Mail");
      await ui.rest(900);
      assert.deepEqual(reads(), [], "the console below reads nothing");
      const name = fresh("letter");
      data.entries(turn(id, name, "", reply(name, 1))[1]);
      data.notice("reply-" + name, id, name);
      await until(() => reads().length, "the reply that floats is read");
      await ui.rest(900);
      assert.deepEqual(reads(), ["reply-" + name]);
      await page.keyboard.press("Escape");
      await ui.landed();
      await until(() => reads().length > 1, "the console is read again");
      assert.deepEqual(reads(), ["reply-" + name, "reply-notes59"]);
      await ui.end();
      await f.until((s) => !s.inbox.some((i) => i.source === "notes59"));
      ok(width + ": only the conversation in front is read");
    }
    text(11);
  },

  /** Nothing is drawn or asked for below a floating project. */
  async below() {
    const ui = await client("below", { width: 1440 });
    const { page, item } = ui;
    let answer = "";
    await page.route("**/v1/snapshot*", async (route) => {
      const response = await route.fetch({
        url: route.request().url().split("?")[0],
      });
      const json = await response.json();
      const { state } = json;
      state.entries.push({
        id: "order",
        subject: "main",
        run: "order",
        role: "You",
        text: "Check the order queue",
        at: Date.now(),
      });
      state.timeline.push({
        exchange:
          state.exchanges.push({
            id: "order",
            text: "Check the order queue",
            status: "running",
          }) - 1,
        entries: [],
      });
      const reply = state.entries.find((e) => e.id === "reply-notes59");
      if (answer) reply.text = answer;
      await route.fulfill({ response, json });
    });
    const publish = async () => {
      const id = fresh("signal");
      data.subject(id, id);
      await ui.knows(id);
    };
    await publish();
    await item("work-order").waitFor();
    // It asks only while the block is on the screen.
    await ui.scroll(item("entries"), 1e5);
    await until(() => ui.live.length > 1, "the console asks what it does");
    await item("subject-other").click();
    await ui.floats("Release checks");
    await ui.rest(300);
    await page.evaluate(() => {
      window.changes = 0;
      const seen = new MutationObserver(
        (all) => (window.changes += all.length),
      );
      const options = {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
      };
      const [list] = document.querySelectorAll("[data-testid=entries]");
      seen.observe(list, options);
      seen.observe(document.querySelector("[data-testid=work]"), options);
    });
    const asked = ui.live.length;
    answer = "Changed below";
    for (let i = 0; i < 4; i++) {
      await publish();
      await ui.rest(600);
    }
    const line = item("open-reply-notes59");
    assert.equal(await line.getByText("Changed below").count(), 0);
    assert.equal(ui.live.length, asked, "nobody sees what the console does");
    // The list of projects beside it goes on.
    await item("subject-" + "signal-" + count).waitFor();
    // Only the time of the turn goes on, which is no work for the lists.
    const changes = await page.evaluate(() => window.changes);
    assert(changes < 40, changes + " changes below");
    await page.keyboard.press("Escape");
    await ui.landed();
    await line.getByText("Changed below").waitFor();
    await until(() => ui.live.length > asked, "it asks again");
    await ui.end();
    ok("the console stands still below and catches up after that");
  },

  /** What floats goes with its conversation, and the console stays. */
  async deleted() {
    for (const width of [390, 1440]) {
      const [elsewhere, here] = [await idle(), await idle()];
      const ui = await client("deleted-" + width, { width });
      const { page, item, of } = ui;
      await ui.knows(here);
      await ui.search(named, elsewhere);
      await ui.floats(named);
      await of("draft").fill("Never sent");
      const { stamp } = await f.api(`subjects/${elsewhere}/deletion`);
      await f.api(`subjects/${elsewhere}/delete`, { stamp });
      await ui.landed();
      assert.equal(await item("draft").inputValue(), "");

      await ui.search(named, here);
      await ui.floats(named);
      await of("float-conversation").click();
      await item("delete").click();
      await item("confirm")
        .and(page.locator(":not([aria-disabled=true])"))
        .click();
      await page.getByText("Deleted · " + named).waitFor();
      await ui.landed();
      assert.equal(await item("confirm").count(), 0);
      await ui.end();
    }
    ok("a deleted conversation floats no longer");
  },

  /** A decision and the search open above it, and there is only one of it. */
  async above() {
    for (const width of [390, 1440]) {
      const id = await project("Reader", "ask");
      const { inbox } = await f.until((s) =>
        s.inbox.some((i) => i.subject === id && i.questionId),
      );
      const { id: question } = inbox.find((i) => i.subject === id);
      const ui = await client("above-" + width, { width });
      const { page, item, of } = ui;
      const title = (await f.api()).subjects.find((s) => s.id === id).title;
      // The question itself opens the decision, without a conversation.
      await ui.projects();
      await item("notice-" + question).click();
      await item("answer-send").waitFor();
      assert.equal(await ui.float.count(), 0);
      await page.keyboard.press("Escape");
      await ui.gone("answer-send");

      const open = async () => {
        await ui.search(title, id);
        await ui.floats(title);
      };
      await open();
      await of("compose-answer").click();
      await item("answer-send").waitFor();
      await ui.shot("decision");
      await page.keyboard.press("Escape");
      await ui.gone("answer-send");
      await ui.floats(title);
      await of("compose-answer").click();
      await item("answer").fill("The first one");
      await item("answer-send").click();
      await ui.gone("answer-send");
      await ui.floats(title);

      await page.keyboard.press("Control+k");
      await item("search").waitFor();
      await page.keyboard.press("Escape");
      await ui.gone("search");
      await ui.floats(title);
      await page.keyboard.press("Control+k");
      await item("search").fill("release");
      await item("result-subject-other").click();
      await ui.floats("Release checks");
      assert.equal(await of("entry-reply-other39").count(), 1);
      await page.waitForFunction(() => history.state?.cover);
      await page.evaluate(() => history.back());
      await ui.landed();
      await ui.end();
    }
    ok(
      "a decision and the search open above, and the next project replaces it",
    );
  },

  /** What a screen reader and the keyboard find. */
  async names() {
    const run = await busy(await idle());
    for (const width of [320, 390, 1440]) {
      const ui = await client("names-" + width, { width });
      const { page, item, of } = ui;
      const line = item("open-reply-notes59");
      assert.match(await line.getAttribute("aria-label"), /Reply notes59/);
      await item("open-" + run.id).click();
      await ui.floats(named);
      const dialog = page.getByRole("dialog", { name: named });
      assert.equal(await dialog.count(), 1);
      assert.equal(await page.getByRole("dialog").count(), 1);
      await dialog.getByRole("img", { name: "Running" }).first().waitFor();
      // Nothing below can be reached.
      assert.equal(
        await page.locator("[inert]").getByTestId("more").count(),
        1,
      );
      const order = [];
      for (let i = 0; i < 40; i++) {
        const at = await ui.focused();
        if (order.includes(at)) break;
        order.push(at);
        await page.keyboard.press("Tab");
      }
      // On a phone it has the whole screen already.
      const full = width < 600 ? [] : [["expand", "Open fully"]];
      const head = ["float-conversation", ...full.map(([id]) => id), "close"];
      assert.deepEqual(order.slice(0, head.length), head);
      assert.equal(await item("expand").count(), full.length);
      const [draft, stop] = ["draft", "stop"].map((id) => order.indexOf(id));
      assert(draft > head.length && stop > draft, order.join());
      for (const [id, name] of [
        ["float-conversation", "Conversation settings"],
        ...full,
        ["close", "Close"],
        ["stop", "Stop task"],
      ]) {
        const node = of(id).last();
        assert.equal(await node.getAttribute("aria-label"), name);
        const box = await node.boundingBox();
        assert(box.x >= 0 && box.x + box.width <= width, id + " is cut off");
        assert(box.width >= 44 && box.height >= 44, id + " is too small");
      }
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
        0,
      );
      await of("float-conversation").click();
      await item("delegation").waitFor();
      await page.keyboard.press("Escape");
      await ui.gone("delegation");
      assert.equal(await ui.focused(), "float-conversation");
      await ui.end();
      ok(width + ": names, order and size of what floats");
    }
    await stop(run);

    // Work moves its row to another group of the list meanwhile.
    const id = await idle();
    const ui = await client("moved", { width: 1440 });
    await ui.knows(id);
    const row = ui.item("subject-" + id);
    const { y } = await row.boundingBox();
    await row.click();
    await ui.floats(named);
    const next = await busy(id);
    await ui.of("stop").waitFor();
    // For a moment it is in neither of them.
    const now = async () => (await row.boundingBox())?.y ?? y;
    await until(async () => (await now()) !== y, "another group");
    await ui.page.keyboard.press("Escape");
    await ui.landed();
    assert.equal(await ui.focused(), "subject-" + id);
    await stop(next);
    await ui.end();
    ok("the focus returns to a row that has moved");
  },

  /** The sheet and its heading are painted before the text is laid out. */
  async motion() {
    for (const width of [390, 1440]) {
      const ui = await client("motion-" + width, { width, motion: true });
      const { page, item } = ui;
      await ui.slow(4);
      await page.evaluate(() => {
        window.frames_ = [];
        (function next() {
          const float = document.querySelector("[data-testid=float]");
          // On a wide window a likeness of the sheet comes first.
          const flight = document.querySelector("[data-testid=flight]");
          const { top } = float?.getBoundingClientRect() ?? {};
          window.frames_.push({
            seen:
              !!flight ||
              (!!float &&
                getComputedStyle(float).opacity > 0.9 &&
                top < innerHeight / 2),
            title: float?.querySelector("[data-testid=float-title]")
              ?.textContent,
            text: !!float?.querySelector("[data-testid^=entry-]"),
          });
          requestAnimationFrame(next);
        })();
      });
      await item("open-reply-notes57").click();
      await ui.floats("Field notes");
      const frames = await page.evaluate(() => window.frames_);
      const first = frames.find((frame) => frame.title);
      assert.deepEqual(first, {
        seen: true,
        title: "Field notes",
        text: false,
      });
      await page.keyboard.press("Escape");
      await ui.landed();
      await ui.end();
    }
    ok("the heading comes at once and the text after it");
  },

  /** On a wide window it comes out of what was pressed and goes back there. */
  async flight() {
    const ui = await client("flight", { width: 1440, motion: true });
    const { page, item } = ui;
    const flight = item("flight");
    await page.evaluate(() => {
      window.flights = [];
      let holds = false;
      window.hold = () => (holds = true);
      new MutationObserver((all) => {
        for (const node of all.flatMap((x) => [...x.addedNodes])) {
          if (node.dataset?.testid !== "flight") continue;
          const runs = node.getAnimations({ subtree: true });
          window.flights.push({ node, runs, from: runs[0].currentTime });
          if (holds) for (const run of runs) run.pause();
          holds = false;
        }
      }).observe(document, { childList: true, subtree: true });
    });
    const flights = () => page.evaluate(() => window.flights.length);
    /** Stop the next one before its first frame, and wait for it. */
    const held = async (act) => {
      const before = await flights();
      await page.evaluate(() => window.hold());
      await act();
      await until(async () => (await flights()) > before, "a flight");
    };
    /** What its strips cover at a part of the time. */
    const covers = (part) =>
      page.evaluate((part) => {
        const { node, runs } = window.flights.at(-1);
        for (const run of runs)
          run.currentTime = part * run.effect.getTiming().duration;
        const all = [...node.children]
          .filter((strip) => strip.getAnimations().length)
          .map((strip) => strip.getBoundingClientRect());
        const [x, y] = ["x", "y"].map((k) => Math.min(...all.map((r) => r[k])));
        const [right, bottom] = ["right", "bottom"].map((k) =>
          Math.max(...all.map((r) => r[k])),
        );
        return { x, y, width: right - x, height: bottom - y };
      }, part);
    const goes = () =>
      page.evaluate(() => {
        for (const run of window.flights.at(-1).runs) run.play();
      });
    const same = (a, b, what) => {
      for (const key of ["x", "y", "width", "height"])
        assert(
          Math.abs(a[key] - b[key]) < 2,
          `${what}: ${JSON.stringify([a, b])}`,
        );
    };
    /** At most this much of a row, around the press. */
    const source = (row, x, y) => {
      const [width, height] = [
        Math.min(150, row.width),
        Math.min(56, row.height),
      ];
      const within = (at, size, all) =>
        Math.max(0, Math.min(all - size, at - size / 2));
      return {
        x: row.x + within(x, width, row.width),
        y: row.y + within(y, height, row.height),
        width,
        height,
      };
    };
    const line = item("open-reply-notes57");

    for (const [row, x, y] of [
      [line, 400, 20],
      [item("subject-notes"), 30, 12],
      [item("subject-notes")],
    ]) {
      await row.scrollIntoViewIfNeeded();
      const box = await row.boundingBox();
      // A key has no place in the row, so it counts as one near its beginning.
      const place = source(box, x ?? box.width * 0.3, y ?? box.height / 2);
      if (x) await held(() => row.click({ position: { x, y } }));
      else {
        await row.focus();
        await held(() => page.keyboard.press("Enter"));
      }
      same(await covers(0), place, "it starts at the press");
      const sheet = await ui.float.boundingBox();
      same(await covers(1), sheet, "it ends as the sheet");
      // Until then the sheet has the focus, but nobody sees it.
      assert(
        await ui.float.evaluate((n) => n.contains(document.activeElement)),
      );
      assert.equal(
        await ui.float.evaluate((n) => getComputedStyle(n).opacity),
        "0",
      );
      assert.equal(await flight.getAttribute("aria-hidden"), "true");
      assert.match(await flight.textContent(), /Field notes/);
      await covers(0.5);
      await goes();
      await ui.floats("Field notes");
      await ui.gone("flight");
      await held(() => item("close").click());
      same(await covers(0), sheet, "it leaves its place");
      same(await covers(1), place, "it returns to the press");
      assert.equal(
        await ui.float.evaluate((n) => getComputedStyle(n).opacity),
        "0",
      );
      await covers(0.5);
      await goes();
      await ui.landed();
      assert.equal(await flight.count(), 0);
    }
    ok("it flies out of the pressed row and back");

    // A second press turns the first flight round.
    let before = await flights();
    await held(() => line.click());
    await covers(0.5);
    await page.keyboard.press("Escape");
    await ui.landed();
    assert.equal(await flight.count(), 0);
    assert.equal(await flights(), before + 1);
    assert.equal(await ui.focused(), "open-reply-notes57");
    // The same row while the sheet is on its way back to it. The next one
    // goes on where this one was.
    await line.click();
    await ui.floats("Field notes");
    await ui.gone("flight");
    await held(() => page.keyboard.press("Escape"));
    await covers(0.5);
    await line.click();
    await ui.floats("Field notes");
    await ui.gone("flight");
    const from = await page.evaluate(() => window.flights.at(-1).from);
    assert(from > 100 && from < 300, "it goes on after " + from + " ms");
    await ui.close();
    ok("a second press on the way turns it round");

    // The row of a search is gone by the time the project closes, and nothing
    // was pressed for the other one. Both only fade.
    before = await flights();
    await ui.search("release", "other");
    await ui.floats("Release checks");
    await ui.gone("flight");
    assert.equal(await flights(), before + 1);
    await ui.close();
    const actions = await ui.actions();
    await actions.evaluate((actions) => actions.peek("notes"));
    await ui.floats("Field notes");
    await ui.close();
    assert.equal(await flights(), before + 1);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await line.click();
    await ui.floats("Field notes");
    await ui.close();
    assert.equal(await flights(), before + 1);
    await ui.end();
    ok("without a row or with reduced motion it fades");
  },

  /** What is open below it is not drawn for its sake, and it goes at once. */
  async quiet() {
    for (const width of [390, 1440]) {
      const ui = await client("quiet-" + width, { width, motion: true });
      const { page, item } = ui;
      const line = item("open-reply-notes57");
      // React gives a node other props whenever its component is drawn again,
      // also if nothing on the page changes by that.
      const drawn = () =>
        page.evaluate(() => {
          const props = (node) =>
            node[Object.keys(node).find((k) => k.startsWith("__reactProps"))];
          // The link itself shows that it is pressed.
          const below = [...document.querySelectorAll("[data-testid]")].filter(
            (node) =>
              !node.closest("[data-testid=float]") &&
              node.dataset.testid !== "open-reply-notes57",
          );
          const again = window.below_?.filter(
            ([node, old]) => !node.isConnected || props(node) !== old,
          );
          window.below_ = below.map((node) => [node, props(node)]);
          return [below.length, again?.map(([node]) => node.dataset.testid)];
        });
      // A row below the mouse has a color of its own until the mouse goes.
      await line.hover();
      // What the cases before have left can still be marked as read.
      const rests = async () => {
        await ui.rest(700);
        const [nodes, again] = await drawn();
        return nodes > 20 && again?.length === 0;
      };
      // The press must not have to scroll the line from below the bar.
      await line.click({ trial: true });
      await until(rests, "the console and what is beside it at rest");
      await line.click();
      await ui.floats("Field notes");
      await ui.rest(400);
      assert.deepEqual((await drawn())[1], [], "while it opens");

      await page.evaluate(() => {
        const look = () => {
          const float = document.querySelector("[data-testid=float]");
          if (!float) return { opacity: 0 };
          let opacity = 1;
          for (let n = float; n; n = n.parentElement)
            opacity *= Number(getComputedStyle(n).opacity);
          const { x, y } = float.getBoundingClientRect();
          return { opacity, x, y };
        };
        window.frames_ = [];
        addEventListener(
          "click",
          () => {
            window.frames_.push(look());
            requestAnimationFrame(function next() {
              window.frames_.push(look());
              if (window.frames_.at(-1).opacity) requestAnimationFrame(next);
            });
          },
          { capture: true, once: true },
        );
      });
      await item("close").click();
      await ui.landed();
      const [at, ...frames] = await page.evaluate(() => window.frames_);
      const seen = frames.findIndex(
        ({ opacity, x, y }) =>
          opacity < 0.95 || Math.max(Math.abs(x - at.x), y - at.y) > 4,
      );
      // The first frame can still be the one of the press. A busy machine
      // paints fewer of them, and each shows more of the way.
      assert(seen >= 0 && seen < 5, `it moves in frame ${seen} of its way`);
      await ui.rest(400);
      assert.deepEqual((await drawn())[1], [], "while it closes");
      await ui.end();
    }
    ok("a floating project comes and goes without drawing the console");
  },

  /** Work that goes on costs a page at rest nothing. */
  async resting() {
    const run = await busy(await idle());
    for (const width of [390, 1440]) {
      const ui = await client("resting-" + width, { width, motion: true });
      const { page, item } = ui;
      /** Where spinners turn: below what floats, or in it. */
      const spinners = () =>
        page.evaluate(() => {
          const all = document
            .getAnimations()
            .map(({ effect }) =>
              effect.target.closest("[data-testid=float]") ? "above" : "below",
            );
          return [...new Set(all)].join();
        });
      const turn = (where, why) =>
        until(async () => (await spinners()) === where, why);
      await item("open-" + run.id).waitFor();
      await turn("below", "they turn");
      await ui.rest(500);
      const styles = await page.evaluate(
        () =>
          new Promise((done) => {
            let count = 0;
            new MutationObserver((all) => (count += all.length)).observe(
              document,
              { attributes: true, subtree: true },
            );
            setTimeout(() => done(count), 1000);
          }),
      );
      assert.equal(styles, 0, "no script moves them");

      await item("open-" + run.id).click();
      await ui.floats(named);
      await turn("above", "only those in front turn");
      await ui.close();
      await turn("below", "they turn again");
      if (ui.phone) {
        await item("projects").click();
        await turn("", "a drawer covers them");
      }
      await ui.end();
    }
    await stop(run);
    ok("spinners cost no script, and none turns where nobody sees it");
  },

  async layouts() {
    for (const [width, theme] of [
      [390, "light"],
      [390, "dark"],
      [800, "light"],
      [1440, "light"],
      [1440, "dark"],
    ]) {
      const id = fresh("places");
      long(data, id, 30);
      data.subject(id, "Reading places");
      const ui = await client(`layout-${width}-${theme}`, { width, theme });
      const { page, of } = ui;
      await ui.knows(id);
      const open = async () => {
        await ui.search("reading", id);
        await ui.floats("Reading places");
      };
      await open();
      await ui.shot("end");
      await page.keyboard.press("Escape");
      await ui.landed();
      const names = [fresh("new"), fresh("new")];
      for (const name of names) {
        data.entries(...turn(id, name, "Request " + name, reply(name, 9)));
        data.notice("reply-" + name, id, name);
      }
      await ui.knows("reply-" + names[1]);
      await open();
      await of("news").waitFor();
      await ui.shot("new");
      await ui.end();
    }
    ok("pictures");
  },

  /** Near the end, the next message can move the console. A keyboard
   * that belongs to another conversation cannot. */
  async keyboard() {
    const id = fresh("typing");
    long(
      data,
      id,
      18,
      Array.from({ length: 18 }, (_, i) => i),
    );
    const ui = await client("keyboard");
    const { page, item } = ui;
    const list = item("entries");
    await ui.knows(id);
    const gap = () =>
      list.evaluate((n) => n.scrollHeight - n.clientHeight - n.scrollTop);
    // Earlier turns can leave an unread card above the end.
    await ui.scroll(list, await list.evaluate((n) => n.scrollHeight));
    await until(async () => (await gap()) <= 1, "at the end");
    await ui.scroll(list, -30);
    const before = await gap();
    assert(before > 5 && before < 55, "near but off the end: " + before);
    const viewport = await list.elementHandle();
    const top = () => viewport.evaluate((n) => n.scrollTop);
    const y = await top();
    const actions = await ui.actions();
    await actions.evaluate((actions, id) => actions.peek(id), id);
    await ui.floats("Field notes");
    await ui.of("draft").focus();
    for (const height of [512, 844]) {
      await page.setViewportSize({ width: 390, height });
      await ui.rest(350);
      assert(
        Math.abs((await top()) - y) <= 1,
        "the covered list moved at " + height,
      );
    }
    // The first Escape returns from writing to reading in this project.
    assert(await ui.of("draft").evaluate((n) => n === document.activeElement));
    await page.keyboard.press("Escape");
    assert(await ui.float.isVisible());
    assert(await ui.of("draft").evaluate((n) => n !== document.activeElement));
    await page.keyboard.press("Escape");
    await ui.landed();
    assert(Math.abs((await gap()) - before) <= 1, "return to the same line");
    await ui.end();
    ok("typing above a console near the end leaves it in place");
  },

  /**
   * Its composer is the one of the full conversation. The runs stay on the
   * console, whose end the cases before this one need as it was.
   */
  async sending() {
    for (const width of [390, 1440]) {
      const id = await idle();
      const first = await busy(id);
      const ui = await client("sending-" + width, { width });
      const { page, item, of, posts } = ui;
      const sent = (end) => posts.filter(({ path }) => path.endsWith(end));
      await item("open-" + first.id).click();
      await ui.floats(named);
      const inside = async (id) => {
        const box = await of(id).boundingBox();
        const { height } = page.viewportSize();
        assert(box.y + box.height <= height, id + " is on the screen");
      };
      for (const id of ["draft", "mode-queue", "mode-interrupt", "stop"])
        await inside(id);
      await ui.shot("stop");
      await of("draft").fill("Look at the export\n".repeat(5));
      await inside("send");
      await ui.shot("tall");
      await of("draft").fill("Look at the export");
      await of("mode-queue").click();
      await until(() => sent("/send").length === 1, "queued");
      assert.equal(sent("/send")[0].path, `subjects/${id}/send`);
      assert.equal(sent("/send")[0].body.mode, "queue");
      await until(async () => !(await of("draft").inputValue()), "a new draft");
      await of("draft").fill("block");
      await of("mode-interrupt").click();
      await until(() => sent("/send").length === 2, "interrupted");
      assert.equal(sent("/send")[1].body.mode, "interrupt");
      await of("stop").waitFor();
      const question = page.getByText(`Stop task “${named}”?`);
      await of("stop").click();
      await question.waitFor();
      await ui.shot("question");
      // It closes alone, and the project still floats.
      await page.keyboard.press("Escape");
      await question.waitFor({ state: "detached" });
      await ui.floats(named);
      assert.deepEqual(sent("/cancel"), []);
      while (await of("stop").count()) {
        const before = sent("/cancel").length;
        await of("stop").click();
        await item("confirm").click();
        await until(() => sent("/cancel").length > before, "stopped");
        const id = sent("/cancel").at(-1).path.split("/")[1];
        await until(async () => !(await running(id)), "over");
        await ui.rest(300);
      }
      await of("send").waitFor();
      await ui.close();
      assert.equal(await item("stop").count(), 0, "not on the console");
      await ui.end();
      ok(width + ": a floating project is written to, interrupted and stopped");
    }
  },
};

try {
  for (const [name, run] of Object.entries(cases))
    if (!only || only.split(",").includes(name)) await run();
  assert.deepEqual(problems, []);
  ok("no violation, warning or error");
} catch (error) {
  for (const page of browser.contexts().flatMap((c) => c.pages()))
    await page.screenshot({ path: screenshots + "/failed.png" });
  console.error(problems.join("\n"));
  throw error;
} finally {
  await leave(browser);
  served.close();
  await f.close();
  fast.close();
}
