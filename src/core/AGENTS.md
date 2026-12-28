# State and configuration

Own settings validation, model normalization, SQLite records, identity
checks and version discovery. Keep scheduling in control.

- Resolve settings at their documented boundary. Never infer project context from the launch directory.
- Keep workspace identity canonical across aliases and nested paths.
- `general.ts` alone decides what belongs to General. Take a new
  conversation's directory from `newPlace`, any other one from `place`, and
  check a stored one with `unchanged`. Never compare it with the current
  setting. Register a change outside the database with `Store.undo` in the
  transaction that needs it.
- `latest.ts` says when the user last wrote and how a turn ended. A new way
  for the user to write needs its time there, and nothing else may move it.
  Read only records that the snapshot has loaded.
- `directories.ts` shows folder names to a client that has signed in. Keep
  file names and the private directories out and every search bounded.
- Commit related state and event changes atomically. Keep asynchronous I/O outside transactions.
- Follow the [state compatibility policy](../../docs/development/compatibility.md).
  Keep existing upgrade paths. Explain any change to the global version
  check in terms of the data an older reader or writer would mishandle.
- Check compatibility before persistent journal changes, table creation
  or owner writes. Commit conversions with their version markers. Never
  lower a marker to let a rejected binary write.
- Commit the schema 8 guard only with an accepted explicit send mode. Test rollback, version refusal and pending snapshot identity in `tests/send-modes.test.ts`.
- Require schema 11 on the first accepted batch and schema 12 only on an accepted verification-only job. Commit each guard atomically with the graph. Test rollback and preserve earlier formats for serial jobs.
- Keep the first start for turn history in the ownership transaction. Derive the display label from timestamps and stored run and attempt evidence. Never rewrite old runs for display.
- Preserve existing behavior for missing optional settings. Validate
  malformed input separately. Check for data loss on whole-record updates.
- Use process birth identity when distinguishing an existing worker from a reused PID.
- Pass private launch inputs over read-only descriptors. Cover failed launches and close every parent handle.
- Keep inbox acknowledgements separate from stream cursors. Commit a notice with its source message.
- Carry live reads across settlement only for the exact complete reply. Never infer delivery, resolve a decision or release a worker from a read.
- Muting a notice changes presentation only. Keep its source, answer
  address and resolution requirement. Withdrawing the source retires it.
- Retire used request IDs during deletion. Journal only local cleanup handles and never replay a native write during recovery.
- List every new kind of file or directory of a conversation in `files` or journal it in `forget`, and add it to `tests/deletion-fixture.ts`. Put new handles in `deletion_journal`. An older daemon drops unknown fields of `local_cleanup`.
- Erase linked console turns, record the subject ID and mark running turns in the deletion transaction. Overwrite text, because an older reader ignores a flag. A new link between console turns must be followed in `ownTurns`. A console text that names another conversation needs its ID in `archived` on the turn. Keep `forget` independent of the console module.
- `archive.ts` writes and clears the archive mark. Set it together with
  `detached`, which older clients understand. A new kind of activity needs
  a time in `activity`. Keep content out of the snapshot's `archived` list.
  Apply the same icon and color allowlists to archived and visible subjects.
- `title.ts` owns the name of a conversation: what a valid one is, who gave it
  and which revision and event a change writes. Set a name only through
  `setTitle`. A name that nobody asked for keeps `titleRevision`, or it would
  refuse a console message that is being routed. `countTurn` counts the turns
  until the next look at an automatic name, across rotations and restarts.
- Keep dirty checkout detection separate from the published package version.
- Keep a choice of the user for every client in `preferences.ts`, one row for each, never in `config.json`, which clients do not write. Read an unknown value as the default and leave rows of other versions alone. Check both in `tests/preferences.test.ts`.
- `appearance.ts` keeps the icon and color of a conversation for v0.1.7 clients only. Never advertise or extend it. Filter names on read and change only explicitly patched fields. Check restart and older whole-record writes in `tests/subject-appearance.test.ts`.

## Verification

Run `node --test tests/core.test.ts tests/models.test.ts tests/version.test.ts tests/inbox.test.ts tests/removal.test.ts tests/deletion.test.ts tests/archive.test.ts tests/architect-turns.test.ts tests/preferences.test.ts tests/general.test.ts tests/latest.test.ts tests/directories.test.ts tests/titles.test.ts`.
Check upgrade, restart, invalid settings and operation outside Git. For
storage changes, compare persistent state across a failed open and test
rollback and retry. Include lifecycle tests when changing workspace identity.

See the [related guide](../../docs/guide/configuration.md) and [repository rules](../../AGENTS.md).
