# Issues close only on the reporter's confirmation, or as noise

Decided: 2026-12-13, by the maintainer. Updated: 2026-12-14 (the standing rule is now the playbook's `topics/closing.md`; this note keeps the reason).

Decision: agents close an issue only when it makes no sense here (spam, off-topic, another project, a duplicate) or when its reporter confirms the fix, answer or workaround works; otherwise only the maintainer closes it. Nothing closes on a timer, on silence, on an alpha awaiting confirmation, on a shipped but unconfirmed fix, or because a test reproduces the problem (that only allows firmer wording).

Why: an issue closed without confirmation tells the reporter and everyone following it that the problem is solved when nobody knows that. The alpha rule ([decision](2026-12-13-alpha-before-merge-for-reported-fixes.md)) exists because locally proven fixes kept failing on reporters' setups; closing on a release or on silence would repeat that mistake on the tracker. The trigger was #205, auto-closed by a closing keyword ([pr-closing-keywords](../knowledge/pr-closing-keywords.md)).

Replaces: the earlier rule that a shipped fix closes its issue on the stable release ("Close shipped issues"), and the triage e2e expectation that an "already supported platform" request is closed after the answer (it now stays open).

Later: a confirmed fix closes with the final comment after its stable release ([release on confirmation](2026-12-13-release-on-confirmation.md)); with the playbook only the reporter's own statement confirms, another affected user's word helps but does not.
