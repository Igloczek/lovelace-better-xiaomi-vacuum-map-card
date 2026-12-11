# Home Assistant frontend changes the card works around

Recorded: 2026-12-04.

`hass.formatEntityName` exists with another signature from 2025.10 to 2026.3 and throws "undefined is not iterable"; tile labels use it only when it exists and `hass.config.version >= 2026.4` (compared numerically: "2026.10" sorts below "2026.4" as text). 2026.11 removed `ha-formfield` and lazy-loads editor elements, hence the native `<select>` fallback that waits for `ha-select`. In 2026.11 `hui-warning`'s header is `nowrap` with ellipsis, so long warning text needs its own wrapping element. 2026.11 also disables a script with empty `fields` entries. `ha-state-icon` needs both `.hass` and `.stateObj` set as properties, or it draws a 0×0 icon (#160). When bumping the pinned image, re-run the e2e suite and the demo-video setup.

Sources: [PR #6](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/6), [PR #55](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/55), [PR #63](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/63), [PR #147](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/147), [PR #160](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/160).
