# Room detection performance budgets measure allocation and CPU, not wall time

Recorded: 2026-12-10.

The tinted-floor pass for translucent no-go zones (#155) made detection about 50% slower on the 1024×1024 performance map and tripped its CI time budget. #162 made the pass cheaper without changing output. #166 rebuilt the budgets so machine load cannot trip them: the primary budget is JavaScript heap allocated per detection, and time is thread CPU time against a reference workload, in interleaved pairs compared by median. The method is in the header of `test/room-detection-performance.test.ts`. Moving detection to a worker is deferred (ROADMAP "Known limitations").

Sources: [PR #155](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/155), [PR #162](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/162), [PR #166](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/166).
