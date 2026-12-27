// What the console can tell about every conversation: its project, whether it
// works, when the user last wrote and how its last turn ended. A model
// receives names, ages and one masked line, never a directory.
import { basename, dirname } from "node:path";
import { homedir } from "node:os";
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
