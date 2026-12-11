# Closing keywords close issues before the stable release

Recorded: 2026-12-11.

On 2026-12-11 the body of PR #206 used a closing keyword, so merging it to `master` auto-closed issue #205 while its fix was only in the pre-release v1.23.0-beta.1. That broke the rule that an issue stays open until its fix ships in a stable release, and skipped the marked "Fixed in vX.Y.Z" comment the Friday release posts.

Fix: pull request bodies and commit messages reference issues with `Refs #N`, never `Fixes`, `Closes` or `Resolves` (or their variants). The Friday release closes shipped issues itself. If an issue was closed early this way, reopen it until the stable release ships.

Sources: AGENTS.md ("Close shipped issues"), PR #206, issue #205.
