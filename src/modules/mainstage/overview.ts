// What the console can tell about every conversation: its project, whether it
// works, when the user last wrote and how its last turn ended. A model
// receives names, ages and one masked line, never a directory.
import { basename, dirname } from "node:path";
import { homedir } from "node:os";
import { fit, visible } from "../../contracts/display-line.ts";
import { canonical } from "../../core/config.ts";
import {
  earlierRoles,
  type NativeInput,
  type Run,
  type Store,
  type Subject,
} from "../../core/db.ts";
import { conclusions, lastMessages } from "../../core/latest.ts";
import { prose } from "../topics/memory.ts";

export type Activity = {
  state: "running" | "waiting" | "idle";
  // The user's last message, in Unix milliseconds.
  at?: number;
  last?: string;
};

export function activity(db: Store, subjects: readonly Subject[]) {
  const visible = new Set(subjects.map((s) => s.id));
  const mine = (item: { subject: string }) => visible.has(item.subject);
  const runs = db.all<Run>("runs").filter((r) => mine(r) && !r.parent);
  // Texts can be long, and only the addresses matter here.
  const entries = db.db
    .prepare(
      `SELECT json_extract(body,'$.subject','$.role','$.inputId','$.answerTo','$.at') AS fields
      FROM entries WHERE json_extract(body,'$.subject')<>'main' ORDER BY rowid`,
    )
    .all()
    .map((row) => {
      const [subject, role, inputId, answerTo, at] = JSON.parse(
        String(row.fields),
      );
      return {
        subject,
        role: earlierRoles.get(role) ?? role,
        inputId,
        answerTo,
        at,
      };
    });
  const inputs = db.all<NativeInput>("inputs");
  const written = lastMessages(entries.filter(mine), inputs.filter(mine), runs);
  const ended = conclusions(runs, new Map());
  const states = new Map<string, Activity["state"]>();
  for (const { subject, status } of runs)
    if (status === "waiting" || status === "uncertain")
      states.set(subject, "waiting");
    else if (
      ["queued", "running", "delegated", "waiting_quota"].includes(status) &&
      !states.has(subject)
    )
      states.set(subject, "running");
  return new Map(
    subjects.map(({ id }): [string, Activity] => [
      id,
      {
        state: states.get(id) ?? "idle",
        at: written.get(id),
        last: ended.get(id)?.text,
      },
    ]),
  );
}

// Coarse on purpose. A minute more or less decides nothing.
export function age(at: number, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - at) / 60000));
  if (minutes < 60) return minutes + "m";
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? hours + "h" : Math.floor(hours / 24) + "d";
}

export type Project = { name: string; cwd: string };

// The projects of these conversations, the one used last first. Projects with
// the same folder name get the folder above it as well. Two can still share a
// name, and a folder can have none that may be shown.
export function projects(
  subjects: readonly Subject[],
  known: ReadonlyMap<string, Activity>,
): Project[] {
  const used = new Map<string, number>();
  for (const { id, cwd, general } of subjects)
    if (!general)
      used.set(cwd, Math.max(used.get(cwd) ?? 0, known.get(id)?.at ?? 0));
  const home = canonical(homedir());
  const label = (path: string) =>
    path === home ? "~" : prose(basename(path)).slice(0, 80);
  const found = [...used]
    .sort(([, a], [, b]) => b - a)
    .map(([cwd]) => ({ cwd, name: label(cwd) }))
    .filter((p) => p.name);
  return found.map(({ cwd, name }) => {
    const shared = found.some((p) => p.cwd !== cwd && sameName(p.name, name));
    const parent = shared && label(dirname(cwd));
    return { cwd, name: parent ? parent + "/" + name : name };
  });
}
// A directory as the user reads it. It means the same if it is typed.
export function shownPath(cwd: string) {
  const home = canonical(homedir());
  return cwd.startsWith(home + "/")
    ? "~" + cwd.slice(home.length)
    : cwd === home
      ? "~/"
      : cwd;
}
export const sameName = (a: string, b: string) =>
  a.toLowerCase() === b.toLowerCase();

const shownProjects = 12;
const shownConversations = 5;

// All conversations by project as Markdown, General last, the ones used last
// first. A long list is cut, but never where something runs or waits.
// `status` gives the state of a conversation in the words of a single one.
export function overview<T extends Subject>(
  subjects: readonly T[],
  known: ReadonlyMap<string, Activity>,
  status: (s: T) => string[],
) {
  const at = (s: T) => known.get(s.id)?.at ?? 0;
  const busy = (s: T) => known.get(s.id)?.state !== "idle";
  const cut = <R>(rows: R[], limit: number, active: (row: R) => boolean) => {
    const shown = rows.filter((row, i) => i < limit || active(row));
    return { shown, more: rows.length - shown.length };
  };
  const names = new Map(projects(subjects, known).map((p) => [p.cwd, p.name]));
  const groups = new Map<string, T[]>();
  for (const s of subjects.toSorted((a, b) => at(b) - at(a))) {
    const key = s.general ? "" : s.cwd;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const general = groups.get("");
  groups.delete("");
  const listed: string[] = [];
  const block = (heading: string, rows: T[]) => {
    const { shown, more } = cut(rows, shownConversations, busy);
    listed.push(...shown.map((s) => s.id));
    return [
      heading,
      ...shown.map((s) => {
        const { at, last } = known.get(s.id) ?? {};
        const same = rows.some((o) => o !== s && sameName(o.title, s.title));
        const facts = [
          plain(s.title),
          ...(same ? [s.id] : []),
          ...status(s).map(plain),
          ...(at ? [age(at) + " ago"] : []),
        ];
        return "- " + facts.join(" · ") + (last ? "  \n  " + last : "");
      }),
      ...(more ? [`- ${more} more`] : []),
    ].join("\n");
  };
  const { shown, more } = cut([...groups], shownProjects, ([, rows]) =>
    rows.some(busy),
  );
  const blocks = shown.map(([cwd, rows]) => {
    const path = "`" + shownPath(cwd).replaceAll("`", "'") + "`";
    const name = names.get(cwd);
    return block(name ? `**${plain(name)}** · ${path}` : path, rows);
  });
  if (more) blocks.push(`${more} more projects`);
  if (general) blocks.push(block("**General**", general));
  return { text: blocks.join("\n\n"), listed };
}
// Titles, questions and folder names are no Markdown. A question can be long.
const plain = (text: string) =>
  fit(visible(text).replace(/\s+/gu, " ").trim(), 240).replace(
    /[\\`*_[\]<>|~]/gu,
    "\\$&",
  );
