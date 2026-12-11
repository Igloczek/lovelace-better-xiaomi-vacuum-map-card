# Rotatable zones only on Viomi templates

Recorded: 2026-11-16.

`MANUAL_ROTATABLE_RECTANGLE` (1.7.0, #49, upstream #134) is offered only by the Viomi templates, because only those robots clean any four corners they are given. Dreame's `clean_zone` sorts its input into a box, every Valetudo backend reads only two corners, and Roborock-family zone commands are boxes. Declined at the same time: a 90° "rotate" button (a zone turned in 90° steps is still a box the user can redraw) and editing no-go zones or virtual walls (the card does not create or edit restricted areas; that needs its own issue). Because the Viomi path needs `set_uploadmap`, `set_zone` and `set_mode` in order, `service_call_schema` may be a list of calls.

Sources: [PR #71](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/71), [#49](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/49).
