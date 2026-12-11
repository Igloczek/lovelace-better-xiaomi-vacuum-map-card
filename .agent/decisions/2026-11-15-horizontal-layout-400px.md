# Horizontal layout stacks below 400 px card width

Recorded: 2026-11-15.

Measured in a real Home Assistant 2026.11 sections view: `min_columns: 9` makes the narrowest card 373 px, where side by side left a 191×144 map and showed 114 of the 248 px controls column, while stacked gave a 371×279 map with every control visible. A 400 px card keeps a 220 px map, 1.2× the clamped 180 px controls column; below that the column takes more than the map's share. The breakpoint is a container query on the card's width, not a viewport media query.

Sources: [PR #56](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/56).
