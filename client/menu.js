// The menu of a conversation, the same wherever its row stands, and the place
// where it opens. The terminal lists the same entries in the same order in
// tui/src/shell/menu.rs.
import { archivable, resting } from "./archive.js";
import { supported, view } from "./delegation.js";
import { deletable } from "./deletion.js";
import { home } from "./grouping.js";
import { active, attention, place } from "./model.js";
import { startable } from "./project.js";
import { renamable } from "./rename.js";
import { stop } from "./run.js";
import { tr } from "./text.js";

/**
 * @typedef {import("./snapshot.js").State} State
 * @typedef {import("./navigation.js").MenuGroup} MenuGroup
 * @typedef {import("./navigation.js").MenuRow} MenuRow
 *
 * What a menu belongs to, in points of the window: a row, a button, or the
 * place of a press, which has no size.
 * @typedef {{ x: number, y: number, width?: number, height?: number }} Anchor
 */

/**
 * The replies of a conversation that nobody has read. What needs a decision is
 * not among them.
 * @param {State} state @param {string} id
 */
export const unread = (state, id) =>
  attention(state)[1].filter((item) => item.subject === id);

/**
 * Nothing for a conversation that is not in the list any more, and for the
 * console.
 * @param {State} state
 * @param {string} id
 * @param {{ enabled: boolean, label: string, note?: string }} delegation
 *   What describe() of its switch says.
 * @returns {{ title: string, place: string, directory: string, groups: MenuGroup[] } | undefined}
 */
export function conversationMenu(state, id, delegation) {
  const subject = state.subjects.find((s) => s.id === id);
  if (!subject) return;
  const configures = supported(state);
  const switches = configures && view(state, id).value !== "unavailable";
  /** @type {(MenuRow | false | undefined)[][]} */
  const groups = [
    [
      { key: "open", label: tr("Open"), icon: "chat" },
      renamable(state, id) && {
        key: "rename",
        label: tr("Rename"),
        icon: "pen",
      },
      switches && {
        key: "delegation",
        label: tr("Delegation on/off"),
        icon: "workflow",
        value: tr(delegation.label),
        detail: delegation.note && tr(delegation.note),
        disabled: !delegation.enabled,
      },
      configures && {
        key: "configure",
        label: tr("Conversation settings"),
        icon: "sliders",
      },
      unread(state, id).length > 0 && {
        key: "read",
        label: tr("Mark as read"),
        icon: "check",
      },
      stop(state, active(state, id)) && {
        key: "stop",
        label: tr("Stop"),
        icon: "stop",
      },
    ],
    [
      startable(state, home(subject)) && {
        key: "new",
        label: tr("New conversation in this project"),
        icon: "new",
      },
    ],
    [
      archivable(state, id) && {
        key: "archive",
        label: tr("Archive"),
        icon: "archive",
      },
      deletable(state, id) && {
        key: "delete",
        label: tr("Delete"),
        icon: "trash",
        danger: true,
      },
    ],
  ];
  return {
    title: subject.title,
    place: place(subject) ?? "",
    directory: subject.cwd ?? "",
    groups: groups
      .map((rows, i) => ({
        key: ["conversation", "project", "end"][i],
        rows: rows.filter((row) => !!row),
      }))
      .filter(({ rows }) => rows.length),
  };
}

/** What became of a conversation whose menu was open. @param {State} state @param {string} id */
export function left(state, id) {
  const archived = resting(state, id);
  return archived
    ? tr("Archived") + " · " + archived.title
    : tr("This conversation is deleted.");
}

/** A menu keeps this distance from the edges of the window. */
export const MARGIN = 8;

/**
 * Where a menu opens: below what it belongs to and in line with its left side.
 * Without the room for that it opens above it, or in line with its right side,
 * and never beyond an edge. `from` is the corner that it grows out of.
 * @param {Anchor} anchor
 * @param {{ width: number, height: number }} size
 * @param {{ width: number, height: number }} window
 */
export function spot({ x, y, width = 0, height = 0 }, size, window) {
  const lowest = Math.max(MARGIN, window.height - MARGIN - size.height);
  const farthest = Math.max(MARGIN, window.width - MARGIN - size.width);
  const above = y - size.height;
  const up = y + height > lowest && above >= MARGIN;
  const back = x > farthest;
  /** @param {number} at @param {number} most */
  const within = (at, most) => Math.min(Math.max(at, MARGIN), most);
  return {
    top: up ? above : within(y + height, lowest),
    left: within(back ? x + width - size.width : x, farthest),
    from: (up ? "bottom " : "top ") + (back ? "right" : "left"),
  };
}
