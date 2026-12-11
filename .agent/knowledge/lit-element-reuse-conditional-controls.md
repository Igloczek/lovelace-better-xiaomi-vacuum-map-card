# Lit reuses elements when controls swap through `conditions`

Recorded: 2026-12-10.

When a control with `conditions` takes another one's slot in the icon or tile list, Lit reuses the DOM element. The action handler stored gesture options only on first bind, so the new control kept the old one's options (its `double_tap_action` never fired, or it inherited a 250 ms double-tap wait). `bind` now stores options on every update. Any per-element state set once on bind has the same trap.

Sources: [PR #174](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/174).
