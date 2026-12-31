# Roborock core: status and battery live in sensors

Recorded: 2026-11-23. Updated: 2026-12-31.

The core `roborock` vacuum entity has no `battery_level` or `status` attribute. Its sensors carry them. Unique ids are `<key>_<serial>`: `status_`, `battery_`, `cleaning_area_`, `cleaning_time_`. Registries of three owners (a298 in #53, a38 in #120, a27 in #151) are the fixture `test/fixtures/roborock-core/`.

- Anchor every pattern at the start. `status_` alone also matches `water_box_status_` and `water_box_carriage_status_`, `battery_` matches `battery_charging_`, and `cleaning_area_`/`cleaning_time_` match the `total_cleaning_*` lifetime sensors. The generator keeps the first match per tile, so the registry order decided what a tile showed.
- From core's source at 2026.12.4, not seen in a dump: the Q7 family's status key is `q7_status`; the Q10 uses `status`, and `*_life` keys for consumables, which the template has no tiles for; `status_indicator` is a switch on the dock device.
- Dock sensors (`dock_error_`, `strainer_time_left_`) belong to a separate device, which the generator does not read.
- The status is an enum. Core has no text for some options a298 lists (`segment_mopping` and the other mop variants, `in_call`, `patrol`), so they show as the raw key in Home Assistant and in the card.
- The status sensor says more than the vacuum: `vacuum.*` is `docked` during `washing_the_mop` and `emptying_the_bin`. The status stays `charging` at 100 % on a298.
- Also there: `vacuum_error_` (`none` when OK), `current_room_`. Consumables are hours left and can go negative.

Sources: [#53](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/53), [#120](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/120), [#151](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/151), [core sensor.py](https://github.com/home-assistant/core/blob/2026.12.4/homeassistant/components/roborock/sensor.py).
