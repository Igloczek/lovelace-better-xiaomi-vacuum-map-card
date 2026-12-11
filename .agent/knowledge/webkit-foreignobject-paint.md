# WebKit paint traps for HTML inside SVG `foreignObject`

Recorded: 2026-11-16.

Several releases passed every Chromium check and failed in WebKit (Safari, the Home Assistant iOS and macOS apps). 1.2.3: WebKit repaints a `foreignObject` only inside its own box, so a pill overflowing a 1×1 box left stale pixels after deselection; the box now spans the map plus half again on every side. 1.5.0: no labels showed in the macOS app, because WebKit paints positioned, transformed or filtered HTML inside a `foreignObject` away from its layout box while `getBoundingClientRect` reports the right place. Placement moved to a transform on the SVG `<g>`, the shadow became `box-shadow`, and a `<body>` wrapper the template parser dropped became a `div`. Screenshots re-render the page, so stale paint cannot be captured; overlays are proven by pixels (hide the overlay, require a difference) in `test/visual/paint.spec.ts`.

Sources: [PR #44](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/44), [PR #67](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/67).
