# Closing keywords close issues before anyone confirms

Recorded: 2026-12-11. Updated: 2026-12-13.

On 2026-12-11 the body of PR #206 used a closing keyword, so merging it to `master` auto-closed issue #205 while its fix was only in the pre-release v1.23.0-beta.1, before the reporter had confirmed it and without the marked comment a stable release posts.

Fix: pull request bodies and commit messages reference issues with `Refs #N`, never `Fixes`, `Closes` or `Resolves` (or their variants). An issue closes only when its reporter confirms (once the fix is in a stable release and the final comment is posted), when it is spam, off-topic, not about this project or a duplicate, or when the maintainer decides ([decision](../decisions/2026-12-13-issues-close-only-on-confirmation.md)). If an issue was closed early this way, reopen it.

Sources: AGENTS.md ("Close an issue only when its reporter confirms"), PR #206, issue #205.
