# Preset availability depends on inactive presets

Recorded 2026-12-26 from [PR #237](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/237).

Testing from the main preset alone missed a stale selector. With an additional preset B open,
the card's active watch list can omit the entity that decides whether C is available. Lit must
allow that entity's update through `shouldUpdate` before the selector and selection fallback
can run. Watch every preset's conditions for this purpose, keeping unrelated entities out.
The regression in `test/regressions/preset-availability-refresh.test.ts` checks both directions
without a second interaction.
