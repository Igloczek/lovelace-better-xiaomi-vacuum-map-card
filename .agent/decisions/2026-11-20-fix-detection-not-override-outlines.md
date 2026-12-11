# Fix room detection instead of adding an outline-override option

Recorded: 2026-11-20.

A Valetudo user asked for an option to prefer hand-configured outlines over detected ones (#77). The maintainer chose to fix detection for every Valetudo user without config instead. Valetudo's map camera publishes a convex hull per room, so L-shaped rooms overlap their neighbours and taps near walls hit the wrong room. Since 1.14.0 (#129) such rooms are traced from the map colours, keeping the published outline when the colours cannot confirm the shape.

For similar requests, ask for the raw map image, the camera `rooms` and `calibration_points`, and a screenshot from the vendor UI, and fix detection, rather than adding outline-override config.

Sources: [#77](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/77), [PR #129](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/129).
