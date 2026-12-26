import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as settle } from "node:timers/promises";
// @ts-expect-error Shared modules run directly without a compilation step.
import { usageLayout } from "../client/preferences.js";

const current = { preferences: ["usage"] };

/** A daemon behind a connection that the test can hold, lose or refuse. */
function client(features: object | undefined) {
  const daemon = { usage: "overview" };
  const sent: string[] = [];
  const ids: string[] = [];
  /** What the screen showed, without repetitions. */
  const seen: string[] = [];
  const c = {
    daemon,
    sent,
    ids,
    seen,
    online: true,
    /** How the next requests end. */
    answer: async (arrive: () => void): Promise<unknown> => arrive(),
    /** A read that is on its way and has to end before the next one. */
    reading: undefined as Promise<void> | undefined,
    state: { features, preferences: { ...daemon } } as any,
    show(layout: string) {
      if (seen.at(-1) !== layout) seen.push(layout);
    },
    /** A snapshot arrives. An older one can be given. */
    read(usage = daemon.usage) {
      c.state = { features, preferences: { usage } };
      c.show(layout.follow(c.state));
    },
    press: (usage: string) => layout.choose(usage),
  };
  const layout = usageLayout({
    api(path: string, body: any) {
      assert.equal(path, "preferences");
      assert.deepEqual(Object.keys(body), ["requestId", "usage"]);
      ids.push(body.requestId);
      sent.push(body.usage);
      return c.answer(() => (daemon.usage = body.usage));
    },
    update: async () => {
      await c.reading;
      if (c.online) c.read();
    },
    newId: () => "id-" + ids.length,
    state: () => c.state,
    online: () => c.online,
    changed: c.show,
  });
  c.read();
  return c;
}
const unreachable = () => Promise.reject(Error("unreachable"));

test("a press shows at once and an older snapshot does not take it back", async () => {
  const c = client(current);
  const gate = Promise.withResolvers<void>();
  c.answer = (arrive) => gate.promise.then(arrive);
  c.press("compact");
  assert.deepEqual(c.seen, ["overview", "compact"]);
  // Another conversation changed before the daemon had the request, and one of
  // the reads ends after its answer.
  c.read("overview");
  const reading = Promise.withResolvers<void>();
  c.reading = reading.promise;
  gate.resolve();
  await settle();
  c.read("overview");
  reading.resolve();
  await settle();
  c.read();
  assert.deepEqual(c.seen, ["overview", "compact"]);
  assert.deepEqual(c.sent, ["compact"]);
  // From now on another client can change it.
  c.daemon.usage = "overview";
  c.read();
  assert.deepEqual(c.seen, ["overview", "compact", "overview"]);
});

test("presses in a row go one after the other, each with an ID of its own", async () => {
  const c = client(current);
  const gates: (() => void)[] = [];
  c.answer = (arrive) =>
    new Promise<void>((resolve) =>
      gates.push(() => {
        arrive();
        resolve();
      }),
    );
  for (const usage of ["compact", "overview", "compact", "overview"])
    c.press(usage);
  assert.deepEqual(c.sent, ["compact"]);
  gates[0]();
  await settle();
  // Only what the user wants now is worth another request.
  assert.deepEqual(c.sent, ["compact", "overview"]);
  gates[1]();
  await settle();
  c.press("compact");
  gates[2]();
  await settle();
  c.read();
  assert.deepEqual(c.sent, ["compact", "overview", "compact"]);
  assert.equal(new Set(c.ids).size, 3);
  assert.equal(c.daemon.usage, "compact");
  assert.equal(c.seen.at(-1), "compact");
});

test("a lost answer leaves the choice until a later snapshot decides", async () => {
  const arrived = client(current);
  arrived.answer = (arrive) => (arrive(), unreachable());
  arrived.press("compact");
  await settle();
  arrived.read();
  assert.deepEqual(arrived.seen, ["overview", "compact"]);

  // The request itself was lost. The view returns once and nothing repeats.
  const lost = client(current);
  lost.answer = unreachable;
  lost.press("compact");
  await settle();
  assert.deepEqual(lost.seen, ["overview", "compact"]);
  lost.read();
  lost.read();
  assert.deepEqual(lost.seen, ["overview", "compact", "overview"]);
  assert.deepEqual(lost.sent, ["compact"]);

  // The connection ends with the answer and a press follows. Neither is sent
  // again, and the first snapshot afterwards has the last word.
  const gone = client(current);
  gone.answer = (arrive) => {
    arrive();
    gone.online = false;
    return unreachable();
  };
  gone.press("compact");
  await settle();
  gone.press("overview");
  assert.deepEqual(gone.sent, ["compact"]);
  gone.online = true;
  gone.read();
  assert.deepEqual(gone.seen, ["overview", "compact", "overview", "compact"]);
});

test("offline a press counts here until the next snapshot", async () => {
  const c = client(current);
  c.online = false;
  c.press("compact");
  await settle();
  assert.deepEqual(c.sent, []);
  assert.deepEqual(c.seen, ["overview", "compact"]);
  c.online = true;
  c.read();
  assert.deepEqual(c.seen, ["overview", "compact", "overview"]);
});

test("without the feature a press counts for the session and nothing is sent", async () => {
  for (const features of [undefined, {}, { preferences: ["inbox"] }]) {
    const c = client(features);
    c.press("compact");
    await settle();
    const layout = () => c.seen.at(-1);
    c.read();
    assert.equal(layout(), "compact");
    c.press("overview");
    c.read();
    assert.equal(layout(), "overview");
    assert.deepEqual(c.sent, []);
  }
});

test("a layout that only a later daemon knows shows the overview", () => {
  const c = client(current);
  c.read("compact");
  c.read("grid");
  assert.deepEqual(c.seen, ["overview", "compact", "overview"]);
});
