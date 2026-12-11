# Support: hiding placeholder room names

Recorded: 2026-11-27.

Some Xiaomi maps name every unnamed segment with a placeholder such as `房间N` ("room N") and cover the map in labels. Answer: `room_names: {"<id>": false}` on the ROOM mode hides a name, and a text value renames it; `map_source.room_labels: false` hides every name. A name made only of invisible characters is treated as no name since 1.16.1 and no longer draws an empty pill.

Sources: [#133](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/133).
