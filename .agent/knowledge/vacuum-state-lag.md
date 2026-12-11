# Polling integrations lag; how a run start is detected

Recorded: 2026-11-14.

Many integrations poll and report state about 30 s late, so a stale `cleaning` or `returning` from the previous job can look like the new run. A run counts as started only on `cleaning` after Start: a different state than at Start, or the same state with a new `last_changed`. `last_updated` is never used (attribute-only updates bump it) and `returning` never counts. While a start is pending, icons read the vacuum as `cleaning`; otherwise a tap on ▶ during the lag sent `vacuum.start`, a full clean. A Viomi ignores commands while heading home. Known limit: a mid-run return to recharge ends the run.

Sources: [PR #36](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/36).
