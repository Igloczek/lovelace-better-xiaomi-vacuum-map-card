# Why long press on the run button stays reserved

Recorded: 2026-11-29. Updated: 2026-12-14 (the how-to is now the FAQ entry "How do I find the vacuum coordinates of a spot on the map?").

Pressing and holding the run button shows and copies the service call with `[[point_x]]`/`[[point_y]]` filled in, without sending anything. Users are sent there to find vacuum coordinates for a config (for example `icon.x`/`icon.y` with `icon.pinned: true` to move a room's icon, #136), so long press was not reused for the run button tooltip (#205).

Sources: [#136](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/136), [#205](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/205).
