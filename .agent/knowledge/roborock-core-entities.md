# Roborock core: status and battery live in sensors

Recorded: 2026-11-23.

In captures from the core `roborock` integration (roborock.vacuum.a38 and a27) the vacuum entity has no `battery_level` or `status` attributes. The device has a battery sensor (unique_id `battery_<serial>`), a `sensor.status` enum (unique_id `status_<serial>`, about 40 options such as `charging`, `segment_cleaning`, `returning_home`, `washing_the_mop`), `sensor.vacuum_error` (`none` when OK) and `sensor.current_room`. Consumable sensors are hours left (`*_time_left_<serial>`) and can go negative. The scrubbed registry dumps in #120 and #151 may be enough to unblock the Roborock status/battery tiles waiting on #53.

Sources: [#120](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/120), [#151](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/151), [#53](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/53).
