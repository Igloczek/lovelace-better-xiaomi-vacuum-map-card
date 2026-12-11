# Better Xiaomi Cloud Map Extractor writes timezone-aware timestamps

Recorded: 2026-12-10.

Better Xiaomi Cloud Map Extractor writes `last_update_timestamp` and `last_successful_update_timestamp` with an offset (`2026-06-01T12:00:00+02:00`); upstream's extractor writes naive ones. Comparing wall-clock digits made a failure during the autumn clock change look older than the success ("Map updated" instead of the failure). When both values carry an offset or `Z` they are compared as moments; naive or mixed pairs keep the wall-clock comparison. Home Assistant's five-minute access-token rotation rewrites the camera's whole state with old download timestamps; that is not a new map (#190). An unchanged download writes no camera state at all.

Sources: [PR #190](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/190), [PR #195](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/195).
