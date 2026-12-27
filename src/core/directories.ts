// Lets a client choose a project directory on this computer: the folders in
// one directory, and one new folder. File names and contents stay out.
import { mkdirSync, rmdirSync } from "node:fs";
import { opendir, realpath, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  existingDirectory,
  expandHome,
  reserved,
  reservedDirectories,
} from "./config.ts";
import type { Store } from "./db.ts";

export type Listing = {
  path: string;
  parent?: string;
  folders: string[];
  truncated?: true;
};
const order = new Intl.Collator("en", { numeric: true });

// The same rules as for a conversation's own directory.
function allowed(path: string) {
  try {
    return existingDirectory(path);
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP")
      throw Error("This directory does not exist");
    if (code) throw Error(`Cannot read this directory (${code})`);
    throw error;
  }
}

// Asynchronous, because a directory can be on a slow disk. A huge one ends
// after `entries` names or two seconds with what was found until then.
export async function listDirectories(
  directory: string,
  { folders: limit = 500, entries = 50000 } = {},
): Promise<Listing> {
  // Wait here for a disk that sleeps or hangs. The checks below cannot.
  await stat(expandHome(directory)).catch(() => {});
  const path = allowed(directory);
  const deadline = performance.now() + 2000;
  const found: string[] = [];
  const links = new Set<string>();
  let truncated = false;
  try {
    // Leaving the loop closes the directory.
    for await (const entry of await opendir(path, { bufferSize: 256 })) {
      if (!entries-- || performance.now() > deadline) {
        truncated = true;
        break;
      }
      const { name } = entry;
      // Such a name does not survive as text and could not be opened.
      if (name.startsWith(".") || name.includes("\ufffd")) continue;
      if (entry.isSymbolicLink()) links.add(name);
      else if (!entry.isDirectory()) continue;
      found.push(name);
    }
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    throw Error(`Cannot read this directory (${code})`);
  }
  const own = reservedDirectories();
  const folders: string[] = [];
  for (const name of found.sort(order.compare)) {
    const link = links.has(name);
    if (folders.length === limit) {
      truncated = true;
      break;
    }
    if (link && performance.now() > deadline) {
      truncated = true;
      continue;
    }
    // Leave out what would be refused as a project directory.
    const target = link ? await linked(join(path, name)) : join(path, name);
    if (target && !reserved(target, own)) folders.push(name);
  }
  const parent = dirname(path);
  return {
    path,
    ...(parent !== path && { parent }),
    folders,
    ...(truncated && { truncated }),
  };
}
async function linked(path: string) {
  try {
    if ((await stat(path)).isDirectory()) return await realpath(path);
  } catch {
    // A broken link leads nowhere.
  }
}

// Call this inside the transaction that records the command's receipt.
export function createDirectory(db: Store, body: Record<string, unknown>) {
  const { requestId, parent, name, ...rest } = body;
  if (Object.keys(rest).length) throw Error("Unknown field for a new folder");
  if (typeof parent !== "string") throw Error("Choose a parent directory");
  if (
    typeof name !== "string" ||
    !name.trim() ||
    Array.from(name).length > 100 ||
    name.startsWith(".") ||
    /[/\p{Cc}\p{Cs}\u2028\u2029]/u.test(name)
  )
    throw Error(
      "Use a folder name of 1 to 100 characters without a slash or a leading dot",
    );
  const path = join(allowed(parent), name);
  if (reserved(path))
    throw Error("Cannot run in an application data directory");
  try {
    mkdirSync(path);
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    throw Error(
      code === "EEXIST"
        ? "A file or folder with this name exists already"
        : `Cannot create this folder (${code})`,
    );
  }
  db.undo(() => rmdirSync(path));
  return path;
}
