// What the list of conversations and the console say about each one: when its
// user last wrote and how its last turn ended.
import { fit, saysNothing, visible } from "../contracts/display-line.ts";
import { historicalReport } from "../contracts/report.ts";
import type { Entry, NativeInput, Run } from "./db.ts";

// One line without credentials.
export function conclusion(text: string | undefined) {
  // Enough for the limit. Masking a long line takes time.
  for (const row of (text ?? "").slice(0, 4096).split(/\r?\n/)) {
    const line = visible(row)
      .replace(/^\s*(?:(?:#{1,6}|[-*+>])\s+)*/, "")
      .replace(/\s+/gu, " ")
      .trim();
    if (!saysNothing(line) && !/^(?:\x60{3}|~{3})/.test(line))
      return fit(line, 160);
  }
}

// Unix milliseconds of the latest message of the user in each conversation.
// Model output never counts, also not when it releases a message that waited:
// its entry has the time of the release, so take the time of the input.
export function lastMessages(
  entries: Pick<Entry, "subject" | "role" | "inputId" | "answerTo" | "at">[],
  inputs: NativeInput[],
  runs: Run[],
) {
  const found = new Map<string, number>();
  const first = new Map<string, number>();
  const sent = new Map<string, number>();
  function add(subject: string, at: number | undefined) {
    if (at && at > (found.get(subject) ?? 0)) found.set(subject, at);
  }
  for (const { id, subject, at } of inputs) {
    if (at) sent.set(id, at);
    add(subject, at);
  }
  // An answer has no entry before its turn starts.
  for (const r of runs) if (r.answer) add(r.subject, r.answerAt);
  for (const { subject, role, inputId, answerTo, at } of entries) {
    // Without a message this is the creation or the adoption.
    if (!first.has(subject)) first.set(subject, at);
    if (role === "You" || answerTo)
      if (!inputId || !sent.has(inputId)) add(subject, at);
  }
  for (const [subject, at] of first) if (!found.has(subject)) add(subject, at);
  return found;
}

// Completed turns do not change, so `known` keeps what the last one said.
export type Conclusions = Map<string, { run: string; text?: string }>;
export function conclusions(runs: Run[], known: Conclusions) {
  const latest = new Map<string, Run>();
  for (const r of runs) {
    if (r.parent || r.status !== "completed") continue;
    const other = latest.get(r.subject);
    if (!other || (r.ended ?? 0) >= (other.ended ?? 0))
      latest.set(r.subject, r);
  }
  for (const subject of known.keys())
    if (!latest.has(subject)) known.delete(subject);
  for (const [subject, r] of latest)
    if (known.get(subject)?.run !== r.id)
      known.set(subject, {
        run: r.id,
        text: conclusion(
          r.conclusion ?? historicalReport(r.result ?? "") ?? r.result,
        ),
      });
  return known;
}
