// The browser client as the scenarios see it: its form and its first page.

/** Open the listener's page and sign in for this tab only. */
export async function connect(page, listen, token) {
  await page.goto("http://" + listen);
  await page.getByTestId("token").fill(token);
  await page.getByTestId("connect").click();
  await page.getByTestId("status").waitFor();
}

/**
 * Ask until the answer is yes. The limit is that of a step in Playwright. It
 * only decides how long a failure takes, so a slow machine gets all of it.
 */
export async function until(check, label) {
  const end = Date.now() + 30000;
  while (!(await check())) {
    if (Date.now() > end) throw Error("Timeout: " + label);
    await new Promise((done) => setTimeout(done, 50));
  }
}

/**
 * Close the browser, also after a failure. A rewritten request that is still
 * under way would otherwise end the process and hide why the scenario failed.
 */
export async function leave(browser) {
  for (const page of browser.contexts().flatMap((c) => c.pages()))
    await page.unrouteAll({ behavior: "ignoreErrors" });
  await browser.close();
}

/**
 * Load the page again once nothing covers it. What was closed last, such as a
 * sheet or the form to sign in, takes its step out of the browser's history
 * first. A reload that meets this way back is aborted. Projects and Activity
 * of a phone keep their step.
 */
export async function reload(page) {
  await page.waitForFunction(() => {
    const tab = document.querySelector("[role=tab][aria-selected=true]");
    return (
      !history.state?.cover ||
      ["projects", "activity"].includes(tab?.dataset.testid)
    );
  });
  await page.reload();
}

/**
 * Show Projects: a view of a phone, else a drawer or the panel that stands
 * there. A page and a project have only their way back in that place. A phone
 * takes it, and a tablet can swipe instead.
 */
export async function openDrawer(page) {
  const [panel, button, back] = ["panel-left", "projects", "back"].map((id) =>
    page.getByTestId(id),
  );
  await page.getByTestId("title").waitFor();
  const phone = page.viewportSize().width < 600;
  if (phone) {
    // A project and the open composer cover the bar.
    const [float, close, composer] = ["float", "close", "composer-actions"].map(
      (id) => page.getByTestId(id),
    );
    if (await float.count()) {
      await close.click();
      await float.waitFor({ state: "detached" });
    }
    if (await composer.isVisible()) await composer.click();
  }
  // A drawer that closes still shows for a moment, but nothing in it answers.
  await panel.locator(":scope > [inert]").waitFor({ state: "hidden" });
  if (await panel.isVisible()) return;
  const swipes =
    !phone && (await page.evaluate(() => navigator.maxTouchPoints > 0));
  for (
    let i = 0;
    !swipes && i < 9 && !(await button.isVisible()) && (await back.isVisible());
    i++
  ) {
    await back.click();
    await page.waitForTimeout(50);
  }
  if (await button.isVisible()) await button.click();
  else if (await back.isVisible()) {
    // Something that goes away or scrolls under the finger ends the gesture.
    await page.getByTestId("leaving").waitFor({ state: "detached" });
    await panel.waitFor({ state: "hidden" });
    if (await page.getByTestId("entries").count()) await settled(page);
    const open = () =>
      page
        .waitForFunction(
          () =>
            document
              .querySelector("[data-testid=panel-left]")
              ?.getBoundingClientRect().x > -1,
          null,
          { timeout: 1500 },
        )
        .catch(() => false);
    for (let i = 0; i < 3; i++) {
      await swipe(page, [10, 320], [250, 0]);
      if (await open()) break;
    }
  }
  await panel.waitFor();
}

/**
 * Draw a finger across the page, for example from its left edge, which opens
 * the drawer anywhere. One that stops for `rest` ms before it leaves flings
 * nothing.
 */
export async function swipe(page, [x, y], [dx, dy], rest = 0) {
  const client = await page.context().newCDPSession(page);
  const touch = (type, part) =>
    client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        part === undefined ? [] : [{ x: x + dx * part, y: y + dy * part }],
    });
  await touch("touchStart", 0);
  for (let i = 1; i <= 12; i++) await touch("touchMove", i / 12);
  if (rest) await page.waitForTimeout(rest);
  await touch("touchEnd");
  await client.detach();
}

/**
 * Go from a project that floats above the console into the full one. With a
 * `title` it waits until that project floats or has the page already. On a
 * phone it stays where it floats. Returns the part of the page that has it.
 */
export async function enter(page, title) {
  const names = (title) =>
    ["float-title", "title"].some(
      (id) =>
        document.querySelector(`[data-testid="${id}"]`)?.textContent === title,
    );
  if (title !== undefined) await page.waitForFunction(names, title);
  // In one step, because what floats can close at any time.
  const name = await page.evaluate(
    () => document.querySelector('[data-testid="float-title"]')?.textContent,
  );
  if (name === undefined || (title !== undefined && name !== title))
    return page;
  const float = page.getByTestId("float");
  if (page.viewportSize().width < 600) return float;
  await page.getByTestId("expand").click();
  await float.waitFor({ state: "detached" });
  return page;
}

/**
 * Press an entry of the left panel by its test ID, such as "main-link",
 * "subject-ID" or "notice-ID", and go into what it opens, as enter() does.
 */
export async function navigate(page, id) {
  await openDrawer(page);
  const panel = page.getByTestId("panel-left");
  await panel.getByTestId(id).click();
  // A drawer that closes looks open for some frames. Leave none to the next
  // call. A phone has a view in its place and a wide window a panel.
  const { width } = page.viewportSize();
  if (width >= 600 && width < 800) await panel.waitFor({ state: "hidden" });
  const scope = await enter(page);
  // The last place stays until the drawer is out of the way.
  await page.getByTestId("leaving").waitFor({ state: "detached" });
  return scope;
}

/**
 * A conversation stays transparent until it is in place. Letters that arrive
 * later change the layout. The list answers before the browser paints it, but
 * a script that asks in between would see a place that nobody sees. What
 * floats comes after the page below it.
 */
export const settled = (page) =>
  page.waitForFunction(() => {
    let node = [...document.querySelectorAll('[data-testid="entries"]')].at(-1);
    if (!node || document.fonts.status !== "loaded") return false;
    for (; node; node = node.parentElement)
      if (getComputedStyle(node).opacity !== "1") return false;
    return true;
  });

/**
 * Turn the wheel over a list and wait until the list has moved and stands
 * still. The page learns of both with its frames, which a slow machine paints
 * far apart. At the end of its way a list does not move.
 */
export async function wheel(page, list, by) {
  const { x, y, width, height } = await list.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
  const from = await list.evaluate((n) => n.scrollTop);
  await page.mouse.wheel(0, by);
  const stands = await list.evaluate(
    async (n, [from, by]) => {
      const end = performance.now() + 15000;
      let last = n.scrollTop;
      let since = performance.now();
      for (let same = 0; performance.now() < end;) {
        await new Promise(requestAnimationFrame);
        if (n.scrollTop !== last) {
          last = n.scrollTop;
          since = performance.now();
          same = 0;
          continue;
        }
        const left = n.scrollHeight - n.clientHeight - last;
        const arrived = last !== from || (by < 0 ? last < 1 : left < 2);
        if (++same > 4 && arrived && performance.now() - since > 120)
          return true;
      }
      return false;
    },
    [from, by],
  );
  if (!stands) throw Error("Timeout: the wheel moves the list");
}

/** A sheet stays transparent until its height is known, then it appears. */
export const opened = (page) =>
  page.waitForFunction(() => {
    const sheet = [...document.querySelectorAll("[role=dialog]")].at(-1);
    return sheet && getComputedStyle(sheet).opacity === "1";
  });

/** The parts of a page whose content is wider than they are. */
export const overflowing = (page) =>
  page.evaluate(() => {
    const at = (id) => document.querySelector(`[data-testid="${id}"]`);
    const parts = {
      page: document.documentElement,
      header: at("more")?.parentElement.parentElement,
      panel: at("panel-left"),
      activity: at("panel-right"),
      entries: at("entries"),
      composer: at("send")?.parentElement.parentElement,
    };
    for (const sheet of document.querySelectorAll("[role=dialog]"))
      parts[sheet.getAttribute("aria-label")] = sheet;
    return Object.entries(parts)
      .filter(([, n]) => n && n.scrollWidth > n.clientWidth + 1)
      .map(([name]) => name);
  });

/**
 * Play the daemon for a page. `state` is the snapshot and `publish` announces
 * that it changed. `answer(path, request)` returns the JSON of every other
 * request. A request without an answer is lost. Call this before connect().
 */
export async function simulate(page, state, answer) {
  let stream;
  await page.routeWebSocket("**/events", (ws) => {
    stream = ws;
  });
  await page.route("**/v1/**", async (route) => {
    const request = route.request();
    const path = request.url().split("/v1/")[1];
    const json = /^snapshot\b/.test(path)
      ? { state, revision: String(state.throughSeq) }
      : await answer(path, request);
    // The page may be gone by then.
    await (json ? route.fulfill({ json }) : route.abort()).catch(() => {});
  });
  return () => stream.send(String(++state.throughSeq));
}

/** The sheet in front, found by its close button. */
export const sheet = (page) =>
  page.getByTestId("close").last().locator("xpath=../..");
