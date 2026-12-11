# `map_source.room_outlines` grew from a boolean to four values

Recorded: 2026-11-25.

`map_source.room_outlines` shipped as a boolean in 1.12.0 (#125) for maps that draw their own walls, where the card's white outline doubled every wall and hiding it needed card-mod. `false` hides idle outlines but still shows them on hover, selection, a run or a stale room; only the stroke is hidden, so the polygon stays the hit target.

The reporter (felixschndr) then asked for outlines that never show. Instead of a second key, #128 (1.13.0) widened the same key to `true | false | "selected" | "never"`, keeping the meanings of `true` and `false`. `"never"` still keeps the selected fill, the badged pill and the red stale outline. The reporter's argument for config over CSS: "don't draw" differs from "draw invisible" for a future non-interactive-rooms option.

Sources: [PR #125](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/125), [PR #128](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/128), [#124](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/124).
