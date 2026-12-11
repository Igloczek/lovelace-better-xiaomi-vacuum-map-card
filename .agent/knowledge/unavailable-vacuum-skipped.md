# Home Assistant skips an unavailable entity without an error

Recorded: 2026-11-14.

A service call to an `unavailable` entity is skipped by Home Assistant with no error, so a Start on an offline vacuum (a dead battery after a failed dock) used to report success and show a run that never started. Since #61 the run button refuses while the preset's vacuum is `unavailable` or missing and keeps the selection. `unknown` is not refused: Home Assistant does deliver calls to it. The same skip is why icons and tiles say "<name> unavailable, nothing changed" for an entity service of the target's own domain.

Sources: [PR #61](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/61), [PR #149](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/149).
