# A room detection belongs to one camera

Recorded 2026-12-26 from [PR #238](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/238).

Two floors can publish identical room ids, bounds, calibration and image dimensions. The geometry key then matches even when the new snapshot is blank. Waiting for image load to invalidate detection also leaves the old colour hit test active while the next snapshot downloads. Clear detection when the camera entity changes, before rebuilding rooms. Presets sharing a camera can keep the same image URL and get no new load event, so they need to keep its detection.

The scale belongs to the canvas. Resetting it to 1 shrank the reused overlay in Chromium and WebKit on a 400 px canvas with a 304 px snapshot. Image load and resize already recalculate it.
