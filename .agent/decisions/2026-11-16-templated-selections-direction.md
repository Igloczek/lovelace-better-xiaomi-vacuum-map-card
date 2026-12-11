# Templated predefined selections wait for a use case

Recorded: 2026-11-16.

Zones and points can already come from an entity (`zones: sensor.x` or an attribute). Full Jinja for whole map modes would be a large subscription change, so it waits for a case an entity cannot serve (#48, upstream #549). If one appears, the stated direction is the smallest change: per-item label, icon and `variables` templates, not Jinja map modes.

Sources: [#48](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/48).
