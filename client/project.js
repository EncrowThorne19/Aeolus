// The form for a new conversation: where it works, its first message and who
// takes it. folders.js looks for a directory.
import { refusedDirectory } from "./folders.js";
import { GENERAL, projects } from "./grouping.js";
import { agentName } from "./model.js";
import { tr } from "./text.js";

/**
 * @typedef {import("./snapshot.js").State} State
 * @typedef {{ value: string, label: string }} Option
 *
 * `place` is GENERAL, the directory of a known project, or OTHER, which
 * belongs to what was typed as `cwd`. It is empty until one is chosen.
 * @typedef {{
 *   place: string, cwd: string, title: string, text: string,
 *   architect: string, level: string,
 * }} Values
 */

/** A directory that belongs to no known project. */
export const OTHER = "other";

/** Whether this daemon starts conversations that need no project. @param {State} state */
const general = (state) => !!state.features?.projects?.includes("general");

/**
 * Whether a new conversation can start in a project of the list.
 * @param {State} state @param {string} key See home() in grouping.js.
 */
export const startable = (state, key) =>
  key === GENERAL ? general(state) : !!key;

/**
 * Where a new conversation can work. `known` has the projects, the one that
 * the user wrote to last first. With `browses` the daemon shows its folders.
 * @param {State} state
 * @returns {{ general: boolean, browses: boolean, known: Option[] }}
 */
export const places = (state) => ({
  general: general(state),
  browses: !!state.features?.projects?.includes("directories"),
  known: projects(state)
    .filter(({ key }) => key && key !== GENERAL)
    .map(({ key, label }) => ({ value: key, label })),
});

/** How many projects the form offers at once. */
const FIRST = 5;

/**
 * What the form offers beside OTHER. Without any there is nothing to choose,
 * and only a directory can be typed. After FIRST projects `more` counts them
 * all until the user wants `all`. The one that is `chosen` is always there.
 * @param {ReturnType<typeof places>} places
 * @param {string} chosen
 * @param {boolean} all
 * @returns {{ options: Option[], more?: number }}
 */
export function offered({ general, known }, chosen, all) {
  const shown = known.filter(
    ({ value }, i) => all || i < FIRST || value === chosen,
  );
  return {
    options: [
      ...(general ? [{ value: GENERAL, label: tr("General") }] : []),
      ...shown,
    ],
    more: shown.length < known.length ? known.length : undefined,
  };
}

/**
 * The choices for a new conversation. With a `notice` the daemon cannot start
 * one.
 * @param {import("./snapshot.js").State} state
 * @returns {{
 *   title: string, notice?: string,
 *   architects: (Option & { detail: string, levels: Option[] })[],
 *   architect?: string,
 * }}
 */
export function projectForm(state) {
  if (
    state.mainstage === false &&
    state.features?.environment?.includes("requiresConsole")
  )
    return {
      title: tr("Setup required"),
      notice: tr("Console disabled · Run aeolus setup console"),
      architects: [],
    };
  const profiles = state.profiles ?? [];
  return {
    title: tr("New conversation"),
    architects: profiles.map((p) => ({
      value: p.adapter,
      label: agentName(p.adapter),
      detail: p.model || tr("Default model"),
      levels: [
        {
          value: "",
          label: tr("Default") + (p.effort ? " · " + p.effort : ""),
        },
        ...p.levels.map((level) => ({ value: level, label: level })),
      ],
    })),
    architect: profiles.find((p) => p.preferred)?.adapter,
  };
}

/**
 * Where the kept values lead now. A project whose last conversation is gone
 * is still a directory. A form of an older app has only that.
 * @param {ReturnType<typeof places>} places
 * @param {Partial<Values>} kept
 */
function placed({ general, known }, { place = "", cwd = "" }) {
  if (place === GENERAL ? general : known.some(({ value }) => value === place))
    return { place, cwd };
  const typed = place.startsWith("/") ? place : cwd;
  const only = !general && !known.length;
  return { place: typed || only || place === OTHER ? OTHER : "", cwd: typed };
}

/**
 * What the form shows for values kept from an earlier one. An architect or an
 * effort that is not offered now gives way to the default.
 * @param {ReturnType<typeof projectForm>} form
 * @param {ReturnType<typeof places>} places
 * @param {Partial<Values> | null} [kept]
 * @returns {Values}
 */
export function projectValues({ architects, architect }, places, kept) {
  const { title = "", text = "", level = "" } = kept ?? {};
  const chosen =
    architects.find((a) => a.value === kept?.architect) ??
    architects.find((a) => a.value === architect) ??
    architects[0];
  return {
    ...placed(places, kept ?? {}),
    title,
    text,
    architect: chosen?.value ?? "",
    level: chosen?.levels.some((l) => l.value === level) ? level : "",
  };
}

/**
 * What the form says about a refusal, below its directory if that is the
 * reason.
 * @param {string} note
 * @returns {{ cwd?: string, form?: string }}
 */
export function refusedProject(note) {
  const cwd = refusedDirectory(note);
  return cwd ? { cwd } : { form: note };
}

/**
 * The request starts the conversation with its first message. The receipt names
 * it in `subjectId`. `missing` tells for each part of the form what to choose
 * or to enter first.
 * @param {Values} values
 * @returns {{ missing: { place?: string, cwd?: string, text?: string } } | { missing?: undefined, request: import("./run.js").Request }}
 */
export function createProject(values) {
  const { place, title, text, architect, level } = values;
  const cwd = place === OTHER ? values.cwd.trim() : place;
  if (!cwd || !text.trim())
    return {
      missing: {
        ...(!place && { place: tr("Choose a project or a folder") }),
        ...(place && !cwd && { cwd: tr("Enter a directory") }),
        ...(!text.trim() && { text: tr("Enter a message") }),
      },
    };
  return {
    request: {
      path: "projects/create",
      body: {
        ...(place === GENERAL ? { general: true } : { cwd }),
        text,
        title,
        profile: architect,
        level: level || undefined,
      },
    },
  };
}
