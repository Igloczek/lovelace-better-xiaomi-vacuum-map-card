# Core Roborock entity registries

`registries.json` holds entity-registry entries of three vacuums on Home Assistant's core `roborock`
integration, selected from their owners' dumps and kept in the posted order:

| Key    | Model                                     | Source |
|--------|-------------------------------------------|--------|
| `a298` | `roborock.vacuum.a298` (Qrevo Edge 2)     | [#53](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/53) |
| `a38`  | `roborock.vacuum.a38`                     | [#120](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/120) |
| `a27`  | `roborock.vacuum.a27`                     | [#151](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/151) |

The unique ids keep the integration's `<key>_<serial>` shape. Serials, map names and entity ids are
replaced. Dock entities (a separate device), helpers and the custom map integration's entities are
left out. The `a27` source lists no `total_cleaning_*` entry, so only `a298` and `a38` show the
overlap between the run's and the lifetime sensors.

The units come from the #53 dump, by key. States are not kept here: the tests supply their own.
