# Dreame (Tasshack) position, calibration and zone facts

Recorded: 2026-11-16.

Tasshack/dreame-vacuum (2.0.3, L10s Ultra, cloud mode) publishes no path: it paints the track into its camera image. Live data is the camera attribute `vacuum_position: {x, y, a}` in millimetres with `a` the heading in degrees (counter-clockwise from +x, confirmed: the chevron points right when docked at a≈359); `charger_position` has the same shape. The pixel side of `calibration_points` moves between frames (one sample: map y 553 before a run, 737 after). `frame_id` restarts each run, the live camera's `map_id` changes per run, the saved map is a separate `camera.<vacuum>_map_1`, and during the pre-run mop wash `state` is already `cleaning` while the robot does not move. `dreame_vacuum.vacuum_clean_zone` takes only axis-aligned boxes (`clean_zone()` sorts the corners). Tester ratajx confirmed `live_path` on 1.6.0-beta.1.

Sources: [#47](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/47), [#49](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/49).
