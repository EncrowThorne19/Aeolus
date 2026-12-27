// The conversation's delegation switch as data. The daemon owns the value.
// This module has no page, storage or network access, so any client can use
// it. The switch has interface strings for the caller to translate, except a
// refusal, which is the daemon's own message.
import { tr } from "./text.js";

const OFF = "off",
  INHERIT = "inherit";

/**
 * @typedef {import("./snapshot.js").State} State
 * @typedef {import("./snapshot.js").Run} Run
 *
 * @typedef {"off" | "inherit"} Value What the daemon accepts for the switch.
 * @typedef {{ requestId: string, delegation: Value }} Request
 *
 * @typedef {object} View
 * @property {"on" | "off" | "unavailable"} value
 * @property {boolean} inFlight Delegated work has not settled.
 * @property {string} effect
 */

/** @param {Pick<State, "features"> | null | undefined} state */
export function supported(state) {
  return !!state?.features?.subjects?.includes("configure");
}

/** @param {Pick<State, "subjects">} state @param {string} id */
function storedOff(state, id) {
  return state.subjects.find((s) => s.id === id)?.delegation === OFF;
}

/**
 * A delegated turn, or a child job that has not settled.
 * @param {Pick<Run, "parent" | "status">} run
 */
function unfinished(run) {
  return run.parent
    ? ["running", "queued", "waiting_quota", "uncertain"].includes(run.status)
    : run.status === "delegated";
}

/**
 * Conversations with delegation off. The value tells whether delegated work
 * is still in flight. Stored state counts even if the switch is unsupported.
 * @param {Pick<State, "subjects" | "runs">} state
 * @returns {Map<string, boolean>}
 */
export function marks(state) {
  const off = new Map(
    state.subjects
      .filter((s) => s.delegation === OFF)
      .map((s) => [s.id, false]),
  );
  for (const run of state.runs)
    if (off.has(run.subject) && unfinished(run)) off.set(run.subject, true);
  return off;
}

/**
 * What the row of each conversation says about its architect: whether it can
 * hand work to executors, and "finishing" while it cannot any more but its
 * jobs still run. Without assignments no row says anything. An older daemon
 * has no switch that could be on.
 * @param {State} state
 * @returns {Map<string, { key: "on" | "off" | "finishing", label: string }>}
 */
export function labels(state) {
  /** @type {ReturnType<typeof labels>} */
  const all = new Map();
  if (state.delegationAvailable === false) return all;
  const off = marks(state);
  for (const { id } of state.subjects) {
    const finishing = off.get(id);
    if (finishing)
      all.set(id, { key: "finishing", label: tr("Finishing jobs") });
    else if (finishing === false)
      all.set(id, { key: "off", label: tr("No delegation") });
    else if (supported(state))
      all.set(id, { key: "on", label: tr("Can delegate") });
  }
  return all;
}

/**
 * @param {Pick<State, "subjects" | "runs" | "delegationAvailable">} state
 * @param {string} id
 * @param {boolean} [off] The value to describe instead of the stored one
 * @returns {View}
 */
export function view(state, id, off = storedOff(state, id)) {
  const inFlight = state.runs.some((r) => r.subject === id && unfinished(r));
  if (off)
    return {
      value: "off",
      inFlight,
      effect: inFlight
        ? "Delegation is off. Running jobs finish first, then the architect takes over. Jobs not yet started are withdrawn."
        : "Aeolus jobs are off. Native subagents may still run.",
    };
  if (state.delegationAvailable === false)
    return {
      value: "unavailable",
      inFlight,
      effect: "No assignments are configured in delegation.yaml.",
    };
  return {
    value: "on",
    inFlight,
    effect: "The architect may delegate according to delegation.yaml.",
  };
}

/**
 * Track the changes made from one open settings view. `begin` returns the
 * request to post, if any. Settle it with exactly one `accept` or `fail`.
 * The shown value changes only when a snapshot reports it.
 * @param {string} id
 */
export function delegationSwitch(id) {
  /** @type {Request | undefined} */
  let sending;
  /** @type {Value | undefined} */
  let saving;
  /** @type {number | undefined} */
  let through;
  /** @type {Request | undefined} */
  let retry;
  /** @type {string | undefined} */
  let error;
  /** @param {State} state @param {boolean} online */
  const enabled = (state, online) =>
    online && !sending && !saving && view(state, id).value !== "unavailable";

  /** @param {State} state */
  function observe(state) {
    const off = storedOff(state, id);
    if (saving) {
      const matches = (saving === OFF) === off;
      // Older daemons omit the receipt cursor. In that case only the
      // requested value can confirm a change.
      const settled = Number.isSafeInteger(through)
        ? state.throughSeq >= /** @type {number} */ (through)
        : matches;
      if (!settled) return;
      saving = through = undefined;
      if (!matches)
        error = "Delegation changed again. Showing the latest value.";
    } else if (retry && (retry.delegation === OFF) === off) {
      // The lost response had committed, or another client chose the same
      // value. The next press toggles it, so stop offering a retry.
      retry = error = undefined;
    }
  }

  return {
    /** Where to post the request from `begin`. */
    path: "subjects/" + id + "/configure",
    observe,
    /** Whether a change is on its way. It must not begin again then. */
    busy: () => !!(sending || saving),
    /** @param {State} state @param {boolean} online */
    describe(state, online) {
      const current = view(state, id);
      return {
        on: current.value === "on",
        enabled: enabled(state, online),
        label:
          sending || saving
            ? "Saving…"
            : { on: "On", off: "Off", unavailable: "Not configured" }[
                current.value
              ],
        effect: saving
          ? view(state, id, saving === OFF).effect
          : current.effect,
        note: online ? error : "Offline. Try again after reconnecting.",
      };
    },
    /**
     * @param {State} state
     * @param {boolean} online
     * @param {() => string} newId A fresh, unguessable request ID
     * @returns {Request | undefined}
     */
    begin(state, online, newId) {
      if (!enabled(state, online)) return;
      const delegation = view(state, id).value === "off" ? INHERIT : OFF;
      // Only the same value may reuse the identity of an unconfirmed request.
      sending =
        retry?.delegation === delegation
          ? retry
          : { requestId: newId(), delegation };
      retry = error = undefined;
      return sending;
    },
    /** @param {State} state @param {{ throughSeq?: number } | undefined} receipt */
    accept(state, receipt) {
      saving = /** @type {Request} */ (sending).delegation;
      through = receipt?.throughSeq;
      sending = undefined;
      observe(state);
    },
    /**
     * Pass the daemon's message for a refusal. Without one the outcome is
     * unknown and the next press for the same value repeats the request.
     * @param {State} state
     * @param {string} [refusal]
     */
    fail(state, refusal) {
      if (refusal === undefined) retry = sending;
      error =
        refusal ?? "Not confirmed. Switch again to retry the same change.";
      sending = undefined;
      observe(state);
    },
  };
}
