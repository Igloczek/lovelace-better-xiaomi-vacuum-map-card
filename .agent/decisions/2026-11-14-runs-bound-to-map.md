# A started room run is bound to its map

Recorded: 2026-11-14.

A run used to be stored per vacuum and ROOM mode. A card with one preset per floor uses the same ROOM template on every floor, so a run locked every floor's rooms, and because multi-floor Xiaomi, Roborock and Dreame maps reuse segment ids, its pills appeared on unrelated rooms. Since #42 the run stores `map` (a hash of the preset's camera entity or image, from config only, so cards and tabs on one camera share it) and `mapId` (the camera's map id attribute at Start, compared only when both sides have one). Calibration was rejected as a fallback because it shifts on the same map. Remaining limit: one camera that switches maps without reporting a map id counts as one map.

Sources: [PR #42](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/42).
