# Vitest `forceRerunTriggers` need a `**/` prefix

Recorded: 2026-12-04.

Vitest matches changed files as absolute paths, so relative `forceRerunTriggers` patterns never fired. They use a `**/` prefix; a new runtime-read path (fixture, language JSON, platform template, e2e `.cjs`) must keep it, or `scripts/verify --changed` silently skips tests that need re-running. Also from building `scripts/verify`: macOS BSD `date` has no `%N`, and each step runs in its own process group so Ctrl-C stops the whole npm → vitest → worker tree.

Sources: [PR #150](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/150).
