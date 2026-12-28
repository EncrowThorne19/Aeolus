// The name of a conversation. The console, the local API and automatic naming
// change it only here, so all of them follow the same rules.
import { excerpt } from "../contracts/work.ts";
import { id } from "./config.ts";
import type { Store, Subject } from "./db.ts";
import { known } from "./deleted.ts";

// The work of a conversation moves on. After this many completed turns an
// automatic name is compared with it again, and a missing one is retried.
export const refreshAfter = 10;

export function validTitle(title: string) {
  return (
    title.length > 0 &&
    title.length <= 80 &&
    title === title.trim() &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(title) &&
    excerpt(title) === title
  );
}

// The user gave the name, asked the model for one, or did neither. Call it
// with a record that was read in the same transaction.
export function setTitle(
  db: Store,
  s: Subject,
  title: string,
  origin: "manual" | "requested" | "automatic",
) {
  if (!validTitle(title))
    throw Error(
      "Use a name of 1 to 80 characters on one line, without control characters or credentials.",
    );
  const renamed = origin !== "automatic" || title !== s.title;
  s.title = title;
  s.naming = origin === "manual" ? "manual" : "generated";
  // Decisions that refer to the previous name have to be made again. A name
  // that nobody asked for must not refuse a message on its way.
  if (origin !== "automatic") s.titleRevision = id();
  delete s.titleTurns;
  db.put("subjects", s);
  if (renamed) db.event("subject.renamed", s.id);
  return s;
}

// The architect has answered a turn of the user.
export function countTurn(db: Store, subject: string) {
  const s = db.subject(subject);
  if (s.naming === "awaiting") s.naming = "ready";
  else if (s.naming === "generated" || s.naming === "failed")
    s.titleTurns = (s.titleTurns ?? 0) + 1;
  else return;
  db.put("subjects", s);
}

// What the user wrote or what the architect answered, newest first. Adopted
// entries do not have a run. Never read tools, delegated jobs or console
// history here.
export function visibleTexts(
  db: Store,
  subject: string,
  role: "You" | "Architect",
  limit = 1,
) {
  return db.db
    .prepare(
      `SELECT json_extract(e.body,'$.text') AS text
      FROM entries e LEFT JOIN runs r ON r.id=json_extract(e.body,'$.run')
      WHERE json_extract(e.body,'$.subject')=? AND json_extract(e.body,'$.role')=?
      AND json_extract(r.body,'$.parent') IS NULL
      AND (?='You' OR r.id IS NULL OR json_extract(r.body,'$.status')='completed')
      ORDER BY json_extract(e.body,'$.at') DESC, e.rowid DESC LIMIT ?`,
    )
    .all(subject, role, role, limit)
    .map((row) => String(row.text));
}

// Give the name back to automatic naming. The current one stays until the
// console module has a better one, which needs an answer to work with.
function automatic(db: Store, s: Subject) {
  // A name is on its way already. Asking twice would only cost more.
  if (s.naming === "running") return;
  const [answer] = visibleTexts(db, s.id, "Architect");
  const naming = answer === undefined ? "awaiting" : "ready";
  if (s.naming === naming) return;
  db.put("subjects", { ...s, naming, titleTurns: undefined });
  db.event("subject.configured", s.id);
}

// The command of a client. It starts no work and leaves a running turn alone.
export function renameSubject(
  db: Store,
  key: string,
  { requestId: _, ...change }: Record<string, unknown>,
) {
  const { title, automatic: back } = change;
  if (
    Object.keys(change).length !== 1 ||
    (typeof title !== "string" && back !== true)
  )
    throw Error('Send either a "title" or "automatic": true.');
  const s = db.managed(known(db, key));
  if (typeof title === "string") setTitle(db, s, title.trim(), "manual");
  else automatic(db, s);
}
