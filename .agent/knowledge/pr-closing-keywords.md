# The closing-keyword incident (#205)

Recorded: 2026-12-11. Updated: 2026-12-14 (the rule itself is now the playbook's `topics/closing.md`).

On 2026-12-11 the body of PR #206 used a closing keyword, so merging it to `master` auto-closed issue #205 while its fix was only in the pre-release v1.23.0-beta.1, before the reporter had confirmed it and without the marked comment a stable release posts. This is why agents write `Refs #N` and why `oss_check.ts --pr` checks every pull request for closing keywords before a merge.

Sources: PR #206, issue #205, [decision](../decisions/2026-12-13-issues-close-only-on-confirmation.md).
