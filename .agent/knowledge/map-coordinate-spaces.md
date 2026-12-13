# Map coordinate spaces and scales

Recorded: 2026-12-13 (moved from `AGENTS.md`).

- Four spaces stay distinct: vacuum coordinates, calibrated map coordinates, source-image pixels and CSS layout pixels. Convert with `CoordinatesConverter` and the `MapObject` helpers, never by mixing them.
- `realScale` converts source-image pixels to the canvas's untransformed layout size; `mapScale` is the pinch-zoom scale. The canvas and the SVG overlays share the `#map-zoomer-content` transform.
- Use `calculateRealScale()` for the base image scale. `getBoundingClientRect()` includes CSS zoom and rotation and can apply a transform twice to overlays when an image reloads.
- `RoomColorDetector` returns image-pixel outlines; camera `rooms` metadata supplies ids and names. Keep configured room selections as the fallback when detection is unavailable.
- Rotation lives in the shared map transform; a manual rotation control is added only when a feature calls for one.
- A rendering change is verified at several zoom levels and rotations, overlays and room hit-testing included. `npm run check:map-scale` is the zoom/rotation scale regression check (also part of `npm test`).
