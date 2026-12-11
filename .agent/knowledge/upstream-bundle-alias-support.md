# Support: a dashboard running the upstream bundle next to the fork

Recorded: 2026-11-23.

Some users load a hand-patched upstream bundle (for example a `/local/` file reporting `v2.4.1+persist-map-view+rotation`) next to the fork. When it registers `xiaomi-vacuum-map-card` first, the fork correctly declines the alias: cards typed `custom:xiaomi-vacuum-map-card` run the upstream code and only `custom:better-xiaomi-vacuum-map-card` runs the fork. The iOS app's log can show "the name xiaomi-vacuum-map-card has already been used with this registry". When a report compares behaviour "on the same dashboard", first check which bundle each card type runs. With both cards installed, a `fire-dom-event` action should set `action_handler_id`.

Sources: [#120](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/120), [PR #60](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/60).
