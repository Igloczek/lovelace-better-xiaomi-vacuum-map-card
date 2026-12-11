# Why the visual suite runs in four shards

Recorded: 2026-12-06.

The visual Playwright suite took about 25 minutes on one CI worker and was cancelled at the job's 15-minute limit. Since #153 it runs as four shards (`--fully-parallel --shard=N/4`) behind one `Visual (Playwright)` check, and `scripts/verify --ci` (#204) runs the same four shards side by side in the pinned image, about 9–10 minutes on the shared VM.

Sources: [PR #153](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/153), [PR #204](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/204).
