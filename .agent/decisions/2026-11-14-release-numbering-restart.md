# Releases restarted at 1.0.0; delete stale tags, never skip

Recorded: 2026-11-14.

Fork releases started at v1.0.0 on 2026-11-14, not at upstream's 2.x. About 60 upstream tags were still in the repository, so one release first went out as 1.3.0 to skip clashing numbers; hours later the stale tags were deleted from origin and it was renumbered 1.1.0 (#40). Rule from this: number in sequence and delete a stale tag rather than skip a version. Upstream tags still appear in a local `git tag` through the upstream remote, so check `git ls-remote --tags origin` before tagging.

Sources: [PR #40](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/40).
