# Why the visual suite runs in four shards

Recorded: 2026-12-06.

The visual Playwright suite took about 25 minutes on one CI worker and was cancelled at the job's 15-minute limit. Since #153 it runs as four shards (`--fully-parallel --shard=N/4`) behind one `Visual (Playwright)` check, and `scripts/verify --ci` (#204) runs the same four shards side by side in the pinned image, about 9–10 minutes on the shared VM.

Since 2027-01-02 the shards are split by recorded duration (`scripts/visual-shard.mjs`,
`test/visual/durations.json`), not by test count. Measured on five CI runs before: 752 tests, about
24 minutes of test time (17 in WebKit), shard jobs of 3 to 11.5 minutes for a count split; an even
split is about 6 minutes of tests per shard. The per-test cost is page and bundle load plus the
deliberate 500 ms late frame callbacks of `card-feedback.spec.ts`, which are part of what it proves.

Sources: [PR #153](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/153), [PR #204](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/204).
