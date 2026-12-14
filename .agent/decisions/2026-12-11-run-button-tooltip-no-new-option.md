# Run button tooltip reuses the mode name; no visible label option

Recorded: 2026-12-11.

#205: users took the icon-only run button for a generic ▶ that starts a full clean. #206 adds a native hover tooltip with the button's accessible name, "Start: <mode name>" (and the busy, refusal or failure text while it answers), so a custom tooltip is the map mode's `name`. A per-mode visible text label (`run_button_label`) was left out: it is a new API option and needs a council of its own. Long press was not used for the tooltip because holding the run button already shows the service call. For the icon bar's ▶, `icons` entries accept `tooltip:`. Shipped in 1.23.0-beta.1, then the stable 1.23.0 (2026-12-13).

Sources: [#205](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/205), [PR #206](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/206).
