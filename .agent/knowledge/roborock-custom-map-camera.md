# roborock_custom_map image entity shape

Recorded: 2026-12-07.

The `roborock_custom_map` image entity publishes `calibration_points` (3 points) and `rooms` keyed by segment number, each with bounds `x0/y0/x1/y1`, `number` and `name`, but `pos_x`/`pos_y` are `null` and there are no outlines, so label positions come from the card. It adds a `select` for rotation (0/90/180/270). Its map paints unreachable areas (under a bed) in the same saturated blue as the outside background, which broke room detection until 1.20.1 (#151): such an enclosed background-coloured patch is now used only when nothing else fills the room. Segment ids in Home Assistant's area mapping look like `0_17` (`{map}_` prefix).

Sources: [#120](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/120), [#151](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/151), [PR #152](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/152).
