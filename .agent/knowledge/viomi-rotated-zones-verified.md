# Viomi V8 rotated zones: what was verified

Recorded: 2026-11-16. Updated: 2026-12-21.

Rotated zones were verified on a real Viomi V8 (`viomi.vacuum.v8`) through al-one/hass-xiaomi-miot: a 2.4 × 0.5 m strip turned 15° was cleaned along the slope, two zones in one `set_zone` worked, and a repeated zone got a second pass. The card sends `set_uploadmap`, `set_zone`, `set_mode [3,1]` through `vacuum.send_command` because the integrations' own zone services rebuild a box; on xiaomi_miot this is also the first Viomi zone mode that needs no hand-written `service_call_schema`. The tykarol `viomi_vacuum_v8.clean_area` route was never run by us.

More from the same tests:

- Several zones in one `set_zone` are cleaned in the order given. Listing a zone two or three times gives it two or three passes (about 40, 70 and 105 s for one, two and three passes on 1 m²), which is how the templates send `repeats`.
- The robot also has its own `set_repeat [0|1]`. It stays set after the run, so a test that turns it on must turn it off again.
- The map extractor drew a rotated zone as an upright box between its corners 1 and 3. Judge a rotated clean by the robot's path on the map, not by the zone drawn in the image.

Sources: [#49](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/49), [PR #71](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/71).
