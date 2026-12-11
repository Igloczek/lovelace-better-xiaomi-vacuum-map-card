# Which integrations follow the room order sent

Recorded: 2026-11-14.

Order followed: rand256/ValetudoRE (`clean_order_mode`), Hypfer Valetudo (`customOrder: true`, mapped to `clean_order_mode: 1` on Roborock; Viomi, Midea and the Roborock M1S ignore it), johnnyh1975/ha_roomba_plus (`ordered: true`). Not followed: Xiaomi Miio and Roborock `app_segment_clean` without `clean_order_mode` (inferred from Valetudo, not observed), Tasshack dreame on newer models (robot's stored sequence; unverified), Viomi `set_mode_withroom` (seen ignoring order on a real V8), simple-wyze-vac (re-sorts into map order). No evidence: Deebot, Roomba core, Neato, MyNeato. One room per call: al-one/xiaomi_miot and ValetudoRE go-to.

Sources: [PR #36](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/36).
