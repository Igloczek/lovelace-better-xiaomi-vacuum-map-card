# A preset activation belongs to one visit

Recorded 2026-12-26 from [#231](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/231).

All presets share the same activation control. Release it on a preset switch, activation replacement or disconnect. A sent call still blocks a duplicate on return until the answer or the usual no-answer deadline measured from dispatch ([#253](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/253)). Check the activation handle before dispatch, on render failure and before showing success. Once a service call has gone out, always report a rejection with the original preset name, even after switching. Comparing preset indices lets a delayed render through after switching away and back, and comparing preset objects breaks when generated icons and tiles replace the object. See `test/regressions/preset-activate-template.test.ts`.
