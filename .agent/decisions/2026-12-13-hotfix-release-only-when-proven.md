# A hotfix is released only once we know it fixes the reported problem

Decided: 2026-12-13, by the maintainer. Addendum to [the alpha rule](2026-12-13-alpha-before-merge-for-reported-fixes.md). Updated: 2026-12-14 (the standing rule is now the playbook's `topics/reported-fixes.md`, "Hotfix fast path"; card examples in [hotfix-urgency-for-the-card](../knowledge/hotfix-urgency-for-the-card.md)).

Decision: urgent hotfixes keep their fast path, but nothing is released until we are sure the hotfix fixes the reported problem. When we can prove it (a red-first test reproduces the reported failure, or we verify it on a setup we have), it merges and ships alone at once. When the fix depends on a device, account, firmware or setup we don't have, only an alpha is published, however urgent, and it waits for the reporter.

Why: the alpha rule exists because locally proven fixes kept being announced as fixed and failing on the reporter's setup. Urgency does not change that; a stable hotfix that does not fix the problem makes every user update and restart Home Assistant for nothing.

Alternatives: always release a hotfix at once (the old fast path, which can ship an unverified fix to everyone); always wait for the reporter (needlessly slow when a test reproduces the failure).
