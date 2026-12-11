# roomba_v4 camera, calibration and colours

Recorded: 2026-12-07.

a-mavrides/roomba_v4 (Roomba 415 combo, Home Assistant 2026.12) exposes `camera.<name>_map` with top-level `calibration_points` in millimetres (`map_render_metadata` repeats them in metres; use the top-level ones with `calibration_source.camera: true`). `rooms` is keyed by id strings with rectangle bounds, a centre, `name`/`custom_name`, `icon` and `color_index`, and no polygons, so "Generate rooms config" yields rectangles. Rooms are pale pastel fills (channel spread 10–18) on near-white, and no-go zones are the only saturated fill; before 1.20.2 (#154) a pink no-go zone was traced as the Living Room. The reporter's map is the fixture `test/fixtures/roomba-154/`. `roomba_v4.spot_clean` takes metres, so users divide `[[point_x]]` by 1000 in a template.

Sources: [#154](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/154), [PR #155](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/155).
