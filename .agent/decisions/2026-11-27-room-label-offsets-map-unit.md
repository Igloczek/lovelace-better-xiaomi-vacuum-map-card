# `room_label_offsets` gained `unit: map` instead of other fixes

Recorded: 2026-11-27.

`room_label_offsets` (#127, 1.13.0) shipped as screen-pixel nudges per room id. The reporter showed that one px value tuned on a desktop overshoots on a phone: pills keep their font size while the map scales with card width and with the zoom `persist_map_view` restores per device.

Three fixes were proposed: offsets in map units, a narrow-card variant of the offsets, and scaling pills with the card width. Only the first was built: `unit: map` (#130, 1.15.0) moves the label anchor in map-image pixels inside the shared map transform, so it follows width, zoom and rotation. `px` stays the default for compatibility. Automatic de-collision of overlapping pills was rejected as much more work, and it cannot know which label the user wants moved. Conversion answer for users: map offset = px offset × image width / map width on screen.

Sources: [PR #127](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/127), [PR #130](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/130), [#126](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/126).
