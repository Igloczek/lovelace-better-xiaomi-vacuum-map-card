# Support: how to find vacuum coordinates for a config

Recorded: 2026-11-29.

When a config needs vacuum coordinates (for example `icon.x`/`icon.y` with `icon.pinned: true` to move a room's icon, #136): switch the card to its "Go to point" mode, tap the spot, then press and hold the run button. The hold shows and copies the service call with `[[point_x]]`/`[[point_y]]` filled in, without sending anything. This is also why long press on the run button stays reserved for that output (#205).

Sources: [#136](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/136), [#205](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/205).
