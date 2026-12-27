// The General directory holds conversations that need no project files. Each
// one gets a folder of its own there, so that a stuck conversation never
// blocks another. The notes beside the folders belong to all of them.
import { mkdirSync, realpathSync, rmdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import {
  canonical,
  checkGeneralDirectory,
  existingDirectory,
  expandHome,
  home,
  within,
  workspace,
  type Config,
} from "./config.ts";
import type { Store, Subject } from "./db.ts";

type Settings = Pick<Config, "general">;
export type Place = Pick<Subject, "cwd" | "key" | "general">;

// A daemon with a state directory of its own also gets its own place.
export const generalDirectory = (cfg: Settings) =>
  canonical(
    cfg.general
      ? resolve(cfg.general.directory)
      : process.env.AEOLUS_HOME
        ? home + "-general"
        : join(homedir(), ".local/share/aeolus/general"),
  );
export const generalNotes = (cfg: Settings) =>
  join(generalDirectory(cfg), "NOTES.md");

// An existing directory. Below General the first folder is the project, also
// inside a Git repository.
export function place(cfg: Settings, dir: string): Place {
  const cwd = existingDirectory(dir);
  const root = generalDirectory(cfg);
  if (cwd === root || !within(cwd, root)) return workspace(cwd);
  const [folder] = cwd.slice(root.length + 1).split("/");
  return { cwd, key: join(root, folder), general: true };
}

// Where a new conversation works. Its own folder comes from `general` or
// from the General directory itself as `cwd`. Call this inside the
// transaction that stores the subject with this ID. If that transaction
// fails, the folder goes with it.
export function newPlace(
  db: Store,
  cfg: Settings,
  subject: string,
  { cwd, general }: { cwd?: unknown; general?: unknown },
): Place {
  if (general !== undefined && (general !== true || cwd !== undefined))
    throw Error("Choose either a directory or General");
  const dir = String(cwd ?? "");
  if (!general && !isGeneralRoot(cfg, dir)) return place(cfg, dir);
  const key = createFolder(db, cfg, subject);
  return { cwd: key, key, general: true };
}
// It does not have to exist before its first conversation.
export function isGeneralRoot(cfg: Settings, dir: string) {
  const path = expandHome(dir);
  return isAbsolute(path) && canonical(resolve(path)) === generalDirectory(cfg);
}

function createFolder(db: Store, cfg: Settings, subject: string) {
  const root = checkGeneralDirectory(generalDirectory(cfg));
  const now = new Date();
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
  const path = join(root, date + "-" + subject.slice(0, 8));
  try {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    // An existing folder belongs to somebody else. Never share it.
    mkdirSync(path, { mode: 0o700 });
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    throw Error(
      `Cannot create a folder in the General directory ${root} (${code}). Check general.directory and its permissions.`,
    );
  }
  db.undo(() => rmdirSync(path));
  return path;
}

// Whether a stored directory is still the same project. General is a decision
// of the conversation's first day, so a changed setting does not matter.
export function unchanged({ cwd, key, general }: Place) {
  if (!general) return workspace(cwd).key === key;
  return (
    existingDirectory(cwd) === cwd &&
    realpathSync(key) === key &&
    within(cwd, key)
  );
}

// The folder that Aeolus made for this conversation, if it did.
export function ownFolder(s: Pick<Subject, "id" | "key" | "general">) {
  return s.general && basename(s.key).endsWith("-" + s.id.slice(0, 8))
    ? s.key
    : undefined;
}

// After the deletion of its conversation. Only an empty folder goes, and only
// if no other conversation works there.
export function removeFolder(db: Store, path: string) {
  const used = db
    .all<Subject>("subjects")
    .some((s) => within(s.cwd, path) || within(s.key, path));
  if (used) return;
  try {
    rmdirSync(path);
  } catch {
    // It has files, or it is gone already.
  }
}
