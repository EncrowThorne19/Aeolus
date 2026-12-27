// Go through the app's web export and back: the header, the drawer, the
// browser's own history, an address and the place in a text. With motion it
// measures every painted frame, because a phone that draws a conversation has
// no time for a drawer that closes meanwhile.
// Usage from the checkout root, with the daemon's dependencies installed:
//   CHROME_BIN=/usr/bin/chromium node app/tests/navigation.mjs EXPORT SCREENSHOTS
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import {
  enter,
  leave,
  openDrawer,
  settled as shown,
  wheel,
} from "../../tests/browser-client.mjs";
import { freeAddress } from "../../tests/client-fixture.ts";
import { setup } from "../../tests/fixture.ts";
import {
  database,
  liveReply,
  long,
  reply,
  turn,
} from "./conversation-data.mjs";
import { serveExport } from "./serve.mjs";

const [dir, screenshots, only] = process.argv.slice(2);
assert(dir && screenshots, "usage: navigation.mjs EXPORT SCREENSHOTS");
const listen = await freeAddress();
const f = await setup({
  web: { enabled: true, listen },
  architect: { adapter: "claude", enabled: ["claude"] },
});
const data = database(f);
long(data, "notes", 60);
long(data, "other", 40);
data.subject("other", "Release checks");
data.subject("brief", "Field notes");
// The console scrolls, too. Only then its end can be behind something.
const tall = reply("tall", 24);
data.put("exchanges", {
  id: "tall",
  text: "Read the notes",
  answer: tall,
  status: "done",
  kind: "direct",
});
data.entries(...turn("main", "tall", "Read the notes", tall));
const token = readFileSync(f.dir + "/state/web.token", "utf8").trim();
const served = await serveExport(dir, listen);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN ?? "/usr/bin/chromium",
});
const problems = [];
/** The beginnings of messages that a case provokes. */
const expected = [];
const ok = (text) => console.log("ok " + text);

/**
 * A narrow window with drawers, unless `width` says otherwise. With `beside` it
 * is another tab of that client's browser.
 */
async function client(
  name,
  { width = 700, motion = false, hash = "", beside } = {},
) {
  const narrow = width < 800;
  const context =
    beside?.page.context() ??
    (await browser.newContext({
      viewport: { width, height: narrow ? 844 : 852 },
      deviceScaleFactor: narrow ? 2 : 1,
      hasTouch: narrow,
      reducedMotion: motion ? "no-preference" : "reduce",
    }));
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  /** What the page asks the daemon for. */
  const requests = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/v1/"))
      requests.push(request.method() + " " + pathname);
  });
  page.on("console", (message) => {
    const text = message.text();
    // Chrome can still ask for the icon as the user goes back to the page
    // before the app. It refuses that to the blank page and says so twice.
    const icon = /\/mark(-waiting)?\.svg\b/;
    if (/origin 'null'/.test(text) && icon.test(text)) return;
    if (/ERR_FAILED/.test(text) && icon.test(message.location().url)) return;
    if (
      ["error", "warning"].includes(message.type()) &&
      !expected.some((start) => text.startsWith(start))
    )
      problems.push(`${name}: ${text}`);
  });
  page.on("pageerror", (error) => problems.push(`${name}: ${error.stack}`));
  await page.addInitScript(() => {
    if (location.protocol !== "about:")
      localStorage.setItem("aeolus.language", "en");
  });
  // A page of its own below, so that leaving the app shows.
  await page.goto("about:blank");
  await page.goto("http://" + served.listen + "/" + hash);
  const item = (id) => page.getByTestId(id);
  async function connect() {
    const [host, port] = served.listen.split(":");
    await item("host").fill(host);
    await item("port").fill(port);
    await item("token").fill(token);
    await item("connect").click();
    await item("status").waitFor();
  }
  await connect();
  const ui = {
    page,
    item,
    narrow,
    connect,
    requests,
    title: (text) =>
      page.waitForFunction(
        (text) =>
          document.querySelector("[data-testid=title]")?.textContent === text,
        text,
      ),
    settled: async () => {
      await item("leaving").waitFor({ state: "detached" });
      await shown(page);
    },
    gone: (id) => item(id).waitFor({ state: "detached" }),
    hash: () => page.evaluate(() => location.hash),
    async drawer() {
      if (!narrow) return;
      await openDrawer(page);
      if (width >= 600) await item("hide-projects").waitFor();
    },
    /** Show a page or a project in full, from wherever this is. */
    async choose(id) {
      await ui.drawer();
      await item("panel-left").getByTestId(id).click();
      await enter(page);
      await item("leaving").waitFor({ state: "detached" });
    },
    /** The first row on the screen and where it is. */
    place: () =>
      item("entries").evaluate((list) => {
        const { top } = list.getBoundingClientRect();
        const row = [...list.querySelectorAll("[data-testid^=entry-]")].find(
          (row) => row.getBoundingClientRect().bottom > top + 1,
        );
        return {
          row: row?.dataset.testid,
          top: Math.round(row?.getBoundingClientRect().top - top),
          left:
            list.firstElementChild.lastElementChild.getBoundingClientRect()
              .bottom - list.getBoundingClientRect().bottom,
        };
      }),
    scroll: (by) => wheel(page, item("entries"), by),
    /**
     * Press the button of the browser and wait until the history has moved.
     * The button counts from a step that is under way. page.goBack() names an
     * entry that it looked up before. If the page takes back the step of a
     * sheet in the same moment, both lead to that entry, and the page cannot
     * know of the press.
     */
    async back(times = 1) {
      for (let i = 0; i < times; i++)
        await page
          .evaluate(
            () =>
              new Promise((done) => {
                addEventListener("popstate", () => setTimeout(done), {
                  once: true,
                });
                history.back();
              }),
          )
          .catch(() => page.waitForURL("about:blank"));
    },
    close: () => context.close(),
  };
  return ui;
}

const near = (a, b, text) => {
  assert.equal(a.row, b.row, text);
  assert(Math.abs(a.top - b.top) <= 1, `${text}: ${a.top} and ${b.top}`);
};

const cases = {
  /** What opens from a view of a phone ends there again, where it was. */
  async origin() {
    for (let i = 0; i < 9; i++) data.subject("more" + i, "Project " + i);
    const ui = await client("origin", { width: 390 });
    const { page, item } = ui;
    await page.evaluate(() => (document.hasFocus = () => true));
    const projects = item("panel-left");
    const activity = item("panel-right");
    const list = item("project-list");
    // A row can be below the edge. The list must not move for the press.
    const press = (id) => item(id).evaluate((n) => n.click());
    const button = () => item("back").click();
    const close = () => item("close").click();
    await ui.drawer();
    await list.evaluate((n) => (n.scrollTop = 100));
    for (const [id, opened, leave] of [
      ["usage-link", "usage", close],
      ["usage-link", "usage", ui.back],
      ["search-projects", "search", close],
      ["subject-notes", "float", close],
      ["subject-notes", "float", ui.back],
      ["settings-link", "settings", button],
      ["settings-link", "settings", ui.back],
      ["group-inbox", "inbox", button],
    ]) {
      await press(id);
      await item(opened).waitFor();
      await page.waitForFunction(() => history.state);
      await leave();
      await ui.gone(opened);
      await projects.waitFor();
      assert.equal(await list.evaluate((n) => n.scrollTop), 100, id);
      assert.equal(await ui.hash(), "");
      await page.waitForFunction(() => history.state?.cover);
    }

    // Behind the projects nothing is read.
    const text = "Counted on the console";
    data.put("exchanges", {
      id: "count",
      text: "How many?",
      answer: text,
      status: "done",
      kind: "direct",
    });
    data.entries(...turn("main", "count", "How many?", text));
    data.notice("reply-count", "main", "count");
    const unread = (s) => s.inbox.some((i) => i.id === "reply-count");
    await item("summary-unread").waitFor();
    await page.waitForTimeout(900);
    assert(unread(await f.api()), "the console is covered");
    await ui.back();
    await projects.waitFor({ state: "hidden" });
    await f.until((s) => !unread(s));

    // What floats above the activity is read there and closes to it.
    await liveReply(f, "other", async () => {
      await page.getByLabel("Show activity · Running").click();
      await activity.locator("[data-testid^=activity-]").first().waitFor();
      for (const leave of [close, ui.back]) {
        await activity.getByText("Release checks").click();
        await item("float").waitFor();
        await page.waitForFunction(() => history.state?.cover);
        await leave();
        await ui.gone("float");
        await activity.waitFor();
      }
      await activity.getByText("Release checks").click();
      await item("float").waitFor();
    });
    await ui.back();
    await ui.gone("float");
    await activity.waitFor();
    await page.waitForFunction(() => history.state?.cover);
    await ui.back();
    await activity.waitFor({ state: "hidden" });
    await ui.title("Console");
    await ui.back();
    assert.equal(page.url(), "about:blank");
    await ui.close();
    ok("a sheet, a page and a project close to the view they came from");
  },

  /** A phone lets a project float, however it comes to have the place. */
  async afloat() {
    const ui = await client("afloat", { width: 390, hash: "#project/notes" });
    const { page, item } = ui;
    const floats = async (title) => {
      await page.waitForFunction(
        (title) =>
          document.querySelector("[data-testid=float-title]")?.textContent ===
          title,
        title,
      );
      await ui.title("Console");
      assert.equal(await ui.hash(), "");
      assert.equal(await item("expand").count(), 0);
    };
    const lands = async () => {
      await ui.gone("float");
      await ui.title("Console");
      assert.equal(await ui.hash(), "");
    };
    await floats("Field notes");
    await item("close").click();
    await lands();

    // No frame shows it in full, neither as the page loads nor later on.
    await page.addInitScript(() => {
      window.names = new Set();
      const look = () => {
        const name = document.querySelector("[data-testid=title]");
        if (name) window.names.add(name.textContent);
        requestAnimationFrame(look);
      };
      look();
    });
    const address = "http://" + new URL(page.url()).host + "/";
    await page.goto("about:blank");
    await page.goto(address + "#project/notes");
    await floats("Field notes");
    await item("close").click();
    await lands();
    await page.evaluate(() => (location.hash = "#project/other"));
    await floats("Release checks");
    await page.waitForFunction(() => history.state?.cover);
    await ui.back();
    await lands();
    assert.deepEqual(await page.evaluate(() => [...window.names]), ["Console"]);

    // A window that becomes narrow keeps the draft, and first the open sheet.
    await page.setViewportSize({ width: 700, height: 844 });
    await openDrawer(page);
    await item("subject-notes").click();
    await enter(page);
    await ui.title("Field notes");
    await item("draft").fill("Half a thought");
    await item("conversation").click();
    await item("delegation").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await item("rotate").click({ trial: true });
    assert.equal(await item("float").count(), 0);
    await page.keyboard.press("Escape");
    await ui.gone("delegation");
    await floats("Field notes");
    const draft = item("float").getByTestId("draft");
    assert.equal(await draft.inputValue(), "Half a thought");
    await draft.fill("");
    await item("close").click();
    await lands();
    await ui.close();
    ok("a phone lets a project float from every address and width");
  },

  /** Every way to a conversation leads to the place where it was left. */
  async returning() {
    for (const width of [700, 1360]) {
      const ui = await client("returning", { width });
      const { page, item, narrow } = ui;
      await ui.choose("subject-notes");
      await ui.settled();
      assert.equal(Math.round((await ui.place()).left), 0);
      await ui.scroll(-1800);
      const before = await ui.place();
      assert(before.left > 1000);

      await ui.choose("settings-link");
      await item("settings").waitFor();
      if (narrow) {
        // Secondary pages have a single back control.
        assert.equal(await item("projects").count(), 0);
        await item("back").click();
      } else {
        assert.equal(await item("back").count(), 0);
        await item("close-page").click();
      }
      await ui.title("Field notes");
      await ui.settled();
      near(await ui.place(), before, "from the settings");
      assert.equal(await item("latest").count(), 1);

      // Another project in between, and an answer in the meantime.
      await ui.choose("subject-other");
      await ui.settled();
      data.entries({
        id: "reply-late" + width,
        subject: "notes",
        role: "Architect",
        architect: "claude",
        run: "late" + width,
        text: "A late answer",
      });
      await ui.back();
      await ui.title("Field notes");
      await ui.settled();
      near(await ui.place(), before, "from another project");
      await item("latest")
        .and(page.getByLabel(/^New messages/))
        .waitFor();

      // Choosing the project in the list or loading the page again, too.
      await ui.choose("subject-other");
      await ui.choose("subject-notes");
      await ui.settled();
      near(await ui.place(), before, "from the list");
      await page.reload();
      await ui.settled();
      near(await ui.place(), before, "after a reload");
      // The first press leads to the answer, which is the end.
      await item("latest").click();
      await item("latest").waitFor({ state: "detached" });
      assert((await ui.place()).left <= 1);
      await page.getByText("A late answer").last().waitFor();

      // A page continues where it was, too.
      await page.setViewportSize({ width, height: 420 });
      const top = () => item("settings").evaluate((n) => n.scrollTop);
      // Check both a normal scroll and Back before the page hears of it.
      for (const report of [true, false]) {
        await ui.choose("settings-link");
        assert.equal(await top(), 0);
        await item("settings").evaluate((n, report) => {
          const heard = new Promise((done) => {
            n.addEventListener(
              "scroll",
              (event) => {
                if (!report) event.stopImmediatePropagation();
                done();
              },
              { capture: true, once: true },
            );
          });
          n.scrollTop = 120;
          if (report) return heard;
        }, report);
        assert.equal(await top(), 120);
        if (narrow) await ui.back();
        else await ui.choose("main-link");
        await ui.gone("settings");
        if (narrow) await page.goForward();
        else await ui.back();
        await item("settings").waitFor();
        await page.waitForFunction(
          () =>
            document.querySelector("[data-testid=settings]").scrollTop === 120,
        );
        if (narrow) await ui.back();
        else await ui.choose("main-link");
        await ui.gone("settings");
      }
      await ui.choose("settings-link");
      assert.equal(await top(), 0);
      await ui.close();
      ok(width + ": a conversation continues where the reader was");
    }
  },

  /** The browser's own buttons and an address work as on any page. */
  async history() {
    const ui = await client("history");
    const { page, item } = ui;
    assert.equal(await ui.hash(), "");
    await ui.choose("subject-notes");
    assert.equal(await ui.hash(), "#project/notes");
    await ui.choose("settings-link");
    assert.equal(await ui.hash(), "#settings");
    await page.reload();
    await item("settings").waitFor();
    await ui.back();
    await ui.title("Field notes");
    await page.goForward();
    await ui.title("Settings");
    await ui.back();
    await page.reload();
    await ui.title("Field notes");
    await ui.settled();
    await ui.back();
    await ui.title("Console");
    assert.equal(await ui.hash(), "");
    await ui.back();
    assert.equal(page.url(), "about:blank");
    await ui.close();
    ok("the browser goes back, forward and reloads a place");

    // An address can be older than its project.
    for (const hash of ["#project/gone", "#nothing", "#project/%E0%A4%A"]) {
      const old = await client("address", { hash });
      await old.title("Console");
      await old.close();
    }
    const direct = await client("address", { hash: "#project/other" });
    await direct.title("Release checks");
    await direct.settled();
    // The arrow of a page works without a way that led there.
    await direct.choose("group-inbox");
    await direct.page.reload();
    await direct.title("Inbox");
    await direct.item("back").click();
    await direct.title("Release checks");
    await direct.close();
    const page2 = await client("address", { hash: "#inbox" });
    await page2.title("Inbox");
    await page2.item("back").click();
    await page2.title("Console");
    assert.equal(await page2.hash(), "");
    await page2.close();
    ok("an address opens its place or the console");

    // Usage was a page with an address. That one now opens the console with
    // the usage above it, and is not an address that anything returns to.
    for (const width of [700, 1360]) {
      const usage = await client("address", { width, hash: "#usage" });
      await usage.item("usage").waitFor();
      await usage.title("Console");
      assert.equal(await usage.hash(), "");
      await usage.back();
      await usage.gone("usage");
      await usage.title("Console");
      assert.equal(await usage.hash(), "");
      await usage.back();
      assert.equal(usage.page.url(), "about:blank");
      await usage.page.goForward();
      await usage.title("Console");
      assert.equal(await usage.item("usage").count(), 0);
      // The same address in an app that is already open.
      await usage.choose("subject-notes");
      await usage.page.evaluate(() => (location.hash = "#usage"));
      await usage.item("usage").waitFor();
      await usage.title("Console");
      assert.equal(await usage.hash(), "");
      await usage.item("close").click();
      await usage.gone("usage");
      await usage.back();
      await usage.title("Field notes");
      await usage.close();
    }
    ok("the former address of the usage opens it above the console");
  },

  /**
   * The page takes back the step of a sheet that a button closed. The user can
   * press back before that, while it is under way or twice at once. No press
   * is lost, and none leads too far.
   */
  async presses() {
    const ui = await client("presses");
    const { page, item } = ui;
    // A drawer that opens on the first step again before the page has taken
    // back the step of the last one stays open.
    const panel = item("panel-left");
    await ui.drawer();
    await page.waitForFunction(() => history.state?.cover);
    await page.evaluate(() => {
      const { back } = history;
      history.back = () => {
        history.back = back;
        window.takeBack = () => {
          addEventListener("popstate", () => (window.returned = true));
          back.call(history);
        };
      };
    });
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await ui.drawer();
    await page.evaluate(() => window.takeBack());
    await page.waitForFunction(() => window.returned && history.state?.cover);
    await page.waitForTimeout(300);
    assert(await panel.isVisible(), "the drawer stays");
    await ui.back();
    await panel.waitFor({ state: "hidden" });
    await ui.title("Console");
    const close = '[data-testid="close"]';
    /** Close the sheet and press back within one task of the page. */
    const together = (how) =>
      page.evaluate(
        ([how, close]) => {
          const { back } = history;
          const { setTimeout: soon } = window;
          const press = back.bind(history);
          if (how === "before")
            // The page waits a moment before it takes the step back.
            window.setTimeout = (run, time, ...rest) =>
              soon(run, time || 200, ...rest);
          else
            history.back = () => {
              history.back = back;
              if (how === "joined") return history.go(-2);
              press();
              press();
            };
          document.querySelector(close).click();
          if (how === "before") {
            press();
            soon(() => (window.setTimeout = soon), 100);
          }
        },
        [how, close],
      );
    for (const how of ["before", "during", "joined"]) {
      await ui.choose("subject-notes");
      await ui.choose("subject-other");
      await item("conversation").click();
      await item("delegation").waitFor();
      await page.waitForFunction(() => history.state.cover);
      await together(how);
      await ui.gone("delegation");
      await ui.title("Field notes");
      await page.waitForTimeout(300);
      assert.equal(await ui.hash(), "#project/notes", how);
      await ui.back();
      await ui.title("Console");
      assert.equal(await ui.hash(), "", how);
    }
    // The first press closes the sheet and the second leaves its place.
    await ui.choose("subject-notes");
    await item("conversation").click();
    await item("delegation").waitFor();
    await page.waitForFunction(() => history.state.cover);
    await page.evaluate(() => {
      history.back();
      history.back();
    });
    await ui.title("Console");
    await ui.gone("delegation");
    assert.equal(await ui.hash(), "");
    // Another sheet opens before the page has taken the step back.
    await ui.choose("subject-notes");
    await item("conversation").click();
    await item("delegation").waitFor();
    await page.waitForFunction(() => history.state.cover);
    await page.evaluate((close) => {
      document.querySelector(close).click();
      document.querySelector('[data-testid="conversation"]').click();
    }, close);
    await page.waitForTimeout(300);
    assert(await item("delegation").isVisible());
    await ui.back();
    await ui.gone("delegation");
    await ui.title("Field notes");
    await ui.back();
    await ui.title("Console");
    await ui.back();
    assert.equal(page.url(), "about:blank");
    await ui.close();
    ok("a press on back is not lost while a sheet closes");
  },

  /** What covers the screen closes first and leaves no step behind. */
  async covers() {
    const ui = await client("covers");
    const { page, item } = ui;
    await ui.choose("subject-notes");
    const panel = item("panel-left");
    await ui.drawer();
    await ui.back();
    await panel.waitFor({ state: "hidden" });
    await ui.title("Field notes");

    await item("conversation").click();
    await item("delegation").waitFor();
    await ui.back();
    await ui.gone("delegation");
    assert.equal(await ui.hash(), "#project/notes");
    // Closed by hand, it is no step either.
    for (let i = 0; i < 3; i++) {
      await item("conversation").click();
      await item("delegation").waitFor();
      await page.keyboard.press("Escape");
      await ui.gone("delegation");
    }
    await ui.back();
    await ui.title("Console");
    await page.goForward();
    await ui.title("Field notes");

    // Who goes back the moment something appears still means just that.
    for (let i = 0; i < 5; i++) {
      await page.evaluate(() => {
        const seen = new MutationObserver(() => {
          if (!document.querySelector("[data-testid=action-rotate]")) return;
          seen.disconnect();
          history.back();
        });
        seen.observe(document.body, { childList: true, subtree: true });
      });
      await item("more").click();
      await ui.gone("action-rotate");
      await page.waitForFunction(() => !history.state?.cover);
      assert.equal(await ui.hash(), "#project/notes");
      await ui.title("Field notes");
    }

    // The usage opens above any place and leaves it where it was.
    await ui.settled();
    await ui.scroll(-900);
    const place = await ui.place();
    await ui.drawer();
    await item("usage-link").click();
    await item("usage").waitFor();
    assert.equal(await ui.hash(), "#project/notes");
    await ui.back();
    await ui.gone("usage");
    await panel.waitFor({ state: "hidden" });
    await ui.title("Field notes");
    near(await ui.place(), place, "the text behind the usage");

    // A question above a sheet: one step for each of them.
    await item("more").click();
    await item("action-rotate").click();
    await item("confirm").waitFor();
    await ui.back();
    await ui.gone("confirm");
    await ui.title("Field notes");

    // A place that opens from a sheet takes over its step.
    await item("more").click();
    await item("action-search").click();
    await item("search").fill("release");
    await item("result-subject-other").click();
    await ui.title("Release checks");
    await ui.back();
    await ui.title("Field notes");
    await ui.gone("search");
    await ui.back();
    await ui.title("Console");
    ok("the way back closes a drawer, a sheet or a question first");

    // Escape belongs to what covers. It never leaves a place.
    await ui.choose("settings-link");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
    await ui.title("Settings");

    // Whoever signs in again finds the console, not the settings.
    await item("sign-out").click();
    await item("confirm").click();
    await item("token").waitFor();
    assert.equal(await ui.hash(), "");
    await ui.connect();
    await ui.title("Console");
    await ui.close();
    ok("escape stays and signing out forgets the place");
  },

  /** One bar for the three views of a phone, which never moves. */
  async bar() {
    const ui = await client("bar", { width: 360, motion: true });
    const { page, item } = ui;
    const tabs = ["projects", "to-console", "activity"];
    const spots = () =>
      Promise.all(tabs.map((id) => item(id).boundingBox())).then((all) =>
        all.map(({ x, y, width, height }) => [x, y, width, height]),
      );
    /** The room between the last text of a view and the bar. */
    const above = (id) =>
      item(id).evaluate(async (list) => {
        list.scrollTop = 1e6;
        await new Promise(requestAnimationFrame);
        const texts = document.createTreeWalker(list, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let low = 0;
        while (texts.nextNode()) {
          range.selectNodeContents(texts.currentNode);
          low = Math.max(low, range.getBoundingClientRect().bottom);
        }
        const dock = document.querySelector("[data-testid=dock]");
        return low && dock.getBoundingClientRect().top - low;
      });
    const place = await spots();
    assert(place[0][1] > 720 && place[0][3] === 64);
    // Without a short name for a narrow phone.
    assert.deepEqual(
      await item("dock").evaluate((dock) =>
        [...dock.querySelectorAll("[dir=auto]")]
          .filter((n) => n.scrollWidth > n.clientWidth)
          .map((n) => n.textContent),
      ),
      [],
    );
    assert((await above("entries")) > 8);
    // A system that shows a scroll bar for a moment would do so on each change.
    for (const [id, shows] of [
      ["project-list", false],
      ["work", false],
      ["entries", true],
    ])
      assert.equal(
        await page.evaluate((id) => {
          const list = document.querySelector(`[data-testid="${id}"]`);
          return getComputedStyle(list).scrollbarWidth !== "none";
        }, id),
        shows,
        id,
      );
    for (const [index, view, action] of [
      [0, "panel-left", "new-project"],
      [2, "panel-right", "activity-history"],
      [0, "panel-left", "new-project"],
      [1, "entries", "write"],
    ]) {
      // It moves by an eighth of the width from the side of its tab.
      const frames = await page.evaluate(
        async ([tab, view]) => {
          const at = (id) => document.querySelector(`[data-testid="${id}"]`);
          const bar = () => at("dock").getBoundingClientRect().x;
          const start = bar();
          at(tab).click();
          const seen = [];
          for (let i = 0; i < 60; i++) {
            await new Promise(requestAnimationFrame);
            seen.push(at(view).getBoundingClientRect().x);
            if (bar() !== start) return "the bar moves";
          }
          return seen;
        },
        [tabs[index], view],
      );
      const most = Math.max(...frames.map(Math.abs));
      assert(most > 5 && most <= 45, view + " " + frames);
      assert(Math.abs(frames.at(-1)) < 0.5, view + " " + frames);
      await item(tabs[index])
        .and(page.locator("[aria-selected=true]"))
        .waitFor();
      assert.equal(
        await page.locator("[aria-selected=true][role=tab]").count(),
        1,
      );
      await item(action).waitFor();
      for (const panel of ["panel-left", "panel-right"])
        await item(panel).waitFor({
          state: panel === view ? "visible" : "hidden",
        });
      assert.deepEqual(await spots(), place, view);
      if (index === 0) assert((await above("project-list")) > 8);
    }
    await item("projects").click();
    await page.screenshot({ path: screenshots + "/navigation-bar.png" });
    // On a page it folds into the way back, in reach of a thumb.
    await item("settings-link").click();
    await item("back").waitFor();
    await item("projects").waitFor({ state: "detached" });
    const back = await item("back").boundingBox();
    assert(back.x <= 20 && back.y === place[0][1] && back.width === 64);
    await page.setViewportSize({ width: 360, height: 420 });
    assert((await above("settings")) > 8);
    await ui.close();
    ok("the bar of a phone stands still and covers no last row");
  },

  /** The header says where the reader is and what waits elsewhere. */
  async header() {
    const ui = await client("header");
    const { page, item } = ui;
    const spot = async (id) => {
      const { x, y, width, height } = await item(id).boundingBox();
      return [x, y, width, height].map(Math.round);
    };
    const open = await spot("projects");
    await item("projects").click();
    await item("hide-projects").waitFor();
    await page.screenshot({ path: screenshots + "/navigation-drawer.png" });
    await item("hide-projects").click();
    await item("panel-left").waitFor({ state: "hidden" });

    // Inside a project the way back has its place.
    await ui.choose("subject-notes");
    assert.deepEqual(await spot("back"), open);
    assert(open[0] < 24 && open[1] < 60 && Math.min(...open.slice(2)) >= 44);
    assert.equal(await item("projects-badge").count(), 0);

    // The name opens the settings, with room for a finger.
    const name = await item("conversation").boundingBox();
    assert(name.height >= 44 && name.width >= 80);
    await page.touchscreen.tap(name.x + 20, name.y + name.height / 2);
    await item("delegation").waitFor();
    await page.keyboard.press("Escape");
    await ui.gone("delegation");
    await page.screenshot({ path: screenshots + "/navigation-header.png" });

    // The activity button tells that something runs.
    const button = item("activity");
    assert.equal(await button.getAttribute("aria-label"), "Show activity");
    await liveReply(f, "notes", async () => {
      await page.getByLabel("Show activity · Running").waitFor();
      await button.click();
      const panel = item("panel-right");
      await panel.waitFor();
      await item("hide-activity").click();
      await panel.waitFor({ state: "hidden" });
      await ui.settled();
      // It ends once its reply was read.
      await page.evaluate(() => (document.hasFocus = () => true));
    });
    // The panels that are hidden have one as well, which catches up later.
    await page
      .getByRole("button", { name: "Show activity", exact: true })
      .waitFor();
    await ui.close();
    ok("each button of the header says what it does");
  },
  /** A phone keyboard can shrink only the visual viewport, then pan it. */
  async viewport() {
    const ui = await client("viewport", { width: 390 });
    const { page, item } = ui;
    const field = item("draft");
    await item("write").tap();
    await field.fill("Keep this draft");
    const editor = await field.elementHandle();
    const fit = (values, event = "resize") =>
      page.evaluate(
        async ([values, event]) => {
          const viewport = window.visualViewport;
          for (const [key, value] of Object.entries(values))
            Object.defineProperty(viewport, key, { configurable: true, value });
          viewport.dispatchEvent(new Event(event));
          await new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          );
          const view = document.getElementById("root").getBoundingClientRect();
          return [view.left, view.top, view.width, view.height];
        },
        [values, event],
      );
    assert.deepEqual(await fit({ height: 420, scale: 1 }), [0, 0, 390, 420]);
    const area = [0, 65, 390, 420];
    assert.deepEqual(await fit({ offsetTop: 65 }, "scroll"), area);
    const box = await field.boundingBox();
    assert(box.y >= 65 && box.y + box.height <= 485);
    // Do not shrink the layout during pinch zoom or in a hidden tab.
    assert.deepEqual(
      await fit({ height: 210, scale: 2, offsetTop: 128 }),
      area,
    );
    assert.deepEqual(await fit({ height: 0, scale: 1 }), area);
    assert.deepEqual(
      await fit({ height: 844, offsetTop: 0 }),
      [0, 0, 390, 844],
    );
    assert(await editor.evaluate((el) => el === document.activeElement));
    assert.equal(await field.inputValue(), "Keep this draft");
    await ui.close();
    ok("the visual viewport keeps the editor in reach without fighting zoom");
  },

  async typing() {
    for (const width of [320, 390, 595]) {
      const ui = await client("typing", { width });
      const { page, item } = ui;
      const bounds = async (id) => {
        const box = await item(id).boundingBox();
        assert(box, id);
        assert(
          box.width >= 44 &&
            box.height >= 44 &&
            box.x >= 0 &&
            box.x + box.width <= width &&
            box.y + box.height <= 844,
          id,
        );
        return box;
      };
      const draft = item("draft");
      const write = item("write");
      const pencil = await bounds("write");
      assert.equal(pencil.height, pencil.width, "Write stays round");
      const tab = await bounds("activity");
      assert(pencil.x > tab.x + tab.width && pencil.y <= tab.y);
      await bounds("projects");
      await bounds("to-console");
      // The same field is there all the time, so one press can focus it.
      const editor = await draft.elementHandle();
      const metrics = (el) => [el.placeholder, getComputedStyle(el).lineHeight];
      const beforeFocus = await editor.evaluate(metrics);
      await write.tap();
      await item("composer-actions").waitFor();
      assert(await editor.evaluate((el) => document.activeElement === el));
      assert.deepEqual(await editor.evaluate(metrics), beforeFocus);
      await item("dock").waitFor({ state: "hidden" });
      // A long project name can wrap inside the hint. Some engines let
      // that text grow past the editor's limit even when it is invisible.
      const capped = await editor.evaluate((el) => {
        const hint = el.placeholder;
        el.placeholder = "A long project name ".repeat(40);
        const fits =
          el.clientHeight <= parseFloat(getComputedStyle(el).maxHeight);
        el.placeholder = hint;
        return fits;
      });
      assert(capped, "the hint cannot take the room for the conversation");
      await draft.fill("draft in Console");
      // The end stays in view as the composer makes room and comes back. The
      // row above the bar is the last one.
      const end = async () => {
        // The list gives up the room below its last row a moment later.
        await page.waitForTimeout(400);
        return item("entries").evaluate((n) => [
          n.scrollTop,
          n.scrollHeight - n.clientHeight - n.scrollTop,
        ]);
      };
      const [away, below] = await end();
      assert(away > 1000 && below <= 1, `${width}: ${away}, ${below}`);
      await item("composer-actions").tap();
      await item("dock").waitFor();
      const [, left] = await end();
      assert(left <= 1, `${width}: the end is ${left} below`);
      assert.equal(await write.getAttribute("aria-label"), "Continue draft");
      await ui.drawer();
      await item("subject-notes").click();
      const float = item("float");
      await float.getByTestId("draft").fill("private notes");
      await item("close").tap();
      await ui.gone("float");
      await item("to-console").tap();
      await write.tap();
      assert.equal(await draft.inputValue(), "draft in Console");
      await item("composer-actions").tap();
      await ui.drawer();
      await item("subject-notes").click();
      assert.equal(
        await float.getByTestId("draft").inputValue(),
        "private notes",
      );
      await ui.close();
    }
    ok(
      "narrow bars fit, one tap focuses the field and minimizing never moves drafts",
    );
  },

  /** The way back closes the open composer of a phone before anything else. */
  async composing() {
    const ui = await client("composing", { width: 390 });
    const { page, item } = ui;
    const note = "Half a thought";
    /** The step that keeps the browser in the page. */
    const covered = (yes) =>
      page.waitForFunction((yes) => !!history.state?.cover === yes, yes);
    const open = async () => {
      await item("composer-actions").waitFor();
      assert.equal(await item("dock").isVisible(), false);
      await covered(true);
    };
    const closed = async () => {
      await item("composer-actions").waitFor({ state: "detached" });
      await item("dock").waitFor();
      await covered(false);
      await ui.title("Console");
      assert.equal(await item("draft").inputValue(), note);
      assert.equal(
        await item("write").getAttribute("aria-label"),
        "Continue draft",
      );
    };
    await item("write").tap();
    await item("draft").fill(note);
    await open();
    await ui.back();
    await closed();
    await item("write").tap();
    await open();
    await item("composer-actions").tap();
    await closed();

    // What floats above it closes first.
    await item("write").tap();
    await open();
    await item("more").tap();
    await item("action-search").tap();
    await item("search").fill("Release checks");
    await item("result-subject-other").tap();
    const float = item("float");
    await float.waitFor();
    await ui.gone("search");
    await covered(true);
    await ui.back();
    await ui.gone("float");
    await open();
    assert.equal(await item("draft").inputValue(), note);

    // A wider window has no bar, and nothing to close.
    await page.setViewportSize({ width: 700, height: 844 });
    await ui.gone("dock");
    await covered(false);
    assert.equal(await item("draft").inputValue(), note);
    // It stays open in a narrow one only while the user writes, so nothing
    // comes before a sheet.
    await item("draft").focus();
    await page.setViewportSize({ width: 390, height: 844 });
    await open();
    await ui.back();
    await closed();
    await page.setViewportSize({ width: 700, height: 844 });
    await ui.gone("dock");
    await item("draft").fill(note);
    await item("more").click();
    await item("action-new").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await covered(true);
    await ui.back();
    await ui.gone("action-new");
    await closed();
    await ui.back();
    assert.equal(page.url(), "about:blank");
    await ui.close();
    ok("the way back closes the composer of a phone and keeps its draft");
  },

  /** The drawer closes before the next conversation keeps the phone busy. */
  async motion() {
    const ui = await client("motion", { motion: true });
    const { page, item } = ui;
    /** What is painted while `change` runs, from the press on. */
    const frames = async (change) => {
      await page.evaluate(() => {
        const at = (id) => document.querySelector(`[data-testid="${id}"]`);
        const visible = (node) => {
          let opacity = node ? 1 : 0;
          for (let n = node; n; n = n.parentElement)
            opacity *= Number(getComputedStyle(n).opacity);
          return opacity;
        };
        window.painted = [];
        window.sampling = true;
        requestAnimationFrame(function sample() {
          const panel = at("panel-left");
          const list = at("entries") ?? at("settings");
          window.painted.push({
            time: performance.now(),
            title: at("title").textContent,
            row: list?.querySelector("[data-testid^=entry-]")?.dataset.testid,
            settings: !!at("settings"),
            older: !!at("entry-ask-notes50"),
            last: !!at("entry-reply-notes59"),
            shown: visible(list),
            x: list?.getBoundingClientRect().x,
            drawer: panel?.checkVisibility()
              ? panel.getBoundingClientRect().right
              : 0,
          });
          if (window.sampling) requestAnimationFrame(sample);
        });
      });
      await change();
      await page.waitForTimeout(700);
      // On a busy machine the end of the movement comes later.
      await page.waitForFunction(() => {
        const last = window.painted
          .slice(-12)
          .map(({ time, ...frame }) => JSON.stringify(frame));
        return last.length === 12 && new Set(last).size === 1;
      });
      return page.evaluate(() => {
        window.sampling = false;
        return window.painted;
      });
    };
    /**
     * How many places a movement shows within a tenth of a second, up to
     * `most`. A busy machine paints fewer frames of it.
     */
    const pace = (frames) => {
      const gaps = frames.slice(1).map((p, i) => p.time - frames[i].time);
      return gaps.sort((a, b) => a - b)[gaps.length >> 1] ?? Infinity;
    };
    const places = (frames, most) =>
      Math.min(most, Math.max(1, Math.floor(100 / pace(frames))));
    // From one project to another. From the console one would float.
    await ui.choose("subject-other");
    await ui.drawer();
    const chosen = await frames(() => item("subject-notes").click());
    const named = chosen.findIndex((p) => p.title === "Field notes");
    const drawn = chosen.findIndex((p) => p.row?.includes("notes"));
    assert(named >= 0 && named < drawn, "the header answers first");
    assert(chosen[named].drawer > 100, "while the drawer is still open");
    const steps = new Set(
      chosen.slice(named, drawn).map((p) => Math.round(p.drawer)),
    );
    assert(steps.size >= places(chosen, 4), "the drawer moves: " + [...steps]);
    const open = chosen[named].drawer;
    // Its way is seen from the beginning, also with few frames a second.
    const start = chosen.findIndex((p) => p.drawer < open - 1);
    const early = chosen.filter(
      (p, i) => i >= start && p.time < chosen[start].time + 30,
    );
    // Between two frames that are far apart nothing can be seen.
    const about = chosen.slice(Math.max(0, start - 2), start + early.length);
    const gaps = about.slice(1).map((p, i) => p.time - about[i].time);
    if (Math.max(...gaps) < 30)
      assert(early.at(-1).drawer > open * 0.6, "not at once");
    const pale = Math.min(...chosen.slice(0, drawn).map((p) => p.shown));
    assert(pale > 0.3 && pale < 0.9, "the last place turns pale: " + pale);
    assert(chosen[drawn].drawer < 40, "and is gone: " + chosen[drawn].drawer);
    // It fades in from the right and ends at its place.
    const rising = chosen.slice(drawn);
    // Show the newest reply first. The older request is well offscreen.
    assert(rising[0].last && !rising[0].older);
    // Keep the browser's own search and selection across this history.
    await item("entry-ask-notes50").waitFor({ state: "attached" });
    assert(Math.abs((await ui.place()).left) <= 1, "the end stays in place");
    const levels = new Set(rising.map((p) => p.shown.toFixed(1)));
    assert(levels.size >= places(rising, 3), "it fades in: " + [...levels]);
    assert.equal(rising.at(-1).shown, 1);
    assert.equal(rising.at(-1).x, 0);
    assert(Math.max(...rising.map((p) => p.x)) > 2);

    // The same when nothing was chosen.
    await ui.drawer();
    const closed = await frames(() => item("hide-projects").tap());
    const slid = new Set(closed.map((p) => Math.round(p.drawer)));
    assert(slid.size >= places(closed, 5), "the drawer closes: " + [...slid]);
    assert.equal(closed.at(-1).drawer, 0);

    // The way back comes from the other side and waits for nothing.
    await item("more").click();
    await item("action-settings").click();
    await item("settings").waitFor();
    await page.waitForTimeout(400);
    const returned = await frames(() => item("back").click());
    const again = returned.filter((p) => p.row?.includes("notes"));
    assert(Math.min(...again.map((p) => p.x)) < -2);
    assert(!returned.some((p) => p.title === "Field notes" && p.settings));
    assert.equal(again.at(-1).shown, 1);
    await ui.close();

    // Beside a docked panel nothing slides, and nothing waits.
    const wide = await client("motion", { width: 1360, motion: true });
    await wide.choose("subject-notes");
    await wide.settled();
    assert.equal(await wide.item("leaving").count(), 0);
    await wide.close();

    // Reduced motion shows the next place at once.
    const still = await client("motion");
    await still.choose("subject-other");
    await still.drawer();
    await still.item("subject-notes").click();
    assert.equal(await still.item("leaving").count(), 0);
    await still.close();
    ok("the drawer closes, then the next place appears");
  },

  async docking() {
    const ui = await client("docking", { motion: true });
    const { page, item } = ui;
    const fit = async (width) => {
      await page.setViewportSize({ width, height: width < 800 ? 844 : 390 });
      // The browser can already report the new width while the open
      // drawer still belongs to the previous frame. The app commits
      // its root width with its columns. Only then measure their edges.
      await page.waitForFunction(
        (width) => document.getElementById("root").clientWidth === width,
        width,
      );
      for (const [side, dock] of [
        ["left", 800],
        ["right", 1110],
      ]) {
        const panel = item("panel-" + side);
        if (width < dock) {
          await panel.waitFor({ state: "hidden" });
          continue;
        }
        await panel.waitFor();
        await shown(page);
        assert.notEqual(await panel.getAttribute("role"), "dialog");
        const box = await panel.boundingBox();
        assert(box && box.width > 0 && box.height > 0);
        assert(
          Math.abs(side === "left" ? box.x : box.x + box.width - width) < 1,
          side + " stays on screen",
        );
        const control = side === "left" ? "new-project" : "hide-activity";
        await panel.getByTestId(control).click({ trial: true });
      }
    };
    // First let the closed drawer take its place. Repeat with it open,
    // then check both edges of the layout with two permanent panels.
    await ui.drawer();
    await page.keyboard.press("Escape");
    await item("panel-left").waitFor({ state: "hidden" });
    await fit(800);
    await fit(799);
    await ui.drawer();
    await fit(844);
    await fit(1109);
    await item("activity").click();
    await item("panel-right").waitFor();
    await fit(1110);
    await fit(390);
    await fit(1360);
    await ui.close();
    ok(
      "open and closed drawers dock at the edges and leave when the window narrows",
    );
  },

  /** What waits for the user shows in every tab, whatever is open there. */
  async waiting() {
    const phone = await client("waiting");
    const tab = await client("waiting", {
      beside: phone,
      hash: "#project/other",
    });
    const wide = await client("waiting", { width: 1360 });
    await phone.choose("subject-notes");
    // The open panel has the numbers itself.
    assert.equal(await wide.item("projects").count(), 0);
    await wide.item("hide-projects").click();
    await wide.item("projects").waitFor();
    const names = new Map([
      [phone, "Field notes · Aeolus"],
      [tab, "Release checks · Aeolus"],
      [wide, "Aeolus"],
    ]);
    const look = ({ page }) =>
      page.evaluate(() => {
        const at = (id) => document.querySelector(`[data-testid="${id}"]`);
        const box = (node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return [x, y, width, height];
        };
        const [button, badge] = ["", "-badge"].map(
          (part) => at("back" + part) ?? at("projects" + part),
        );
        return {
          label: button.ariaLabel,
          badge: badge?.textContent,
          color: badge ? getComputedStyle(badge).backgroundColor : undefined,
          title: document.title,
          icon: document.querySelector("link[rel=icon]").getAttribute("href"),
          places: [box(button), box(at("title"))],
        };
      });
    const before = new Map();
    for (const ui of names.keys()) before.set(ui, await look(ui));
    const amber = "rgb(136, 77, 6)";
    const gray = "rgb(91, 93, 102)";
    /** Every tab says this and nothing in its header has moved. */
    async function all(text, badge, color) {
      for (const [ui, name] of names) {
        // Inside a project the way back counts what waits elsewhere.
        const label =
          name === "Aeolus" ? text : text.replace("Projects", "Back");
        const title = badge ? `(${badge}) ${name}` : name;
        await ui.page.waitForFunction((t) => document.title === t, title);
        await ui.page.waitForFunction(
          (label) =>
            document.querySelector("[data-testid=projects], [data-testid=back]")
              .ariaLabel === label,
          label,
        );
        assert.deepEqual(await look(ui), {
          label,
          badge,
          color,
          title,
          icon: badge ? "/mark-waiting.svg" : "/mark.svg",
          places: before.get(ui).places,
        });
      }
    }
    await all("Projects");
    const { page, item } = phone;
    // The policy accepts both icons as files of the listener.
    for (const file of ["/mark.svg", "/mark-waiting.svg"])
      assert.equal(
        await page.evaluate(async (file) => {
          const image = new Image();
          image.src = file;
          await image.decode();
          return (await fetch(file)).headers.get("Content-Type");
        }, file),
        "image/svg+xml",
      );

    // A question arrives while each tab shows something else.
    for (const ui of names.keys()) ui.requests.length = 0;
    const cwd = f.dir + "/reader";
    mkdirSync(cwd);
    const { subjectId: reader } = await f.api("projects/create", {
      cwd,
      title: "Reader",
      text: "ask",
    });
    const notice = async (wanted) => {
      const state = await f.until((s) => s.inbox.some(wanted));
      return state.inbox.find(wanted);
    };
    const question = await notice((i) => i.subject === reader);
    await all("Projects, 1 needs you", "1", amber);
    // Nobody asked for the number. It came with the state.
    for (const ui of names.keys())
      assert.deepEqual([...new Set(ui.requests)], ["GET /v1/snapshot"]);
    data.entries(...turn("brief", "seen", "Check the notes", "Checked"));
    data.notice("reply-seen", "brief", "seen");
    await all("Projects, 1 needs you, 1 unread", "2", amber);
    await page.screenshot({ path: screenshots + "/navigation-waiting.png" });

    // The badge is a part of the button and answers like it.
    const { x, y, width, height } = await item("back-badge").boundingBox();
    const [bx, by, bw, bh] = before.get(phone).places[0];
    assert(x >= bx && y >= by && x + width <= bx + bw && y + height <= by + bh);
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    const stands = async (ui, name) => {
      names.set(ui, name);
      before.set(ui, await look(ui));
    };
    await phone.title("Console");
    await stands(phone, "Aeolus");
    await phone.drawer();
    assert.equal(
      await item("group-inbox").getAttribute("aria-label"),
      "Inbox 2",
    );

    // Its answer ends the question. The reply that follows is unread.
    await item("notice-" + question.id).click();
    await item("answer").fill("Both of them");
    await item("answer-send").click();
    await phone.gone("answer");
    const answered = await notice((i) => i.subject === reader && !i.needs);
    await all("Projects, 2 unread", "2", gray);

    // The last known number stays without a connection.
    await page.route("**/v1/snapshot*", (route) => route.abort());
    expected.push("Failed to load resource");
    data.text("reply-seen", "Checked again");
    await item("status").getByText("Offline").waitFor();
    await all("Projects, 2 unread", "2", gray);
    await page.unrouteAll({ behavior: "wait" });
    await item("status").getByText("Offline").waitFor({ state: "detached" });

    // Reading one leaves the other, and reading both leaves nothing.
    await phone.choose("notice-reply-seen");
    await stands(phone, "Field notes · Aeolus");
    await all("Projects, 1 unread", "1", gray);
    await phone.choose("notice-" + answered.id);
    await stands(phone, "Reader · Aeolus");
    await all("Projects");

    // A long list has a short number, and the panel the whole one.
    for (let i = 0; i < 120; i++) data.notice("many" + i, "brief", "many" + i);
    await all("Projects, 120 unread", "99+", gray);
    await wide.item("projects").click();
    await wide.item("projects").waitFor({ state: "detached" });
    assert.equal(await wide.page.title(), "(99+) Aeolus");
    assert.equal(
      await wide.item("group-inbox").getAttribute("aria-label"),
      "Inbox 120",
    );
    await wide.close();

    // Without a state there is no number, before the first one and after the
    // last.
    const plain = async ({ page }) =>
      assert.deepEqual(
        await page.evaluate(() => [
          document.title,
          document.querySelector("link[rel=icon]").getAttribute("href"),
        ]),
        ["Aeolus", "/mark.svg"],
      );
    const gate = Promise.withResolvers();
    await tab.page.route("**/v1/snapshot*", async (route) => {
      await gate.promise;
      await route.continue();
    });
    const asked = tab.page.waitForRequest("**/v1/snapshot*");
    await tab.page.reload();
    await asked;
    await plain(tab);
    gate.resolve();
    await tab.page.waitForFunction(
      () => document.title === "(99+) Release checks · Aeolus",
    );
    await phone.choose("settings-link");
    await item("sign-out").click();
    await item("confirm").click();
    await item("token").waitFor();
    await plain(phone);
    await phone.close();
    ok("a question and unread replies show in every tab until they are done");
  },
};

try {
  const wanted = only?.split(",") ?? Object.keys(cases);
  // One adds an unread reply, one measures time and one fills the inbox.
  const alone = ["origin", "motion", "waiting"];
  await Promise.all(
    wanted.filter((name) => !alone.includes(name)).map((name) => cases[name]()),
  );
  for (const name of alone) if (wanted.includes(name)) await cases[name]();
  assert.deepEqual(problems, []);
  ok("no violation, warning or error");
} finally {
  await leave(browser);
  served.close();
  await f.close();
}
