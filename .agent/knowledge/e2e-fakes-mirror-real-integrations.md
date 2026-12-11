# A fake integration must copy the real one's state-writing rules

Recorded: 2026-12-03.

The first e2e fake map extractor wrote camera state on every press. That hid a real bug: Better Xiaomi Cloud Map Extractor 1.0.11 writes no camera state for an unchanged map (`always_update=False`), so the card's spinner ran 30 s and ended silently. The fake is now a real `DataUpdateCoordinator` with an `extractor_version` switch (1.0.11 vs 1.0.12, which fails the press of a failed download with a reason) and an on-demand access-token rotation, so the five-minute token rotation case runs every time. Lesson: copy the integration's real state rules, not a convenient approximation.

Sources: [PR #145](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/145), [PR #190](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/190).
