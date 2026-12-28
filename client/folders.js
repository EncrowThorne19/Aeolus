// The folders of the daemon's computer, to choose where a conversation works
// or to make a new one. Only an answer of the daemon changes what is shown.
import { problem, refusal } from "./commands.js";
import { tr } from "./text.js";

/**
 * @typedef {{ path: string, folders: string[], truncated?: boolean }} Listing
 *
 * @typedef {object} View
 * @property {string} [path] The open folder. None until the first answer.
 * @property {{ path: string, label: string }[]} crumbs From the root to it.
 * @property {{ path: string, label: string }[]} folders
 * @property {string} [empty]
 * @property {string} [more] Not all of them are here.
 * @property {boolean} busy Another folder is on its way.
 * @property {string} [note] Why that one did not open.
 */

/** @param {string} path @param {string} name */
const inside = (path, name) => (path === "/" ? "" : path) + "/" + name;

/** The folders above a path and itself. @param {string} path */
function crumbs(path) {
  const all = [{ path: "/", label: "/" }];
  for (const label of path.split("/").filter(Boolean))
    all.push({ path: inside(all[all.length - 1].path, label), label });
  return all;
}

/**
 * Why the daemon refuses a directory, which often passes on what its system
 * says about the path. Nothing if the reason is another one.
 * @param {string} note
 */
export function refusedDirectory(note) {
  if (/\bCannot create this folder\b/.test(note))
    return tr("The daemon cannot create a folder here");
  if (
    /\b(ENOENT|ENOTDIR)\b|\b(Invalid working directory|This directory does not exist)$/.test(
      note,
    )
  )
    return tr("This directory does not exist");
  if (/\b(EACCES|EPERM|Cannot read this directory)\b/.test(note))
    return tr("The daemon cannot open this directory");
  if (/\bSpecify an absolute working directory$/.test(note))
    return tr("Start with / or ~/");
  if (/\bCannot run in an application data directory$/.test(note))
    return tr("Aeolus keeps its own data in this directory");
}

/** @param {import("./commands.js").Outcome} outcome */
const explained = (outcome) =>
  (outcome.refused && refusedDirectory(outcome.note ?? "")) || problem(outcome);

/**
 * One open folder browser.
 * @param {object} host
 * @param {(path: string) => Promise<Listing>} host.api Reads below /v1/.
 * @param {(path: string, body: object) => Promise<import("./commands.js").Outcome>} host.settle
 *   Sends a command that replaces an unconfirmed one.
 * @param {() => void} host.changed
 */
export function folderBrowser({ api, settle, changed }) {
  /** @type {Listing | undefined} */
  let shown;
  /** @type {string | undefined} */
  let note;
  let busy = false;
  // Only the answer to the last question counts.
  let last = 0;

  /** @param {string} [path] The home directory without one. */
  async function open(path) {
    const turn = ++last;
    busy = true;
    note = undefined;
    changed();
    const query = path ? "?path=" + encodeURIComponent(path) : "";
    let answer;
    let why;
    try {
      answer = await api("directories" + query);
    } catch (error) {
      const refused = refusal(error);
      why =
        refused === undefined
          ? tr("Could not read the folders.")
          : explained({ note: refused, refused: true });
      // Whoever typed a path that is not there starts at home, and knows why.
      if (refused !== undefined && path && !shown && turn === last)
        answer = await api("directories").catch(() => undefined);
    }
    if (turn !== last) return;
    shown = answer ?? shown;
    note = why;
    busy = false;
    changed();
  }

  return {
    open,
    /** Nothing changes any more after this. */
    close() {
      last++;
    },
    /**
     * Make a folder in the open one and go there. Resolves with the reason if
     * that did not happen.
     * @param {string} name
     */
    async create(name) {
      if (!shown) return;
      const parent = shown.path;
      const turn = last;
      const { result, ...outcome } = await settle("projects/directory", {
        parent,
        name: name.trim(),
      });
      if (!result?.path) return explained(outcome);
      if (turn === last) await open(result.path);
    },
    /** @returns {View} */
    view() {
      const { path, folders = [], truncated } = shown ?? {};
      return {
        path,
        crumbs: path ? crumbs(path) : [],
        folders: path
          ? folders.map((label) => ({ path: inside(path, label), label }))
          : [],
        empty:
          path && !folders.length && !truncated
            ? tr("No folders here")
            : undefined,
        more: truncated
          ? tr("Not all folders are listed. You can type the path instead.")
          : undefined,
        busy,
        note,
      };
    },
  };
}
