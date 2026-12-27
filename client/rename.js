// The name that the user gives a conversation. The terminal follows the same
// rules in tui/src/shell/rename.rs.
import { tr } from "./text.js";

/**
 * @typedef {import("./snapshot.js").State} State
 * @typedef {import("./run.js").Request} Request
 */

/** How long a name can be, counted as a field and the daemon do. */
export const LONGEST = 80;

/** Whether this daemon can rename a conversation. @param {State} state @param {string} id */
export const renamable = (state, id) =>
  !!state.features?.subjects?.includes("rename") &&
  state.subjects.some((s) => s.id === id);

/**
 * The form with the text of its field, which is the present title until the
 * user has `typed`. Nothing once the conversation is gone.
 * @param {State} state
 * @param {string} id
 * @param {string} [typed]
 * @returns {{ title: string, automatic: boolean, missing?: string } | undefined}
 *   `automatic` offers the way back from a name that the user gave. `missing`
 *   is what the field needs before the name can be saved.
 */
export function renaming(state, id, typed) {
  const subject = state.subjects.find((s) => s.id === id);
  if (!subject || !renamable(state, id)) return;
  const title = typed ?? subject.title;
  const automatic = subject.naming === "manual";
  return {
    title,
    automatic,
    missing: title.trim()
      ? undefined
      : automatic
        ? tr("Type a name or choose an automatic one.")
        : tr("Type a name."),
  };
}

/** Why it did not happen. An unanswered request keeps its ID. @param {import("./commands.js").Outcome} outcome */
export const problem = ({ note, refused }) =>
  note &&
  (refused
    ? tr(note.replace(/^Error: /, ""))
    : tr("Not confirmed. Press again to send the same request."));

/**
 * Give it a name, or leave the naming to Aeolus again without one. `done` says
 * that it happened.
 * @param {string} id @param {string} [name]
 * @returns {{ request: Request, done: string }}
 */
export function rename(id, name) {
  const title = name?.trim();
  return {
    request: {
      path: "subjects/" + id + "/rename",
      body: title === undefined ? { automatic: true } : { title },
    },
    done:
      title === undefined
        ? tr("Aeolus names this conversation again.")
        : tr("Renamed") + " · " + title,
  };
}
