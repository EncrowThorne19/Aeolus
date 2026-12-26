import type { Store } from "./db.ts";

// What the user chose for every client of this daemon. A setting that belongs
// to one device stays on that device. Each preference has its own row, so a
// change never touches one that only another version knows.
const layouts = ["overview", "compact"] as const;
export type Preferences = { usage: (typeof layouts)[number] };

// A later version can have stored a layout that this one does not have.
export function preferences(db: Store): Preferences {
  const row = db.db
    .prepare("SELECT body FROM preferences WHERE id='usage'")
    .get();
  const saved: unknown = row && JSON.parse(String(row.body));
  return { usage: layouts.find((name) => name === saved) ?? "overview" };
}

export function changePreferences(db: Store, body: Record<string, unknown>) {
  const usage = layouts.find((name) => name === body.usage);
  if (
    !usage ||
    Object.keys(body).some((key) => key !== "requestId" && key !== "usage")
  )
    throw Error("Unknown preference");
  if (usage === preferences(db).usage) return;
  db.db
    .prepare(
      "INSERT INTO preferences VALUES('usage',?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
    )
    .run(JSON.stringify(usage));
  db.event("preferences.changed", "usage");
}
