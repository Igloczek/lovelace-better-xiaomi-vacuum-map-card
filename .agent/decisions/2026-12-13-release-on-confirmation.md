# Stable releases ship on confirmation, no betas, star ask in the last comment

Decided: 2026-12-13, by the maintainer. Replaces the weekly Friday release and the `master` betas set on 2026-12-10. Updated: 2026-12-14 (the standing rules are now the playbook's `topics/releases.md` and `topics/final-comment.md`; this note keeps the reason).

Decision: no weekly releases and no betas from `master`; a stable release ships right after a fix is confirmed (on its alpha, or by our own red-first repro test where no alpha applies), held only for work already in progress that can ship with it. The star ask moved from confirmation time to the last comment, posted when the release with the fix is live, after which the issue closes. The last beta, v1.23.0-beta.1, was deleted once 1.23.0 shipped.

Why: a confirmed fix waiting days for a Friday release, behind a beta nobody needs, kept reporters waiting for no gain; the alpha already proves the fix on their setup. Asking for a star when the fix is actually available to install is the natural end of the thread.

Unchanged then: alphas from the unmerged branch, no unverified "fixed" claims, `Refs #N` instead of closing keywords, no clutter on Releases, the demo-video check for each stable release, minor by default and patch only for a hotfix.
