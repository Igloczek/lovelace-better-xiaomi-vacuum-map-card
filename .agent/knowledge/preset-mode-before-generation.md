# A preset can run before its icons and tiles load

[PR #232](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/232), 2026-12-26.
A preset switch or config reload exposes its mode to Run before the asynchronous selection
rebuild. A manual zone can already be added and sent. Apply mode limits when selecting the
index, including a retained index whose config changed. To test that window, hold
`_getIconsAndTiles` pending and inspect the service call before releasing it
(`test/regressions/repeats-mode-limit.test.ts`). Waiting for room outlines misses the gap.
