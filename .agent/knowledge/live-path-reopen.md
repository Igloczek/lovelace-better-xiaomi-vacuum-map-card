# A change to cleaning does not identify a new run

Recorded 2026-12-26. [PR #235](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/235).

The same saved and current vacuum snapshots can bracket docking, a pause or a connection loss. In `test/regressions/live-path-new-run.test.ts`, a 15-minute cutoff joins runs two minutes apart and drops a path after a long interruption. Even a saved pause can precede docking. Only the vacuum's state history can distinguish those cases from these snapshots. Look between the saved vacuum update and the current state change, excluding both endpoints. A newer camera timestamp can hide a missed transition. Without trustworthy history or a saved timestamp, continuing protects paused runs but can join separate runs.

Updated 2026-12-27. [PR #252](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/252). Recorder can recover state changes but cannot recover the coordinates the card saw before a reload. Persist those samples while waiting. The v1.24.1 reader accepts extra fields and drops them when appending, so an older tab can rewrite the same continued path without its pending lookup metadata. A repeated route can have exactly the same prefix. Before applying an old history result to a legacy append, check that Home Assistant still reports the same vacuum state and transition time.

For overlapping lookups, a peer can save the identical timestamped continuation after a Recorder failure. That fallback does not disprove a recorded dock. A changed cleaning transition during a lookup needs a wider history interval and fresh sample times, even when the vacuum state string stays the same. A failed storage write leaves the previous value in place, so compare against that value before discarding in-memory samples.

A tab can receive a new pending path before Home Assistant sends it the new vacuum state. Ignore stale positions during the lookup and after classification until the vacuum catches up. Persist observations made after a legacy append with the continuation and its validation requirement, so a pause or reload loses neither.

Compare the position source's own update time with the pending transition or the last confirmed dock or idle timestamp. The camera and vacuum can each update first. A failed state check after a legacy append leaves the full route visible and the recorded boundary available for a retry on the next update.
