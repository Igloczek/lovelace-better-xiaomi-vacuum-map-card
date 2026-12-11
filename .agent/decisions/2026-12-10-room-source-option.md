# Why `room_source` is a ROOM-mode option

Recorded: 2026-12-10.

A ROOM mode shown with a camera that publishes `rooms` was always treated as a segment mode. ValetudoRE's saved zones and go-to spots (`vacuum_clean_zone_predefined`, `vacuum_goto_predefined`) and any custom script mode were offered the camera's rooms, and every configured id was marked stale, so nothing could be sent. The editor could also overwrite saved spots with camera rooms.

The card cannot tell from the ids alone whether they are segment ids, area ids or a mode's own ids. So the mode says it: `room_source` omitted keeps the old guess (camera segments, or Home Assistant areas since #120); `camera` declares segment ids and turns area detection off; `predefined` makes the rooms exactly `predefined_selections`, with no camera rooms, colour taps or stale audit. The two ValetudoRE templates set `predefined`, a configured value wins even over a replaced `service_call_schema`, and editor generation skips such modes. No other ROOM template's ids differed from its camera's when this was checked.

Behaviour is in [FORK.md](../../FORK.md#room-source).

Sources: [PR #197](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/197).
