// What the user chose for every client. The daemon keeps it, and a snapshot
// says what it is.

/** @typedef {import("./snapshot.js").State} State */
/** How Usage lists its sources. @typedef {"overview" | "compact"} UsageLayout */

/** Whether this daemon keeps the layout of the usage. @param {State} state */
const keeps = ({ features }) => !!features?.preferences?.includes("usage");

/**
 * The layout of the usage for one connection. A press counts at once and until
 * a snapshot that was read after the daemon's answer, so neither an older
 * snapshot nor a lost answer takes it back in between. Each press is a request
 * of its own. `commands()` would keep a lost one, and its old answer would meet
 * a later press that wants the same again.
 * @param {object} client
 * @param {(path: string, body: object) => Promise<any>} client.api
 * @param {() => Promise<unknown>} client.update Read a snapshot that includes the change.
 * @param {() => string} client.newId
 * @param {() => State} client.state
 * @param {() => boolean} client.online
 * @param {(layout: UsageLayout) => void} client.changed Show this layout.
 */
export function usageLayout({ api, update, newId, state, online, changed }) {
  /** What the user pressed, until a snapshot decides. @type {UsageLayout | undefined} */
  let chosen;
  let sending = false;
  async function send() {
    sending = true;
    // One request at a time, so that the last press also arrives last.
    for (let sent; sent !== chosen && online();) {
      sent = chosen;
      try {
        await api("preferences", { requestId: newId(), usage: sent });
      } catch {
        // Whether it arrived or not, the next snapshot has the answer.
      }
      await update();
    }
    sending = false;
  }
  return {
    /** The layout to show together with a new state. @param {State} state @returns {UsageLayout} */
    follow(state) {
      // An older daemon has no answer, so the press counts for the session.
      if (!sending && keeps(state)) chosen = undefined;
      return (
        chosen ??
        (state.preferences?.usage === "compact" ? "compact" : "overview")
      );
    },
    /** The user pressed. Offline nothing is sent. @param {UsageLayout} layout */
    choose(layout) {
      chosen = layout;
      changed(layout);
      if (!sending && keeps(state())) void send();
    },
  };
}
