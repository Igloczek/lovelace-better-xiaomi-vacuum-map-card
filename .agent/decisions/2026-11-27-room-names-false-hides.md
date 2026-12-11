# `room_names: false` hides a name; no `""` alias, no hidden list

Recorded: 2026-11-27.

`room_names` (#133, 1.16.0) maps room ids to the name a pill shows. The first version (#134) hid a name with an empty string. Within minutes the maintainer decided `""` must have no special meaning, because an empty YAML value is normalised away everywhere else in the config; #135 replaced it with `false`, the per-room form of `map_source.room_labels: false`.

The council rejected a separate `hidden_room_names` list: a parallel key would split one property over two places. With `false` in the same map a room's name has one place to set it. Traps covered by tests: `false` is never stringified, `0` is a valid name, `true` is a validation error with a hint to quote YAML 1.1 booleans ("Yes", "On"). Do not bring back `""` as a hide alias or add a hidden-names list.

Sources: [PR #134](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/134), [PR #135](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/135), [#133](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/133).
