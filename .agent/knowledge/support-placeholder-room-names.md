# Support: placeholder room names on Xiaomi maps

Recorded: 2026-11-27. Updated: 2026-12-14 (the how-to is now the FAQ entry "How do I hide or rename the room names on the map?").

Some Xiaomi maps name every unnamed segment with a placeholder such as `房间N` ("room N") and cover the map in labels; that is what the FAQ answer (`room_names` per room, `map_source.room_labels: false` for all) is usually for. A name made only of invisible characters is treated as no name since 1.16.1 and no longer draws an empty pill.

Sources: [#133](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/133).
