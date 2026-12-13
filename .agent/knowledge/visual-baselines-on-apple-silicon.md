# Regenerating visual baselines cheaply

Recorded: 2026-12-13 (moved from `AGENTS.md`).

Visual baselines match only the pinned `mcr.microsoft.com/playwright` image (`test/visual/README.md`). On Apple Silicon that image is emulated and takes about five minutes a pass, so regenerate and prove stability in one container invocation, and run the cheap checks first (`npm test`, `npx playwright test --ignore-snapshots`, a single spec on the host) so a wrong assertion fails in seconds. While iterating run only the affected spec; run the full visual and e2e suites once, on the final squashed tree. A squash, rebase or docs-only edit that leaves `src/`, the tests and the bundle unchanged keeps the earlier results (`git diff --stat <tested>..HEAD -- src test` empty, same bundle hash).
