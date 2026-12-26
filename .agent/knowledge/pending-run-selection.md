# A pending run and the next selection can coexist

Recorded 2026-12-26 from [PR #239](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/239).

A template can finish on a different floor. Capture the map with the submitted rooms or zones, but read the vacuum baseline at dispatch because its state can change during rendering. Preset and mode indices can match again after a round trip, and deselecting and reselecting can reproduce the exact payload. Track edits separately from rebuilds that preserve the selection. When a later selection overlaps a run, only submitted rooms get run numbers. Test with two cameras reusing room ids so a misplaced run is visible.
