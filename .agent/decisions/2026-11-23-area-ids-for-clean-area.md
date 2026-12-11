# ROOM ids may be Home Assistant areas; outlines come from the area mapping

Recorded: 2026-11-23.

`vacuum.clean_area` takes Home Assistant area ids (slugs like `flur`), not camera segment ids; Home Assistant resolves the segments itself from the vacuum registry entry's `options.vacuum.area_mapping`. Before #120 the fork audited those area ids against the camera's numeric rooms and refused every `clean_area` run, which upstream 2.4.1 sends fine.

#121 decides each configured id on its own against `hass.areas`. #122 ("option 5" of the options weighed in #120) draws each area with the outlines of the camera rooms its segments name. The join is an allowlist per integration (`AREA_JOIN_RULES`): core roborock and Tasshack dreame strip the `{map}_` prefix, Valetudo over MQTT is the identity; others keep icon-only areas. The run always sends area ids, so a wrong join can only change what is drawn, never what is cleaned. Accepted edge case: an area whose id is also a segment id counts as an area. Reporter felixschndr confirmed 1.11.0-beta.1 on a roborock.vacuum.a38 with roborock_custom_map.

Sources: [PR #121](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/121), [PR #122](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/122), [#120](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/120).
