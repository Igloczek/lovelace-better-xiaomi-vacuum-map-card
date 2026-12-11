# Viomi V8 rotated zones: what was verified

Recorded: 2026-11-16.

Rotated zones were verified on a real Viomi V8 (`viomi.vacuum.v8`) through al-one/hass-xiaomi-miot: a 2.4 × 0.5 m strip turned 15° was cleaned along the slope, two zones in one `set_zone` worked, and a repeated zone got a second pass. The card sends `set_uploadmap`, `set_zone`, `set_mode [3,1]` through `vacuum.send_command` because the integrations' own zone services rebuild a box; on xiaomi_miot this is also the first Viomi zone mode that needs no hand-written `service_call_schema`. The tykarol `viomi_vacuum_v8.clean_area` route was never run by us.

Sources: [#49](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/49), [PR #71](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/71).
