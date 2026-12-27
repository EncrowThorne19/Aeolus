// The name of a conversation. The console, the local API and automatic naming
// change it only here, so all of them follow the same rules.
import { excerpt } from "../contracts/work.ts";
import { id } from "./config.ts";
import type { Store, Subject } from "./db.ts";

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
  s.title = title;
  s.naming = origin === "manual" ? "manual" : "generated";
  // Decisions that refer to the previous name have to be made again. A name
  // that nobody asked for must not refuse a message on its way.
  if (origin !== "automatic") s.titleRevision = id();
  db.put("subjects", s);
  db.event("subject.renamed", s.id);
  return s;
}
