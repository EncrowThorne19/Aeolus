// Which project a conversation belongs to, in which order the projects and
// their conversations stand, how two of the same name are told apart, and which
// projects a device has folded. The terminal orders them alike in
// tui/src/shell/projects.rs.
import { attention, workspaceGroups } from "./model.js";
import { tr } from "./text.js";

/**
 * @typedef {import("./snapshot.js").State} State
 * @typedef {import("./snapshot.js").Subject} Subject
 *
 * @typedef {object} Project
 * @property {string} key Its directory, GENERAL, or empty if nothing is known.
 * @property {string} label Empty without a directory. Then it has no heading.
 * @property {Subject[]} subjects
 */

/** The key of the conversations that need no project. No directory has it. */
export const GENERAL = "general";

/**
 * The project of a conversation. Several can work in different folders of one.
 * @param {Pick<Subject, "general" | "key" | "cwd">} subject
 */
export const home = ({ general, key, cwd }) =>
  general ? GENERAL : key || cwd || "";

/**
 * The last folder of each directory, with as many of those above it as tell
 * them apart.
 * @param {Iterable<string>} directories
 * @returns {Map<string, string>}
 */
export function names(directories) {
  const parts = new Map(
    [...directories].map((path) => [path, path.split("/").filter(Boolean)]),
  );
  const names = new Map();
  let left = [...parts];
  for (let depth = 1; left.length; depth++) {
    const ends = left.map(([, folders]) => folders.slice(-depth).join("/"));
    left = left.filter(([path, folders], i) => {
      const alone = ends.filter((end) => end === ends[i]).length === 1;
      if (!alone && depth < folders.length) return true;
      names.set(path, ends[i] || path);
      return false;
    });
  }
  return names;
}

/** A folder in General names the day it was made. @param {Subject} subject */
const born = ({ general, cwd = "" }) =>
  general ? /(?:^|\/)\d{4}-(\d\d-\d\d)-[^/]+$/.exec(cwd)?.[1] : undefined;

/**
 * What stands beside the titles that a project has more than once: the day on
 * which each one began, or the beginning of its ID if that does not help.
 * @param {Subject[]} subjects
 * @returns {Map<string, string>}
 */
export function twins(subjects) {
  /** @type {Map<string, Subject[]>} */
  const titles = new Map();
  for (const subject of subjects) {
    const same = titles.get(subject.title);
    if (same) same.push(subject);
    else titles.set(subject.title, [subject]);
  }
  const marks = new Map();
  for (const same of titles.values()) {
    if (same.length < 2) continue;
    const days = same.map(born);
    const apart =
      !days.includes(undefined) && new Set(days).size === days.length;
    same.forEach(({ id }, i) =>
      marks.set(id, apart ? days[i] : id.slice(0, 8)),
    );
  }
  return marks;
}

/**
 * The projects that have a conversation. The one that the user wrote to last
 * comes first and General comes last. In each of them those that wait for the
 * user come first, then those with other work, then the rest by the user's last
 * message. What a model writes moves nothing. The snapshot decides between
 * equal ones, and so everywhere with an older daemon.
 * @param {State} state
 * @returns {Project[]}
 */
export function projects(state) {
  const { running, waiting } = workspaceGroups(state);
  const [needs] = attention(state);
  const asks = new Set(needs.map((i) => i.subject));
  const works = new Set([...running, ...waiting].map((r) => r.subject));
  /** @param {Subject} s */
  const rank = ({ id }) => (asks.has(id) ? 0 : works.has(id) ? 1 : 2);
  /** @param {Subject} s */
  const at = (s) => s.last?.at ?? 0;
  /** @type {Map<string, Subject[]>} */
  const found = new Map();
  for (const subject of state.subjects) {
    const key = home(subject);
    const others = found.get(key);
    if (others) others.push(subject);
    else found.set(key, [subject]);
  }
  const labels = names([...found.keys()].filter((key) => key !== GENERAL));
  /** @param {string} key */
  const group = (key) => (key === GENERAL ? 2 : key ? 1 : 0);
  return [...found]
    .map(([key, subjects]) => ({
      key,
      label: key === GENERAL ? tr("General") : (labels.get(key) ?? ""),
      newest: Math.max(...subjects.map(at)),
      subjects: subjects.sort((a, b) => rank(a) - rank(b) || at(b) - at(a)),
    }))
    .sort((a, b) => group(a.key) - group(b.key) || b.newest - a.newest)
    .map(({ newest, ...project }) => project);
}

/** One value names the folded projects of a daemon. */
export const foldedKey = "aeolus.folded";

/** @param {string | null} text @returns {string[]} */
function saved(text) {
  try {
    const value = JSON.parse(text ?? "[]");
    return Array.isArray(value)
      ? value.filter((key) => typeof key === "string")
      : [];
  } catch {
    return [];
  }
}

/**
 * The projects that show only their heading, on this device alone. One whose
 * last conversation is gone is forgotten, so it does not come back folded.
 * `store` belongs to one daemon.
 * @param {Pick<import("./stored.js").Area, "get" | "set" | "remove">} store
 */
export function folding(store) {
  let folded = saved(store.get(foldedKey));
  /** @param {string[]} next */
  function keep(next) {
    folded = next;
    if (next.length) store.set(foldedKey, JSON.stringify(next));
    else store.remove(foldedKey);
    return next;
  }
  return {
    /** Those that a new state still has. @param {Pick<State, "subjects">} state */
    follow({ subjects }) {
      if (!folded.length) return folded;
      const there = new Set(subjects.map(home));
      const left = folded.filter((key) => there.has(key));
      return left.length === folded.length ? folded : keep(left);
    },
    /** @param {string} key @param {boolean} hidden */
    fold(key, hidden) {
      if (folded.includes(key) === hidden) return folded;
      return keep(
        hidden ? [...folded, key] : folded.filter((other) => other !== key),
      );
    },
  };
}
