# Valetudo MQTT camera publishes convex hulls per room

Recorded: 2026-11-20.

Valetudo's map camera (sca075's MQTT Vacuum Camera) publishes each room as a convex-hull `outline` in Valetudo units and no bounds, so an L-shaped room's outline covers its neighbours and taps near a wall hit the wrong room. Roomba+ publishes real polygons. Since 1.14.0 such rooms are traced from the map colours within the outline's bounding box, and the trace replaces the outline only when the hulls agree (IoU at least 0.75). The e2e camera `camera.apartment_valetudo_map` reproduces this.

Sources: [#77](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/77), [PR #129](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/129).
