# A hotfix is released only once we know it fixes the reported problem

Recorded: 2026-12-13. Addendum to [the alpha rule](2026-12-13-alpha-before-merge-for-reported-fixes.md).

Decision (maintainer): urgent hotfixes keep their fast path, but nothing is released, stable or beta, until we are sure the hotfix fixes the reported problem.

- When we can prove it (a red-first test reproduces the reported failure and passes with the fix, or we verify it on hardware or a setup we actually have), the hotfix merges and ships alone right away; the reply names the test or verification and asks the reporter to confirm.
- When the fix depends on a device, account, firmware or setup we don't have, only an alpha from the unmerged branch is published (`vX.Y.Z-alpha.<issue>.<n>`: the next patch for a regression of the release that just shipped, otherwise the next minor), however urgent the issue is. It does not merge until the reporter confirms; comments say "should fix it, please test". After confirmation it ships alone at once rather than waiting for a beta or Friday.

Why: the alpha rule exists because locally proven fixes kept being announced as fixed and failing on the reporter's setup. Urgency does not change that; a stable hotfix that does not fix the problem makes every user update and restart Home Assistant for nothing.

Alternatives: always release a hotfix at once (the old fast path, which can ship an unverified fix to everyone); always wait for the reporter (needlessly slow when a test reproduces the failure).

Sources: AGENTS.md ("Who decides what ships", "Hotfix ASAP", "GitHub releases"), `.github/triage.md`.

Update 2026-12-13: there are no betas or Friday releases any more; every confirmed fix ships at once ([release on confirmation](2026-12-13-release-on-confirmation.md)).
