# Action feedback lives on the control, never in a toast or snackbar

Recorded: 2026-12-03.

Feedback moved twice. Until 1.9.0 the card had its own toast at the bottom. 1.9.0 (#73) moved messages to Home Assistant's `hass-notification` snackbar. 1.19.0 (#148, #149) dropped the snackbar as well: the maintainer found both easy to miss on a tall dashboard or a phone, far from the tapped control. The rule became AGENTS.md "Feedback on the card".

The council for #149 took five rounds (6, 3, 1, 2, then 0 blocking objections). Objections that changed the design: a spinning icon alone is not feedback, and the "still waiting" message was unnamed and misplaced; the design review then moved it into the card's flow under its control's row so it never covers the map. Timings chosen: busy only after 300 ms without an answer, success 2 s, back to rest at 15 s with a named "still waiting" line. #146 also removed a fixed 1 s wait from the refresh result. Do not reintroduce toasts or fixed waits.

Sources: [PR #73](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/73), [PR #146](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/146), [PR #148](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/148), [PR #149](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/149).
