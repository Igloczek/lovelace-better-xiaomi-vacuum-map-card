# `live_path` records the track in vacuum coordinates

Recorded: 2026-11-16.

Integrations publish the robot's position, not its path (Dreame paints the track into its own camera image). So `live_path` (1.6.0, #47) records every position the card sees while the vacuum is `cleaning`, `paused` or `returning`, and stores the track per vacuum and source in browser storage, so it survives a reload. The track stays in vacuum coordinates and is converted with each frame's calibration, because Dreame's `calibration_points` pixel side moves between frames while the vacuum side stays put. A static floorplan image needs `live_path.entity`.

Sources: [PR #68](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/68), [#47](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/47).
