# A zone mode opens with one zone on the map

Recorded: 2026-11-16.

Opening a zone mode used to show an empty map until `+` was pressed (upstream behaves the same). The maintainer reported that as "zone mode broken", though drawing worked. Since #72 a fresh selection places one zone a third of the visible map in size, only after the image is measured and the calibration is valid, so it never lands at NaN or off the map. `+` still adds more zones.

Sources: [PR #72](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/72).
