# Issues close only on the reporter's confirmation, or as noise

Recorded: 2026-12-13.

Decision (maintainer): agents close an issue only when it makes no sense (spam, off-topic, not about this project, or a duplicate, closed `not planned` with a short marked reason; a duplicate links the original) or when its reporter or another affected user confirms the fix, answer or workaround works. Otherwise only the maintainer closes it. Nothing closes on a timer or automatically: not for no reply, no repro, an alpha or beta awaiting confirmation, an answered question nobody acknowledged, an already supported request, or a fix that shipped without confirmation. A passing test that reproduces the problem never closes an issue either; it only allows firmer "fixed" wording in the comment.

A stable release still posts a new marked "Fixed in vX.Y.Z" comment on each affected issue, naming the version and what was verified. It closes the issue as `completed` only if the reporter already confirmed the fix; otherwise the issue stays open and the comment asks them to confirm on that version. The one reminder after about 7 days and the escalation to the maintainer stay, and never close the issue.

Why: an issue closed without confirmation tells the reporter and everyone following it that the problem is solved when nobody knows that. The alpha rule ([decision](2026-12-13-alpha-before-merge-for-reported-fixes.md)) exists because locally proven fixes kept failing on reporters' setups; closing on a release or on silence would repeat that mistake on the tracker.

Replaces: the earlier rule that a shipped fix closes its issue on the stable release ("Close shipped issues"), and the triage e2e expectation that an "already supported platform" request is closed after the answer (it now stays open).

The shared triage procedure (`Igloczek/issue-triage-agent`, `skills/triage-issues/SKILL.md`) allowed closing an issue as answered or already shipped (the sister project's `Chief of staff` is updating it for this rule); `.github/triage.md` overrides it for this repository either way.

Sources: AGENTS.md ("Close an issue only when its reporter confirms, or when it makes no sense", "Remind a silent reporter once", "Cutting a stable release" step 8), `.github/triage.md` ("Closing"), `.github/triage-e2e/cases.json`.

Update 2026-12-13: a confirmed fix closes after its stable release's final comment ([release on confirmation](2026-12-13-release-on-confirmation.md)).
